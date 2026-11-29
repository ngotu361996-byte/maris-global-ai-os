# MARIS Desktop Pro

Ứng dụng MARIS cho máy tính Windows. Nó mở MARIS của công ty trong một cửa sổ riêng, xác thực máy tính với MARIS, báo phần cứng của máy lên trang Hạ tầng, và tự cập nhật khi quản trị viên đã duyệt bản mới. Ứng dụng không chứa khóa, token hay mật khẩu nào.

## Cài đặt

1. Chạy `MARIS Desktop Pro_<phiên bản>_x64-setup.exe`. Bộ cài cài cho người dùng hiện tại, không cần quyền quản trị.
2. Windows có thể hiện “Windows protected your PC” vì bộ cài chưa ký số. Bấm **More info** rồi **Run anyway**.
3. Mở **MARIS Desktop Pro** từ Start menu.

Cài không hỏi (cho bộ phận IT): `"MARIS Desktop Pro_<phiên bản>_x64-setup.exe" /S`.

## Lần đầu mở

1. **Máy chủ MARIS:** nhập địa chỉ MARIS của công ty (ví dụ `https://maris.congty.vn`) rồi bấm **Kết nối**. Ứng dụng kiểm tra đó đúng là MARIS và ghi nhớ khóa của bên cấp bản quyền để kiểm tra bản cập nhật về sau.
2. **Xác thực thiết bị:** trên MARIS, vào **Hạ tầng → Thêm thiết bị**, chọn loại **Máy tính quản trị** hoặc **Máy tính nhân viên**, sao chuỗi ghép nối (`maris1.…`) và dán vào ứng dụng, bấm **Xác thực**. Chuỗi chỉ dùng được một lần. Khóa của máy được cất trong Windows Credential Manager.
3. **Kiểm tra phần cứng:** ứng dụng hiện tên máy, hệ điều hành, CPU, RAM, ổ đĩa. Thông tin này cũng hiện trên trang Hạ tầng của MARIS và cập nhật mỗi phút khi ứng dụng mở.
4. Bấm **Mở MARIS** và đăng nhập như trên trình duyệt.

Những lần sau ứng dụng mở thẳng MARIS. Muốn đổi máy chủ hay xác thực lại: menu **MARIS → Kết nối và thiết bị**.

Cấu hình được cấp: đặt tệp `maris-desktop.json` có nội dung `{"server": "https://maris.congty.vn"}` vào thư mục cài (`%LOCALAPPDATA%\MARIS Desktop Pro`) hoặc `%APPDATA%\vn.maris.desktop`, ô địa chỉ sẽ được điền sẵn.

## Cập nhật

Quản trị viên phát hành và duyệt bản mới, ứng dụng tự hỏi và hỏi người dùng:

1. Trên Release Server (bản cài của chủ hệ thống), tạo gói thành phần **Desktop**, tải lên tệp `…-setup.exe` mới, phát hành.
2. Trên MARIS của công ty, vào **Cập nhật phần mềm**, tải gói Desktop (MARIS kiểm chữ ký và SHA-256), rồi bấm **Chuẩn bị cài**.
3. Ứng dụng trên các máy hỏi máy chủ 20 giây sau khi mở rồi mỗi 6 giờ (hoặc menu **MARIS → Kiểm tra cập nhật**). Khi có bản mới, ứng dụng kiểm lại chữ ký bằng khóa đã ghi nhớ, hỏi **Cập nhật** hay **Để sau**. Bấm Cập nhật: ứng dụng tải bộ cài, so SHA-256, chạy bộ cài và tự đóng.

Bản có chữ ký sai, khóa lạ, phiên bản không mới hơn hoặc tệp không khớp SHA-256 đều bị bỏ qua.

## Gỡ cài đặt

Windows **Settings → Apps → MARIS Desktop Pro → Uninstall**. Muốn máy không còn kết nối với MARIS, thu hồi thiết bị trên trang Hạ tầng; ứng dụng sẽ tự xóa khóa ở lần gửi tình trạng tiếp theo.

## Kiểm tra sau khi cài (IT)

Trong PowerShell, tại thư mục cài:

```powershell
cd "$env:LOCALAPPDATA\MARIS Desktop Pro"
.\maris-desktop.exe --version | Out-String
.\maris-desktop.exe --self-test | Out-String
```

`self-test ok` nghĩa là kho khóa của Windows và đọc phần cứng hoạt động.

## Dựng bộ cài (nhà phát triển)

Trên Windows có Rust và Node.js 22: `pnpm install` rồi `pnpm --filter @maris/desktop bundle`. Bộ cài nằm ở `apps/desktop/target/release/bundle/nsis/`. Test lõi: `pnpm --filter @maris/desktop test`. CI dựng và cài thử bộ cài trên Windows ở mỗi PR (job `desktop-windows`).
