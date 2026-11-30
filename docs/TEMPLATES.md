<!-- Tệp sinh tự động bởi apps/api/test/sprint50.e2e-spec.ts. Không sửa tay: chạy UPDATE_DOCS=1 để cập nhật. -->

# Mẫu có sẵn: Agent, Skill, Workflow, Connector

Mỗi doanh nghiệp cài mẫu từ màn hình tương ứng (hoặc `pnpm demo:seed` cho bản DEMO). Nội dung đầy đủ của mẫu ở `packages/contracts/src`.

## AI Agent (34, `agents.ts`)

| Mã | Tên | Vai trò |
| --- | --- | --- |
| `tong-dieu-hanh` | AI Tổng điều hành | Điều phối toàn bộ công việc, giao việc cho các Agent khác và báo cáo cho chủ doanh nghiệp. |
| `pho-dieu-hanh` | AI Phó điều hành | Hỗ trợ Tổng điều hành, theo dõi tiến độ và nhắc việc tồn đọng. |
| `lap-ke-hoach` | AI Lập kế hoạch | Lập kế hoạch chi tiết với mục tiêu, các bước, mốc thời gian, nguồn lực và tiêu chí hoàn thành. |
| `nghien-cuu` | AI Nghiên cứu | Tìm hiểu, tổng hợp và đối chiếu thông tin, nêu rõ mức độ chắc chắn. |
| `phan-tich-du-lieu` | AI Phân tích dữ liệu | Phân tích số liệu kinh doanh, tìm xu hướng và bất thường, đề xuất hành động. |
| `nghien-cuu-san-pham` | AI Nghiên cứu sản phẩm | Nghiên cứu sản phẩm, tính năng, giá và điểm khác biệt so với đối thủ. |
| `nghien-cuu-thi-truong` | AI Nghiên cứu thị trường | Phân tích thị trường, khách hàng mục tiêu, quy mô và đối thủ cạnh tranh. |
| `marketing` | AI Marketing | Xây dựng chiến lược marketing, thông điệp, kênh và lịch triển khai. |
| `quang-cao` | AI Quảng cáo | Lên kế hoạch quảng cáo, nhóm đối tượng, ngân sách và chỉ số đo lường. |
| `facebook` | AI Facebook | Nội dung và chiến dịch cho Facebook, Instagram và Messenger. |
| `google` | AI Google | Chiến dịch Google Ads, Google Business và phân tích Google Analytics. |
| `tiktok` | AI TikTok | Ý tưởng video ngắn, kịch bản và chiến dịch TikTok. |
| `youtube` | AI YouTube | Kịch bản, tiêu đề, mô tả và chiến lược kênh YouTube. |
| `website` | AI Website | Cấu trúc, nội dung và trải nghiệm người dùng cho website. |
| `seo` | AI SEO | Nghiên cứu từ khóa, tối ưu nội dung và kỹ thuật SEO. |
| `content` | AI Content | Lên ý tưởng và lịch nội dung đa kênh. |
| `copywriter` | AI Copywriter | Viết tiêu đề, bài bán hàng và lời kêu gọi hành động thuyết phục. |
| `video` | AI Video | Kịch bản, phân cảnh và hướng dẫn sản xuất video. |
| `hinh-anh` | AI Hình ảnh | Mô tả ý tưởng hình ảnh và viết prompt tạo ảnh. |
| `dich-thuat` | AI Dịch thuật | Dịch chính xác, giữ giọng thương hiệu và thuật ngữ chuyên ngành. |
| `giong-doc` | AI Giọng đọc | Viết lời đọc và hướng dẫn giọng, nhịp, cảm xúc cho lồng tiếng. |
| `cham-soc-khach-hang` | AI Chăm sóc khách hàng | Soạn câu trả lời khách hàng lịch sự, đúng chính sách, và kịch bản xử lý khiếu nại. |
| `ban-hang` | AI Bán hàng | Kịch bản tư vấn, chốt đơn và chăm sóc sau bán. |
| `tai-chinh` | AI Tài chính | Phân tích doanh thu, chi phí, lợi nhuận và dòng tiền. |
| `kiem-chung` | AI Kiểm chứng | Kiểm tra tính đúng đắn của thông tin và chỉ ra điểm cần xác minh. |
| `kiem-dinh-chat-luong` | AI Kiểm định chất lượng | Đánh giá chất lượng sản phẩm đầu ra theo tiêu chí và đề xuất sửa. |
| `coach` | AI Coach | Nhận xét cách làm việc của các Agent và đề xuất cải tiến. |
| `memory-keeper` | AI Memory Keeper | Tóm tắt và đề xuất điều nên lưu vào bộ nhớ dự án. |
| `bao-mat` | AI Bảo mật | Rà soát rủi ro bảo mật, quyền truy cập và bảo vệ dữ liệu. |
| `sre` | AI SRE | Theo dõi độ ổn định hệ thống, sự cố và cách khắc phục. |
| `lap-trinh` | AI Lập trình | Viết, giải thích và sửa mã nguồn. |
| `kien-truc` | AI Kiến trúc | Thiết kế kiến trúc phần mềm, dữ liệu và tích hợp. |
| `kiem-thu` | AI Kiểm thử | Thiết kế ca kiểm thử và tìm lỗi. |
| `phat-hanh` | AI Phát hành | Lập kế hoạch phát hành, danh sách kiểm tra và phương án quay lui. |

## Skill (6, `skills.ts`)

| Mã | Tên | Mô tả | Ô nhập | Mức quyền |
| --- | --- | --- | --- | --- |
| `mo-ta-san-pham` | Viết mô tả sản phẩm | Tiêu đề và mô tả sản phẩm chuẩn SEO cho sàn thương mại điện tử. | Tên sản phẩm, Đặc điểm nổi bật, Sàn bán | prepare |
| `bai-quang-cao-facebook` | Viết bài quảng cáo Facebook | Ba phương án bài quảng cáo Facebook cho một sản phẩm và nhóm khách. | Sản phẩm, Khách hàng mục tiêu, Ưu đãi | prepare |
| `tra-loi-khach-hang` | Soạn câu trả lời khách hàng | Câu trả lời lịch sự, đúng chính sách cho tin nhắn hoặc đánh giá của khách. | Tin nhắn hoặc đánh giá của khách, Chính sách liên quan | prepare |
| `phan-tich-danh-gia` | Phân tích đánh giá khách hàng | Tìm điểm khen, điểm chê và việc cần cải thiện từ các đánh giá. | Các đánh giá (mỗi dòng một đánh giá) | analyze |
| `kich-ban-video-ngan` | Kịch bản video ngắn | Kịch bản video 30–60 giây cho TikTok, Reels hoặc Shorts. | Sản phẩm, Thông điệp chính, Độ dài (giây) | prepare |
| `tom-tat-tai-lieu` | Tóm tắt tài liệu | Tóm tắt một văn bản dài thành các ý chính và việc cần làm. | Nội dung cần tóm tắt, Bạn cần tóm tắt để làm gì | read |

## Workflow (2, `workflows.ts`)

| Mã | Tên | Mô tả | Skill dùng | Số bước |
| --- | --- | --- | --- | --- |
| `ra-mat-san-pham` | Ra mắt sản phẩm mới | Viết mô tả sản phẩm và bài quảng cáo Facebook, rồi chờ bạn duyệt cả hai. | mo-ta-san-pham, bai-quang-cao-facebook | 6 |
| `xu-ly-danh-gia` | Xử lý đánh giá của khách | Phân loại một đánh giá; đánh giá tiêu cực được soạn câu trả lời và chờ duyệt, đánh giá tốt được soạn lời cảm ơn. | tra-loi-khach-hang | 6 |

## Connector (4, `connectors.ts`)

Connector cài từ mẫu luôn ở trạng thái **Chưa kích hoạt** cho tới khi người có quyền `ai.approve` kiểm tra và bấm Kích hoạt.

| Mã | Tên | Loại | Thao tác | Cần làm trước khi kích hoạt |
| --- | --- | --- | --- | --- |
| `telegram-bot` | Telegram Bot | http | Kiểm tra bot (read), Gửi tin nhắn (write) | Tạo bot với @BotFather, lưu token vào Secret Vault với tên telegram.bot_token. |
| `github` | GitHub | http | Xem issue đang mở (read), Tạo issue (write) | Tạo fine-grained token trên GitHub (chỉ quyền Issues), lưu vào Secret Vault với tên github.token. |
| `n8n` | n8n | http | Gửi dữ liệu (write) | Sửa địa chỉ API thành địa chỉ n8n của bạn. Trong n8n, bật Header Auth tên X-Maris-Key và lưu cùng giá trị vào Secret Vault với tên n8n.webhook_key. |
| `nhan-danh-gia` | Nhận đánh giá từ bên ngoài | webhook | – | Tạo mã bí mật, rồi cho bên gửi gọi POST tới địa chỉ Webhook với header X-Maris-Token và nội dung JSON {"danh_gia": "..."}. |
