# Hướng dẫn quản trị MARIS

Dành cho người cài đặt và vận hành MARIS: máy chủ, người dùng, bản quyền, cập nhật, sao lưu, máy Worker. Người dùng nghiệp vụ xem
[Hướng dẫn sử dụng](USER_GUIDE.md).

## 1. Chọn cách cài

| Cách | Khi nào | Tài liệu |
| --- | --- | --- |
| Máy chủ Docker (`maris.sh`) | Chạy thật cho doanh nghiệp | [deploy/README.md](../deploy/README.md) |
| Máy Windows từ mã nguồn | Phát triển, thử | [README](../README.md#chạy-trên-windows-development) |
| Bản DEMO | Nghiệm thu, đào tạo | [DEMO.md](DEMO.md) |

Máy chủ cần Linux 64-bit, 4 GB RAM trở lên, Docker Engine và Docker Compose v2. Có tên miền thì mở cổng 80, 443; Caddy tự lấy chứng chỉ HTTPS.

## 2. Biến môi trường (`.env`)

`maris.sh install` tự tạo `.env` (quyền 600) với mật khẩu và khóa ngẫu nhiên. Khi chạy từ mã nguồn, chép `.env.example`.

| Biến | Ý nghĩa |
| --- | --- |
| `DATABASE_URL` | Kết nối của API, bằng role `maris_app` (không vượt RLS) |
| `DATABASE_ADMIN_URL` | Kết nối chủ sở hữu, chỉ dùng cho migration |
| `MFA_ENCRYPTION_KEY`, `VAULT_MASTER_KEY` | Khóa 32 byte (base64) mã hóa MFA và Secret Vault. **Mất khóa là mất mọi secret**: sao lưu `.env` |
| `REDIS_URL` | Hàng đợi, giới hạn tốc độ |
| `API_PORT`, `WEB_ORIGIN`, `NEXT_PUBLIC_API_URL` | Cổng API, địa chỉ web (CORS), địa chỉ API mà web gọi |
| `FILE_STORAGE_DIR`, `FILE_MAX_MB` | Thư mục lưu tệp tải lên (đường dẫn tuyệt đối), giới hạn mỗi tệp |
| `DEV_WORKSPACE_DIR` | Kho mã của AI Development Studio |
| `MARIS_LICENSE_PUBLIC_KEYS` | Khóa công khai của bên cấp bản quyền. Bỏ trống là bản cài của chủ hệ thống (không giới hạn, được cấp bản quyền cho bản khác) |
| `AI_ALLOW_PRIVATE_URLS`, `CONNECTOR_ALLOW_PRIVATE_URLS` | Cho AI Provider, Connector gọi địa chỉ nội bộ (mặc định chặn, chống SSRF) |
| `TRUST_PROXY` | Đặt khi đứng sau proxy để đọc IP thật (gói máy chủ tự đặt) |

Sửa `.env` xong phải khởi động lại API (`maris.sh stop` rồi `start`).

## 3. Người dùng và quyền

- Owner đầu tiên tạo ở màn hình **Khởi tạo chủ hệ thống** (chỉ một lần mỗi bản cài).
- **Thành viên**: mời bằng đường dẫn (một lần, 7 ngày), chọn vai trò.
- Vai trò có sẵn:

  | Vai trò | Quyền |
  | --- | --- |
  | Owner | Mọi quyền, gồm cấp bản quyền và phát hành cập nhật cho bản cài khác |
  | Quản trị | Mọi quyền trừ cấp bản quyền, phát hành cập nhật |
  | Quản lý | Nội dung, kênh, hộp thư, CRM, quảng cáo, xem tài chính |
  | Thành viên | Chat AI, xem nội dung, hộp thư, CRM |

- Vai trò riêng: sửa danh sách quyền ở API `PUT /roles/:id/permissions` ([API.md](API.md#roles--vai-trò)); không ai cấp được quyền mình không có.
- Bắt buộc MFA cho Owner, Quản trị. Tài khoản bị khóa tạm sau nhiều lần sai mật khẩu.
- Một người tạo được tối đa 20 doanh nghiệp (ô chọn doanh nghiệp, "+ Tạo doanh nghiệp mới"). Dữ liệu mỗi doanh nghiệp tách hẳn bằng RLS.

## 4. Secret Vault

- Mọi API key, token nhập ở **Secret Vault** theo **tên** (ví dụ `openai.api_key`). Mã hóa AES-256-GCM bằng `VAULT_MASTER_KEY`.
- Không màn hình, API hay nhật ký nào trả lại giá trị. Đổi key: lưu lại cùng tên.
- Key lộ: thu hồi ở nhà cung cấp trước, rồi lưu key mới.

## 5. Bản quyền

- Bản cài khách hàng: cài với `--license-key` (khóa công khai của bên cấp), rồi trang **Bản quyền** dán mã kích hoạt.
- Bản quyền quyết định mô-đun nào mở (AI, Hạ tầng, Nội dung, Meta, Hộp thư, CRM, Quảng cáo, Google, TikTok, Thương mại, Website, Tài chính,
  Dev Studio) và giới hạn người dùng, thiết bị, chi phí AI. Phần lõi (doanh nghiệp, thành viên, vai trò, nhật ký, Secret Vault, bản quyền,
  cập nhật, nghiệm thu DEMO) luôn mở.
- Bản cài của chủ hệ thống cấp bản quyền ở **Cấp bản quyền** (`/license/issue`): chọn mô-đun, giới hạn, hạn dùng; thu hồi khi cần.

## 6. Cập nhật

1. **Cập nhật phần mềm**: Kiểm tra, **Tải và xác minh** (chữ ký Ed25519, SHA-256), **Chuẩn bị cài**.
2. Máy chủ: `/opt/maris/maris.sh update`. Tự sao lưu trước, chạy migration, lỗi thì tự quay về.
3. Quay về bản trước: `maris.sh rollback`. Cập nhật bị ngắt: `maris.sh recover`.

Bản cài của chủ hệ thống phát hành gói ở **Release Server** (`/updates/publish`), chọn kênh stable, beta hoặc demo.
Máy chạy từ mã nguồn: `git pull`, `pnpm install`, `pnpm build`, `pnpm db:migrate`, rồi khởi động lại API và web.

## 7. Sao lưu và khôi phục

- `maris.sh backup` (mỗi lần khôi phục thử để chắc dùng được), `maris.sh backup-schedule 02:30 --keep 14` (hằng ngày).
- **Chép bản sao lưu ra máy khác**. Bản sao lưu có `.env` (khóa Secret Vault): giữ như mật khẩu.
- Khôi phục, dựng lại máy mới, RPO, RTO: [RECOVERY.md](RECOVERY.md).

## 8. Máy Worker, GPU, Code Runner

- Cài trên Windows bằng bộ cài, hoặc chạy từ mã nguồn: [WORKER.md](WORKER.md).
- Ghép nối: **Hạ tầng → Thêm thiết bị**, chọn đúng loại máy, lấy chuỗi ghép nối (dùng một lần), dán vào máy Worker. Mỗi máy có khóa riêng; thu hồi ở cùng trang.
- Code Runner cần Docker; kiểm thử chạy trong container không đặc quyền, không mạng (trừ bước cài đặt).
- Máy mất tín hiệu thì việc của nó quay lại hàng đợi cho máy khác.

## 9. MARIS Desktop Pro

Ứng dụng Windows cho nhân viên: [DESKTOP.md](DESKTOP.md). Khóa của máy cất trong Windows Credential Manager; tự cập nhật có kiểm chữ ký.

## 10. Giám sát và xử lý sự cố

| Dấu hiệu | Xem ở đâu, làm gì |
| --- | --- |
| Dịch vụ dừng | `maris.sh status`, `maris.sh logs api`; trang **Giám sát hệ thống** |
| Lỗi trong ứng dụng | **Error Center** (AI Development Studio) |
| Nghi dữ liệu bị sửa | **Nhật ký kiểm toán**, nút Kiểm tra chuỗi |
| AI tốn tiền bất thường | Ngân sách ở AI Provider, **Dừng khẩn cấp** |
| Cổng 3000 hoặc 4000 đang bận (máy Windows) | Dừng tiến trình cũ (Ctrl+C ở tab cũ) trước khi chạy lại |
| Tệp tải lên báo không tìm thấy | `FILE_STORAGE_DIR` phải là đường dẫn tuyệt đối |

Bảo mật và cách kiểm tra: [SECURITY.md](SECURITY.md).
