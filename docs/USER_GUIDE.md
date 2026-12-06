# Hướng dẫn sử dụng MARIS

Dành cho chủ doanh nghiệp và nhân viên dùng MARIS hằng ngày. Người cài đặt, quản trị máy chủ xem [Hướng dẫn quản trị](ADMIN_GUIDE.md).
Muốn thử trước trên dữ liệu mẫu, xem [Bản DEMO](DEMO.md).

## 1. Đăng nhập và màn hình chính

- Mở địa chỉ MARIS (ví dụ `http://localhost:3000` hoặc tên miền công ty), đăng nhập bằng email và mật khẩu.
  Lần đầu cài, chọn **Khởi tạo chủ hệ thống** để tạo tài khoản Owner (chỉ làm được một lần).
- Bật xác thực 2 lớp (MFA) cho tài khoản Owner và Quản trị: ứng dụng Google Authenticator hoặc tương tự.
- Màn hình có 5 vùng:
  - **Thanh trên**: ô tìm lệnh, ô chọn **doanh nghiệp** (mỗi doanh nghiệp là một tenant riêng, dữ liệu tách hẳn nhau),
    nút Sáng/Tối, nút **Dừng khẩn cấp**, Đăng xuất.
  - **Thanh bên trái**: các trung tâm, chia nhóm Điều hành, AI, Nội dung, Kênh, Bán hàng, Tài chính, Dữ liệu, Phát triển, Hạ tầng, Hệ thống.
    Mục ghi "Chưa có" là chưa có màn hình riêng.
  - **Giữa**: trung tâm đang mở.
  - **Bên phải**: khung AI Chat dùng ở mọi trang.
  - **Dưới**: công việc đang chạy, số việc chờ duyệt, cảnh báo ngân sách.
- Bạn chỉ thấy và làm được những gì vai trò của bạn cho phép (Owner, Quản trị, Quản lý, Thành viên hoặc vai trò riêng).

## 2. Nguyên tắc an toàn

- **Không dán API key, mật khẩu vào chat hay ô ghi chú.** Key chỉ nhập ở **Secret Vault**; MARIS không bao giờ hiện lại giá trị.
- Việc có rủi ro (đăng bài, đổi ngân sách quảng cáo, giao việc cho AI, phát hành phiên bản) đều **chờ người có quyền duyệt**.
- **Dừng khẩn cấp** dừng ngay mọi AI và công việc AI của doanh nghiệp. Người có quyền phê duyệt bấm "Bật lại AI" để chạy lại.
- Màn hình không có số giả: chưa kết nối nguồn dữ liệu thì ghi "Chưa kết nối".
- Mọi thao tác thay đổi dữ liệu được ghi vào **Nhật ký kiểm toán**.

## 3. Điều hành

| Trung tâm | Dùng để |
| --- | --- |
| **Tổng quan** (M01) | Số liệu tháng này: doanh thu, lợi nhuận, chi quảng cáo, đơn hàng, nội dung, khách chờ, AI đang chạy, hạn mức API, máy chủ, cảnh báo. Mỗi ô chỉ hiện với người có quyền |
| **Nghiệm thu DEMO** | Thử và ghi kết quả 40 trung tâm ([DEMO.md](DEMO.md)) |
| **AI Tổng điều hành** (M02) | Ra lệnh bằng lời; AI lập kế hoạch chia thành các việc cho Agent; bạn xem, sửa, chấp nhận hoặc bỏ |
| **Giao việc** (M07) | Giao việc cho AI với mục tiêu, phạm vi, tiêu chí hoàn thành, ngân sách. Việc chờ duyệt rồi mới chạy; tạm dừng, chạy tiếp, hủy |

## 4. AI

1. **Secret Vault**: lưu API key, ví dụ tên `openai.api_key`.
2. **AI Provider** (M04): Thêm AI, chọn loại (OpenAI, Claude, Gemini, Ollama, tương thích OpenAI), chọn key, bấm **Chọn model** rồi **Thử**.
   AI trên cùng là AI chính, các AI sau là dự phòng khi AI chính lỗi. Đặt ngân sách tháng để chặn chi phí.
3. **Chat AI** (M03): hỏi đáp, đính kèm tệp, nhập bằng giọng nói; **Hội đồng AI** cho nhiều model cùng bàn rồi tổng hợp.
4. **AI Agent** (M05): cài 34 Agent mẫu (Tổng điều hành, Nghiên cứu, Viết nội dung, Chăm sóc khách hàng…), chỉnh vai trò, model, mức quyền.
5. **Skill**: quy trình mẫu có ô nhập (ví dụ viết bài bán hàng); chạy thử với ngân sách.
6. **Bộ nhớ và kiến thức** (M06): dự án và ghi nhớ (giọng văn, sản phẩm, chính sách) để AI dùng khi trả lời.
7. **Trung tâm Plugin** (M33, M34): cài gói Skill, Workflow, Connector đã kiểm tra.

## 5. Nội dung

| Trung tâm | Dùng để |
| --- | --- |
| **Kho nội dung gốc** (M09) | Tải lên ảnh, video, âm thanh, tài liệu; xếp thư mục; ghi quyền sử dụng (tự làm, được cấp phép…) |
| **Kho thành phẩm** (M10–M15, M30) | Bài viết, ảnh, video, quảng cáo theo phiên bản. Trong một thành phẩm: AI viết phiên bản mới (M13), tạo cỡ ảnh cho từng kênh (M12), xử lý video bằng FFmpeg trên Worker (M11), giọng đọc AI (M14), **kiểm định chính sách** trước khi đăng (M30), gửi duyệt, duyệt hoặc trả lại (M15) |
| **Lịch xuất bản** (M16) | Xem bài đã lên lịch và đã đăng của mọi kênh theo tuần, tháng |

Chỉ thành phẩm **đã duyệt** và kiểm định không lỗi mới đăng được lên kênh.

**Sửa ảnh bằng AI** (trong Kho nội dung gốc, khi chọn một ảnh): chọn công thức (ví dụ *Ảnh sàn thương mại chuẩn*: tách nền,
nền trắng, phóng to nếu ảnh nhỏ, vuông 1:1), bấm **Lập kế hoạch và xem trước**. Máy Worker có Media AI làm một bản xem trước nhỏ.
Người có quyền duyệt nội dung xem rồi bấm **Duyệt và sửa ảnh thật** (hoặc **Từ chối**, ghi lý do). Ảnh đã sửa là một thành phẩm
bản nháp, duyệt như mọi nội dung. Cần một máy Worker đã cài Media AI ([WORKER.md](WORKER.md#media-ai-sửa-ảnh-bằng-ai)).

**Đặt sản phẩm lên ảnh nền có sẵn**: cũng trong **Sửa ảnh bằng AI**, ở ô **Công thức** chọn *Đặt sản phẩm lên ảnh nền có sẵn*, rồi
chọn **Ảnh nền** (một ảnh khác đã tải lên Kho nội dung gốc, ví dụ mặt bàn gỗ, kệ, phông vải), kéo **Cỡ sản phẩm**, chọn **Vị trí**
và để ô **Bóng đổ** nếu muốn có bóng mềm. Máy tách nền ảnh sản phẩm rồi đặt lên ảnh nền; sản phẩm được giữ nguyên, AI không vẽ
lại. Ảnh kết quả có cỡ của ảnh nền. Vẫn qua bản xem trước và duyệt như các công thức khác.

**Thêm chữ quảng cáo**: cũng trong **Sửa ảnh bằng AI**, ở ô **Công thức** chọn *Thêm chữ quảng cáo (tiêu đề, giá, lời kêu gọi)*,
rồi gõ **Tiêu đề** (bắt buộc), **Dòng phụ**, **Giá**, **Lời kêu gọi** (thành một nút, ví dụ "Mua ngay"). Chọn **Mẫu** (dải màu ở
dưới, dải màu ở trên, hoặc chữ trên ảnh với phía dưới tối dần), **Logo** (một ảnh khác trong kho, không bắt buộc) và màu. Ở
**Cỡ ảnh**, không tích ô nào là giữ cỡ gốc; tích từ hai cỡ trở lên (tối đa 5) thì mỗi cỡ ra một ảnh riêng, mỗi ảnh có bản xem
trước và được duyệt riêng. Chữ được in đúng như bạn gõ, có dấu tiếng Việt; AI không vẽ chữ và không sửa ảnh.
Vẫn qua bản xem trước và duyệt như các công thức khác.

**AI sửa ảnh theo lời mô tả (trả tiền theo lần)**: khi chọn một ảnh trong Kho nội dung gốc, ở khung này gõ điều cần sửa (ví dụ
"Đổi nền thành mặt bàn gỗ sáng, giữ nguyên sản phẩm"), chọn **Kiểu AI**, **Chất lượng** và **Cỡ ảnh mới**, rồi bấm **Cho AI vẽ
lại**. Ảnh và lời mô tả được gửi tới OpenAI qua AI Provider của công ty; mỗi lần bấm đều tốn tiền, nên hãy thử với chất lượng
*Thấp* trước. Ảnh mới nằm trong Kho thành phẩm ở trạng thái nháp, có thẻ `ai-image`; ảnh gốc không đổi. AI có thể vẽ sai chi tiết
sản phẩm, chữ và logo, nên xem kỹ trước khi duyệt. Cần quyền tạo nội dung bằng AI và một AI Provider loại OpenAI đang bật.

**AI dịch chữ trong ảnh**: cũng ở khung đó, ô **Việc cần làm** chọn *Dịch chữ trong ảnh sang ngôn ngữ khác*, chọn **Dịch sang**,
gõ các chữ cần **giữ nguyên** (tên thương hiệu, mã hàng) rồi bấm **Cho AI dịch chữ**. AI viết lại chữ trong ảnh bằng ngôn ngữ
đích và cố giữ nguyên phần còn lại; số, giá, đơn vị được giữ. Mỗi ngôn ngữ là một lần trả tiền. Hãy đọc lại từng dòng chữ và so
sản phẩm với ảnh gốc trước khi duyệt.

**AI xóa vật thừa**: cũng ở khung đó, ô **Việc cần làm** chọn *Xóa vật thừa trong vùng khoanh*. Kéo chuột trên ảnh để khoanh sát
vật cần xóa (tối đa 5 vùng, bấm **Bỏ vùng** nếu khoanh nhầm), có thể gõ tên vật cần xóa, rồi bấm **Cho AI xóa vật thừa**. AI chỉ
vẽ lại bên trong các vùng khoanh và lấp bằng nền xung quanh. Ảnh mới là thành phẩm nháp; ảnh gốc không đổi.

**Phụ đề** (trong Kho nội dung gốc, khi chọn một video hoặc âm thanh): chọn ngôn ngữ người nói (hoặc *Tự nhận biết*), bấm
**Tạo phụ đề từ lời nói**; máy Worker có Media AI nghe và tạo phụ đề có thời điểm. Hoặc **Nhập tệp SRT/VTT** có sẵn. Phụ đề
sẵn sàng thì **Sửa** từng dòng (chữ, thời điểm), **Tải SRT/VTT**, hoặc **AI dịch** sang ngôn ngữ khác (bản dịch là phụ đề mới,
dùng AI Provider của doanh nghiệp, tính vào ngân sách AI). Trong **Xử lý video**, chọn **In phụ đề lên video** cùng cỡ chữ và vị
trí; phụ đề tự khớp với đoạn video được cắt.

**Che chữ cũ trên video** (trong Xử lý video): khi video gốc đã có sẵn chữ in trên hình (phụ đề tiếng nước ngoài, tên kênh), bấm
**Chọn vùng che**, bấm **Xem video** để tua tới chỗ có chữ, rồi bấm **Vẽ vùng** và kéo chuột quanh chữ đó (tối đa 12 vùng); hoặc
bấm **Thêm dải phụ đề dưới**. Mỗi vùng chọn **Làm mờ** hoặc **Phủ màu**. Phụ đề mới được in lên trên vùng đã che, nên đặt phụ đề
mới cùng vị trí với chữ cũ là gọn nhất.

**AI tự tìm chữ cũ**: bấm nút này để máy Worker xem video và tự chọn các vùng có chữ in sẵn (mất khoảng nửa phút). Các vùng
tìm được hiện ngay trên hình: bỏ vùng không cần che (AI chọn cả chữ in trên sản phẩm nếu nó đứng yên), sửa cách che, hoặc vẽ
thêm. Mỗi vùng AI tìm được phủ sẵn bằng **màu nền quanh chữ** (một dải màu đặc, che sạch chữ cũ); đổi màu hoặc đổi sang Làm mờ
nếu muốn. Khi có vùng che và đã chọn phụ đề, mục **Vị trí** có thêm **Đè lên vùng che**: phụ đề mới nằm đúng chỗ chữ cũ và **tự
co cỡ chữ từng dòng** cho vừa vùng che: dòng ngắn giữ cỡ đã chọn, dòng dài nhỏ lại (không nhỏ hơn một nửa cỡ đã chọn). Cần máy
Worker đã cài Media AI (`pnpm worker media-ai setup`).

**Chia cảnh video**: ở **Xử lý video**, bấm **Chia cảnh**. Máy Worker (cần FFmpeg) tìm các chỗ video chuyển cảnh và hiện ảnh của
từng cảnh kèm thời điểm. Bấm một cảnh để giữ riêng cảnh đó; bấm thêm một cảnh khác để giữ từ cảnh này đến cảnh kia. Ô **Cắt từ** và
**Đến** tự điền theo, vẫn sửa tay được. Tối đa 24 cảnh; cảnh ngắn hơn 1 giây được gộp vào cảnh bên cạnh. Bảng ảnh các cảnh được lưu
thành một mục ảnh nháp trong kho thành phẩm.

**Làm bản theo ngôn ngữ (tự động)**: ở **Xử lý video**, chọn ngôn ngữ (mặc định Tiếng Việt), để ô **Lồng tiếng** nếu muốn có
giọng đọc, rồi bấm **Làm bản tự động**. MARIS tự làm lần lượt: máy Worker nghe lời nói thành phụ đề, AI dịch, giọng đọc AI đọc theo
từng dòng. Phụ đề đã có được dùng lại. Xong thì phụ đề và giọng đọc được chọn sẵn trong biểu mẫu; xem lại, chọn "Thay hẳn tiếng gốc"
nếu cần, rồi mới bấm xử lý video. Dịch và lồng tiếng là các lần gọi AI có tính phí. Bước nào lỗi thì hiện lý do; sửa xong bấm
**Làm lại**.

**Dựng video từ nhiều đoạn**: ở trang **Kho nội dung gốc**, mở khung **Dựng video từ nhiều đoạn**, bấm **+ Thêm đoạn**, chọn
video và gõ **Từ**, **Đến** (dạng phút:giây; để trống là lấy từ đầu, tới hết). Các đoạn được nối theo thứ tự từ trên xuống, dùng
nút mũi tên để đổi thứ tự; tối đa 12 đoạn, tổng không quá 10 phút. Chọn khung hình, và nếu muốn thì chọn **Nhạc nền** là một tệp âm
thanh hoặc một video đã tải lên kho, video thì chỉ lấy phần tiếng (nhạc tự lặp khi ngắn hơn video và nhỏ dần ở cuối), chỉnh âm lượng nhạc và tiếng gốc, rồi bấm **Dựng video**.
Máy Worker có FFmpeg làm việc này; video mới nằm ở kho thành phẩm, trạng thái Nháp, chờ duyệt như mọi thành phẩm. Worker phải là bản mới
(cập nhật MARIS rồi chạy lại Worker).

**Chuyển cảnh và chữ trên video dựng**: trong khung dựng video, ô **Chuyển cảnh giữa các đoạn** chọn "Mờ dần sang đoạn sau" để
mỗi chỗ nối mờ dần trong nửa giây (mỗi đoạn khi đó cần dài ít nhất 1 giây). Bấm **+ Thêm chữ** để in chữ lên video, tối đa 3 dòng:
gõ chữ, chọn lúc hiện (mở đầu video, cuối video làm lời kêu gọi, hoặc suốt video), vị trí (trên, giữa, dưới) và số giây. Chữ màu
trắng viền đen, tự xuống dòng cho vừa khung. Worker bản cũ không nhận việc có chuyển cảnh hay chữ; danh sách bên dưới sẽ ghi rõ
"Worker cần cập nhật".

**Chống rung và chỉnh màu**: trong **Xử lý video**, đánh dấu **Chống rung** cho video quay cầm tay bị rung; hình sẽ đứng yên hơn
và được phóng to một chút để giấu mép, việc chạy lâu hơn khoảng gấp đôi. Ô **Màu sắc** cho chọn: tươi hơn, ấm hơn, mát hơn, sáng
hơn (cho video thiếu sáng) hoặc đen trắng. Chống rung cần FFmpeg bản đầy đủ (`winget install --id Gyan.FFmpeg -e`); máy không có thì
việc chờ và danh sách ghi rõ lý do.

**Khung hình bám theo chủ thể**: khi đổi video ngang thành dọc (hoặc vuông) với cách đưa vào khung là cắt cho vừa, đánh dấu
**Khung hình bám theo chủ thể** trong **Xử lý video**. Phần hình được giữ lại sẽ đi theo nơi có chuyển động (người đang đi, tay đang
cầm sản phẩm) thay vì luôn ở giữa; khung đứng yên khi chủ thể đứng yên và lướt nhẹ khi chủ thể đi xa. Tính năng này không dùng AI
nhận dạng người nên có thể chưa đúng khi nền chuyển động nhiều hoặc có hai người ở hai phía: xem lại video trước khi dùng.

**Bắt đầu từ một thư mục video** (Sprint 107): ở cột **Thư mục**, bấm **+ Thêm** để tạo thư mục cho sản phẩm và chọn nó. Ở
**Thêm nội dung gốc**, chọn nhiều video một lần, để nguyên ô **Chia cảnh các video ngay khi tải xong** rồi bấm **Tải lên**. Xong thì
khung **Dựng video** tự mở, các video vừa tải đã được tích và đang chia cảnh. Lần sau chỉ cần chọn thư mục: bước 1 của khung dựng video
chỉ hiện và tích sẵn các video trong thư mục đó (bấm **Hiện mọi video trong kho** để chọn thêm video khác).

**Các bước trong khung dựng video** (Sprint 112): khung chia thành 11 bước theo thứ tự làm từ trên xuống: 1. Chọn các video
nguồn, 2. Kịch bản lời đọc, 3. Giọng đọc, 4. Chia cảnh, tìm chữ và logo cũ trong từng cảnh, 5. Chọn cảnh cho từng câu, 6. Xem lại
các đoạn sẽ nối thành video (có phần gấp "Hoặc tự chọn cảnh bằng tay"), 7. Nhạc nền và âm thanh, 8. Che chữ cũ và phụ đề (chỉnh
thêm), 9. Chữ trên video, 10. Ảnh mở đầu, ảnh kết và chuyển cảnh, 11. Khung hình, chất lượng và tên video. Khung **Chi tiết** của
nội dung đang chọn nằm ngay dưới danh sách **Nội dung**.

**Che chữ cũ khi dựng video** (Sprint 111, 112): chữ cũ được phủ bằng dải cùng màu nền, gọn theo từng dòng và chỉ lúc chữ hiện;
cảnh không có chữ thì không che gì. Lời mới hiện từng cụm ngắn (một dòng, hoặc hai dòng khi chữ cũ cao hai dòng) trong một khung
cùng màu dải, khung chỉ to bằng chỗ chữ cũ, các cụm nối nhau theo lúc đọc. Muốn bỏ một vùng AI tìm sai hay đổi cách che thì mở
**Chỉnh tay vùng che** ở bước **8**. Nếu thấy nhắc "tìm bằng bản cũ", bấm **Tìm lại chữ cũ** (sau khi đã chạy
`pnpm worker media-ai setup`).

**Thêm đoạn bằng cách chọn cảnh**: ở bước **6**, mở phần **Hoặc tự chọn cảnh bằng tay**, bấm **Chia cảnh các video
đã tích** nếu video chưa được chia. Cảnh của mỗi video hiện dưới video trước; bấm từng cảnh để tích hoặc bỏ tích (không cần liền
nhau, các cảnh liền nhau gộp thành một đoạn), hoặc bấm **Tích các cảnh sạch và dễ che**. Rồi bấm **+ Thêm các cảnh đã chọn**. Đoạn
mới có sẵn "Từ" và "Đến", vẫn sửa tay được.

**AI dựng video: kịch bản trước, giọng đọc, rồi mới chọn cảnh** (Sprint 112): cách nhanh nhất để làm một video từ một thư
mục sản phẩm. Chọn thư mục, mở khung **Dựng video** (các video của thư mục đã được tích ở bước 1). Bước **2. Kịch bản lời đọc**: ghi
mục tiêu, chọn độ dài và ngôn ngữ, bấm **AI viết kịch bản** (hoặc **+ Tự thêm một câu** để tự viết). Sửa, thêm hay bỏ câu tùy ý.
Bước **3. Giọng đọc**: chọn giọng và phong cách, bấm **Đọc kịch bản**. Sửa lời sau khi đọc thì bấm **Đọc lại kịch bản**. Bước
**4**: bấm **Chia cảnh và tìm chữ, logo trong N video**, để trang mở tới khi mọi video ghi "xong". Mỗi video hiện số cảnh sạch,
dễ che, khó che và những chữ sẽ bị che. Bước **5**: bấm **AI chọn cảnh cho từng câu**. AI ưu tiên cảnh sạch, mỗi câu ghi cần bao
nhiêu giây hình; đổi, thêm hay bỏ cảnh ở ô chọn. Câu nào thiếu hình thì thêm cảnh, rồi bấm **Điền vào khung dựng**. Sau đó chọn
nhạc ở bước **7** và bấm **Dựng video**. Viết kịch bản, mô tả cảnh, đọc lời và chọn cảnh là các lần gọi AI có tính phí.

**AI nghe và đọc video trước khi viết kịch bản** (Sprint 115): ở bước **2. Kịch bản lời đọc**, bấm **Cho AI xem trước N video**
và để trang mở tới khi ghi "Đã xem xong". AI chia cảnh, mô tả cảnh, đọc chữ in trên video và nghe lời nói trong video (cần Worker
có Media AI phần nghe lời; không có thì AI chỉ xem hình và đọc chữ). Rồi bấm **AI viết kịch bản**: AI dịch ý lời nói và chữ trên
video sang lời đọc, lấy thông số từ đó, không lấy giá của video gốc. Dưới kịch bản ghi AI đã dựa vào những gì.

**Làm video tự động** (Sprint 119): ở **Kho nội dung gốc**, bấm vào một video rồi bấm **Làm video tự động**. Tích thêm các video khác của cùng sản phẩm nếu có, gõ mục tiêu (không bắt buộc), chọn độ dài, giọng đọc, nhạc nền và logo, rồi bấm nút vàng **Làm video tự động**. MARIS tự làm sáu bước: xem video, viết lời, đọc lời, chọn cảnh sạch chữ, dựng video (xóa chữ cũ, in lời mới, thêm giọng và nhạc) và tự kiểm tra. Giữ trang mở tới khi xong; video ra ở **Kho thành phẩm**, trạng thái Nháp. Cần Worker đang chạy (`pnpm worker run`). Nếu bị dừng hay lỗi, bấm lại nút: các bước đã xong không làm lại.

**Giao diện gọn** (Sprint 118): ở **Kho nội dung gốc**, bấm **+ Thêm nội dung gốc** để tải tệp. Bấm vào một tệp, dưới khung xem
trước có hàng nút công cụ (với video: **Phụ đề**, **Xử lý video**, **Thông tin, quyền sử dụng**); bấm nút nào thì công cụ đó mở ra.
Ở **Kho thành phẩm**, video hay ảnh của phiên bản hiện tại hiện ngay khi mở; phiên bản cũ xem bằng **Xem N phiên bản cũ**.

**Giọng đọc ElevenLabs** (Sprint 117): có thêm hai giọng **ElevenLabs-nữ (cô gái trẻ, hoạt ngôn)** và **ElevenLabs-nam
(thanh niên, tự tin)** ở mọi ô chọn giọng (đọc bài, lồng tiếng phụ đề, giọng đọc khi dựng video, bản tự động). Cần một tài khoản
ElevenLabs: vào elevenlabs.io, mục **API Keys**, tạo key rồi vào **Secret Vault** của MARIS thêm secret tên `elevenlabs.api_key`
và dán key. Bốn giọng **ElevenLabs-nữ**, **-nam**, **-nữ-2**, **-nam-2** là chỗ cho giọng riêng (ví dụ giọng tiếng Việt thêm
từ **Voice Library** của ElevenLabs): chép **Voice ID** của giọng đó vào secret `elevenlabs.voice_nu`, `elevenlabs.voice_nam`,
`elevenlabs.voice_nu_2` hoặc `elevenlabs.voice_nam_2`. Giọng tiếng Anh có sẵn: Jessica (nữ trẻ tươi vui), Liam (nam trẻ tự tin),
Sarah (nữ nhẹ nhàng), Brian (nam trầm ấm), Charlie (nam sôi nổi, giọng Úc), Laura (nữ trẻ năng động). Giọng ElevenLabs đọc theo cách
riêng của giọng, không nhận phong cách hay tốc độ. ElevenLabs tính theo ký tự của gói tháng; số tiền MARIS ghi lại chỉ là ước lượng
và không tính vào ngân sách AI.

**AI tự kiểm tra video dựng** (Sprint 116): mở video dựng trong **Kho thành phẩm**, ở khung **AI tự kiểm tra video dựng** bấm
**Cho AI kiểm tra video**. Trình duyệt lấy 12 khung hình đều trong video, AI xem và chỉ ra chữ cũ hay logo cũ còn sót, dải che
xấu hoặc che mất sản phẩm, lời mới bị cắt hay khó đọc, logo mới có vấn đề. Lỗi hiện thành cảnh báo trong Kiểm định tự động, ghi
rõ khung và giây. AI chỉ thấy 12 khung, không nghe tiếng: người duyệt vẫn tự xem hết video. Mỗi lần kiểm tra tốn một ít tiền.

**Lời cố định, logo riêng và chữ chưa chắc** (Sprint 114): ở bước **8. Che chữ cũ và phụ đề**, ô **Lời của từng đoạn nằm ở
đâu** mặc định là **Cố định một chỗ phía dưới**: lời nằm yên trong khung tối, không nhảy theo chữ cũ. Ô **Logo của anh/chị** chọn
một ảnh trong kho (PNG nền trong suốt là đẹp nhất); logo được đặt ở góc có logo cũ, chỉnh góc và độ rộng được. Nếu AI đọc thấy
chữ nhưng chưa chắc, khung **Có thể còn chữ AI đọc chưa chắc** hiện từng chỗ: xem video, tích chỗ nào đúng là chữ chèn thêm, để
trống chữ in trên sản phẩm hay hộp.

**Lời đọc cho video ghép từ nhiều video** (Sprint 109): giọng lồng tiếng của một video không khớp khi các đoạn lấy từ nhiều
video. Nên bấm **AI mô tả các cảnh** cho các video trước. Xếp xong các đoạn, ở bước **7. Nhạc nền và âm thanh**, khung **AI viết lời đọc
theo từng đoạn**: ghi mục tiêu (không bắt buộc), chọn ngôn ngữ, bấm **AI viết lời**. Mỗi đoạn có một câu, kèm thời điểm đọc và số
ký tự gợi ý (đỏ khi dài quá). Sửa lời nếu cần, chọn giọng và phong cách, bấm **Đọc thành giọng đọc**. Giọng đọc mới được chọn sẵn
ở ô **Giọng đọc** và tiếng gốc hạ xuống 30%. Đổi đoạn, thời điểm hay ảnh mở đầu thì bấm **AI viết lại**. Viết lời và đọc lời là
các lần gọi AI có tính phí.

**Nhiều biến thể để thử quảng cáo**: sau khi xếp xong các đoạn trong khung dựng video, bấm **Chọn các biến thể** ở phần **Làm
nhiều biến thể để thử quảng cáo**. Đánh dấu những đoạn muốn thử làm cảnh mở đầu, gõ các chữ kêu gọi cuối video (mỗi dòng một
chữ), đánh dấu các giọng đọc muốn thử. Mỗi cách kết hợp thành một video riêng tên "… · Biến thể 1, 2, 3…", tối đa 8 video một lần;
dòng bên dưới báo sẽ dựng bao nhiêu video. Bấm **Dựng n biến thể**. Mọi thứ khác (khung hình, nhạc, chuyển cảnh) lấy theo bản dựng.

**AI đề xuất bản dựng**: trong phần **Hoặc tự chọn cảnh bằng tay** ở bước **6** (nhiều video thì chọn video ở ô **AI đề xuất từ video**), bấm **Chia cảnh** rồi **AI mô tả các cảnh**
(cần một AI Provider đang bật). Sau đó gõ **Mục tiêu của video** (có thể bỏ trống), đặt **Dài tối đa (giây)** và bấm **AI đề xuất
bản dựng**. AI chọn cảnh, xếp thứ tự, viết chữ mở đầu, chữ kêu gọi cuối video và tên video rồi điền vào biểu mẫu, kèm lý do. AI chưa
dựng gì cả: xem lại các đoạn và chữ, sửa nếu cần, rồi bấm **Dựng video**. Đề xuất mới thay các đoạn đang có trong danh sách. AI chỉ
biết lời mô tả của từng cảnh nên có thể chọn chưa hay; bấm lại để có đề xuất khác.

**Giọng đọc trong video dựng**: ở ô **Giọng đọc** của khung dựng video, chọn một mục âm thanh trong kho thành phẩm (giọng AI đọc,
giọng lồng tiếng theo phụ đề, hoặc tệp tự tải lên). Giọng đọc phát từ đầu video, hoặc từ thời điểm ghi ở ô **Giọng đọc bắt đầu ở** (ví dụ `0:05`), và bị cắt ở chỗ video kết thúc. Khi có cả nhạc nền,
ô **Nhạc nền tự nhỏ lại khi có giọng đọc** (bật sẵn) làm nhạc nhỏ đi một chút (vẫn nghe được) lúc có tiếng nói rồi to lại sau đó; nhạc vẫn nhỏ quá thì kéo **Âm lượng nhạc nền** lên. Muốn chỉ nghe giọng
đọc thì kéo "Tiếng gốc của các đoạn" về 0.

**AI mô tả các cảnh**: sau khi chia cảnh, bấm **AI mô tả các cảnh** (cần quyền dùng AI và một AI Provider đang bật có model nhìn
được ảnh). AI xem bảng ảnh các cảnh rồi viết một câu cho mỗi cảnh và một tóm tắt cả video; mô tả hiện dưới các ảnh. Mỗi lần bấm
là một lần gọi AI có tính phí. AI chỉ thấy một ảnh của mỗi cảnh nên có thể tả sai; hãy xem lại. Chia cảnh lại thì mô tả cũ không
còn hiện.

**Cắt khoảng lặng**: ở **Xử lý video**, đánh dấu **Cắt khoảng lặng** để bỏ các đoạn không có tiếng dài hơn 0,7 giây (người nói
ngừng, chờ, đầu và cuối video). Hình và tiếng được cắt cùng chỗ, phụ đề in lên video tự dời theo. Khi có giọng đọc lồng vào,
các quãng trống giữa những câu đọc được cắt, kể cả khi tiếng gốc trộn bên dưới vẫn còn. Ở chế độ trộn, phần trước câu đọc đầu và
sau câu đọc cuối chỉ bị cắt khi tiếng gốc ở đó cũng lặng; ở chế độ **thay tiếng gốc** thì cắt theo riêng giọng đọc. Video có nhạc nền liên tục thì không có khoảng lặng để cắt.

**Lồng tiếng theo phụ đề**: ở mục **Phụ đề**, tại bản phụ đề muốn đọc (thường là bản Tiếng Việt), chọn giọng rồi bấm **Lồng tiếng**.
AI đọc từng dòng đúng thời điểm của nó và lưu thành một bản giọng đọc (bản nháp ở Kho thành phẩm). Sau đó ở **Xử lý video**, ô
**Giọng đọc lồng vào** chọn bản đó, ô **Tiếng gốc của video** chọn **Thay hẳn tiếng gốc** (hoặc trộn), rồi bấm Xử lý. Dòng quá dài
so với thời gian của nó được đọc nhanh hơn; nếu thông báo có dòng "bắt đầu trễ", hãy rút gọn các dòng đó ở nút **Sửa** rồi lồng
tiếng lại. Cần một AI Provider loại OpenAI đang bật. Nút **AI dịch** mặc định dịch sang Tiếng Việt.

## 6. Kênh

Mỗi kênh cần kết nối tài khoản thật trước. Quyền nào nền tảng chưa cấp thì chức năng đó ghi rõ là chưa dùng được.

| Trung tâm | Dùng để |
| --- | --- |
| **Meta** (M17, M29) | Kết nối Facebook; Page, Instagram, tài khoản quảng cáo; đăng bài đã duyệt; hạn mức API và các ngưỡng 75%, 85%, 90% |
| **Google** (M18) | Tài khoản Google, hạn mức YouTube hôm nay, lượt gọi |
| **TikTok** (M19) | Tài khoản TikTok, đăng video đã duyệt |
| **YouTube** (M20) | Tải video đã duyệt lên kênh, theo dõi phần trăm đã tải |
| **Website và SEO** (M21) | Số liệu Search Console, GA4, kiểm tra website |

## 7. Bán hàng

| Trung tâm | Dùng để |
| --- | --- |
| **Hộp thư khách hàng** (M24) | Bình luận và tin nhắn Facebook, Instagram; AI gợi ý câu trả lời, người sửa rồi gửi |
| **CRM và bán hàng** (M25) | Khách hàng, giai đoạn bán hàng (Mới, Đã liên hệ, Có nhu cầu, Đã mua, Không mua), ghi chú, lead từ quảng cáo |
| **Trung tâm quảng cáo** (M23) | Chiến dịch Meta, chi tiêu, đề xuất của AI; đổi ngân sách hay trạng thái phải chờ duyệt |
| **Quảng cáo đa nền tảng** | Meta, Google Ads, TikTok Ads trong một bảng |
| **Shopify, POSCake** (M22, M26) | Sản phẩm, tồn kho, đơn hàng đồng bộ từ cửa hàng |

## 8. Tài chính

| Trung tâm | Dùng để |
| --- | --- |
| **Doanh thu** (M27) | Doanh thu từ đơn hàng thật của Shopify, POSCake |
| **Chi phí và lợi nhuận** | Giá vốn từng sản phẩm, chi phí cố định (mặt bằng, lương…), lợi nhuận |
| **Hiệu suất kinh doanh** (M28) | Theo kênh, sản phẩm, chiến dịch |
| **Báo cáo tài chính** | Báo cáo theo kỳ, chốt sổ, đối chiếu chi quảng cáo |

## 9. Dữ liệu, Phát triển, Hạ tầng

| Trung tâm | Dùng để |
| --- | --- |
| **Workflow** (M08) | Dây chuyền tự động nhiều bước (AI, Skill, Connector, duyệt); chạy thử, xem nhật ký từng bước |
| **Connector** (M35) | Kết nối dịch vụ ngoài (Telegram, GitHub, n8n…). Connector mới luôn **Chưa kích hoạt** cho tới khi người có quyền duyệt |
| **AI Development Studio** (M36) | Kho mã, giao AI sửa mã trong nhánh riêng, chạy kiểm thử, xem ảnh DEMO; Error Center, Approval Center, Release Manager |
| **VPS, Worker, GPU** (M31), **Việc của Worker** (M32) | Máy đã ghép nối, trạng thái, tài nguyên; giao và theo dõi việc |
| **Giám sát hệ thống** (M37) | Tình trạng API, database, hàng đợi, cảnh báo |

## 10. Hệ thống

| Trung tâm | Dùng để |
| --- | --- |
| **Thành viên** (M39) | Mời người mới bằng đường dẫn (dùng một lần, hết hạn sau 7 ngày), đổi vai trò, gỡ |
| **Secret Vault** (M40) | Lưu API key, token; chỉ ghi, không xem lại |
| **Nhật ký kiểm toán** (M40) | Mọi thao tác, mới nhất trước; nút **Kiểm tra** xác nhận nhật ký không bị sửa |
| **Bản quyền** (M39) | Bản quyền của bản cài: mô-đun, giới hạn người dùng, thiết bị, hạn dùng |
| **Cập nhật phần mềm** (M38) | Kiểm tra bản mới, tải và chuẩn bị cài |

## 11. Khi gặp sự cố

- Thông báo lỗi luôn bằng tiếng Việt và nói cần làm gì. Lỗi "Thiếu quyền …": nhờ Owner cấp quyền cho vai trò của bạn.
- "Bản quyền của bản cài này không gồm chức năng này": cần bản quyền có mô-đun đó.
- AI không trả lời: kiểm tra AI Provider (nút Thử), ngân sách tháng, và xem có đang **Dừng khẩn cấp** không.
- Kênh báo "cần kết nối lại": token hết hạn hoặc bị thu hồi, vào trung tâm kênh đó kết nối lại.
