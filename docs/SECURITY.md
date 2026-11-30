# Bảo mật MARIS và cách kiểm tra

Đối chiếu đặc tả Phần 38 với nơi làm trong mã và test giữ nó đúng. Bộ quét Sprint 44 (`apps/api/test/sprint44.e2e-spec.ts`) đi qua **mọi** route và **mọi** bảng, không lấy mẫu: thêm endpoint hay bảng mới mà thiếu lớp bảo vệ thì test đỏ cho tới khi có người xem xét.

## Lớp bảo vệ

| Phần 38 | Làm ở đâu | Test |
| --- | --- | --- |
| Xác thực, phiên an toàn | `AuthGuard`: Bearer hoặc cookie httpOnly `SameSite=Lax`, `Secure` khi chạy https; phiên lưu băm | Sprint 44: mọi route của tenant và người dùng trả 401 khi không có phiên |
| MFA | TOTP cho tài khoản (`auth/mfa/*`) | Sprint 2 |
| RBAC | `@RequirePermission` trên mọi route của tenant; quyền theo vai trò | Sprint 44: thành viên bị 403 ở mọi route cần quyền mà vai trò không có |
| Cách ly tenant | `TenantGuard` chỉ nhận tenant người dùng là thành viên; RLS bật và ép (`FORCE`) trên mọi bảng; API chạy bằng `maris_app` không `BYPASSRLS`, không sở hữu bảng | Sprint 44: sai tenant bị 403 ở mọi route; mọi chính sách RLS gắn với tenant trong ngữ cảnh; ghi chéo tenant bị từ chối và đọc chéo tenant không thấy dòng nào ở mọi bảng |
| CSRF | Ghi bằng cookie phải có header `X-MARIS-CSRF` (form của trang khác không đặt được) | Sprint 44: mọi route ghi |
| XSS | React escape mặc định; không dùng HTML thô; CSP và header bảo mật cho web và Desktop | Sprint 44: quét mã web và Desktop không có `dangerouslySetInnerHTML`, `innerHTML`, `eval` |
| SQL Injection | Mọi truy vấn qua Drizzle có tham số; không có SQL thô trong API | Sprint 44: quét mã; thử chuỗi tấn công vào đăng nhập |
| SSRF | `url-guard.ts`: chỉ https tới địa chỉ công khai; chặn mạng nội bộ, kể cả IPv4 nằm trong IPv6; Connector kiểm lại lúc kết nối | `ai.spec.ts` |
| Secret Vault | AES-256-GCM với `VAULT_MASTER_KEY`; không endpoint nào trả giá trị | Sprint 44: giá trị secret không có trong câu trả lời của mọi trang danh sách, nhật ký, sự kiện, database ở dạng rõ |
| Audit Log | Chuỗi băm, chỉ thêm (trigger chặn sửa, xóa) | Core |
| Webhook Signature | Meta ký HMAC trên nội dung gốc; Connector có secret riêng | Sprint 11, 23 |
| Rate Limiting | Redis, theo IP (và e-mail khi đăng nhập); mặc định 600 lần/phút; sau proxy đọc IP thật qua `TRUST_PROXY` | Sprint 2, 45 |
| Header HTTP | API: helmet (CSP, HSTS, nosniff, chống nhúng khung); Web: CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` | Sprint 44 |
| CORS | Chỉ địa chỉ web (`WEB_ORIGIN`), không wildcard | Sprint 44 |
| Quét thư viện | `pnpm audit --audit-level high`; `cargo audit` cho Desktop | CI |
| Quét secret | gitleaks trên mọi commit; Release Manager quét trước khi phát hành | CI, Sprint 38 |
| Sandbox, Command Permission, Resource Limit | Plugin trong sandbox; Code Runner chạy Docker không đặc quyền, không mạng ở bước kiểm thử; Worker chỉ nhận việc theo khả năng | Sprint 15, 37 |
| Approval Engine, Release Signing, Update Verification | Cấp 3 bắt buộc duyệt; ký Ed25519; máy chủ và Desktop kiểm chữ ký, SHA-256 | Sprint 38, 40, 43 |
| Emergency Stop | Dừng mọi AI của tenant | Sprint 5 |
| Kiểm tra đầu vào | Mọi body qua schema Zod (`ZodPipe`), trừ 2 webhook kiểm chữ ký trên nội dung gốc | Sprint 47: mọi route nhận body trả 400 `VALIDATION_FAILED` với body sai; danh sách route và quyền ghim trong `api-contract.json` |

## Route không cần phiên đăng nhập

Danh sách đầy đủ, kèm thứ bảo vệ thay thế, nằm trong `PUBLIC` của test Sprint 44: health, about, bootstrap (chỉ lần đầu), đăng nhập, nhận lời mời, kiểm tra bản quyền, danh sách và tải cập nhật (bản quyền hợp lệ), webhook (chữ ký hoặc secret), các route của thiết bị (khóa thiết bị). Thêm route công khai phải thêm vào danh sách này.

## Ngữ cảnh hệ thống của RLS

Các việc nền chạy không theo người dùng (`DbService.withSystem`) đặt `app.system` để đọc dữ liệu của mọi tenant mà việc đó phục vụ: gửi sự kiện, đăng bài Meta, YouTube, TikTok, đọc tin nhắn, lead, quảng cáo, đồng bộ cửa hàng và website. Test liệt kê đúng các việc này; chính sách mới dùng việc khác sẽ bị báo.

## Giới hạn đã biết

- Kiểm tra SSRF phân giải tên miền trước khi gọi AI Provider; một tên miền đổi địa chỉ giữa lúc kiểm và lúc gọi (DNS rebinding) chưa bị chặn ở AI Provider (Connector thì có).
- CSP của web chưa giới hạn script (Next.js cần script nội tuyến); chặn nhúng khung, plugin, đổi `base` và gửi form ra ngoài.
- Chưa có kiểm thử xâm nhập do bên thứ ba thực hiện.
