# PHASE 02 – Kiến trúc B2B và đánh giá khả năng Shopify

## 1. Khả năng Shopify B2B theo gói (tra cứu 2026-12-13)

Từ 2026-04-02 Shopify mở B2B gốc cho Basic, Grow, Advanced; trước đó chỉ Plus.

| Tính năng                                                           | Basic              | Grow  | Advanced | Plus           |
| ------------------------------------------------------------------- | ------------------ | ----- | -------- | -------------- |
| Company, Company Location, quyền theo location                      | Có                 | Có    | Có       | Có             |
| Catalog B2B đang hoạt động                                          | 3, gán qua Markets | 3     | 3        | Không giới hạn |
| Gán catalog thẳng cho từng company/location (giá riêng từng đại lý) | Không              | Không | Không    | Có             |
| Quantity rules (min, max, bước) và giá theo số lượng                | Có                 | Có    | Có       | Có             |
| Net terms, nhắc thanh toán, thẻ lưu, ACH (chỉ Mỹ)                   | Có                 | Có    | Có       | Có             |
| Đặt cọc, thanh toán từng phần                                       | Không              | Không | Không    | Có             |
| Draft order → hóa đơn, checkout → draft, số PO                      | Có                 | Có    | Có       | Có             |
| Quyền nhân viên sales                                               | Không              | Có    | Có       | Có             |
| Checkout theo ngữ cảnh Markets                                      | Không              | Không | Có       | Có             |
| Theme Trade, quick order list, reorder                              | Có                 | Có    | Có       | Có             |

Admin API: `companyCreate` cần `write_customers` hoặc `write_companies` và cửa hàng phải có B2B. Shopify bỏ ghi chú "chỉ Plus" khỏi tài liệu API (05/2026) nhưng nói một số thao tác vẫn phụ thuộc gói. `DraftOrderInput` có `purchasingEntity`, `paymentTerms`, `poNumber`, `reserveInventoryUntil`.

Nguồn: [B2B features by plan](https://help.shopify.com/en/manual/b2b/getting-started/plan-features), [Changelog 2026-04-02](https://changelog.shopify.com/posts/key-b2b-features-now-available-on-non-plus-plans), [companyCreate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/companyCreate), [DraftOrderInput](https://shopify.dev/docs/api/admin-graphql/latest/input-objects/draftorderinput), [Company API non-Plus](https://community.shopify.dev/t/company-api-access-for-non-plus-stores/33756).

## 2. Yêu cầu GĐ07.4.9 mà Shopify không đáp ứng (mọi gói)

Kiểm tra giá sàn và biên lợi nhuận trước báo giá; RFQ và vòng đời báo giá có phê duyệt; hợp đồng, độc quyền theo lãnh thổ; chỉ tiêu và rebate; sổ công nợ, hạn mức tín dụng; đối soát tiền tệ; toàn bộ OEM (M38–M47); affiliate và hoa hồng; quyền tài nguyên marketing; AI B2B. Những phần này phải nằm trong MARIS dù chọn phương án nào.

## 3. So sánh phương án

| Tiêu chí                             | A. Shopify B2B Native                                    | B. MARIS B2B Hybrid (đề xuất)                                                                          |
| ------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Nguồn sự thật giá bán buôn           | Catalog/Price list Shopify                               | MARIS (`b2b.price_lists`), đẩy giá chốt vào Draft Order Shopify                                        |
| Giá riêng từng đại lý                | Chỉ Plus (direct catalog); gói thấp hơn tối đa 3 catalog | Không giới hạn, mọi gói                                                                                |
| Kiểm tra giá sàn, MOQ theo thùng/đơn | Không có                                                 | Có, phía máy chủ MARIS                                                                                 |
| Tồn kho                              | Shopify (tự nhiên tránh bán vượt)                        | Vẫn Shopify: giữ hàng bằng Draft Order `reserveInventoryUntil`                                         |
| Thanh toán, hóa đơn                  | Shopify checkout, net terms                              | Shopify Draft Order → invoice/checkout (chưa bật LIVE); công nợ trong MARIS                            |
| Cổng đại lý                          | Customer Accounts + theme Trade                          | `/partner` trên MARIS (tài liệu, hợp đồng, công nợ, OEM); đặt hàng có thể đi tiếp qua checkout Shopify |
| Rủi ro lộ giá                        | Dựa vào cấu hình Markets/catalog                         | Giá chỉ trả về qua view của đối tác, kiểm thử tự động                                                  |
| Phụ thuộc gói                        | Cao (nhiều tính năng cần Plus)                           | Thấp                                                                                                   |
| Chi phí xây                          | Thấp ở phần đặt hàng, nhưng vẫn phải xây mọi phần ở §2   | Cao hơn ở phần catalog/đơn                                                                             |
| Khả năng mở rộng toàn cầu            | Theo Markets                                             | Theo pháp nhân, tiền tệ, hợp đồng trong MARIS                                                          |

**Đề xuất: B. Hybrid.** Lý do: giá riêng từng đại lý và kiểm tra giá sàn là yêu cầu cốt lõi, Shopify chỉ có ở Plus (giá riêng) hoặc không có (giá sàn). Hybrid vẫn dùng Shopify làm nơi giữ tồn kho, thanh toán và ghi đơn, nên B2B và B2C dùng chung tồn. Nếu cửa hàng đang ở Plus, có thể thêm đồng bộ Company/Catalog sang Shopify về sau mà không đổi mô hình MARIS.

## 4. Kiến trúc đề xuất

```
          Nhân viên MARIS (/b2b/*)              Đối tác (/partner/*)
                   │                                   │
           AuthGuard + TenantGuard            AuthGuard + PartnerGuard
           + @RequirePermission('b2b.*')       + quyền trong doanh nghiệp
                   │                                   │
        DbService.withContext (maris_app)   DbService.withPartner (SET LOCAL ROLE maris_partner)
                   │                                   │
   ┌───────── apps/api/src/b2b ─────────────────────────────────────────┐
   │ partners  catalog/pricing  quotes  orders  finance  contracts  oem  │
   │ marketing  academy/affiliate  ai (Skill/Agent)  dashboard           │
   └──────┬──────────────┬───────────────┬───────────────┬──────────────┘
          │              │               │               │
   commerce (đọc SKU,  finance (giá vốn  crm (contact)   ai (Router, Cost
   tồn, ghi Draft      unit_costs)                       Governor, Task,
   Order qua Commerce-                                   Workflow Duyệt)
   ApiService)
```

- Một module NestJS mới `apps/api/src/b2b`, một schema `b2b` (+ schema `b2b_portal` chỉ chứa view). Không tạo database mới.
- Module B2B không đọc thẳng bảng của module khác (quy tắc ADR 0001): gọi service công khai của `commerce`, `finance`, `crm`, `ai`.
- Mọi thay đổi ghi `AuditService.append` cùng transaction, sự kiện outbox `b2b.<đối tượng>.<quá khứ>`.
- Hành động có hệ quả (duyệt đối tác, cấp tín dụng, cấp độc quyền, xác nhận báo giá dưới ngưỡng, gửi ra ngoài) đi qua Workflow có bước **Duyệt**; AI chỉ tạo đề xuất.
- Cờ `B2B_LIVE=false` mặc định: không gửi email/báo giá thật, không tạo Draft Order thật (chỉ DEMO store hoặc chế độ giả lập), không kích hoạt bảng giá LIVE.

## 5. Mô hình bảo mật cổng đối tác

1. Người dùng đối tác là `identity.users` bình thường nhưng **không** nằm trong `identity.tenant_members`; họ nằm trong `b2b.company_users (company_id, user_id, role, location_ids)`.
2. `PartnerGuard` chọn doanh nghiệp từ header `X-Partner-Company-Id`, kiểm tra thành viên và trạng thái doanh nghiệp `approved`, đặt `app.tenant_id`, `app.partner_company_id`, `app.partner_role`, `app.partner_locations`.
3. `DbService.withPartner` thêm `SET LOCAL ROLE maris_partner`. Role này chỉ có `SELECT` trên view `b2b_portal.*` và gọi được vài hàm `SECURITY DEFINER` (đặt hàng, gửi RFQ) có kiểm tra quyền bên trong. Không có quyền trên `finance`, `commerce`, `crm`, `ai`.
4. View chỉ trả giá của bảng giá được gán cho doanh nghiệp đó, không bao giờ có giá vốn, biên lợi nhuận hay đối tác khác. Hồ sơ OEM có cột `company_id`, chỉ hiện cho đúng doanh nghiệp.
5. Phiên đối tác: cookie riêng, thời hạn ngắn hơn (8 giờ), bắt buộc MFA với vai trò Owner và Finance, rate limit riêng.

## 6. Phần tối thiểu phải xây vì chưa tồn tại

| Thiếu            | Phần tối thiểu cho B2B                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Product Master   | `b2b.catalog_items`: một dòng cho mỗi `sku_norm` MARIS LURE, nối tới biến thể Shopify chuẩn, quy cách thùng, trọng lượng, HS code |
| Supplier Engine  | `b2b.oem_factories` + hồ sơ kiểm tra nhà máy (chỉ đủ cho M39 và nguyên tắc "không xác nhận năng lực khi chưa có hồ sơ")           |
| Tax & Compliance | `b2b.tax_rules` theo quốc gia/pháp nhân (VAT VN, sales tax Mỹ nhập tay, không tự tính theo bang ở V1)                             |
| Tỷ giá           | `b2b.fx_rates` có nguồn, thời điểm, người nhập                                                                                    |
