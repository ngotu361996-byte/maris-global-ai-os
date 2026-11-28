# Báo cáo nghiệm thu Giai đoạn 8 – Multi-Platform

Ngày: 2026-11-28 · Sprint 26–30 · PR #34, #35, #36, #37, #38 (đã merge) và PR Sprint 30

Mẫu theo đặc tả Phần 41: Mục tiêu, Phạm vi, Danh sách nhiệm vụ, Mã nguồn, Kiểm thử, Tiêu chí nghiệm thu, Báo cáo, Rủi ro, Điều kiện còn thiếu, Phương án rollback.

## 1. Mục tiêu

Theo đặc tả, Giai đoạn 8 đưa MARIS ra ngoài Meta: Google, YouTube, TikTok, Shopify, POSCake, website, quảng cáo đa nền tảng và lịch xuất bản chung. Cụ thể là:

- Kết nối Google bằng OAuth của Google Cloud project doanh nghiệp; đăng video YouTube trong hạn mức (Phần 16, M18, M20).
- Kết nối TikTok, đăng video và đọc số liệu (Phần 17, M19).
- Đọc và quản lý sản phẩm, tồn kho, đơn hàng Shopify và POSCake (Phần 18, M22, M26).
- Đọc số liệu website từ Google Analytics 4 và Search Console, kiểm tra website (Phần 16, 18, M21).
- Xem quảng cáo Meta, Google Ads, TikTok Ads cạnh nhau (Phần 16, 17, 19, M23).
- Một lịch xuất bản chung cho mọi nền tảng (M16).

## 2. Phạm vi

Có trong giai đoạn này:

- **Trung tâm Google và YouTube** (Sprint 26, M18, M20):
  - OAuth với Google Cloud project của doanh nghiệp, Client secret trong Secret Vault, refresh token niêm phong.
  - Một cổng gọi Google (`GoogleApiService`) cho mọi dịch vụ: lấy access token, giữ hạn mức YouTube trong ngày theo giờ Thái Bình Dương, dừng khi Google yêu cầu, ghi mọi lượt gọi.
  - Đăng video và Shorts lên kênh YouTube theo lịch, tải lên tiếp tục được, hẹn giờ công khai.
- **Trung tâm TikTok** (Sprint 27, M19):
  - Login Kit với PKCE; Direct Post khi TikTok đã duyệt ứng dụng, không thì gửi vào hộp nháp.
  - Đọc số liệu tài khoản và video; tuân thủ hướng dẫn UX của TikTok khi đăng.
- **Shopify và POSCake** (Sprint 28, M22, M26):
  - Sản phẩm, SKU, tồn theo kho, đơn hàng; ghép người mua vào CRM.
  - Sửa giá và tồn trên Shopify có kiểm tra xung đột; POSCake chỉ đọc.
- **Website và SEO** (Sprint 29, M21):
  - GA4 và Search Console chỉ đọc, 180 ngày số liệu, top trang, nguồn, từ khóa, sitemap.
  - Kiểm tra website: trang lỗi, liên kết hỏng, trang chậm, thẻ SEO; chặn địa chỉ mạng nội bộ.
- **Google Ads và TikTok Ads** (Sprint 30, M23):
  - Google Ads API qua cổng Google, developer token trong Secret Vault, tài khoản con của MCC.
  - TikTok Marketing API với ứng dụng TikTok for Business của doanh nghiệp, mã dài hạn niêm phong.
  - Chiến dịch và 30 ngày số liệu, đọc mỗi giờ; chỉ đọc.
  - Báo cáo đa nền tảng: Meta, Google Ads, TikTok Ads theo nền tảng và loại tiền; CTR, CPC, CPM, CPA, ROAS; cảnh báo.
- **Lịch xuất bản chung** (Sprint 30, M16):
  - Bài Facebook, Instagram, YouTube, TikTok đã lên lịch hoặc đã đăng, theo ngày của thị trường.
  - Mỗi nền tảng chỉ hiện với quyền đọc của nó.

Không có trong giai đoạn này:

- Sửa ngân sách, trạng thái hay tạo chiến dịch trên Google Ads và TikTok Ads (Meta có từ Giai đoạn 7).
- Đọc giá trị chuyển đổi TikTok Ads; số liệu theo nhóm quảng cáo hay quảng cáo của Google và TikTok.
- Sửa hay kéo thả bài trên lịch xuất bản chung (sửa ở trung tâm từng nền tảng).
- Tạo hay xóa sản phẩm, xử lý đơn hàng, ghi lên POSCake; webhook của Shopify.
- Gửi sitemap, yêu cầu lập chỉ mục, Core Web Vitals.
- Đối chiếu doanh thu thật với chuyển đổi do nền tảng báo (Giai đoạn 9).

## 3. Danh sách nhiệm vụ

| Sprint | Nội dung | PR |
| --- | --- | --- |
| 26 | Trung tâm Google, đăng YouTube, hạn mức YouTube (M18, M20) | #34 |
| 27 | Trung tâm TikTok, Direct Post, hộp nháp, số liệu (M19) | #35 |
| 28 | Shopify và POSCake, so sánh SKU (M22, M26) | #36, #37 |
| 29 | Website, GA4, Search Console, kiểm tra website (M21) | #38 |
| 30 | Google Ads, TikTok Ads, báo cáo đa nền tảng, lịch xuất bản chung (M23, M16) | Sprint 30 |

## 4. Mã nguồn

- **API:**
  - `apps/api/src/google/` (cổng Google, YouTube)
  - `apps/api/src/tiktok/` (cổng TikTok, đăng bài)
  - `apps/api/src/commerce/` (Shopify, POSCake)
  - `apps/api/src/web/` (GA4, Search Console, kiểm tra website)
  - `apps/api/src/ads/` (Google Ads, TikTok Ads, báo cáo đa nền tảng, lịch xuất bản)
- **Hợp đồng dữ liệu (Zod):** `packages/contracts/src/google.ts`, `tiktok.ts`, `commerce.ts`, `web.ts`, `ads-multi.ts`
- **Migration:** `packages/db/migrations/0026` đến `0030`
- **Web:** `/google`, `/youtube`, `/tiktok`, `/shopify`, `/poscake`, `/website`, `/ads/all`, `/calendar` và các trang callback

## 5. Kiểm thử

Lệnh `pnpm build && pnpm typecheck && pnpm test` cho kết quả:

- 356 test của API qua (48 bộ), gồm 9 test e2e và 6 test đơn vị mới của Sprint 30.
- 10 test của Worker, 5 của SDK, 2 của DB qua.

Mọi test e2e chạy với máy chủ giả của Google, TikTok, Shopify, POSCake và website trên máy, không gọi dịch vụ thật. Những điều Sprint 30 có test:

- **Google Ads:**
  - Thiếu secret, developer token sai: báo lỗi quyền, kết nối Google vẫn hoạt động.
  - Liệt kê tài khoản, kể cả tài khoản con của MCC; tài khoản bị khóa được bỏ qua; MCC không thêm được.
  - Tài khoản con chỉ đọc được qua `login-customer-id`; đọc theo trang (`nextPageToken`); khoảng 30 ngày.
  - Ngân sách và chi tiêu từ micros đúng; Google báo giới hạn thì dừng và ghi lỗi trên tài khoản.
- **TikTok Ads:**
  - Chưa có ứng dụng thì báo; `state` sai hoặc dùng lại bị từ chối; mã truy cập không lưu dạng thường.
  - Mã nhà quảng cáo và chiến dịch 19 chữ số giữ đúng; chiến dịch đã xóa bị bỏ.
  - Lượt gọi ghi không có App secret; mã hết hiệu lực thì đánh dấu cần kết nối lại.
  - Ngắt kết nối thì xóa mã và bỏ các tài khoản của nó.
- **Báo cáo:**
  - Theo nền tảng và loại tiền, gồm số Meta; CTR, CPC, CPM, CPA, ROAS đúng; lọc theo nền tảng; chỉ 7, 14, 30 ngày.
  - Cảnh báo chi tiêu không có chuyển đổi, tài khoản không đọc được; quy tắc cảnh báo có test đơn vị.
  - Tắt hay gỡ tài khoản thì không còn trong báo cáo; mọi thay đổi ghi audit.
- **Lịch xuất bản:**
  - Gộp đủ bốn nền tảng, ngày theo giờ Việt Nam (18:30 UTC ngày 10 là ngày 11), bỏ bài đã hủy.
  - Thành viên không có quyền nền tảng thì không thấy bài; khoảng ngày sai hoặc quá 62 ngày bị từ chối.
- **RLS:** tenant khác không thấy tài khoản, chiến dịch, số liệu, đăng nhập TikTok; trình đọc nền chỉ liệt kê tài khoản, không sửa được tài khoản của tenant khác.

Đã thử thật trên máy chủ doanh nghiệp (Windows 10):

- Sprint 26: kết nối Google, kênh YouTube, đăng video.
- Sprint 27: kết nối TikTok.
- Sprint 28: kết nối Shopify, đồng bộ sản phẩm và tồn, sửa giá.
- Sprint 29 (2026-11-28): thêm 2 website, kiểm tra website, liên kết thuộc tính GA4 (chưa có số liệu vì chưa gắn thẻ GA4).
- Sprint 30: chờ developer token Google Ads và ứng dụng TikTok for Business.

Ảnh chụp: `screenshots/sprint26/` đến `screenshots/sprint30/` trong thư mục dự án.

## 6. Tiêu chí nghiệm thu

| Tiêu chí | Kết quả |
| --- | --- |
| Tích hợp qua API chính thức và OAuth, không cookie hay trình duyệt giả lập (Phần 14, 16, 17) | Đạt |
| Ứng dụng và secret của chính doanh nghiệp, secret trong Secret Vault, token niêm phong | Đạt |
| Tôn trọng hạn mức và yêu cầu dừng của từng nền tảng, ghi mọi lượt gọi | Đạt |
| YouTube: đăng video, Shorts, hẹn giờ trong hạn mức ngày (Phần 16) | Đạt |
| TikTok: đăng theo quy định UX, số liệu tài khoản và video (Phần 17) | Đạt. Direct Post cần TikTok duyệt ứng dụng |
| Shopify, POSCake: sản phẩm, tồn, đơn, CRM (Phần 18) | Đạt. POSCake chỉ đọc |
| GA4, Search Console, kiểm tra website (Phần 16, 18) | Đạt. Chỉ đọc |
| Quảng cáo đa nền tảng: chi tiêu, CTR, CPC, CPM, CPA, ROAS theo nền tảng (Phần 19) | Đạt. Không cộng các loại tiền khác nhau |
| Phân biệt chuyển đổi do nền tảng báo với doanh thu thực (Phần 19) | Đạt. Ghi rõ trên giao diện |
| Quản lý ngân sách Google Ads, TikTok Ads | Chưa. Chỉ đọc; Meta có duyệt ngân sách từ Giai đoạn 7 |
| Lịch xuất bản chung (M16) | Đạt. Chỉ xem, sửa ở trung tâm từng nền tảng |
| Dữ liệu tenant tách biệt | Đạt. FORCE RLS trên mọi bảng mới |

## 7. Báo cáo

Giai đoạn 8 nối MARIS với Google (YouTube, GA4, Search Console, Google Ads), TikTok (đăng bài và TikTok Ads), Shopify, POSCake và website của doanh nghiệp. Mỗi nền tảng dùng ứng dụng và secret của chính doanh nghiệp, đi qua một cổng gọi có ghi nhật ký và tôn trọng hạn mức. Người quản lý xem quảng cáo của ba nền tảng trên một trang và mọi bài đã lên lịch trên một lịch. Những gì MARIS ghi ra ngoài (video, bài TikTok, giá và tồn Shopify) đều kiểm tra trước, chống gửi trùng và ghi audit; Google Ads và TikTok Ads hiện chỉ đọc.

## 8. Rủi ro

- **Developer token Google Ads:** token mới chỉ dùng với tài khoản thử; muốn đọc tài khoản thật cần Google duyệt mức Basic Access. Chưa duyệt thì MARIS báo `DEVELOPER_TOKEN_NOT_APPROVED`.
- **TikTok for Business:** ứng dụng cần TikTok duyệt; địa chỉ chuyển hướng có thể phải là HTTPS, nên máy chỉ có `localhost` có thể cần tên miền hoặc đường hầm.
- **Mã TikTok Ads:** mã dài hạn mất hiệu lực khi người dùng thu hồi; MARIS đánh dấu và cần Kết nối lại.
- **Số liệu quảng cáo:** nền tảng sửa số các ngày gần đây; MARIS đọc lại 30 ngày mỗi lần nên số cũ hơn 30 ngày không được cập nhật. Ngày theo múi giờ tài khoản, có thể lệch một ngày với giờ Việt Nam.
- **Hạn mức YouTube:** 10.000 đơn vị mỗi ngày, khoảng 6 video; cần xin Google tăng nếu đăng nhiều.
- **Cảnh báo theo quy tắc:** có thể báo nhầm với chiến dịch mới; người vẫn phải xem.

## 9. Điều kiện còn thiếu

- Quản lý ngân sách và trạng thái Google Ads, TikTok Ads có duyệt như Meta.
- Giá trị chuyển đổi TikTok Ads; số liệu theo nhóm quảng cáo và quảng cáo; đối chiếu doanh thu thật (Giai đoạn 9).
- Sửa bài, kéo thả trên lịch xuất bản chung.
- Webhook Shopify, ghi POSCake, gửi sitemap, Core Web Vitals.
- Địa chỉ HTTPS công khai cho webhook và chuyển hướng OAuth.
- Mục nhỏ còn lại của Giai đoạn 2: gửi email lời mời, song ngữ vi/en, xoay vòng khóa `VAULT_MASTER_KEY`.

## 10. Phương án rollback

- **Mã nguồn:** quay về commit trước của `main` (`git checkout <commit>`, `pnpm install`, `pnpm build`), rồi chạy lại API và web.
- **Database:** migration chỉ đi tiến.
  - 0026 đến 0030 thêm schema, bảng, cột, quyền, chỉ mục và chính sách RLS.
  - Mã cũ vẫn chạy trên database mới.
  - Muốn trả về đúng trạng thái trước thì khôi phục bản `pg_dump` chụp trước khi migrate.
- **Tắt nhanh mà không cần rollback:**
  - Gỡ tài khoản ở từng trung tâm; ngắt kết nối Google, TikTok, TikTok Ads.
  - Đặt `YOUTUBE_UPLOADER_ENABLED=false`, `TIKTOK_PUBLISHER_ENABLED=false`, `COMMERCE_SYNC_MIN=0`, `WEB_SYNC_HOURS=0`, `ADS_SYNC_MIN=0` để thôi chạy nền.
  - Gỡ quyền `google.publish`, `tiktok.publish`, `commerce.write`, `ads.manage` khỏi vai trò.
