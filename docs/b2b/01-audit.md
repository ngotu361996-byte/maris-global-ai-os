# PHASE 01 – Kiểm toán chỉ đọc (READ ONLY AUDIT)

Ngày: 2026-12-13 · Nguồn: nhánh `main` tại commit `7c6eb6b` (sau Sprint 119), 50 migration, tài liệu `docs/`, đặc tả MARIS Enterprise 10.0, bộ nhớ dự án.
Không có lệnh ghi nào chạy lên database, Shopify hay POSCake trong lúc kiểm toán.

## 1. Kết luận nhanh

| Hạng mục                          | Hiện trạng                                                                                                                          | Mức sẵn sàng cho B2B                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Kiến trúc                         | Modular Monolith NestJS + Next.js + PostgreSQL 16 (ADR 0001), mỗi module một schema                                                 | Tốt: thêm schema `b2b`, không cần service mới                                       |
| Multi-Tenant                      | RLS theo `tenant_id = maris_ctx.tenant_id()`, `DbService.withContext`                                                               | Tốt cho cách ly giữa tenant; **chưa có cách ly giữa các đối tác trong cùng tenant** |
| Danh tính                         | `identity.users`, phiên cookie httpOnly + CSRF, MFA TOTP, khóa tài khoản, rate limit                                                | Dùng lại được cho người dùng đối tác                                                |
| RBAC                              | 4 vai trò dựng sẵn (owner, administrator, manager, member) + vai trò tự tạo, quyền theo tenant                                      | **Không có khái niệm người dùng bên ngoài**; mọi thành viên là nhân viên            |
| Audit                             | `security.audit_logs` chuỗi hash, chỉ INSERT (trigger chặn sửa)                                                                     | Dùng lại nguyên vẹn                                                                 |
| Product Master                    | **Không có**. `commerce.products/variants` là bản sao đọc từ từng cửa hàng; ghép giữa cửa hàng bằng `sku_norm`                      | Cần bảng chuẩn tối thiểu cho B2B (xem 03)                                           |
| Tồn kho                           | Bản sao `commerce.stock` (theo location) đọc định kỳ (`COMMERCE_SYNC_MIN`); ghi tồn Shopify có `changeFromQuantity` + `@idempotent` | **Không có reservation**; dữ liệu có độ trễ đồng bộ                                 |
| OMS                               | Không có OMS riêng; `commerce.orders` là bản sao đơn Shopify/POSCake (6 trạng thái chuẩn hóa)                                       | B2B cần vòng đời đơn riêng                                                          |
| Finance                           | Doanh thu, lợi nhuận, giá vốn `finance.unit_costs`, kỳ khóa sổ, CSV; tiền `numeric(16,2)`                                           | Có giá vốn để kiểm tra giá sàn; **chưa có công nợ, hóa đơn, tỷ giá**                |
| CRM                               | `crm.contacts` là cá nhân (điện thoại/email), không có doanh nghiệp                                                                 | Cần thực thể Company riêng, nối với contact                                         |
| Supplier Engine, Tax & Compliance | **Không tồn tại trong repository**                                                                                                  | Phải xây phần tối thiểu hoặc hoãn                                                   |
| AI Central                        | AI Router, dự phòng, Cost Governor, Dừng khẩn cấp, mức quyền Agent, Skill, Workflow có bước Duyệt                                   | Dùng lại được nguyên vẹn cho AI B2B                                                 |
| Shopify                           | Kết nối bằng app Dev Dashboard (client credentials), Admin GraphQL `2026-10`, đọc sản phẩm/tồn/đơn, ghi giá và tồn                  | Thiếu scope B2B (`write_companies`, `write_draft_orders`...)                        |
| Web                               | Next.js responsive, chưa có khu vực cho người ngoài                                                                                 | Cần layout cổng đối tác `/partner`                                                  |

## 2. Những điểm lệch với yêu cầu GĐ07.4.9

1. **Không tìm thấy thiết kế GĐ07.1 → GĐ07.4.8.** Repository đánh số theo "Giai đoạn 0–15" của MARIS Enterprise 10.0; Giai đoạn 7 trong repo là _Meta Platform_. Thư mục dự án chỉ có đặc tả 10.0 (không nhắc B2B, đại lý, OEM). Bộ hồ sơ này vì vậy dựa trên **hiện trạng mã nguồn**; khi có tài liệu GĐ07.x cần đối chiếu lại.
2. **"Dùng chung Product Master, OMS, Supplier Engine, Tax & Compliance"**: ba thứ đầu chỉ tồn tại dưới dạng bản sao cửa hàng, hai thứ sau chưa có. Đề xuất ở 02 §4 nêu phần tối thiểu phải làm.
3. **marislure.com** không có trong hệ thống. Hệ thống đang kết nối: cửa hàng Shopify "Maris Fishing" (`maris-hub.myshopify.com`, 418 sản phẩm, 3.852 biến thể lúc 2026-11-28), POSCake "Maris Hub Family" (323 sản phẩm), website marisfishing.vn và marishubstore.com. Phiên này không truy cập được marislure.com (mạng bị chặn) và connector Shopify cần đăng nhập lại, nên **chưa xác minh** được gói Shopify và cửa hàng của marislure.com.
4. Giai đoạn đang làm theo `PROJECT_STATUS.md` là 15 (Media AI); B2B là phạm vi mới, cần chủ hệ thống xác nhận mở giai đoạn (quy tắc CLAUDE.md "không thêm tính năng ngoài giai đoạn đang làm").

## 3. Multi-Tenant, RBAC và rủi ro rò rỉ dữ liệu

- RLS hiện chỉ kiểm tra `tenant_id`. Nếu người dùng đối tác được đặt `app.tenant_id` như nhân viên, mọi lỗi lập trình ở API có thể làm lộ `finance.unit_costs` (giá vốn), đơn của khách khác, CRM. **Đây là rủi ro lớn nhất.**
- Đề xuất (chi tiết ở 02 §5): yêu cầu của đối tác chạy dưới **role PostgreSQL riêng `maris_partner`** (`SET LOCAL ROLE`), chỉ được cấp quyền trên các view của schema `b2b_portal`; cộng thêm RLS theo `maris_ctx.partner_company_id()`. Hai lớp độc lập: lỗi ở một lớp vẫn bị lớp kia chặn.
- Quyền nhân viên dùng lại `identity.permissions` (thêm nhóm `b2b.*`). Quyền trong doanh nghiệp đối tác (Owner, Buyer, Finance, Marketing, Viewer) là bảng riêng, không lẫn với vai trò nhân viên.

## 4. Tồn kho và bán vượt

- MARIS không phải nguồn tồn kho: B2C bán trực tiếp trên Shopify/POSCake, MARIS chỉ đọc lại sau mỗi chu kỳ. Nếu B2B trừ tồn trong MARIS, B2C vẫn bán được phần đó → **bán vượt**.
- Cách chống bán vượt khả thi: giữ hàng **ngay trên Shopify** bằng Draft Order có `reserveInventoryUntil` (mọi gói) hoặc chuyển số lượng sang trạng thái `reserved` (`inventoryMoveQuantities`), rồi đọc lại `available` trước khi xác nhận.
- POSCake chỉ đọc (Sprint 28). Nếu SKU MARIS LURE cũng tồn ở POSCake, cần chọn **một nguồn chuẩn cho mỗi kho** (quyết định #3).

## 5. Tiền tệ và số học

- Tiền lưu `numeric(16,2)`; VND và USD đều vừa. Không có bảng tỷ giá, không có thuế theo dòng. B2B cần: lưu tiền theo đơn vị nhỏ nhất (`bigint` minor units) kèm mã tiền tệ, bảng tỷ giá có nguồn và thời điểm, snapshot tỷ giá trên từng báo giá/đơn.

## 6. Kiểm thử và CI hiện có

- 29 tệp test (`*.spec.ts`) trong `apps`, e2e Playwright, CI chạy build, typecheck, test, gitleaks. B2B phải giữ toàn bộ test cũ xanh (tiêu chí "Không ảnh hưởng chức năng hiện có").

## 7. Việc chưa kiểm toán được (cần chủ hệ thống)

| Việc                                        | Lý do                                                                  | Cách làm                                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Gói Shopify, scope hiện có, có bật B2B chưa | Connector Shopify của phiên cần đăng nhập lại; không có token cửa hàng | Chủ hệ thống xem Settings → Plan, hoặc đăng nhập lại connector để Claude đọc |
| marislure.com chạy nền tảng gì              | Mạng của phiên chặn tên miền                                           | Chủ hệ thống xác nhận                                                        |
| Database thật trên máy chủ hệ thống         | Chỉ chạy trên máy Windows của chủ hệ thống                             | Đọc qua Remote Control ở PHASE 04 (chỉ đọc, sau backup)                      |
