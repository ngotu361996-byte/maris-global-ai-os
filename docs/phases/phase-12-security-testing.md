# Báo cáo nghiệm thu Giai đoạn 12 – Bảo mật và Kiểm thử

Ngày: 2026-11-30 · Sprint 44–47 · PR #56, #57, #58 (đã merge) và PR của Sprint 47

Mẫu theo đặc tả Phần 41: Mục tiêu, Phạm vi, Danh sách nhiệm vụ, Mã nguồn, Kiểm thử, Tiêu chí nghiệm thu, Báo cáo, Rủi ro, Điều kiện còn thiếu, Phương án rollback.

## 1. Mục tiêu

Theo đặc tả (Phần 38–40), Giai đoạn 12 chứng minh MARIS an toàn và chạy đúng trước khi phát hành:

- Kiểm tra bảo mật toàn hệ thống (Phần 38).
- Kiểm thử tải với 10, 100, 1.000 tenant.
- Sao lưu, khôi phục, Disaster Recovery, RPO và RTO (Phần 39).
- Kiểm thử hồi quy 32 tình huống bắt buộc, kiểm thử hợp đồng API (Phần 40).

## 2. Phạm vi

Có trong giai đoạn này:

- **Quét bảo mật** (Sprint 44):
  - Test đi qua mọi route (hơn 400) và mọi bảng (108), không lấy mẫu: guard, quyền, tenant khác, thiếu quyền, CSRF, RLS, secret không lộ.
  - Sửa lỗ hổng SSRF qua địa chỉ IPv4 viết trong IPv6; header bảo mật cho web; `cargo audit` cho Desktop.
- **Kiểm thử tải** (Sprint 45):
  - `packages/loadtest`: tenant mô phỏng, người dùng thao tác như thật, đo thao tác/giây và p50, p95, p99, kiểm rò rỉ dữ liệu sau mỗi lần chạy.
  - Sửa `TRUST_PROXY` của gói cài máy chủ.
- **Khôi phục sau sự cố** (Sprint 46):
  - Bản sao lưu có checksum và được khôi phục thử ngay; lịch sao lưu; `recover` sau cập nhật bị ngắt; dựng lại máy mới bằng `install --from-backup`.
  - `deploy/test-recovery.sh` chạy 7 tình huống trong CI.
- **Hồi quy và hợp đồng API** (Sprint 47):
  - Bảng 32 tình huống (`apps/api/test/part40.ts`), mỗi tình huống trỏ tới test hoặc bước CI chứng minh nó. Test đỏ khi một test được nhắc tới bị đổi tên hay xóa.
  - Test mới cho các tình huống còn thiếu: đăng ký tenant mới (1), giao việc bằng chat (6), tạm dừng và khôi phục API (15, 16).
  - Hợp đồng API: danh sách route và quyền được ghim trong `api-contract.json`; mọi route nhận body đều kiểm bằng schema Zod, và body sai nhận 400 với cùng một dạng lỗi.
  - Tính năng: người đã đăng nhập tạo được doanh nghiệp (tenant) mới và trở thành Owner; ô chọn doanh nghiệp trên giao diện.

Không có trong giai đoạn này:

- Kiểm thử xâm nhập do bên thứ ba thực hiện.
- Chạy nhiều tiến trình API, sao lưu liên tục (WAL, point-in-time).
- Đo tải trên máy chủ thật của khách hàng.

## 3. Danh sách nhiệm vụ

| Sprint | Nội dung | PR |
| --- | --- | --- |
| 44 | Quét bảo mật toàn hệ thống, sửa SSRF, header bảo mật | #56 |
| 45 | Kiểm thử tải 10, 100, 1.000 tenant | #57 |
| 46 | Sao lưu, khôi phục, Disaster Recovery | #58 |
| 47 | Hồi quy 32 tình huống, hợp đồng API, tạo tenant mới, nghiệm thu giai đoạn | PR của Sprint 47 |

## 4. Mã nguồn

- **Test:**
  - `apps/api/test/sprint44.e2e-spec.ts` (quét bảo mật), `sprint47.e2e-spec.ts` (hồi quy, hợp đồng API)
  - `apps/api/test/routes.ts` (bảng route đọc từ metadata của Nest), `part40.ts` (32 tình huống), `api-contract.json` (hợp đồng API)
  - `packages/loadtest/` (kiểm thử tải), `deploy/test-recovery.sh` (kiểm thử phục hồi)
- **API:**
  - `apps/api/src/ai/url-guard.ts` (SSRF)
  - `POST /auth/tenants` (`auth.controller.ts`, `auth.service.ts`): tạo tenant, tối đa 20 mỗi người
  - `tasks.service.ts`: công việc chỉ gắn được với cuộc trò chuyện của chính người tạo trong tenant hiện tại
- **Hợp đồng dữ liệu (Zod):** `packages/contracts/src/auth.ts` (`createTenantRequestSchema`)
- **Gói cài:** `deploy/maris.sh` (backup, verify, backup-schedule, recover, install --from-backup)
- **Web:** `components/Shell.tsx` (chọn và tạo doanh nghiệp), `next.config.ts` (header bảo mật)
- **CI:** `.github/workflows/ci.yml` (job `load-test`, bước Recovery test, `cargo audit`)
- **Tài liệu:** `docs/SECURITY.md`, `docs/LOAD_TEST.md`, `docs/RECOVERY.md`
- **Migration:** không có migration mới trong giai đoạn này.

## 5. Kiểm thử

Lệnh `pnpm build && pnpm typecheck && pnpm lint && pnpm test` qua: 507 test của API (70 bộ, gồm 12 test mới của Sprint 47), 7 test lõi Desktop, cùng test của Worker, SDK, DB, loadtest.

CI (mỗi PR):

- `build-test`: gitleaks, build, typecheck, migrate, toàn bộ test (gồm quét bảo mật, hồi quy, hợp đồng API), `pnpm audit`.
- `load-test`: 100 tenant trong 60 giây, p95 dưới 1.000 ms, 0 lỗi máy chủ, 0 rò rỉ.
- `server-package`: cài bằng `maris.sh install`, rồi 7 tình huống của bài kiểm thử phục hồi.
- `windows-installers`, `windows-installers-test`, `desktop-windows`: dựng và cài thật bộ cài Windows; `cargo audit`.

Kết quả đo:

| Phép đo | Kết quả |
| --- | --- |
| Tải: 100 tenant | p95 30 ms, 0 lỗi, 0 rò rỉ |
| Tải: 1.000 tenant, mỗi người bấm 5 giây một lần | p95 67 ms, 0 lỗi, 0 rò rỉ |
| Sức chứa một tiến trình API (4 CPU) | khoảng 300 thao tác/giây; quá mức thì chậm, không lỗi |
| Khôi phục bản sao lưu | 8 giây |
| Quay về bản trước | 15 giây |
| Dựng lại máy mới từ bản sao lưu | 16 giây, chưa tính dựng image |
| RPO | khoảng giữa hai lần sao lưu (đề xuất 24 giờ) |

Chi tiết: `docs/LOAD_TEST.md`, `docs/RECOVERY.md`.

## 6. Tiêu chí nghiệm thu

32 tình huống bắt buộc của Phần 40. Cột "Chứng minh" là test (tệp trong `apps/api/test`) hoặc job CI; danh sách đầy đủ, đúng tên từng test, nằm trong `part40.ts` và được test Sprint 47 kiểm.

| # | Tình huống | Chứng minh | Kết quả |
| ---: | --- | --- | --- |
| 1 | Đăng ký Tenant mới | core, sprint47 | Đạt |
| 2 | Cách ly dữ liệu giữa Tenant | core, sprint44, sprint47, CI `load-test` | Đạt |
| 3 | Kết nối AI | ai | Đạt |
| 4 | AI chính gặp lỗi | ai (retry, timeout, chuyển AI) | Đạt |
| 5 | AI dự phòng tiếp quản | ai, sprint5, sprint36 | Đạt |
| 6 | Giao việc bằng Chat | sprint47 | Đạt |
| 7 | Tạo Workflow | sprint10 | Đạt |
| 8 | Tạo Skill | sprint9 | Đạt |
| 9 | Cài Plugin | sprint12 | Đạt |
| 10 | Sản xuất video | sprint19 | Đạt |
| 11 | Xử lý hình ảnh | sprint18 | Đạt |
| 12 | Tạo nội dung | sprint17 | Đạt |
| 13 | Kết nối nền tảng hợp lệ | sprint21, 26, 27, 28 (Meta, Google, TikTok, Shopify) | Đạt |
| 14 | API đạt ngưỡng hạn mức | sprint21, 26, 27, sprint2 | Đạt |
| 15 | Tạm dừng API | sprint47, sprint11, sprint5 | Đạt |
| 16 | Khôi phục API | sprint47, sprint5 | Đạt |
| 17 | Không gửi trùng tin nhắn | sprint23, sprint2 | Đạt |
| 18 | Không đăng trùng nội dung | sprint22, sprint27 | Đạt |
| 19 | Worker mất kết nối | sprint13 | Đạt |
| 20 | Chuyển công việc sang Worker khác | sprint14 | Đạt |
| 21 | AI lập trình trên Branch riêng | sprint35, sprint36 | Đạt |
| 22 | Tạo bản DEMO | sprint40 (kênh DEMO) | Đạt |
| 23 | Kiểm tra chéo mã nguồn | sprint36 | Đạt |
| 24 | Phê duyệt Release | sprint38, sprint40 | Đạt |
| 25 | Build bộ cài Windows | CI `windows-installers`, `desktop-windows` | Đạt. Chưa ký số |
| 26 | Cài đặt trên máy khác | CI `windows-installers-test`, `server-package` | Đạt |
| 27 | Cập nhật phần mềm | sprint40, sprint43, CI `server-package` | Đạt |
| 28 | Mất kết nối khi cập nhật | sprint40, CI `server-package` (cập nhật bị ngắt) | Đạt |
| 29 | Rollback | sprint40, sprint12, CI `server-package` | Đạt |
| 30 | Khôi phục Backup | CI `server-package` | Đạt |
| 31 | Không rò rỉ Secret | sprint44, sprint38, CI gitleaks | Đạt |
| 32 | Không tự ý Deploy Production | sprint38, sprint40, loadtest | Đạt |

Tiêu chí khác của giai đoạn:

| Tiêu chí | Kết quả |
| --- | --- |
| Kiểm tra bảo mật Phần 38 | Đạt. Đối chiếu từng mục trong `docs/SECURITY.md` |
| Kiểm thử tải 10, 100, 1.000 tenant | Đạt trên một máy 4 CPU |
| Sao lưu, khôi phục, RPO, RTO (Phần 39) | Đạt. Đo trong CI |
| Kiểm thử hợp đồng API | Đạt. Route, quyền ghim trong `api-contract.json`; mọi body kiểm bằng schema |
| Dữ liệu tenant tách biệt, mọi thay đổi ghi audit | Đạt |

## 7. Báo cáo

Giai đoạn 12 kiểm MARIS ở cả bốn mặt mà đặc tả yêu cầu trước khi phát hành. Bộ quét bảo mật đi qua mọi route và mọi bảng, nên một endpoint hay bảng mới thiếu lớp bảo vệ sẽ làm test đỏ; lần quét đầu tìm ra và sửa một lỗ hổng SSRF. Kiểm thử tải cho thấy một máy chủ 4 CPU phục vụ 1.000 tenant không lỗi và không rò rỉ dữ liệu. Sao lưu nay có checksum, được khôi phục thử ngay sau khi tạo, và dựng lại được trên máy mới trong khoảng 16 giây. Cả 32 tình huống bắt buộc đều có test hoặc bước CI chứng minh, và bảng đối chiếu tự kiểm để không tình huống nào mất test mà không ai biết. Khi viết test cho tình huống 6, nhóm tìm ra và sửa một lỗi: công việc gắn được với cuộc trò chuyện của tenant khác.

## 8. Rủi ro

- **Chưa có kiểm thử xâm nhập độc lập:** test chỉ tìm được lỗi mà người viết nghĩ tới.
- **DNS rebinding ở AI Provider:** tên miền đổi địa chỉ giữa lúc kiểm và lúc gọi chưa bị chặn.
- **Một tiến trình API:** khoảng 300 thao tác/giây; nhiều hơn cần tách các vòng nền ra vai trò riêng trước khi chạy nhiều tiến trình.
- **Bản sao lưu trên cùng máy chủ:** mất máy chủ và thư mục `backups/` thì chỉ còn bản đã chép ra ngoài.
- **Tạo tenant tự phục vụ:** mỗi người tối đa 20 tenant, 10 lần mỗi giờ mỗi địa chỉ. Trên bản cài của khách hàng, mỗi tenant mới vẫn cần bản quyền riêng.

## 9. Điều kiện còn thiếu

- Kiểm thử xâm nhập của bên thứ ba; chặn DNS rebinding ở AI Provider; CSP giới hạn script.
- Sao lưu liên tục (WAL) và tự gửi bản sao lưu ra kho ngoài; lịch sao lưu trên Windows.
- Chạy nhiều tiến trình API.
- Ký số Authenticode cho bộ cài (từ Giai đoạn 11).
- Mục nhỏ còn lại của Giai đoạn 2: gửi email lời mời, song ngữ vi/en, xoay vòng khóa `VAULT_MASTER_KEY`.

## 10. Phương án rollback

- **Mã nguồn MARIS:** quay về commit trước của `main`, `pnpm install`, `pnpm build`, chạy lại API và web. Giai đoạn này không có migration mới, nên database không cần làm gì.
- **Máy chủ đã cài:** `maris.sh rollback`, hoặc `maris.sh recover` khi cập nhật bị ngắt.
- **Tạo tenant mới:** tenant đã tạo vẫn còn sau khi quay về mã cũ; mã cũ chỉ không còn nút tạo.
- **Hợp đồng API:** đổi route có chủ ý thì chạy test với `UPDATE_API_CONTRACT=1` và đưa thay đổi của `api-contract.json` vào PR để người duyệt xem.
