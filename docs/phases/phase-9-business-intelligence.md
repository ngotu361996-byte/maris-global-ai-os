# Báo cáo nghiệm thu Giai đoạn 9 – Business Intelligence

Ngày: 2026-11-29 · Sprint 31–34 · PR #41, #42, #43 (đã merge) và PR Sprint 34

Mẫu theo đặc tả Phần 41: Mục tiêu, Phạm vi, Danh sách nhiệm vụ, Mã nguồn, Kiểm thử, Tiêu chí nghiệm thu, Báo cáo, Rủi ro, Điều kiện còn thiếu, Phương án rollback.

## 1. Mục tiêu

Theo đặc tả, Giai đoạn 9 cho doanh nghiệp biết mình thật sự bán được bao nhiêu và lãi bao nhiêu, từ dữ liệu đã nối ở Giai đoạn 7 và 8 (Phần 21, M27; bảng điều khiển Phần 34). Cụ thể là:

- Doanh thu gộp, thuần, tạm tính, hoàn tiền, đơn hủy; không tính trùng một đơn có ở hai cửa hàng.
- Giá vốn, phí, chi phí quảng cáo, chi phí vận hành và lợi nhuận.
- Hiệu suất theo sản phẩm, kênh bán hàng, thị trường, nhân viên.
- Bảng điều khiển chính đọc số thật.
- Báo cáo theo kỳ, tải về được, và phân biệt doanh thu thật với doanh thu nền tảng quảng cáo tự báo.
- Mọi phép tính tài chính theo công thức rõ ràng, có phiên bản, không do AI tính.

## 2. Phạm vi

Có trong giai đoạn này:

- **Doanh thu** (Sprint 31):
  - Số tiền của đơn Shopify và POSCake (trước giảm giá, giảm giá, phí giao, thuế, hoàn tiền, trạng thái thanh toán).
  - Công thức cấu hình được, có phiên bản, chỉ dùng số, biến của đơn và `+ - * /`.
  - Phát hiện đơn trùng giữa hai cửa hàng; người dùng có thể nói đó là hai đơn; bỏ hẳn một cửa hàng khỏi doanh thu.
  - Ba mức dữ liệu: ước tính, chưa đối soát, đã xác nhận; xác nhận kỳ, báo khi số đã xác nhận thay đổi, mở lại có lý do.
- **Chi phí và lợi nhuận** (Sprint 32):
  - Giá vốn theo SKU có ngày hiệu lực, nhập hàng loạt; phí nền tảng và vận chuyển theo cửa hàng.
  - Chi phí quảng cáo Meta, Google Ads, TikTok Ads; chi phí vận hành chia đều theo ngày.
  - Lợi nhuận gộp, tạm tính, thực, biên; công thức lợi nhuận có phiên bản.
- **Hiệu suất và bảng điều khiển** (Sprint 33):
  - Nguồn bán, địa chỉ giao, người bán trên đơn; hiệu suất theo sản phẩm, kênh, thị trường, nhân viên.
  - Bảng điều khiển chính 16 ô theo quyền, ô chưa có nguồn hiện “Chưa kết nối”.
- **Báo cáo và đối chiếu** (Sprint 34):
  - Báo cáo kết quả kinh doanh theo tháng, cả kỳ, kỳ trước và mức thay đổi.
  - Đối chiếu doanh thu thật với chuyển đổi và giá trị do Meta, Google Ads, TikTok Ads báo; ROAS thật và ROAS nền tảng báo; nhận xét theo quy tắc.
  - Tải CSV bảy loại báo cáo, chống chèn công thức, ghi audit mỗi lần tải.

Không có trong giai đoạn này:

- Quy đổi giữa các loại tiền (mỗi loại tiền báo riêng).
- Gán doanh thu cho từng quảng cáo theo mã theo dõi trên đơn.
- Đọc giá vốn và phí thật từng đơn từ Shopify hay POSCake.
- Báo cáo PDF, Excel nhiều trang tính, gửi báo cáo định kỳ qua email.
- Dự báo doanh thu hay phân tích bằng AI.

## 3. Danh sách nhiệm vụ

| Sprint | Nội dung | PR |
| --- | --- | --- |
| 31 | Doanh thu, công thức có phiên bản, đơn trùng, mức dữ liệu, xác nhận kỳ | #41 |
| 32 | Giá vốn, phí, chi phí quảng cáo và vận hành, lợi nhuận | #42 |
| 33 | Hiệu suất sản phẩm, kênh, thị trường, nhân viên; bảng điều khiển chính | #43 |
| 34 | Báo cáo kết quả kinh doanh, đối chiếu quảng cáo, tải CSV, nghiệm thu | Sprint 34 |

## 4. Mã nguồn

- **API:**
  - `apps/api/src/finance/` (`FinanceService` doanh thu, `ProfitService` lợi nhuận, `PerformanceService` hiệu suất, `ReportService` báo cáo; quy tắc tính trong `rules.ts`)
  - `apps/api/src/dashboard/` (bảng điều khiển chính)
  - `apps/api/src/commerce/` (đọc thêm số tiền, nguồn bán, địa chỉ, người bán của đơn)
- **Hợp đồng dữ liệu (Zod):** `packages/contracts/src/finance.ts`, `dashboard.ts`
- **Migration:** `packages/db/migrations/0031` đến `0033` (Sprint 34 không có migration)
- **Web:** `/` (bảng điều khiển), `/finance`, `/finance/profit`, `/finance/performance`, `/finance/reports`

## 5. Kiểm thử

Lệnh `pnpm build && pnpm typecheck && pnpm lint && pnpm test` cho kết quả:

- 397 test của API qua (53 bộ), gồm 4 test e2e và 3 test đơn vị mới của Sprint 34.
- 11 test của Worker, 5 của SDK, 2 của DB qua.

Những điều có test trong giai đoạn:

- **Doanh thu:** công thức chỉ nhận cú pháp cho phép, không chạy mã; đơn thiếu số tiền được ước tính và đánh dấu; đơn trùng giữa hai cửa hàng chỉ tính một lần, “là hai đơn” thì tính cả hai; ngày theo giờ Việt Nam; xác nhận kỳ, kỳ chồng nhau bị từ chối, số thay đổi sau xác nhận được báo, mở lại phải có lý do.
- **Lợi nhuận:** giá vốn theo ngày hiệu lực, đổi giá vốn không đổi đơn cũ; hoàn tiền một phần chỉ tính giá vốn phần giữ lại; Meta chỉ cộng cấp chiến dịch; chi phí vận hành chia đều; lợi nhuận thực chỉ gồm đơn đã thanh toán, giao hoặc xác nhận.
- **Hiệu suất:** tiền chia theo dòng hàng luôn cộng lại bằng tổng; kênh, thị trường, nhân viên đúng; đơn hủy chỉ đếm; bảng điều khiển chỉ đếm dữ liệu của tenant mình, ô theo quyền.
- **Báo cáo (Sprint 34):**
  - Các tháng cộng lại bằng cả kỳ; kỳ trước cùng số ngày; tháng cắt theo kỳ, năm nhuận.
  - Đối chiếu: Meta chỉ cấp chiến dịch; giá trị TikTok Ads không được tính; ROAS thật, ROAS nền tảng báo, phần trăm so với doanh thu thật; nhận xét đúng ba trường hợp.
  - CSV: BOM, CRLF, dấu ngoặc kép, ô bắt đầu bằng `=`, `+`, `-`, `@` được thêm dấu nháy; tên tệp; mỗi lần tải ghi audit với số dòng.
  - Thành viên thiếu `finance.read` bị chặn; loại báo cáo lạ, kỳ quá 400 ngày bị từ chối.
- **RLS:** tenant khác không thấy đơn, giá vốn, chi phí, kỳ xác nhận, số liệu bảng điều khiển.

Đã thử thật trên máy chủ doanh nghiệp (Windows 10): Sprint 31–33 đã cập nhật và chạy. Sprint 34 chờ merge.

Ảnh chụp: `screenshots/sprint31/` đến `screenshots/sprint34/` trong thư mục dự án.

## 6. Tiêu chí nghiệm thu

| Tiêu chí | Kết quả |
| --- | --- |
| Doanh thu gộp, thuần, tạm tính, hoàn tiền, đơn hủy (Phần 21) | Đạt |
| Không tính trùng đơn giữa các cửa hàng | Đạt. Người dùng sửa được khi máy đoán sai |
| Công thức tài chính rõ ràng, có phiên bản, không do AI tính | Đạt. AI không tham gia phép tính nào |
| Phân biệt ước tính, chưa đối soát, đã xác nhận | Đạt |
| Giá vốn, phí, quảng cáo, chi phí vận hành, lợi nhuận | Đạt. Giá vốn và phí nhập tay |
| Hiệu suất sản phẩm, kênh, thị trường, nhân viên | Đạt. Shopify chưa ghi nhân viên bán |
| Bảng điều khiển chính đọc số thật, không số mẫu (Phần 34) | Đạt |
| Phân biệt doanh thu thật với doanh thu nền tảng quảng cáo báo (Phần 19, 21) | Đạt. Trang đối chiếu riêng, có nhận xét |
| Báo cáo theo kỳ, tải về | Đạt. CSV; chưa có PDF |
| Không cộng các loại tiền khác nhau | Đạt |
| Dữ liệu tenant tách biệt, mọi thay đổi và mọi lần tải ghi audit | Đạt |

## 7. Báo cáo

Giai đoạn 9 biến đơn hàng Shopify, POSCake và chi tiêu quảng cáo đã nối ở Giai đoạn 7, 8 thành số tài chính mà chủ doanh nghiệp dùng được: doanh thu không tính trùng, lợi nhuận sau giá vốn, phí, quảng cáo và chi phí vận hành, hiệu suất theo sản phẩm, kênh, thị trường, nhân viên, và báo cáo theo tháng tải về được. Mọi con số tính bằng công thức có phiên bản, ghi rõ mức chắc chắn, không do AI tính. Trang đối chiếu cho thấy các nền tảng quảng cáo thường cùng nhận một đơn, nên doanh thu nền tảng báo có thể lớn hơn doanh thu thật; quyết định ngân sách nên dựa trên ROAS thật.

## 8. Rủi ro

- **Giá vốn nhập tay:** SKU chưa có giá vốn tính là 0, làm lợi nhuận cao hơn thật. MARIS liệt kê SKU thiếu và cảnh báo trên mọi trang tài chính.
- **Phí cố định theo cửa hàng:** phí thật từng đơn có thể khác; cần đối chiếu với sao kê của nền tảng.
- **Đơn trùng theo quy tắc:** có thể gộp nhầm hai đơn thật giống nhau hoặc sót đơn khác số tiền; người dùng sửa được.
- **Trường POSCake:** nguồn đơn, địa chỉ, người bán đọc theo tên trường chưa kiểm được với tài liệu; thiếu thì để trống.
- **Số nền tảng quảng cáo:** nền tảng sửa số các ngày gần đây; MARIS đọc lại 30 ngày. Ngày theo múi giờ tài khoản quảng cáo có thể lệch một ngày.
- **Tệp CSV chứa dữ liệu khách:** tệp đơn hàng có tên khách; chỉ người có `finance.read` tải được và mỗi lần tải được ghi audit.

## 9. Điều kiện còn thiếu

- Quy đổi tiền tệ; gán doanh thu theo quảng cáo (UTM, mã theo dõi trên đơn).
- Đọc giá vốn và phí thật từ Shopify, POSCake; Shopify ghi nhân viên bán (quyền `read_users`).
- Báo cáo PDF, Excel nhiều trang tính, gửi báo cáo định kỳ.
- Địa chỉ HTTPS công khai cho webhook và chuyển hướng OAuth; developer token Google Ads, ứng dụng TikTok for Business (từ Giai đoạn 8).
- Mục nhỏ còn lại của Giai đoạn 2: gửi email lời mời, song ngữ vi/en, xoay vòng khóa `VAULT_MASTER_KEY`.

## 10. Phương án rollback

- **Mã nguồn:** quay về commit trước của `main` (`git checkout <commit>`, `pnpm install`, `pnpm build`), rồi chạy lại API và web.
- **Database:** migration chỉ đi tiến.
  - 0031 đến 0033 thêm schema `finance`, bảng, cột của đơn, quyền và chính sách RLS; Sprint 34 không đổi database.
  - Mã cũ vẫn chạy trên database mới.
  - Muốn trả về đúng trạng thái trước thì khôi phục bản `pg_dump` chụp trước khi migrate.
- **Tắt nhanh mà không cần rollback:**
  - Gỡ quyền `finance.read`, `finance.manage` khỏi vai trò để ẩn mọi trang tài chính.
  - Đặt cửa hàng thành “không tính” để bỏ khỏi doanh thu; mở lại kỳ đã xác nhận nếu cần sửa.
