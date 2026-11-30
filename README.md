# MARIS Global AI Business OS TNH

Nền tảng điều hành doanh nghiệp bằng AI, xây theo đặc tả **MARIS Enterprise 10.0**.
Kiến trúc: Modular Monolith (NestJS + Next.js + PostgreSQL + Redis/BullMQ + MinIO), monorepo pnpm + Turborepo.

Trạng thái hiện tại: xem [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Cấu trúc

```
apps/api          NestJS API (/api/v1): auth, MFA, tenant, RBAC, thành viên, Secret Vault, audit, outbox, AI Gateway, AI Chat
apps/web          Next.js: giao diện Command Center 5 vùng
apps/desktop      MARIS Desktop Pro (Tauri, Windows): xem docs/DESKTOP.md
packages/contracts  Schema Zod + kiểu dữ liệu dùng chung cho API và web
packages/db       Migration SQL (nguồn chuẩn cho DDL + RLS), schema Drizzle, UUIDv7
infra/            Script khởi tạo Postgres cho Development
deploy/           Docker image, gói cài và cập nhật máy chủ (maris.sh)
installers/       Bộ cài Windows của Worker, GPU Worker, Code Runner (NSIS)
docs/             Kiến trúc, ADR, hướng dẫn, tài liệu bàn giao
```

## Tài liệu

- [Danh mục bàn giao](docs/HANDOVER.md) (26 sản phẩm của Phần 42)
- [Hướng dẫn sử dụng](docs/USER_GUIDE.md), [Hướng dẫn quản trị](docs/ADMIN_GUIDE.md), [Hướng dẫn lập trình](docs/DEVELOPER_GUIDE.md)
- [Bản DEMO để nghiệm thu](docs/DEMO.md)
- [Kiến trúc](docs/ARCHITECTURE.md), [Sơ đồ hệ thống](docs/SYSTEM_DIAGRAM.md), [API](docs/API.md), [Database Schema](docs/DATABASE.md)
- [Release Notes](docs/RELEASE_NOTES.md), [Phát hành](docs/RELEASE_CHECKLIST.md), [Lộ trình](docs/ROADMAP.md)

## Chạy trên Windows (Development)

Cần: Git, Node 22 trở lên, Docker Desktop (đang chạy). Cài nhanh bằng PowerShell quyền admin:
`winget install -e --id Git.Git; winget install -e --id OpenJS.NodeJS.LTS; winget install -e --id Docker.DockerDesktop`, rồi khởi động lại máy.

> Dùng **Windows PowerShell**, không dùng Command Prompt. Đặt repo **ngoài OneDrive**, ví dụ `C:\dev\maris-global-ai-os`. OneDrive đồng bộ làm hỏng `.git` và `node_modules`.

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force
npm install -g pnpm@10.28.0          # Node 25+ không còn kèm corepack
git clone https://github.com/ngotu361996-byte/maris-global-ai-os C:\dev\maris-global-ai-os
cd C:\dev\maris-global-ai-os

# Tạo .env với 2 khóa ngẫu nhiên. Sao lưu file .env: mất VAULT_MASTER_KEY là mất mọi secret.
$k1 = node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
$k2 = node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
(Get-Content .env.example) -replace '^MFA_ENCRYPTION_KEY=$', "MFA_ENCRYPTION_KEY=$k1" -replace '^VAULT_MASTER_KEY=$', "VAULT_MASTER_KEY=$k2" | Set-Content .env

docker compose up -d
pnpm install
pnpm build
pnpm db:migrate
pnpm dev
```

Mở http://localhost:3000, chọn **Khởi tạo chủ hệ thống** để tạo tài khoản Owner và Tenant đầu tiên (chỉ làm được một lần).

### Bật AI Chat

1. **Secret Vault**: lưu key, ví dụ `openai.api_key`.
2. **AI Provider**: Thêm AI, chọn loại (OpenAI, Claude, Gemini, Ollama hoặc tương thích OpenAI), chọn key, nhập tạm một model,
   bấm **Thêm AI**, rồi **Chọn model** để lấy danh sách model thật và **Thử** để kiểm tra kết nối.
3. Sắp thứ tự bằng ▲▼: AI trên cùng là AI chính, các AI sau là dự phòng.
4. Vào **Chat AI** hoặc khung AI Chat bên phải.

Base URL của AI Provider phải là https tới địa chỉ công khai (chống SSRF). Ngoại lệ: Ollama trên chính máy này (`http://localhost:11434/v1`).
Gateway tự host trong mạng nội bộ cần `AI_ALLOW_PRIVATE_URLS=true` trong `.env`.

## Cài máy chủ thật (Docker)

Xem [deploy/README.md](deploy/README.md): `./deploy/maris.sh install`, cập nhật bằng `maris.sh update`, sao lưu bằng `maris.sh backup`.

## Kiểm thử

```bash
pnpm test       # unit + e2e (cần Postgres + Redis đang chạy và đã tạo role maris_app)
pnpm typecheck
```

## Nguyên tắc bắt buộc

- Không bao giờ commit secret. API key chỉ vào Secret Vault, không dán vào chat hay code.
- Mọi bảng nghiệp vụ có `tenant_id` và Row-Level Security; API chạy bằng role `maris_app` không có quyền vượt RLS.
- `security.audit_logs` chỉ được INSERT, có chuỗi hash; `GET /api/v1/audit-logs/verify` kiểm tra toàn vẹn.
- Secret (API key…) chỉ nhập qua `POST /api/v1/secrets`; không API nào trả lại giá trị. Module khác dùng `secret://<id>`.
- Giao diện không điền số mẫu: chưa có dữ liệu thì hiển thị “Chưa kết nối”.
