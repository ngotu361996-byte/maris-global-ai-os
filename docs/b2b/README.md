# MARIS GLOBAL B2B ENGINE V1.0 (GĐ07.4.9) – Bộ hồ sơ trước triển khai

Ngày lập: 2026-12-13 · Trạng thái: **Bản nháp chờ duyệt** · Phạm vi: PHASE 01–03 (chỉ đọc). Chưa có migration, mã hay thay đổi Production nào.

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
2. **Gói Shopify hiện tại** của cửa hàng bán MARIS LURE (Basic / Grow / Advanced / Plus) và cửa hàng đó có phải là marislure.com không.
3. **Nguồn tồn kho chuẩn**: kho Shopify hay kho POSCake cho từng SKU MARIS LURE (hiện có cả hai). Xem 01-audit.md §4.
4. **Tài liệu GĐ07.1–GĐ07.4.8**: không có trong repository hay thư mục dự án. Cần bản gửi kèm, hoặc xác nhận lấy hiện trạng repository làm chuẩn.
5. **Cổng đối tác**: đề xuất đặt trong cùng ứng dụng web MARIS dưới đường dẫn `/partner` (không tên miền phụ), đăng nhập riêng.
