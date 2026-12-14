# Lộ trình, phụ thuộc, backup và rollback

## 1. Lộ trình 21 phase thành sprint

Mỗi sprint một PR, một migration mới (bắt đầu từ `0051`), test xanh trước khi mở PR. Số sprint dự kiến tiếp nối Sprint 119.

| Phase | Nội dung                                                                        | Sprint dự kiến                | Module       |
| ----- | ------------------------------------------------------------------------------- | ----------------------------- | ------------ |
| 01–03 | Kiểm toán, kiến trúc, ERD (bộ hồ sơ này)                                        | —                             | —            |
| 04    | Backup và môi trường DEMO (cửa hàng Shopify dev, tenant DEMO, `B2B_LIVE=false`) | B1                            | —            |
| 05    | Đăng ký và xác minh đối tác, cổng `/partner`, role `maris_partner`              | B2–B3                         | M01–M06, M63 |
| 06    | Hạng đại lý, quyền truy cập sản phẩm                                            | B4                            | M07, M09     |
| 07    | Danh mục và bảng giá bán buôn                                                   | B5                            | M10–M12      |
| 08    | Giá sàn và MOQ                                                                  | B6                            | M13–M14      |
| 09    | Đặt nhanh, CSV, đặt lại, RFQ, báo giá                                           | B7–B8                         | M15–M20      |
| 10    | OMS B2B, giữ tồn qua Draft Order                                                | B9–B10                        | M21–M24      |
| 11    | Sổ công nợ, tín dụng, cọc, hóa đơn, tỷ giá                                      | B11–B12                       | M31–M37      |
| 12    | Nhà phân phối, lãnh thổ, hợp đồng, chỉ tiêu, rebate                             | B13–B14                       | M25–M30      |
| 13    | Trung tâm marketing đối tác                                                     | B15                           | M48–M50      |
| 14    | OEM                                                                             | B16–B18                       | M38–M47      |
| 15    | Học viện đại lý, affiliate                                                      | B19                           | M51–M54      |
| 16    | AI B2B (Agent + Skill, chỉ đề xuất)                                             | B20                           | M55–M61      |
| 17    | Bảng điều khiển B2B toàn cầu                                                    | B21                           | M62          |
| 18–19 | Kiểm thử bảo mật, hiệu năng, end-to-end                                         | B22                           | M64          |
| 20    | CEO duyệt                                                                       | —                             | —            |
| 21    | Phát hành có kiểm soát                                                          | Chỉ khi chủ hệ thống duyệt rõ | —            |

## 2. Danh sách phụ thuộc

| Phụ thuộc                                                                                                                      | Cần cho                                          | Trạng thái                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Gói Shopify và quyền bật B2B                                                                                                   | Draft Order có `purchasingEntity`, payment terms | Chưa xác minh                                                                                  |
| Scope app Shopify mới: `read/write_draft_orders`, `read/write_companies` (nếu đồng bộ Company), `read/write_inventory` (đã có) | PHASE 10                                         | Cần tạo phiên bản app mới và duyệt lại                                                         |
| Cửa hàng Shopify dev/DEMO riêng                                                                                                | PHASE 04, test bán vượt                          | Cần tạo                                                                                        |
| Giá vốn đầy đủ trong `finance.unit_costs` cho SKU MARIS LURE                                                                   | Giá sàn                                          | Cần kiểm tra độ phủ                                                                            |
| Quyết định nguồn tồn (Shopify hay POSCake)                                                                                     | PHASE 10                                         | Chờ chủ hệ thống                                                                               |
| Tài liệu GĐ07.1–07.4.8                                                                                                         | Đối chiếu thiết kế                               | Chưa có                                                                                        |
| Gửi email (lời mời, báo giá)                                                                                                   | PHASE 05, 09                                     | MARIS chưa có gửi email (Giai đoạn 2 còn mở); V1 dùng đường dẫn chia sẻ như lời mời thành viên |
| Thư viện đọc XLSX phía máy chủ                                                                                                 | M17                                              | Cần chọn (ưu tiên CSV trước)                                                                   |
| AI Provider đang có                                                                                                            | PHASE 16                                         | Có sẵn                                                                                         |

Không thêm dịch vụ ngoài mới ở V1.

## 3. Backup và rollback

Trước mỗi sprint chạy trên máy của chủ hệ thống:

1. `pg_dump -Fc` toàn bộ database + sao `data/uploads` + `.env` (theo `docs/RECOVERY.md`), ghi tổng kiểm SHA-256.
2. Migration B2B **chỉ thêm** schema/bảng/quyền mới, không sửa bảng cũ (trừ thêm cột cho phép NULL). Nhờ đó rollback mức ứng dụng chỉ cần quay về bản build trước; schema `b2b` nằm yên, không ảnh hưởng chức năng cũ.
3. Mỗi migration có kèm script gỡ `packages/db/rollback/00xx_down.sql` (`DROP SCHEMA b2b, b2b_portal CASCADE`, xóa quyền `b2b.*`, xóa role `maris_partner`) chỉ chạy khi chủ hệ thống duyệt, sau khi đã backup.
4. Cờ tính năng: `B2B_ENABLED` (ẩn toàn bộ menu và endpoint), `B2B_LIVE` (chặn mọi hành động ra ngoài). Tắt cờ là rollback tức thì, không mất dữ liệu.
5. Thứ tự rollback: tắt `B2B_LIVE` → tắt `B2B_ENABLED` → quay bản build → (tùy chọn) chạy script gỡ → (cuối cùng) khôi phục `pg_dump`.
6. Phía Shopify: MARIS chỉ tạo Draft Order có tag `maris-b2b`; rollback = hủy các draft đó (không xóa đơn đã hoàn tất). Không đổi theme, không publish.

## 4. Giao diện DEMO

Làm ở PHASE 04–05 trên tenant DEMO: trang nhân viên `/b2b` (đối tác, bảng giá, báo giá, đơn, công nợ, OEM) và cổng `/partner` (đăng ký, danh mục có giá, đặt nhanh, nhập CSV, báo giá, công nợ). Ảnh chụp desktop và mobile sẽ lưu ở thư mục dự án `b2b-demo/`.

## 5. Giới hạn quyền được tôn trọng trong mọi phase

Không đổi DNS; không publish Shopify; không deploy Production; không kích hoạt bảng giá LIVE; không cấp công nợ thật; không gửi hợp đồng hay báo giá thật; không đặt hàng nhà máy; không thanh toán; không xóa dữ liệu; không đụng marisfishing.vn, marishubstore.com hay website khác.
