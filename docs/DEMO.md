# Bản DEMO để nghiệm thu

Bản DEMO là một doanh nghiệp riêng tên **MARIS DEMO**, có dữ liệu mẫu, để chủ hệ thống thử từng trung tâm và ghi kết quả nghiệm thu.
Doanh nghiệp thật của bạn không bị đụng tới. Mọi màn hình của bản DEMO có dải **"DEMO – dữ liệu mẫu"** ở trên cùng.

## 1. Tạo bản DEMO

Cần API đang chạy và một tài khoản MARIS đã có (tài khoản Owner bạn vẫn dùng).

**Máy Windows đang chạy MARIS** (Windows PowerShell, thư mục `C:\dev\maris-global-ai-os`):

```
pnpm demo:seed
```

Lệnh hỏi email và mật khẩu đăng nhập MARIS (mật khẩu hiện dấu `*`). Nếu tài khoản bật xác thực 2 lớp, lệnh hỏi thêm mã 6 số.

**Máy chủ cài bằng `maris.sh`**:

```
/opt/maris/maris.sh demo-seed
```

Lệnh tạo doanh nghiệp "MARIS DEMO" (bạn là Owner) rồi nạp:

| Dữ liệu mẫu | Số lượng |
| --- | --- |
| AI Agent (mẫu có sẵn), Skill, Workflow mẫu | 34 Agent, các Skill và Workflow mẫu |
| Khách hàng CRM ở các giai đoạn khác nhau, có ghi chú | 6 |
| Thư mục nội dung, bài viết nháp (1 bài đang chờ duyệt) | 2 thư mục, 4 bài |
| Chi phí cố định tháng này (mặt bằng, lương, phần mềm, giao hàng) | 4 |
| Dự án "Thương hiệu DEMO" với ghi nhớ cho AI | 3 ghi nhớ |
| Việc giao cho AI đang chờ duyệt | 1 |

Tên dữ liệu mẫu có chữ "(mẫu)". **Không có doanh thu, đơn hàng, quảng cáo hay số liệu kênh giả**: các phần đó chỉ có số khi bạn kết nối
cửa hàng (Shopify, POSCake) hoặc tài khoản (Meta, Google, TikTok) thật.

Chạy lại lệnh khi đã có bản DEMO thì lệnh chỉ báo "Đã có". Muốn tạo thêm một bản mới: `pnpm demo:seed -- --again`.

## 2. Mở bản DEMO

1. Mở trang web MARIS, đăng nhập.
2. Ở ô doanh nghiệp góc trên bên phải, chọn **[DEMO] MARIS DEMO**.
3. Trên thanh bên trái, mục Điều hành, bấm **Nghiệm thu DEMO**.

## 3. Nghiệm thu từng trung tâm

Trang Nghiệm thu DEMO liệt kê 40 trung tâm (M01–M40). Mỗi trung tâm có:

- Tên trung tâm, bấm vào để mở đúng màn hình.
- Gợi ý nên thử gì.
- Nhãn **"chưa kích hoạt"** nếu trung tâm cần một kết nối chưa có (ví dụ chưa có AI Provider, chưa kết nối Meta, chưa ghép nối máy Worker).
  Dòng "Cần:" chỉ chỗ để kết nối. Các ô tròn ở phần Tiến độ cho biết điều kiện nào đã sẵn sàng.
- Ô ghi chú và ba nút: **Đạt**, **Chưa đạt** (phải ghi lý do), **Bỏ qua**.

Bấm lại nút khác để đổi kết quả; nhật ký kiểm toán giữ mọi lần ghi. Chỉ Owner và Quản trị ghi được kết quả; thành viên khác chỉ xem.
Bộ lọc **Chưa thử**, **Chưa đạt**, **Chưa kích hoạt** giúp xem phần còn lại.

Gợi ý thứ tự:

1. Thêm AI Provider (M04) trước: 6 trung tâm chỉ cần AI (M02, M03, M05, M07, M13, M14) sẽ hết "chưa kích hoạt".
2. Thử các trung tâm không cần kết nối: Tổng quan, Bộ nhớ, Workflow, Kho nội dung, Lịch, CRM, Tài chính, Giám sát, Cập nhật, Thành viên, Nhật ký kiểm toán.
3. Kết nối tài khoản thật khi sẵn sàng (Meta, Google, TikTok, cửa hàng) để thử các trung tâm kênh và bán hàng.
4. Ghép nối máy Worker và Code Runner để thử video, ảnh và AI Development Studio.

## 4. Nhật ký kiểm toán

Trang **Nhật ký kiểm toán** (mục Hệ thống) cho xem mọi thao tác của doanh nghiệp, mới nhất trước. Nút **Kiểm tra** xác nhận chuỗi nhật ký
chưa bị sửa hay xóa.

## 5. Xóa bản DEMO

Bản DEMO là một doanh nghiệp bình thường được đánh dấu DEMO; dữ liệu của nó tách riêng khỏi doanh nghiệp thật bằng RLS.
Chưa có nút xóa doanh nghiệp: khi không cần nữa, chỉ cần không chọn nó ở ô doanh nghiệp.
