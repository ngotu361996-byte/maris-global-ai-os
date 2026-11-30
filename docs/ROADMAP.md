# Lộ trình phát triển tiếp theo

Lập ở Sprint 50 (cuối Giai đoạn 13), từ các giới hạn đã ghi trong [PROJECT_STATUS.md](../PROJECT_STATUS.md) và báo cáo các giai đoạn.
Thứ tự đề xuất; mục nào làm, làm khi nào do chủ hệ thống quyết định. Mọi mục vẫn theo quy tắc của đặc tả: phê duyệt trước khi
thay đổi Production, tăng ngân sách, cấp thêm quyền.

## Ngay sau đây: Giai đoạn 14 – Release

1. Chủ hệ thống nghiệm thu bản DEMO (trang Nghiệm thu DEMO), ghi kết quả 40 trung tâm.
2. Sửa các trung tâm "Chưa đạt" theo ghi chú nghiệm thu.
3. Số phiên bản đã chốt 1.0.0 (Sprint 51). Phát hành qua Release Server sau khi có phê duyệt rõ ràng, theo
   [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).

## Ưu tiên cao (trước khi dùng rộng)

| Việc | Vì sao |
| --- | --- |
| Ký số bộ cài Windows (Desktop, Worker) | Tránh cảnh báo SmartScreen, chứng minh nguồn gốc |
| Kiểm thử xâm nhập của bên thứ ba | Phần 38 cần đánh giá độc lập |
| Chặn DNS rebinding cho AI Provider giữa lúc kiểm và lúc gọi; CSP web giới hạn script | Hai giới hạn bảo mật còn lại của Sprint 44 |
| Sao lưu liên tục (WAL, point-in-time), chép bản sao lưu ra ngoài tự động, lịch sao lưu trên Windows | Giảm RPO dưới 24 giờ |
| Worker tự cập nhật và chạy như Windows Service | Hiện cập nhật Worker bằng cách cài đè, Worker chạy trong cửa sổ khi đăng nhập |
| Nhiều tiến trình API (tách việc nền theo chu kỳ ra vai trò riêng) | Mở rộng quá một máy chủ |

## Theo trung tâm

| Nhóm | Việc tiếp theo |
| --- | --- |
| AI | Vòng tự cải tiến (Planner → Worker → Grader); sửa từng bước kế hoạch trước khi giao; thứ tự phụ thuộc giữa các bước; AI đọc PDF, Word, Excel, chép lời âm thanh |
| Skill, Workflow, Plugin | Thiết kế Workflow kéo thả; bước Hẹn giờ, Song song, Gộp, Worker, Thông báo, Xử lý lỗi; chữ ký tác giả Skill, Plugin; kho Plugin chung, Plugin có mã chạy trong sandbox |
| Connector | OAuth, MCP Gateway, CLI Adapter |
| Nội dung | Ghép nhiều đoạn video, phụ đề tự động, nhạc nền, AI tạo video và ảnh (tách nền, thay nền, dịch chữ trên ảnh); kiểm định bằng AI, đọc chữ trên ảnh; lưu tệp trên S3/MinIO |
| Meta | Sửa, xóa bài đã đăng; album, story; ẩn, xóa bình luận; tạo chiến dịch, sửa đối tượng quảng cáo |
| Google, YouTube | Phân tích video, bình luận YouTube, danh sách phát; sửa ngân sách Google Ads |
| TikTok | Đăng ảnh, bình luận, TikTok Shop; sửa ngân sách TikTok Ads, giá trị chuyển đổi |
| Website | Gửi sitemap, yêu cầu lập chỉ mục, Core Web Vitals, kiểm tra theo lịch |
| Thương mại | Tạo sản phẩm, xử lý đơn, webhook, ghi lên POSCake; giá vốn đọc từ cửa hàng |
| CRM | Xuất, nhập Excel/CSV; gộp khách trùng; tự giao lead |
| Tài chính | Gán doanh thu cho từng quảng cáo; quy đổi tiền tệ; phí thật từng đơn; xuất PDF, Excel; báo cáo định kỳ qua email |
| AI Development Studio | Kho qua SSH; bộ nhớ đệm thư viện giữa các lần kiểm thử; kiểm thử tự động khi commit; bản xem trước tương tác (mở ứng dụng thật thay vì ảnh chụp) |
| Bản quyền | Cổng thanh toán, tự gia hạn |
| Máy chủ | Registry image dựng sẵn; nhiều máy, Kubernetes |
| Giám sát | Gửi cảnh báo ra ngoài (email, Telegram) |
| DEMO | Sửa danh sách 40 trung tâm trên giao diện; dữ liệu mẫu có ảnh, video; màn hình riêng cho M11, M12, M14, M15, M29, M30 |

## Giới hạn hiện tại

Những giới hạn trên là của bản hiện tại. Danh sách đầy đủ theo từng sprint nằm ở dòng "Giới hạn" của mỗi mục trong
[PROJECT_STATUS.md](../PROJECT_STATUS.md); giới hạn của sprint cũ có thể đã được sprint sau giải quyết.
