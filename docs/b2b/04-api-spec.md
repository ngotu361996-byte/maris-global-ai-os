# Đặc tả API B2B (bản phác thảo)

Tiền tố `/api/v1`. Schema Zod ở `packages/contracts/src/b2b.ts`. Mọi endpoint nhân viên: `AuthGuard` + `TenantGuard` + `@RequirePermission`. Mọi endpoint đối tác: `AuthGuard` + `PartnerGuard` + quyền doanh nghiệp. Lệnh ghi nhận header `Idempotency-Key`.

## 1. Quyền mới cho nhân viên

Đã có từ Sprint B1: `b2b.read`, `b2b.manage`, `b2b.approve`. Các quyền chi tiết dưới đây là thiết kế cho các sprint sau; mỗi sprint chỉ thêm quyền nó cần.

`b2b.read`, `b2b.partners.manage`, `b2b.partners.approve`, `b2b.pricing.manage`, `b2b.pricing.publish` (đưa bảng giá sang LIVE, chỉ owner), `b2b.orders.manage`, `b2b.finance.read`, `b2b.finance.manage`, `b2b.credit.approve`, `b2b.contracts.manage`, `b2b.contracts.approve`, `b2b.oem.read`, `b2b.oem.manage`, `b2b.marketing.manage`, `b2b.cost.read` (xem giá vốn, biên lợi nhuận).

## 2. Endpoint nhân viên (`/b2b/...`)

| Phương thức, đường dẫn                                                                                                | Quyền                            | Việc                                           |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------- |
| `GET/POST /b2b/companies`, `GET/PATCH /b2b/companies/:id`                                                             | read / partners.manage           | Danh sách, tạo, sửa doanh nghiệp               |
| `POST /b2b/companies/:id/verifications`, `POST /b2b/verifications/:id/decide`                                         | partners.manage                  | Hồ sơ xác minh                                 |
| `POST /b2b/companies/:id/submit-approval`                                                                             | partners.manage                  | Mở Workflow duyệt                              |
| `POST /b2b/companies/:id/approve` \| `/reject` \| `/suspend`                                                          | partners.approve                 | Kết quả duyệt (ghi audit)                      |
| `GET/POST /b2b/companies/:id/locations`, `.../users` (mời)                                                            | partners.manage                  | Chi nhánh, nhân viên đối tác                   |
| `GET/POST/PATCH /b2b/tiers`                                                                                           | partners.manage                  | Hạng đại lý                                    |
| `GET/POST /b2b/catalog-items`, `POST /b2b/catalog-items/import`                                                       | pricing.manage                   | Danh mục bán buôn                              |
| `GET/POST /b2b/price-lists`, `PUT /b2b/price-lists/:id/items`, `POST /b2b/price-lists/:id/publish`                    | pricing.manage / pricing.publish | Bảng giá; publish bị chặn khi `B2B_LIVE=false` |
| `GET/PUT /b2b/floor-rules`, `GET/PUT /b2b/moq-rules`                                                                  | pricing.manage + cost.read       | Giá sàn, MOQ                                   |
| `GET /b2b/quotes`, `POST /b2b/quotes/:id/price`, `/approve`, `/send`                                                  | orders.manage                    | Báo giá; send bị chặn khi chưa LIVE            |
| `GET /b2b/orders`, `POST /b2b/orders/:id/confirm`, `/cancel`                                                          | orders.manage                    | Đơn B2B                                        |
| `GET /b2b/companies/:id/ledger`, `POST /b2b/payments`, `GET /b2b/receivables`                                         | finance.read / finance.manage    | Công nợ                                        |
| `PUT /b2b/companies/:id/credit`                                                                                       | credit.approve                   | Hạn mức (qua Workflow Duyệt)                   |
| `GET/POST /b2b/contracts`, `POST /b2b/contracts/:id/approve`                                                          | contracts.\*                     | Hợp đồng, lãnh thổ, độc quyền                  |
| `GET/POST /b2b/oem/projects`, `.../rfqs`, `.../samples`, `.../golden-samples/:id/approve`, `.../qc`, `.../milestones` | oem.\*                           | OEM                                            |
| `GET /b2b/dashboard`                                                                                                  | read                             | Bảng điều khiển toàn cầu                       |
| `POST /b2b/ai/:skill`                                                                                                 | read + ai.chat                   | Tạo việc AI (gợi ý, không thực thi)            |

## 3. Endpoint cổng đối tác (`/partner/...`)

| Phương thức, đường dẫn                                             | Vai trò đối tác                  | Việc                                          |
| ------------------------------------------------------------------ | -------------------------------- | --------------------------------------------- |
| `POST /partner/register`                                           | công khai, rate limit, chống bot | Đăng ký doanh nghiệp (trạng thái `submitted`) |
| `GET /partner/me`                                                  | mọi vai trò                      | Doanh nghiệp, chi nhánh, quyền                |
| `GET /partner/catalog`                                             | mọi vai trò trừ marketing        | Sản phẩm + giá của bảng giá được gán (view)   |
| `POST /partner/cart/lines`, `POST /partner/cart/import` (CSV/XLSX) | buyer, owner                     | Đặt nhanh, nhiều biến thể                     |
| `POST /partner/rfq`                                                | buyer, owner                     | Yêu cầu báo giá                               |
| `GET /partner/quotes`, `POST /partner/quotes/:id/accept`           | buyer, owner                     | Nhận báo giá                                  |
| `POST /partner/orders`                                             | buyer, owner                     | Đặt đơn (kiểm MOQ, tồn, giá sàn, hạn mức)     |
| `GET /partner/orders`, `POST /partner/orders/:id/reorder`          | viewer+                          | Lịch sử, đặt lại                              |
| `GET /partner/ledger`, `GET /partner/invoices`                     | finance, owner                   | Công nợ, hóa đơn                              |
| `GET /partner/contracts`                                           | owner, finance                   | Hợp đồng                                      |
| `GET /partner/marketing-assets`                                    | marketing, owner                 | Tài nguyên marketing theo hạng                |
| `GET /partner/oem/projects`                                        | owner (đối tác OEM)              | Hồ sơ OEM của chính doanh nghiệp              |
| `GET/POST /partner/users`                                          | owner                            | Quản lý nhân viên đối tác                     |

## 4. Mã lỗi

`B2B_NOT_APPROVED` (403), `B2B_FORBIDDEN_ROLE` (403), `B2B_MOQ` (422, kèm dòng vi phạm), `B2B_STOCK` (409), `B2B_PRICE_CHANGED` (409), `B2B_FLOOR` (422, chỉ nhân viên thấy chi tiết biên lợi nhuận), `B2B_CREDIT_LIMIT` (402), `B2B_NOT_LIVE` (423), `B2B_DUPLICATE` (409, trùng Idempotency-Key).
