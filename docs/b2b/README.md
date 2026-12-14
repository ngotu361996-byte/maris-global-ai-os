# MARIS GLOBAL B2B ENGINE V1.0 (GĐ07.4.9) – Bộ hồ sơ trước triển khai

Ngày lập: 2026-12-13 · Trạng thái: PHASE 01–03 xong, **Sprint B1–B2 (PHASE 04–05, đầu PHASE 06) đã có mã**, chỉ chạy trên DEMO. Không có thay đổi Production nào.

Chuyên ngành: Saltwater Inshore Lure Fishing (thương hiệu MARIS LURE). Thị trường ưu tiên: Việt Nam, Hoa Kỳ.

| #   | Tài liệu                                           | Nội dung                                                                                |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | [01-audit.md](01-audit.md)                         | PHASE 01: kiểm toán chỉ đọc repository, database, Shopify, API, Multi-Tenant, RBAC      |
| 2   | [02-architecture.md](02-architecture.md)           | PHASE 02: khả năng Shopify B2B theo gói, so sánh Native và Hybrid, kiến trúc đề xuất    |
| 3   | [03-data-model.md](03-data-model.md)               | PHASE 03: ánh xạ dữ liệu, ERD, quy tắc tiền, tồn kho, snapshot                          |
| 4   | [04-api-spec.md](04-api-spec.md)                   | Đặc tả API (staff và cổng đối tác)                                                      |
| 5   | [05-test-plan.md](05-test-plan.md)                 | Kế hoạch kiểm thử theo 19 tiêu chí nghiệm thu                                           |
| 6   | [06-delivery-rollback.md](06-delivery-rollback.md) | Lộ trình 21 phase thành sprint, danh sách phụ thuộc, backup và rollback, giao diện DEMO |

## Các quyết định cần chủ hệ thống chọn trước PHASE 04

1. **Phương án nền tảng**: ✅ Đã chọn **MARIS B2B Hybrid** (chủ hệ thống, 2026-12-13). Xem 02-architecture.md §3.
2. **Gói Shopify hiện tại** của cửa hàng bán MARIS LURE (Basic / Grow / Advanced / Plus): ✅ **Basic** (chủ hệ thống, 2026-12-14). Basic chỉ có 3 catalog B2B, không có catalog riêng từng công ty, không đặt cọc. Vì vậy bảng giá theo cấp đại lý, giá sàn và MOQ do MARIS quản lý, và giá được ghi thẳng vào từng dòng Draft Order. Catalog Shopify không dùng cho phân cấp giá. ✅ Cửa hàng đó là **marislure.com** (chủ hệ thống, 2026-12-14).
3. **Nguồn tồn kho chuẩn**: ✅ Đã chọn **Shopify** (chủ hệ thống, 2026-12-14). B2B đọc tồn kho và giữ hàng qua Shopify; POSCake chỉ để tham khảo. Xem 01-audit.md §4.
4. **Tài liệu GĐ07.1–GĐ07.4.8**: không có trong repository hay thư mục dự án. Cần bản gửi kèm, hoặc xác nhận lấy hiện trạng repository làm chuẩn.
5. **Cổng đối tác**: đề xuất đặt trong cùng ứng dụng web MARIS dưới đường dẫn `/partner` (không tên miền phụ), đăng nhập riêng.

## Sprint B1 (PHASE 05, phần đầu): đăng ký, xác minh, duyệt đối tác

- Migration `0051_b2b_partners.sql`: schema `b2b` (`portal_settings`, `companies`, `company_locations`, `company_users`, `verifications` chỉ INSERT), schema `b2b_portal` (4 view), role PostgreSQL `maris_partner`, quyền `b2b.read`, `b2b.manage`, `b2b.approve` (tính vào module bản quyền `commerce`).
- Cổng đối tác chạy dưới role `maris_partner`: chỉ đọc được view của chính doanh nghiệp đang chọn; không có quyền trên bảng nào (đã kiểm thử với `finance.unit_costs`, `commerce.orders`, `crm.contacts`, `security.secrets`…).
- API nhân viên `/b2b/*` (đường dẫn đăng ký, danh sách, chi tiết, chi nhánh, xác minh, chuyển sang xác minh, duyệt/từ chối/tạm ngưng/mở lại). API đối tác: `POST /partner/register` (công khai, 5 lần/giờ mỗi IP), `GET /partner/memberships`, `GET /partner/company`.
- Duyệt chỉ được khi Giấy phép kinh doanh và Mã số thuế có lần xác minh mới nhất là đạt; mọi bước ghi audit; khóa lạc quan theo `version`.
- Web: `/b2b` (nhân viên), `/partner/register#<mã>` (đăng ký), `/partner` (cổng). Người đối tác đăng nhập ở `/login` và được chuyển thẳng tới `/partner`.
- Cờ `B2B_ENABLED=false` mặc định: mọi route B2B trả 404 `B2B_DISABLED`.
- Gỡ: `packages/db/rollback/0051_b2b_partners_down.sql` (chỉ chạy tay, sau khi sao lưu), đã thử gỡ rồi cài lại trên database DEMO.
- Ảnh chụp DEMO (desktop, mobile): thư mục dự án `b2b/demo-b1/`.

## Sprint B2 (hết PHASE 05, đầu PHASE 06): giấy tờ, lời mời, hạng đại lý

- Migration `0052_b2b_partner_self_service.sql`: `b2b.documents` (chỉ INSERT), `b2b.company_invites` (token chỉ lưu SHA-256), `b2b.tiers`, cột `companies.tier_id`, `verifications.document_id`; view cổng `documents`, `invites`, view `company` thêm `tier_name`. Không view nào lộ đường dẫn lưu tệp hay token.
- Đối tác (Chủ doanh nghiệp, Kế toán) tự gửi giấy tờ: PDF hoặc ảnh, tối đa 10 MB, loại tệp đọc từ nội dung; không xóa được, gửi bản mới nếu cần thay. Nhân viên tải về (luôn là tệp tải xuống, có ghi audit) và ghi kết quả xác minh gắn với tệp.
- Chủ doanh nghiệp đã được duyệt mời thêm người (Mua hàng, Kế toán, Marketing, Chỉ xem) bằng đường dẫn một lần `/partner/join#<mã>`, hạn theo `INVITATION_TTL_DAYS`; hủy lời mời; gỡ người (giữ bản ghi, trạng thái `removed`). Không mời được Chủ thứ hai.
- Hạng đại lý (M07): 7 hạng mặc định (Affiliate, Bạc, Vàng, Kim cương, Nhà phân phối, Độc quyền, OEM) và hạng tự tạo, kèm điều kiện tham khảo (doanh số năm tối thiểu, số đơn). Không tự động lên/xuống hạng. Hạng ngừng dùng thay cho xóa, chỉ khi không còn đối tác nào. Đổi hạng một đối tác cần `b2b.approve`. Hạng chưa gắn bảng giá.
- Gói Shopify Basic: giá theo hạng sẽ do MARIS tính và ghi vào từng dòng Draft Order (PHASE 07–10), không dùng catalog Shopify.
- Gỡ: `packages/db/rollback/0052_b2b_partner_self_service_down.sql`, đã thử gỡ rồi cài lại.
- Ảnh chụp DEMO: thư mục dự án `b2b/demo-b2/`.

Chưa làm (các sprint sau): quyền xem sản phẩm theo hạng (M09), danh mục và bảng giá bán buôn (PHASE 07), giá sàn và MOQ, đặt hàng.
