#!/usr/bin/env bash
# MARIS Server: install, update, roll back and back up a server that runs with Docker (spec Part 36).
#
#   ./deploy/maris.sh install [--dir /opt/maris] [--domain maris.example.com] [--license-key KEY]
#   /opt/maris/maris.sh status | start | stop | logs [service]
#   /opt/maris/maris.sh update                         # the server update an administrator made ready in MARIS
#   /opt/maris/maris.sh update FILE --sha256 HASH      # a server package file you got another way
#   /opt/maris/maris.sh rollback                       # back to the version before the last update
#   /opt/maris/maris.sh recover                        # finish an update that was cut off (power, Ctrl+C)
#   /opt/maris/maris.sh backup [--keep N] | verify DIR | restore DIR
#   /opt/maris/maris.sh backup-schedule HH:MM [--keep N] | backup-schedule off
#   /opt/maris/maris.sh demo-seed [--again]          # a DEMO tenant with sample data, for acceptance
#   ./deploy/maris.sh install --from-backup DIR [--dir /opt/maris]   # a new machine from a backup
#
# Layout of an install:  .env (secrets, made here, mode 600), releases/<version>/ (source of each
# version), backups/, maris.sh. Nothing secret is in the package or in an image.
# Recovery plan, RPO and RTO: docs/RECOVERY.md.
set -euo pipefail

say() { printf '%s\n' "$*"; }
die() { printf 'Lỗi: %s\n' "$*" >&2; exit 1; }
semver_re='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$'

need_docker() {
  command -v docker >/dev/null || die "cần Docker (https://docs.docker.com/engine/install/)"
  docker compose version >/dev/null 2>&1 || die "cần Docker Compose v2 (lệnh: docker compose)"
  docker info >/dev/null 2>&1 || die "Docker chưa chạy, hoặc người dùng này chưa được dùng Docker"
}

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

rand_b64() { head -c 32 /dev/urandom | base64 | tr -d '\n'; }
rand_hex() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

env_get() { sed -n "s/^$1=//p" "$HOME_DIR/.env" | tail -n1; }
env_set() {
  local tmp="$HOME_DIR/.env.tmp"
  if grep -q "^$1=" "$HOME_DIR/.env"; then
    awk -v k="$1" -v v="$2" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$HOME_DIR/.env" >"$tmp"
  else
    cat "$HOME_DIR/.env" >"$tmp"; printf '%s=%s\n' "$1" "$2" >>"$tmp"
  fi
  chmod 600 "$tmp"; mv "$tmp" "$HOME_DIR/.env"
}

# Windows (Git Bash, through maris.ps1): docker.exe needs Windows paths, and container paths such
# as api:/data must not be rewritten by the shell.
winpath() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
if command -v cygpath >/dev/null; then export MSYS_NO_PATHCONV=1; fi

# docker compose for a version (default: the one in .env)
dc() {
  local v="${DC_VERSION:-$(env_get MARIS_VERSION)}"
  MARIS_VERSION="$v" docker compose -p maris --env-file "$(winpath "$HOME_DIR/.env")" \
    -f "$(winpath "$HOME_DIR/releases/$v/deploy/compose.yaml")" "$@"
}

psql_q() { dc exec -T postgres psql -U maris -d maris -tAq -v ON_ERROR_STOP=1 -c "$1"; }

wait_healthy() {
  local url; url="http://127.0.0.1:$(env_get MARIS_HTTP_PORT)/api/v1/health"
  say "Chờ MARIS sẵn sàng..."
  for _ in $(seq 1 90); do
    if dc exec -T api wget -q -O - http://127.0.0.1:4000/api/v1/health 2>/dev/null | grep -q '"status":"ok"'; then
      say "MARIS đã chạy (kiểm tra: $url)"; return 0
    fi
    sleep 2
  done
  return 1
}

build_version() {
  local v="$1"
  if [ "${MARIS_REBUILD:-0}" != 1 ] && docker image inspect "maris/api:$v" "maris/web:$v" >/dev/null 2>&1; then
    say "Đã có image phiên bản $v."; return 0
  fi
  say "Tạo image phiên bản $v (lần đầu có thể mất 5–10 phút)..."
  DC_VERSION="$v" dc build api web
}

BACKUP_FILES="database.dump data.tar.gz env version release.tar.gz created_at"

# A backup is written to DIR.partial and renamed when complete, so a cut-off backup is never used.
# It holds the database (all tenants: CRM, workflows, agents, skills, plugins, release metadata,
# the Secret Vault still encrypted), /data (uploaded media, Git workspaces), .env (the keys that
# open the vault) and the source of the running version. Then it is restored for real into a
# scratch database: a backup that has not been restored once does not count (spec Part 39).
backup_to() {
  local dir="$1" part="$1.partial" v; v="$(env_get MARIS_VERSION)"
  rm -rf "$part"; mkdir -p "$part"; chmod 700 "$part"
  say "Sao lưu vào $dir ..."
  dc exec -T postgres pg_dump -U maris -d maris -Fc >"$part/database.dump"
  dc exec -T api tar -C /data -czf - . >"$part/data.tar.gz"
  cp "$HOME_DIR/.env" "$part/env"; chmod 600 "$part/env"
  printf '%s\n' "$v" >"$part/version"
  tar -C "$HOME_DIR/releases/$v" -czf "$part/release.tar.gz" .
  date -u +%Y-%m-%dT%H:%M:%SZ >"$part/created_at"
  (cd "$part" && for f in $BACKUP_FILES; do printf '%s  %s\n' "$(sha256_of "$f")" "$f"; done) >"$part/SHA256SUMS"
  mv "$part" "$dir"
  verify_backup "$dir"
  say "Đã sao lưu: cơ sở dữ liệu, tệp tải lên và kho mã nguồn, cấu hình, mã nguồn bản $v (.env có khóa bí mật: giữ thư mục này an toàn)."
}

check_sums() {
  local dir="$1" sum f
  [ -f "$dir/database.dump" ] && [ -f "$dir/data.tar.gz" ] || die "không thấy bản sao lưu trong $dir"
  if [ ! -f "$dir/SHA256SUMS" ]; then say "Lưu ý: bản sao lưu cũ, không có SHA256SUMS."; return 0; fi
  while read -r sum f; do
    [ -f "$dir/$f" ] || die "bản sao lưu $dir thiếu $f"
    [ "$(sha256_of "$dir/$f")" = "$sum" ] || die "bản sao lưu $dir hỏng: $f không khớp checksum"
  done <"$dir/SHA256SUMS"
  gzip -t "$dir/data.tar.gz" || die "bản sao lưu $dir hỏng: data.tar.gz"
}

# Restores the database dump into a scratch database next to the live one, counts what came back,
# drops it. Writes DIR/verify.txt.
verify_backup() {
  local dir="$1" db="maris_verify_$$" t0 out; t0="$(date +%s)"
  check_sums "$dir"
  say "Kiểm tra bằng cách khôi phục thử vào cơ sở dữ liệu tạm..."
  psql_admin "CREATE DATABASE $db OWNER maris"
  ensure_partner_role
  if ! dc exec -T postgres pg_restore -U maris -d "$db" --no-owner --role=maris --exit-on-error <"$dir/database.dump" >/dev/null; then
    psql_admin "DROP DATABASE IF EXISTS $db"; die "bản sao lưu $dir không khôi phục được"
  fi
  out="$(dc exec -T postgres psql -U maris -d "$db" -tAq -F' ' -c "SELECT
      (SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')),
      (SELECT count(*) FROM identity.tenants), (SELECT count(*) FROM identity.users),
      (SELECT max(name) FROM public.schema_migrations)")"
  psql_admin "DROP DATABASE $db"
  read -r tables tenants users migration <<<"$out"
  [ "${tables:-0}" -gt 0 ] || die "bản sao lưu $dir không có bảng nào"
  printf 'verified_at=%s\ntables=%s\ntenants=%s\nusers=%s\nlast_migration=%s\nseconds=%s\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$tables" "$tenants" "$users" "$migration" "$(($(date +%s) - t0))" >"$dir/verify.txt"
  say "Khôi phục thử được: $tables bảng, $tenants tenant, $users người dùng, migration $migration."
}

psql_admin() { dc exec -T postgres psql -U maris -d postgres -q -v ON_ERROR_STOP=1 -c "$1" >/dev/null; }

# Roles live in the cluster, not in a dump: the B2B partner portal role (migration 0051) must exist
# before a dump that grants to it is restored, also on a database started before that migration.
ensure_partner_role() {
  psql_admin "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maris_partner') THEN CREATE ROLE maris_partner NOLOGIN NOSUPERUSER NOBYPASSRLS; END IF; END \$\$"
  psql_admin "GRANT maris_partner TO maris_app WITH INHERIT FALSE, SET TRUE"
}

restore_from() {
  local dir="$1" t0; t0="$(date +%s)"
  check_sums "$dir"
  say "Khôi phục từ $dir ..."
  dc stop api >/dev/null
  psql_admin "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='maris' AND pid<>pg_backend_pid()"
  psql_admin "DROP DATABASE IF EXISTS maris"
  psql_admin "CREATE DATABASE maris OWNER maris"
  psql_admin "GRANT CONNECT ON DATABASE maris TO maris_app"
  ensure_partner_role
  dc exec -T postgres pg_restore -U maris -d maris --no-owner --role=maris --exit-on-error <"$dir/database.dump"
  dc run --rm --no-deps -T --entrypoint sh api -c 'find /data -mindepth 1 -delete && tar -C /data -xzf -' <"$dir/data.tar.gz"
  say "Đã khôi phục cơ sở dữ liệu và tệp trong $(($(date +%s) - t0)) giây."
  local n; n="$(running_work)"
  [ "${n:-0}" = 0 ] || say "Lưu ý: $n công việc đang chạy lúc sao lưu sẽ không tự chạy tiếp. Hủy chúng trong MARIS rồi tạo lại."
}

# An update in progress is written down before anything changes, and removed when it is done or
# rolled back. If the machine stops in between, `recover` puts the old version and data back.
MARKER=update-in-progress
marker_get() { sed -n "s/^$1=//p" "$HOME_DIR/$MARKER" 2>/dev/null | tail -n1; }
interrupted_update() {
  [ -f "$HOME_DIR/$MARKER" ] || return 1
  local pid; pid="$(marker_get pid)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then die "đang có một lần cập nhật chạy (tiến trình $pid). Chờ xong."; fi
  return 0
}
refuse_if_interrupted() {
  if interrupted_update; then
    die "lần cập nhật $(marker_get from) → $(marker_get to) bị ngắt giữa chừng. Chạy trước: $HOME_DIR/maris.sh recover"
  fi
}

# ---------------------------------------------------------------- install

cmd_install() {
  local dir=/opt/maris domain="" license="" url="" version="" http_port=80 https_port=443 from=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --from-backup) from="$2"; shift 2 ;;
      --dir) dir="$2"; shift 2 ;;
      --domain) domain="$2"; shift 2 ;;
      --license-key) license="$2"; shift 2 ;;
      --url) url="$2"; shift 2 ;;
      --version) version="$2"; shift 2 ;;
      --http-port) http_port="$2"; shift 2 ;;
      --https-port) https_port="$2"; shift 2 ;;
      *) die "không hiểu tùy chọn $1" ;;
    esac
  done
  need_docker
  if [ -n "$from" ]; then install_from_backup "$from" "$dir" "$url" "$domain" "$http_port" "$https_port"; return; fi
  local src; src="$(cd "$(dirname "$0")/.." && pwd)"
  [ -f "$src/deploy/compose.yaml" ] || die "chạy lệnh này trong thư mục đã giải nén gói máy chủ MARIS"
  [ -n "$version" ] || version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$src/apps/api/package.json" | head -n1)"
  [[ "$version" =~ $semver_re ]] || die "phiên bản không hợp lệ: $version (dùng --version 1.2.3)"
  mkdir -p "$dir"; HOME_DIR="$(cd "$dir" && pwd)"
  [ -f "$HOME_DIR/.env" ] && die "$HOME_DIR đã có bản cài. Dùng $HOME_DIR/maris.sh update để cập nhật"
  mkdir -p "$HOME_DIR/releases" "$HOME_DIR/backups"

  if [ "$src" != "$HOME_DIR/releases/$version" ]; then
    rm -rf "$HOME_DIR/releases/$version"; mkdir -p "$HOME_DIR/releases/$version"
    tar -C "$src" --exclude=./node_modules --exclude='./*/*/node_modules' --exclude=./.git --exclude=./data --exclude=./.env -cf - . |
      tar -C "$HOME_DIR/releases/$version" -xf -
  fi
  cp "$HOME_DIR/releases/$version/deploy/maris.sh" "$HOME_DIR/maris.sh"; chmod +x "$HOME_DIR/maris.sh"

  local site
  if [ -n "$domain" ]; then
    site="$domain"; [ -n "$url" ] || url="https://$domain"
    [ "$https_port" = 443 ] || url="$url:$https_port"
  else
    site=":80"
    if [ -z "$url" ]; then
      local ip; ip="$(hostname -I 2>/dev/null | awk '{print $1}')"; [ -n "$ip" ] || ip=localhost
      url="http://$ip"; [ "$http_port" = 80 ] || url="$url:$http_port"
    fi
  fi

  umask 077
  cat >"$HOME_DIR/.env" <<ENV
# MARIS server settings, made by maris.sh install on $(date -u +%Y-%m-%d). Keep this file secret
# and in your backups: without VAULT_MASTER_KEY the stored secrets cannot be read again.
MARIS_VERSION=$version
MARIS_PREVIOUS_VERSION=
MARIS_PUBLIC_URL=$url
MARIS_SITE_ADDRESS=$site
MARIS_HTTP_PORT=$http_port
MARIS_HTTPS_PORT=$https_port
POSTGRES_PASSWORD=$(rand_hex)
MARIS_APP_DB_PASSWORD=$(rand_hex)
MFA_ENCRYPTION_KEY=$(rand_b64)
VAULT_MASTER_KEY=$(rand_b64)
# The license issuer's public key (from whoever gave you the license). Empty: the system owner's install.
MARIS_LICENSE_PUBLIC_KEYS=$license
MARIS_UPDATE_URL=
AI_ALLOW_PRIVATE_URLS=false
CONNECTOR_ALLOW_PRIVATE_URLS=false
FILE_MAX_MB=25
ENV
  umask 022
  build_version "$version"
  dc up -d
  wait_healthy || die "MARIS chưa chạy được. Xem: $HOME_DIR/maris.sh logs"
  say ""
  say "Đã cài MARIS $version vào $HOME_DIR"
  say "Mở $url, chọn “Khởi tạo chủ hệ thống” để tạo tài khoản Owner đầu tiên."
  [ -n "$license" ] || say "Chưa khai báo khóa bản quyền: đây là bản cài của chủ hệ thống."
}

# Disaster recovery: a new machine from a backup folder copied off the old one. Same version, same
# .env (so the Secret Vault, MFA and database passwords still open), same data. The address can change.
install_from_backup() {
  local from="$1" dir="$2" url="$3" domain="$4" http_port="$5" https_port="$6" t0; t0="$(date +%s)"
  [ -d "$from" ] || die "không thấy thư mục sao lưu $from"
  from="$(cd "$from" && pwd)"
  [ -f "$from/release.tar.gz" ] && [ -f "$from/env" ] || die "$from không phải bản sao lưu đầy đủ (cần release.tar.gz và env, có từ Sprint 46)"
  check_sums "$from"
  local version; version="$(cat "$from/version")"
  [[ "$version" =~ $semver_re ]] || die "bản sao lưu có phiên bản không hợp lệ: $version"
  mkdir -p "$dir"; HOME_DIR="$(cd "$dir" && pwd)"
  [ -f "$HOME_DIR/.env" ] && die "$HOME_DIR đã có bản cài. Khôi phục vào bản cài đó bằng: $HOME_DIR/maris.sh restore $from"
  mkdir -p "$HOME_DIR/releases/$version" "$HOME_DIR/backups"
  tar -C "$HOME_DIR/releases/$version" -xzf "$from/release.tar.gz"
  cp "$HOME_DIR/releases/$version/deploy/maris.sh" "$HOME_DIR/maris.sh"; chmod +x "$HOME_DIR/maris.sh"
  (umask 077; cp "$from/env" "$HOME_DIR/.env")
  env_set MARIS_PREVIOUS_VERSION ""
  env_set MARIS_LAST_BACKUP ""
  if [ -n "$domain" ]; then
    env_set MARIS_SITE_ADDRESS "$domain"; [ -n "$url" ] || url="https://$domain"
  fi
  [ -z "$url" ] || env_set MARIS_PUBLIC_URL "$url"
  env_set MARIS_HTTP_PORT "$http_port"; env_set MARIS_HTTPS_PORT "$https_port"
  build_version "$version"
  dc up -d --wait postgres redis >/dev/null
  restore_from "$from"
  dc up -d
  wait_healthy || die "MARIS chưa chạy được. Xem: $HOME_DIR/maris.sh logs"
  say ""
  say "Đã dựng lại MARIS $version từ $from vào $HOME_DIR trong $(($(date +%s) - t0)) giây, tại $(env_get MARIS_PUBLIC_URL)."
  say "Đăng nhập bằng tài khoản cũ. Nếu địa chỉ máy chủ đổi, cập nhật địa chỉ ở Worker, Desktop và webhook."
}

# ---------------------------------------------------------------- update

running_work() {
  psql_q "SELECT (SELECT count(*) FROM ai.tasks WHERE status='running')
    + (SELECT count(*) FROM work.workflow_runs WHERE status='running')
    + (SELECT count(*) FROM infra.worker_jobs WHERE status='running')
    + (SELECT count(*) FROM dev.tasks WHERE status='running')"
}

cmd_update() {
  local file="" sha="" version="" force=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --sha256) sha="$2"; shift 2 ;;
      --version) version="$2"; shift 2 ;;
      --force) force=1; shift ;;
      -*) die "không hiểu tùy chọn $1" ;;
      *) file="$1"; shift ;;
    esac
  done
  need_docker
  local current; current="$(env_get MARIS_VERSION)"
  WORK_DIR="$(mktemp -d)"; trap 'rm -rf "$WORK_DIR"' EXIT
  local work="$WORK_DIR"

  if [ -z "$file" ]; then
    # The package an administrator downloaded, verified (signature and SHA-256) and made ready in MARIS.
    local row; row="$(psql_q "SELECT manifest->>'version', manifest->>'sha256', storage_key FROM updates.downloads
      WHERE status='ready' AND manifest->>'component'='server' ORDER BY ready_at DESC LIMIT 1" | tr '|' ' ')"
    [ -n "$row" ] || die "chưa có bản máy chủ nào được “Chuẩn bị cài” trong MARIS (Cập nhật phần mềm)"
    read -r version sha key <<<"$row"
    dc cp "api:/data/uploads/$key" "$(winpath "$work/package.tar.gz")" >/dev/null
    file="$work/package.tar.gz"
  else
    [ -f "$file" ] || die "không thấy tệp $file"
    [ -n "$sha" ] || die "cần --sha256 (checksum trong bản kê của gói, trang Cập nhật phần mềm)"
    if [ -z "$version" ]; then
      version="$(basename "$file" | sed -n 's/^maris-server-\(.*\)\.tar\.gz$/\1/p')"
    fi
  fi
  [[ "$version" =~ $semver_re ]] || die "không biết phiên bản của gói (dùng --version 1.2.3)"
  [ "$version" != "$current" ] || die "máy chủ đang chạy $version rồi"
  local got; got="$(sha256_of "$file")"
  [ "$got" = "$(printf '%s' "$sha" | tr 'A-F' 'a-f')" ] || die "checksum không khớp: tệp có $got. Không cài."
  say "Checksum khớp: $got"

  if [ "$force" != 1 ]; then
    local n; n="$(running_work)"
    [ "${n:-0}" = 0 ] || die "đang có $n công việc quan trọng chạy (AI, workflow, Worker, lập trình). Chờ xong rồi cài, hoặc thêm --force"
  fi

  local rel="$HOME_DIR/releases/$version"
  rm -rf "$rel.tmp"; mkdir -p "$rel.tmp"
  tar -C "$rel.tmp" -xzf "$file"
  [ -f "$rel.tmp/deploy/compose.yaml" ] || { rm -rf "$rel.tmp"; die "gói không có deploy/compose.yaml: không phải gói máy chủ MARIS chạy bằng Docker"; }
  rm -rf "$rel"; mv "$rel.tmp" "$rel"

  build_version "$version"
  local bdir; bdir="$HOME_DIR/backups/$(date +%Y%m%d-%H%M%S)-before-$version"
  backup_to "$bdir"

  printf 'from=%s\nto=%s\nbackup=%s\npid=%s\nstarted_at=%s\n' "$current" "$version" "$bdir" "$$" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$HOME_DIR/$MARKER"
  say "Chuyển sang $version ..."
  dc down --remove-orphans >/dev/null 2>&1 || true
  env_set MARIS_PREVIOUS_VERSION "$current"
  env_set MARIS_LAST_BACKUP "$bdir"
  env_set MARIS_VERSION "$version"
  if dc up -d && wait_healthy; then
    cp "$rel/deploy/maris.sh" "$HOME_DIR/maris.sh.new" && chmod +x "$HOME_DIR/maris.sh.new" && mv "$HOME_DIR/maris.sh.new" "$HOME_DIR/maris.sh"
    rm -f "$HOME_DIR/$MARKER"
    say "Đã cập nhật $current → $version. MARIS tự ghi nhận bản đã cài."
    return 0
  fi
  say "Bản $version không chạy được: quay về $current và khôi phục dữ liệu lúc trước khi cập nhật."
  dc logs --tail 40 migrate api || true
  rollback_to "$current" "$bdir"
  die "cập nhật thất bại, đã quay về $current"
}

rollback_to() {
  local to="$1" bdir="$2" from; from="$(env_get MARIS_VERSION)"
  [ -d "$HOME_DIR/releases/$to" ] || die "không còn mã nguồn bản $to trong releases/"
  dc down --remove-orphans >/dev/null 2>&1 || true
  env_set MARIS_VERSION "$to"
  env_set MARIS_PREVIOUS_VERSION ""
  docker image inspect "maris/api:$to" >/dev/null 2>&1 || build_version "$to"
  dc up -d --wait postgres redis >/dev/null
  restore_from "$bdir"
  dc up -d
  wait_healthy || die "bản $to cũng chưa chạy được. Xem: $HOME_DIR/maris.sh logs"
  rm -f "$HOME_DIR/$MARKER"
  say "Đã quay về $to (từ $from), dữ liệu như lúc sao lưu $bdir."
}

cmd_recover() {
  local yes=0; [ "${1:-}" = "--yes" ] && yes=1
  need_docker
  interrupted_update || { say "Không có lần cập nhật nào bị ngắt. MARIS $(env_get MARIS_VERSION)."; return 0; }
  local from to bdir; from="$(marker_get from)"; to="$(marker_get to)"; bdir="$(marker_get backup)"
  [ -d "$bdir" ] || die "không thấy bản sao lưu trước khi cập nhật ($bdir)"
  if [ "$yes" != 1 ]; then
    say "Lần cập nhật $from → $to bị ngắt. Quay về $from với dữ liệu lúc trước khi cập nhật ($bdir). Gõ YES để tiếp tục:"
    read -r answer; [ "$answer" = YES ] || die "đã hủy"
  fi
  rollback_to "$from" "$bdir"
}

cmd_rollback() {
  local yes=0; [ "${1:-}" = "--yes" ] && yes=1
  need_docker
  local prev bdir; prev="$(env_get MARIS_PREVIOUS_VERSION)"; bdir="$(env_get MARIS_LAST_BACKUP)"
  [ -n "$prev" ] || die "không có bản trước để quay về"
  [ -n "$bdir" ] && [ -d "$bdir" ] || die "không thấy bản sao lưu trước khi cập nhật"
  if [ "$yes" != 1 ]; then
    say "Quay về $prev và khôi phục dữ liệu lúc trước khi cập nhật ($bdir)."
    say "Mọi thay đổi sau lúc đó sẽ mất. Gõ YES để tiếp tục:"
    read -r answer; [ "$answer" = YES ] || die "đã hủy"
  fi
  rollback_to "$prev" "$bdir"
}

# ---------------------------------------------------------------- the rest

cmd_restore() {
  local dir="${1:-}" yes="${2:-}"
  [ -n "$dir" ] || die "cần thư mục sao lưu: maris.sh restore backups/<tên>"
  need_docker
  if [ "$yes" != "--yes" ]; then
    say "Khôi phục cơ sở dữ liệu và tệp từ $dir; dữ liệu hiện tại sẽ bị thay. Gõ YES để tiếp tục:"
    read -r answer; [ "$answer" = YES ] || die "đã hủy"
  fi
  local bv cur; bv="$(cat "$dir/version" 2>/dev/null)"; cur="$(env_get MARIS_VERSION)"
  if [ -n "$bv" ] && [ "$bv" != "$cur" ]; then
    # Data of a newer version needs that version's code; an older one is migrated forward on start.
    [ "$(printf '%s\n%s\n' "$bv" "$cur" | sort -V | tail -n1)" = "$cur" ] ||
      die "bản sao lưu là của phiên bản mới hơn ($bv) so với bản đang chạy ($cur). Cập nhật lên $bv trước."
    say "Lưu ý: bản sao lưu là của phiên bản $bv; MARIS $cur sẽ nâng dữ liệu lên khi chạy."
  fi
  restore_from "$dir"
  dc up -d
  wait_healthy || die "MARIS chưa chạy được sau khi khôi phục. Xem: maris.sh logs"
}

cmd_backup() {
  local keep=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --keep) keep="$2"; shift 2 ;;
      *) die "không hiểu tùy chọn $1" ;;
    esac
  done
  [ -z "$keep" ] || [[ "$keep" =~ ^[1-9][0-9]*$ ]] || die "--keep cần một số lớn hơn 0"
  need_docker
  backup_to "$HOME_DIR/backups/$(date +%Y%m%d-%H%M%S)"
  [ -n "$keep" ] || return 0
  # Only plain backups rotate; the ones made before an update (…-before-x.y.z) stay for rollback.
  local old
  old="$(ls -1 "$HOME_DIR/backups" | grep -E '^[0-9]{8}-[0-9]{6}$' | sort | head -n "-$keep")" || true
  for d in $old; do rm -rf "${HOME_DIR:?}/backups/$d"; say "Đã xóa bản sao lưu cũ $d"; done
}

# Daily backup with cron (Linux). On Windows, Task Scheduler runs maris.ps1 backup instead.
cmd_backup_schedule() {
  local at="${1:-}" keep=14; shift || true
  [ "${1:-}" = "--keep" ] && keep="${2:-}"
  [[ "$keep" =~ ^[1-9][0-9]*$ ]] || die "--keep cần một số lớn hơn 0"
  command -v crontab >/dev/null ||
    die "máy này không có cron. Trên Windows: Task Scheduler, mỗi ngày chạy: powershell -ExecutionPolicy Bypass -File $HOME_DIR/maris.ps1 backup --keep $keep"
  local tag="# maris-backup $HOME_DIR" cur
  cur="$(crontab -l 2>/dev/null | grep -vF "$tag" || true)"
  if [ "$at" = off ]; then
    printf '%s\n' "$cur" | sed '/^$/d' | crontab -
    say "Đã tắt sao lưu tự động."; return 0
  fi
  [[ "$at" =~ ^([01][0-9]|2[0-3]):([0-5][0-9])$ ]] || die "giờ dạng HH:MM, ví dụ 02:30"
  local h="${BASH_REMATCH[1]}" m="${BASH_REMATCH[2]}"
  { printf '%s\n' "$cur"
    printf '%d %d * * * "%s/maris.sh" backup --keep %s >>"%s/backups/backup.log" 2>&1 %s\n' "$((10#$m))" "$((10#$h))" "$HOME_DIR" "$keep" "$HOME_DIR" "$tag"
  } | sed '/^$/d' | crontab -
  say "Sao lưu tự động mỗi ngày lúc $at, giữ $keep bản gần nhất (nhật ký: $HOME_DIR/backups/backup.log)."
}

cmd_status() {
  need_docker
  say "MARIS $(env_get MARIS_VERSION) tại $(env_get MARIS_PUBLIC_URL)"
  if interrupted_update; then say "CẢNH BÁO: lần cập nhật $(marker_get from) → $(marker_get to) bị ngắt. Chạy: $HOME_DIR/maris.sh recover"; fi
  local last; last="$(ls -1 "$HOME_DIR/backups" 2>/dev/null | grep -v '\.partial$' | grep -E '^[0-9]{8}-' | sort | tail -n1)" || true
  if [ -n "$last" ]; then
    say "Bản sao lưu gần nhất: $last$( [ -f "$HOME_DIR/backups/$last/verify.txt" ] && printf ' (đã khôi phục thử được)' )"
  else
    say "Chưa có bản sao lưu nào. Chạy: $HOME_DIR/maris.sh backup"
  fi
  dc ps
}

main() {
  local cmd="${1:-help}"; shift || true
  if [ "$cmd" = install ]; then cmd_install "$@"; return; fi
  HOME_DIR="$(cd "$(dirname "$0")" && pwd)"
  case "$cmd" in
    help|-h|--help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; return ;;
  esac
  [ -f "$HOME_DIR/.env" ] || die "chưa cài ở $HOME_DIR. Chạy: ./deploy/maris.sh install"
  case "$cmd" in
    status) cmd_status ;;
    start) refuse_if_interrupted; need_docker; dc up -d && wait_healthy ;;
    stop) need_docker; dc stop ;;
    logs) need_docker; dc logs --tail 200 "$@" ;;
    update) refuse_if_interrupted; cmd_update "$@" ;;
    recover) cmd_recover "$@" ;;
    rollback) refuse_if_interrupted; cmd_rollback "$@" ;;
    backup) refuse_if_interrupted; cmd_backup "$@" ;;
    backup-schedule) cmd_backup_schedule "$@" ;;
    verify) [ -n "${1:-}" ] || die "cần thư mục sao lưu: maris.sh verify backups/<tên>"; need_docker; verify_backup "$1" ;;
    restore) refuse_if_interrupted; cmd_restore "$@" ;;
    demo-seed) need_docker; dc exec api node apps/api/dist/demo/seed-cli.js --api http://127.0.0.1:4000/api/v1 "$@" ;;
    *) die "không có lệnh $cmd (xem: maris.sh help)" ;;
  esac
}

main "$@"
