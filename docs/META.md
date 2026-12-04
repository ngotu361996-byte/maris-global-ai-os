# Kết nối Facebook và Instagram (Trung tâm Meta)

MARIS kết nối với Meta bằng đăng nhập chính thức (OAuth) qua một Meta App của chính doanh nghiệp. MARIS không dùng cookie, mật khẩu Facebook hay trình duyệt giả lập.

## 1. Tạo Meta App

1. Mở https://developers.facebook.com, đăng nhập bằng tài khoản Facebook quản trị các Page.
2. Chọn **Ứng dụng của tôi → Tạo ứng dụng**, chọn loại **Doanh nghiệp (Business)**, gắn với Business Portfolio của doanh nghiệp.
3. Trong ứng dụng, thêm sản phẩm **Đăng nhập Facebook dành cho doanh nghiệp (Facebook Login for Business)**.
4. Vào **Cài đặt** của sản phẩm đó và thêm vào **URI chuyển hướng OAuth hợp lệ** đúng địa chỉ mà Trung tâm Meta hiển thị. Khi chạy trên máy, địa chỉ là `http://localhost:3000/meta/callback`.
5. Vào **Trường hợp sử dụng (Use cases)** và thêm **Quản lý mọi thứ trên Trang của bạn** và **Quản lý tin nhắn và nội dung trên Instagram**. Ở mỗi mục, bấm **Tùy chỉnh** và thêm các quyền: `pages_manage_posts`, `pages_manage_engagement`, `pages_read_user_content`, `read_insights`, `instagram_content_publish`, `instagram_manage_comments`, `instagram_manage_messages`. Để nhận lead từ quảng cáo, thêm cả trường hợp **Thu thập và quản lý khách hàng tiềm năng (Capture & manage ad leads)** với quyền `leads_retrieval`, `pages_manage_ads`. Thiếu bước này, khi kết nối Facebook sẽ báo **Invalid Scopes**.
6. Vào **Cài đặt ứng dụng → Nâng cao → Bảo mật**, đặt **Ứng dụng gốc hoặc ứng dụng máy tính? (Native or desktop app?)** là **Không**, rồi lưu. Nếu để Có, khi kết nối Facebook sẽ báo **the app is configured as a desktop app**.
7. Vào **Cài đặt ứng dụng → Thông tin cơ bản**. Ghi lại **ID ứng dụng (App ID)**, rồi bấm **Hiển thị** ở **Khóa bí mật của ứng dụng (App Secret)**.

## 2. Nhập vào MARIS

1. Vào **Secret Vault** và thêm một secret tên `meta.app_secret`, giá trị là App Secret. Không dán App Secret vào chat hay vào ô nào khác.
2. Vào **Trung tâm Meta**, nhập App ID rồi bấm **Lưu Meta App**.
3. Bấm **Kết nối Facebook**. Ở trang của Meta, chọn các Page, tài khoản Instagram và tài khoản quảng cáo muốn giao cho MARIS, rồi cho phép.

Nếu Facebook báo **Error validating client secret**, App Secret trong Secret Vault không khớp với App ID: có thể đã dán nhầm Client Token, dính dấu cách, hoặc secret đã bị đặt lại bên Meta. Sao chép lại App Secret (32 ký tự), cập nhật secret `meta.app_secret` rồi kết nối lại.

## 3. Chế độ phát triển và App Review

- Khi ứng dụng ở **chế độ phát triển**, chỉ người có vai trò trong ứng dụng (quản trị viên, nhà phát triển, người thử) đăng nhập được. Họ được cấp mọi quyền mà không cần Meta duyệt. Chế độ này đủ để một doanh nghiệp dùng cho các Page của chính mình.
- Muốn người ngoài ứng dụng đăng nhập, hoặc khi Meta yêu cầu, ứng dụng cần **App Review**, **Business Verification** và **Advanced Access** cho từng quyền. Trung tâm Meta chỉ coi một chức năng là sẵn sàng khi quyền đó thật sự được cấp.

## 4. Đăng bài lên Page và Instagram

1. Vào **Kho thành phẩm**, mở một thành phẩm **đã duyệt** (kiểm định không lỗi).
2. Ở khung **Đăng lên Facebook và Instagram**, chọn Page hoặc tài khoản Instagram đang bật, viết chú thích (ảnh, video) hoặc đường dẫn (bài chữ), rồi chọn **Đăng ngay** hoặc **Hẹn giờ** (khung gợi ý 09:00, 12:00, 20:00).
3. Theo dõi ở **Trung tâm Meta → Lịch đăng bài**. MARIS kiểm tra hàng đợi mỗi 30 giây.

Cách đăng theo loại thành phẩm:

| Thành phẩm | Lên Page | Lên Instagram |
| --- | --- | --- |
| Chữ | Bài viết (kèm đường dẫn nếu có) | Không hỗ trợ |
| Ảnh | Ảnh (tối đa 10 MB) | Ảnh (MARIS đưa ảnh lên Page ở chế độ ẩn để Instagram lấy) |
| Video | Reels 3–90 giây, hoặc Video thường | Reels 3–900 giây |

Hạn mức: tối đa 3 bài mỗi ngày cho mỗi Page hoặc tài khoản, 300 bài mỗi ngày cho cả công ty, tính theo giờ Việt Nam. Mỗi phiên bản chỉ đăng một lần lên mỗi nơi.

Khi gặp lỗi:

- Meta báo lỗi tạm thời: MARIS tự thử lại tối đa 3 lần, cách 5, 10 phút.
- Hết hạn mức API hoặc Meta yêu cầu tạm dừng: bài lùi lại 15 phút, không tính là một lần thử. Quá 24 giờ so với lịch thì dừng.
- Mất kết nối giữa lúc đăng: MARIS **không tự đăng lại** vì bài có thể đã lên. Bài chuyển sang **Lỗi, chờ xử lý** với ghi chú “không rõ bài đã lên chưa”. Hãy mở Page kiểm tra, rồi bấm **Thử lại** nếu chưa có, hoặc **Hủy**.

Bài lỗi nằm ở Lịch đăng bài (lọc **Lỗi, chờ xử lý**) cho đến khi có người xử lý.

## 5. Hộp thư khách hàng (bình luận và tin nhắn)

Trang **Hộp thư khách hàng** (`/inbox`) gom bình luận Facebook, bình luận Instagram, Messenger và tin nhắn Instagram của các Page đang bật.

- **Trả lời**: bài trả lời gửi dưới tên Page. Bình luận được trả lời công khai ngay dưới bình luận đó. Messenger và tin nhắn Instagram chỉ trả lời được trong **24 giờ** sau tin cuối của khách (quy định của Meta).
- **AI gợi ý trả lời**: bấm **AI gợi ý trả lời**, AI của doanh nghiệp (trang AI Provider) viết nháp dựa trên hội thoại. AI không bịa giá, tồn kho hay khuyến mãi, và đề nghị chuyển cho nhân viên khi khách phàn nàn, đòi hoàn tiền hoặc khi không chắc. AI **không tự gửi**: người đọc, sửa rồi bấm Gửi.
- **Hạn mức**: tối đa 2.000 lượt trả lời mỗi ngày cho cả doanh nghiệp. Lượt Meta từ chối không tính. Lượt bị mất kết nối giữa chừng được tính và đánh dấu “không rõ”: hãy kiểm tra trên Facebook trước khi gửi lại.
- **Phân công**: bấm **Nhận xử lý** để giao cho mình, **Đánh dấu xong** khi xong. Khách nhắn thêm thì hội thoại tự mở lại.

### Nhận tin: webhook và đọc dự phòng

Meta báo tin mới qua **webhook**. Webhook chỉ dùng được khi MARIS có **địa chỉ HTTPS công khai** (ví dụ khi chạy trên VPS có tên miền). Khi MARIS chạy trên máy tính ở nhà, Meta không gọi tới được; lúc đó MARIS tự đọc tin mới mỗi 15 phút, vài Page mỗi lượt (`META_INBOX_POLL_MIN`, đặt 0 để tắt). Nút **Đọc tin mới ngay** đọc tất cả ngay lập tức.

Để bật webhook khi đã có địa chỉ công khai:

1. Đặt `PUBLIC_API_URL` trong `.env` là địa chỉ công khai của API (ví dụ `https://api.cuahang.vn`), rồi khởi động lại API.
2. Mở **Hộp thư khách hàng → Cách nhận tin**, sao chép **URL gọi lại** và **Mã xác minh**.
3. Trong Meta App, thêm sản phẩm **Webhook**. Chọn **Page**, nhập URL và mã, đăng ký các trường `feed`, `messages` và `leadgen`. Chọn **Instagram**, đăng ký `comments` và `messages`.
4. Quay lại MARIS, bấm **Bật webhook cho các Page**.

MARIS kiểm tra chữ ký `X-Hub-Signature-256` của mỗi lần Meta gửi bằng App Secret, và mỗi sự kiện chỉ được ghi một lần.

## 6. Khách hàng (CRM) và Lead Ads

Trang **CRM và bán hàng** (`/crm`) gom mọi khách hàng: người gửi biểu mẫu quảng cáo (Lead Ads), người nhắn tin hay bình luận mà nhân viên bấm **Lưu vào CRM** trong Hộp thư, và khách nhập tay.

- **Giai đoạn**: Mới → Đã liên hệ → Có nhu cầu → Đã mua, hoặc Không mua (ghi lý do). Bấm ô đếm phía trên để lọc.
- **Người phụ trách, nhãn, giá trị dự kiến, ghi chú**. Mỗi thay đổi được ghi vào **Lịch sử chăm sóc**, không sửa hay xóa được.
- **Không trùng**: một số điện thoại (viết `+84 912 345 678` hay `0912.345.678` đều là một) hoặc một email chỉ thuộc một khách hàng. Lead mới cùng số hoặc email được ghép vào khách đã có.

Nhận lead từ quảng cáo:

1. Thêm trường hợp sử dụng **Capture & manage ad leads** trong Meta App (mục 1), rồi ở **Trung tâm Meta** bấm **Kết nối lại** để Facebook cấp quyền `leads_retrieval` và `pages_manage_ads`. Tab **Lead Ads** báo khi còn thiếu quyền.
2. Bấm **Đọc lead ngay** ở tab Lead Ads. MARIS lấy các biểu mẫu của Page đang bật và lead của chúng. Sau đó MARIS tự đọc lead mới mỗi 15 phút (`META_LEADS_POLL_MIN`, đặt 0 để tắt).
3. Khi có địa chỉ công khai và đã bật webhook (mục 5, có trường `leadgen`), lead về ngay khi khách gửi biểu mẫu.
4. Tắt ô **Nhận lead** của biểu mẫu nào không muốn đưa vào CRM.

Tên, số điện thoại và email của khách chỉ hiện cho người có quyền xem CRM và không ghi vào nhật ký kiểm toán.

## 7. Quảng cáo và chi tiêu

Trang **Trung tâm quảng cáo** (`/ads`) cho thấy chi tiêu và kết quả của mọi tài khoản quảng cáo đang bật ở Trung tâm Meta.

1. Meta App cần trường hợp sử dụng **Create & manage ads with Marketing API** (cấp `ads_read`, `ads_management`). Nếu trước đây chưa có, thêm rồi bấm **Kết nối lại** ở Trung tâm Meta và bật các tài khoản quảng cáo.
2. Bấm **Đọc Meta ngay** ở Trung tâm quảng cáo. Lần đầu MARIS lấy chiến dịch, nhóm quảng cáo, quảng cáo và số liệu 30 ngày. Sau đó MARIS tự đọc mỗi 30 phút (`META_ADS_POLL_MIN`, đặt 0 để tắt), mỗi lượt một tài khoản.
3. Chọn 7, 14 hoặc 30 ngày và từng tài khoản. Có chi tiêu, hiển thị, nhấp, CTR, CPC, CPM, kết quả (mua + lead + cuộc trò chuyện Messenger), chi phí mỗi kết quả (CPA) và ROAS. Số mua và giá trị mua là **Meta báo cáo**, không phải tiền doanh nghiệp đã nhận.
4. **Cảnh báo và gợi ý**: tài khoản không hoạt động, quảng cáo bị Meta từ chối, chi tiêu hôm nay tăng vọt, CPA tăng, tốn tiền chưa có kết quả, CTR thấp, chiến dịch bật mà không hiển thị. MARIS chỉ báo, không tự sửa.
5. **Tạm dừng / Bật lại / Đổi ngân sách hằng ngày** (người có quyền Quản lý quảng cáo). Tạm dừng và giảm ngân sách gửi Meta ngay. Chủ hoặc quản trị đặt **giới hạn ngân sách hằng ngày** cho mỗi tài khoản: tăng ngân sách vượt giới hạn, hoặc bật lại mục có ngân sách vượt giới hạn, phải chờ chủ hoặc quản trị **Duyệt và gửi Meta**. Khi chưa đặt giới hạn, mọi lần tăng và bật lại đều cần duyệt.
6. Quảng cáo bị Meta từ chối thì sửa và gửi lại trong Trình quản lý quảng cáo của Meta; MARIS không bật lại để né kiểm duyệt.

## 8. Hạn mức

Gói BUSINESS cho 1 tài khoản Facebook, tối đa 100 Page và 100 tài khoản quảng cáo đang bật (đồng bộ được nhiều hơn, bật hay tắt từng cái), 2.000 lượt trả lời khách mỗi ngày, khoảng 15.000 lượt gọi API mỗi ngày, chia theo nhóm như đặc tả Phần 15 nhưng gấp 5 (đặc tả gốc: 20 Page, 10 tài khoản quảng cáo, 3.000 lượt). Đây là giới hạn nội bộ của MARIS, không phải hạn mức hay cam kết của Meta. Khi Meta báo giới hạn, MARIS dừng gọi đúng thời gian Meta yêu cầu.

## 9. Ngắt kết nối

Bấm **Ngắt kết nối** ở Trung tâm Meta. MARIS báo Meta thu hồi quyền và xóa mọi token đã lưu. Có thể gỡ thêm ứng dụng trong **Cài đặt Facebook → Doanh nghiệp tích hợp**.
