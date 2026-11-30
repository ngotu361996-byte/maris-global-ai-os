# Hướng dẫn lập trình MARIS

Dành cho lập trình viên (người hoặc AI) sửa và mở rộng MARIS. Đọc trước [ARCHITECTURE.md](ARCHITECTURE.md),
[PROJECT_STATUS.md](../PROJECT_STATUS.md) và quy tắc trong [CLAUDE.md](../CLAUDE.md).

## Cấu trúc kho

```
apps/api            NestJS, /api/v1. Mỗi trung tâm là một module trong src/<tên> (controller, service, rules)
apps/api/test       Test e2e (Postgres, Redis thật), route sweep, hợp đồng API, tài liệu sinh tự động
apps/web            Next.js (App Router). app/<đường dẫn>/page.tsx, components/, lib/navigation.ts
apps/worker         Worker CLI (Node): ghép nối, nhận việc, FFmpeg, Ollama, Docker sandbox, Build DEMO
apps/desktop        MARIS Desktop Pro (Tauri 2, Rust + ui/)
packages/contracts  Schema Zod, kiểu, hằng số dùng chung (API, web, worker): nguồn chuẩn của hợp đồng
packages/db         Migration SQL (nguồn chuẩn DDL + RLS), schema Drizzle, migrate, UUIDv7
packages/sdk        Extension SDK (`pnpm ext`): tạo, kiểm, đóng gói Plugin
packages/loadtest   Kiểm thử tải (`pnpm loadtest`)
deploy/             Dockerfile, compose của máy chủ, maris.sh, test-recovery.sh
installers/windows  Bộ cài NSIS của Worker, GPU Worker, Code Runner
infra/              Khởi tạo Postgres cho máy phát triển (role maris_app)
```

## Chạy trên máy

```bash
docker compose up -d postgres redis        # hoặc Postgres 16 + Redis cài sẵn
psql "$DATABASE_ADMIN_URL" -f infra/postgres-init.sql   # một lần: role maris_app
pnpm install
pnpm build
pnpm db:migrate
pnpm dev                                    # API :4000, web :3000
```

Windows: xem [README](../README.md#chạy-trên-windows-development). Bản DEMO có dữ liệu mẫu: `pnpm demo:seed`.

## Quy tắc bắt buộc

1. **Chỉ làm trong phạm vi giai đoạn đang làm** của đặc tả MARIS Enterprise 10.0.
2. **DDL và RLS chỉ đổi bằng file migration mới** trong `packages/db/migrations` (số kế tiếp, không sửa file đã chạy). Cập nhật
   `packages/db/src/schema.ts` cho khớp. Bảng nghiệp vụ có `tenant_id`, `ENABLE` và `FORCE ROW LEVEL SECURITY`, chính sách theo
   `maris_ctx.tenant_id()`, `GRANT` cho `maris_app`. Thêm bảng mới vào danh sách `TRUNCATE` trong `apps/api/test/helpers.ts`.
3. **Truy vấn dữ liệu tenant đi qua `DbService.withContext`** với tenant đã được `TenantGuard` xác minh.
4. **Thay đổi nghiệp vụ ghi `AuditService.append` trong cùng transaction.**
5. **Endpoint mới**: schema Zod ở `packages/contracts`, `@UseGuards(AuthGuard, TenantGuard)`, `@RequirePermission('<quyền>')`,
   body qua `ZodPipe`. Quyền mới: thêm vào `PERMISSIONS` (`contracts/src/permissions.ts`) và một migration `INSERT` vào
   `identity.permissions` cùng `role_permissions` cho vai trò có sẵn. Tiền tố quyền phải là mô-đun bản quyền hoặc nằm trong
   `LICENSE_CORE_PREFIXES`.
6. **Không commit secret, không tắt test, không hạ mức kiểm tra để CI xanh.**
7. Giao diện không điền số giả; chưa có dữ liệu thì ghi "Chưa kết nối". Chữ trên giao diện bằng tiếng Việt.
8. Gọi ra ngoài: kiểm URL bằng `url-guard` (chống SSRF), khóa lấy từ Secret Vault theo tên, ghi nhật ký gọi không chứa token.

## Thêm một chức năng: các bước

1. Contracts: schema Zod, kiểu response, hằng số. `pnpm --filter @maris/contracts build`.
2. Migration (nếu cần bảng) và `schema.ts`.
3. API: service (withContext, audit), controller (guard, quyền, ZodPipe), đăng ký module trong `app.module.ts`.
4. Web: trang trong `apps/web/app`, mục trên thanh bên trong `lib/navigation.ts`.
5. Test e2e `apps/api/test/sprintNN.e2e-spec.ts`: quyền (403 cho vai trò thiếu quyền), cách ly tenant, audit, đầu vào sai (400).
6. Cập nhật hợp đồng API và tài liệu sinh tự động:
   ```bash
   cd apps/api
   UPDATE_API_CONTRACT=1 npx jest test/sprint47.e2e-spec.ts   # api-contract.json: route và quyền
   UPDATE_DOCS=1 npx jest test/sprint50.e2e-spec.ts           # docs/API.md, DATABASE.md, TEMPLATES.md
   ```
   Route của thiết bị (`agent/...`) phải thêm vào bảng route công khai trong `sprint44.e2e-spec.ts`.
7. `PROJECT_STATUS.md` (mục sprint), `docs/ARCHITECTURE.md` khi đổi kiến trúc.

## Kiểm thử

```bash
pnpm build && pnpm typecheck && pnpm test    # bắt buộc trước khi mở PR
cd apps/api && npx jest --runInBand test/sprint49.e2e-spec.ts   # một tệp
```

- Test API cần Postgres và Redis đang chạy (mặc định `localhost`), tự migrate và xóa dữ liệu trước mỗi tệp.
- Test Worker có phần chạy Docker thật (sandbox, Build DEMO); cần Docker và ảnh `node:22-alpine`,
  `mcr.microsoft.com/playwright:v1.49.1-noble`.
- Bộ quét bảo mật (`sprint44`) đi qua mọi route và mọi bảng; bảng 32 tình huống Phần 40 ở `test/part40.ts` (`sprint47`).
- CI (`.github/workflows/ci.yml`): `build-test` (build, typecheck, migrate, test, `pnpm audit`, gitleaks), `server-package`
  (dựng gói, `deploy/test-recovery.sh`), `windows-installers` và `windows-installers-test`, `load-test`, `desktop-windows`.

## Tài liệu liên quan

- API: [API.md](API.md) (sinh tự động), cách gọi chung và dạng lỗi ở đầu tệp.
- Database: [DATABASE.md](DATABASE.md) (sinh tự động).
- Plugin: [EXTENSION_SDK.md](EXTENSION_SDK.md). Worker: [WORKER.md](WORKER.md). Desktop: [DESKTOP.md](DESKTOP.md).
- Bảo mật: [SECURITY.md](SECURITY.md). Kiểm thử tải: [LOAD_TEST.md](LOAD_TEST.md). Sao lưu: [RECOVERY.md](RECOVERY.md).
