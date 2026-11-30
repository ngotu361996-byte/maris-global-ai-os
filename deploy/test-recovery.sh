#!/usr/bin/env bash
# Recovery test (spec Part 39–40) on a server installed with maris.sh:
#   deploy/test-recovery.sh INSTALL_DIR [HTTP_PORT] [REPORT.md]
# Backup (checked by a real restore), restore, a corrupted backup, update then rollback, a broken
# update that rolls itself back, an update cut off in the middle, and a lost machine rebuilt from a
# backup. Each step checks the data itself (customers, an uploaded file, a login), not only that a
# command exited 0, and the timings go to the report (RTO). Never run it against a real install:
# it deletes the install and its Docker volumes at the end.
set -euo pipefail

H="$(cd "${1:?install dir}" && pwd)"
PORT="${2:-8080}"
REPORT="${3:-/dev/null}"
API="http://localhost:$PORT/api/v1"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

step() { printf '\n== %s\n' "$*"; }
ok() { printf 'OK: %s\n' "$*"; }
fail() { printf 'FAILED: %s\n' "$*" >&2; exit 1; }
env_get() { sed -n "s/^$1=//p" "$H/.env" | tail -n1; }
rows=()
row() { rows+=("| $1 | $2 | $3 |"); }

grep -q '^POSTGRES_PASSWORD=' "$H/.env" || fail "$H is not a MARIS install"

call() { # method path [json]
  local args=(-fsS -X "$1" "$API$2" -H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT")
  [ -z "${3:-}" ] || args+=(-H 'Content-Type: application/json' -d "$3")
  curl "${args[@]}"
}
names() { call GET /crm/contacts | jq -r '(if type == "array" then . else .items end)[].name' | sort | paste -sd, -; }
file_sha() { call GET "/ai/files/$FILE_ID/content" | sha256sum | cut -d' ' -f1; }
totp() { # base32 secret: the current 6-digit code (RFC 6238, SHA-1, 30 s)
  python3 -c 'import base64,hmac,struct,sys,time
k=base64.b32decode(sys.argv[1].upper()+"="*(-len(sys.argv[1])%8))
h=hmac.new(k,struct.pack(">Q",int(time.time())//30),"sha1").digest()
o=h[-1]&15
print("%06d"%((struct.unpack(">I",h[o:o+4])[0]&0x7fffffff)%1000000))' "$1"
}
healthy() { curl -fsS "$API/health" | grep -q '"status":"ok"'; }
expect_state() { # contacts version
  healthy || fail "API is not healthy"
  [ "$(names)" = "$1" ] || fail "customers are '$(names)', expected '$1'"
  [ "$(file_sha)" = "$FILE_SHA" ] || fail "the uploaded file changed"
  [ "$(env_get MARIS_VERSION)" = "$2" ] || fail "version is $(env_get MARIS_VERSION), expected $2"
  [ ! -f "$H/update-in-progress" ] || fail "an update is still marked in progress"
}

# A server package of the running source under another version. The images are tagged instead of
# built again: the update path is what is tested, not Docker.
package() { # version [broken]
  local v="$1" dir="$WORK/pkg-$1"
  mkdir -p "$dir"; tar -C "$H/releases/$CUR" -cf - . | tar -C "$dir" -xf -
  if [ "${2:-}" = broken ]; then
    # This version's migration fails, as a bad release would.
    sed -i 's|command: \["node", "packages/db/dist/migrate-cli.js"\]|command: ["sh", "-c", "echo migration failed; exit 1"]|' "$dir/deploy/compose.yaml"
    grep -q 'migration failed' "$dir/deploy/compose.yaml" || fail "could not break the package"
  fi
  tar -C "$dir" -czf "$WORK/maris-server-$v.tar.gz" .
  docker tag "maris/api:$CUR" "maris/api:$v"; docker tag "maris/web:$CUR" "maris/web:$v"
  printf '%s' "$WORK/maris-server-$v.tar.gz"
}

CUR="$(env_get MARIS_VERSION)"
IFS=. read -r MA MI PA <<<"${CUR%%[-+]*}"
NEXT="$MA.$MI.$((PA + 1))"; BROKEN="$MA.$MI.$((PA + 2))"; CUT="$MA.$MI.$((PA + 3))"

step "Data before the backup"
TOKEN="$(curl -fsS -X POST "$API/auth/bootstrap" -H 'Content-Type: application/json' \
  -d '{"email":"owner@recovery.invalid","password":"Recovery-Test-2026!","displayName":"Owner","tenantName":"Recovery"}' | jq -r .token)"
[ -n "$TOKEN" ] && [ "$TOKEN" != null ] || fail "bootstrap gave no token"
TENANT="$(curl -fsS "$API/auth/me" -H "Authorization: Bearer $TOKEN" | jq -r '.memberships[0].tenantId')"
# MFA: its secret is sealed with MFA_ENCRYPTION_KEY from .env, like the Secret Vault with
# VAULT_MASTER_KEY. Logging in with a code after a rebuild proves the keys came back with the data.
MFA="$(curl -fsS -X POST "$API/auth/mfa/totp/setup" -H "Authorization: Bearer $TOKEN" | jq -r .secret)"
curl -fsS -X POST "$API/auth/mfa/totp/verify" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"code\":\"$(totp "$MFA")\"}" >/dev/null
call POST /crm/contacts '{"name":"Khách A"}' >/dev/null
call POST /crm/contacts '{"name":"Khách B"}' >/dev/null
head -c 200000 /dev/urandom | base64 >"$WORK/note.txt"
FILE_ID="$(curl -fsS -X POST "$API/ai/files" -H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT" \
  -H 'Content-Type: application/octet-stream' -H 'X-File-Name: note.txt' --data-binary @"$WORK/note.txt" | jq -r .id)"
FILE_SHA="$(sha256sum "$WORK/note.txt" | cut -d' ' -f1)"
[ "$(file_sha)" = "$FILE_SHA" ] || fail "uploaded file does not read back"
BASE="Khách A,Khách B"
expect_state "$BASE" "$CUR"; ok "2 customers and a file"

step "Backup, checked by restoring it into a scratch database"
SECONDS=0; "$H/maris.sh" backup; t=$SECONDS
B="$(ls -d "$H"/backups/2*/ | grep -v before | sort | tail -n1)"; B="${B%/}"
[ -f "$B/verify.txt" ] && grep -q '^tenants=1$' "$B/verify.txt" || fail "backup was not verified: $(cat "$B/verify.txt" 2>/dev/null)"
for f in database.dump data.tar.gz env version release.tar.gz SHA256SUMS; do [ -s "$B/$f" ] || fail "backup misses $f"; done
[ "$(stat -c %a "$B")" = 700 ] && [ "$(stat -c %a "$B/env")" = 600 ] || fail "backup is readable by others"
row "Sao lưu (kèm khôi phục thử)" "${t} giây" "$(du -sh "$B" | cut -f1), $(grep '^tables=' "$B/verify.txt" | cut -d= -f2) bảng"
ok "backup $B in $t s"

step "A damaged backup is refused"
cp -a "$B" "$WORK/damaged"; printf 'x' | dd of="$WORK/damaged/database.dump" bs=1 seek=100 conv=notrunc status=none
if "$H/maris.sh" verify "$WORK/damaged" 2>"$WORK/err"; then fail "a damaged backup passed"; fi
grep -q 'checksum' "$WORK/err" || fail "unexpected error: $(cat "$WORK/err")"
row "Bản sao lưu bị hỏng" "bị từ chối" "checksum không khớp"
ok "damaged backup refused"

step "Restore: changes after the backup are gone, the backup's data is back"
call POST /crm/contacts '{"name":"Khách sau sao lưu"}' >/dev/null
SECONDS=0; "$H/maris.sh" restore "$B" --yes; t=$SECONDS
expect_state "$BASE" "$CUR"
row "Khôi phục bản sao lưu" "${t} giây" "khách hàng, tệp, phiên đăng nhập như lúc sao lưu"
ok "restore in $t s"

step "Update to $NEXT, then roll back"
P="$(package "$NEXT")"
SECONDS=0; "$H/maris.sh" update "$P" --sha256 "$(sha256sum "$P" | cut -d' ' -f1)"; t=$SECONDS
expect_state "$BASE" "$NEXT"
row "Cập nhật $CUR → $NEXT" "${t} giây" "gồm sao lưu trước khi cập nhật"
call POST /crm/contacts '{"name":"Khách trên bản mới"}' >/dev/null
SECONDS=0; "$H/maris.sh" rollback --yes; t=$SECONDS
expect_state "$BASE" "$CUR"
row "Quay về bản trước (rollback)" "${t} giây" "dữ liệu lúc trước khi cập nhật"
ok "update and rollback"

step "An update whose migration fails rolls itself back"
P="$(package "$BROKEN" broken)"
SECONDS=0
if "$H/maris.sh" update "$P" --sha256 "$(sha256sum "$P" | cut -d' ' -f1)"; then fail "the broken update succeeded"; fi
t=$SECONDS
expect_state "$BASE" "$CUR"
row "Cập nhật lỗi (migration hỏng)" "${t} giây" "tự quay về $CUR, dữ liệu còn nguyên"
ok "broken update rolled back"

step "An update cut off in the middle (power loss), then recover"
P="$(package "$CUT")"
setsid "$H/maris.sh" update "$P" --sha256 "$(sha256sum "$P" | cut -d' ' -f1)" >"$WORK/cut.log" 2>&1 &
PID=$!
for _ in $(seq 1 600); do [ -f "$H/update-in-progress" ] && break; sleep 0.2; done
[ -f "$H/update-in-progress" ] || fail "the update never started switching: $(tail -n 20 "$WORK/cut.log")"
sleep 3
kill -9 -- "-$PID" 2>/dev/null || kill -9 "$PID"
wait "$PID" 2>/dev/null || true
"$H/maris.sh" status >"$WORK/status"; head -n 3 "$WORK/status"
grep -q 'bị ngắt' "$WORK/status" || fail "status does not report the cut-off update"
if "$H/maris.sh" start 2>"$WORK/err"; then fail "start ran over a cut-off update"; fi
SECONDS=0; "$H/maris.sh" recover --yes; t=$SECONDS
expect_state "$BASE" "$CUR"
row "Cập nhật bị ngắt giữa chừng" "${t} giây" "maris.sh recover đưa về $CUR"
ok "cut-off update recovered"

step "Lost machine: everything deleted, rebuilt from a backup copied elsewhere"
call POST /crm/contacts '{"name":"Khách C"}' >/dev/null
BASE="Khách A,Khách B,Khách C"
"$H/maris.sh" backup --keep 1
B="$(ls -d "$H"/backups/2*/ | grep -v before | sort | tail -n1)"; B="${B%/}"
[ "$(ls -1 "$H/backups" | grep -cE '^[0-9]{8}-[0-9]{6}$')" = 1 ] || fail "--keep 1 left more than one backup"
cp -a "$B" "$WORK/offsite"
docker compose -p maris --env-file "$H/.env" -f "$H/releases/$CUR/deploy/compose.yaml" down -v --remove-orphans
rm -rf "$H"
mkdir -p "$WORK/pkg" && tar -C "$WORK/pkg" -xzf "$WORK/offsite/release.tar.gz"
SECONDS=0
"$WORK/pkg/deploy/maris.sh" install --from-backup "$WORK/offsite" --dir "$H" --http-port "$PORT" --url "http://localhost:$PORT"
t=$SECONDS
expect_state "$BASE" "$CUR"
T2="$(curl -fsS -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"owner@recovery.invalid\",\"password\":\"Recovery-Test-2026!\",\"totp\":\"$(totp "$MFA")\"}" | jq -r .token)"
[ -n "$T2" ] && [ "$T2" != null ] || fail "login with MFA failed after the rebuild"
row "Dựng lại trên máy mới từ bản sao lưu" "${t} giây" "dữ liệu, tệp, phiên cũ; đăng nhập MFA được (khóa mã hóa trong .env)"
ok "rebuilt from backup in $t s"

{
  printf '### Kiểm thử phục hồi (MARIS %s)\n\n| Tình huống | Thời gian | Kết quả |\n| --- | ---: | --- |\n' "$CUR"
  printf '%s\n' "${rows[@]}"
} | tee -a "$REPORT"
printf '\nAll recovery checks passed.\n'
