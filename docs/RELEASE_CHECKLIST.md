# Danh sách kiểm tra trước khi phát hành

Cách phát hành một phiên bản MARIS (Giai đoạn 14 của đặc tả: **phát hành sau khi có phê duyệt rõ ràng**). Mỗi bước có người làm và
điều phải thấy trước khi sang bước sau. Không bước nào tự chạy: tag phiên bản chỉ được đẩy lên sau khi chủ hệ thống phê duyệt.

## 1. Số phiên bản

Một phiên bản cho mọi phần (API, web, Worker, Desktop, SDK, phiên bản Plugin kiểm tương thích). Nguồn là `package.json` ở gốc kho.

```bash
pnpm version:check          # mọi phần cùng một số, CI cũng chạy
pnpm version:set 1.0.1      # đổi mọi nơi một lần (bản sửa lỗi 1.0.x, thêm chức năng 1.x.0)
```

Đổi số phiên bản là một PR riêng như mọi thay đổi khác.

## 2. Trước khi xin phê duyệt

| Điều kiện | Xem ở đâu |
| --- | --- |
| CI của commit sẽ phát hành xanh cả 6 job (build-test, server-package, hai job bộ cài Worker, load-test, desktop-windows) | GitHub, tab Actions của `main` |
| Nghiệm thu DEMO: 40 trung tâm đã ghi, không trung tâm nào "Chưa đạt" (Bỏ qua phải có ghi chú lý do) | Trang **Nghiệm thu DEMO** (`/acceptance`) trên bản cài DEMO |
| Khôi phục thử thành công, có số RTO | Job server-package (mục Recovery test), [RECOVERY.md](RECOVERY.md) |
| Không lỗ hổng mức cao trong thư viện (`pnpm audit`, `cargo audit`) | Job build-test, desktop-windows |
| Release Notes ghi đúng phiên bản, ngày, thay đổi, giới hạn đã biết | [RELEASE_NOTES.md](RELEASE_NOTES.md) |
| Migration mới (nếu có) đã chạy thử trên bản sao dữ liệu: `maris.sh update` tự sao lưu và quay về khi lỗi | Job server-package |

## 3. Phê duyệt

Chủ hệ thống phê duyệt rõ ràng: phiên bản, commit, kênh (stable, beta, demo). Ghi lại phê duyệt ở PR đổi số phiên bản hoặc trong
Approval Center. Không có phê duyệt thì dừng ở đây.

## 4. Dựng các tệp phát hành

Người có quyền ghi kho đẩy tag đúng số phiên bản lên commit đã duyệt:

```bash
git tag -a v1.0.0 -m "MARIS 1.0.0" <commit>
git push origin v1.0.0
```

Quy trình `Release` (`.github/workflows/release.yml`) chạy:

1. Kiểm tag trùng số phiên bản của mọi phần (khác thì dừng).
2. Gói máy chủ `maris-server-<v>.tar.gz` (`deploy/package.sh`: mã nguồn đúng commit, không có `.env`, `node_modules`, dữ liệu;
   cùng commit cho ra cùng tệp).
3. Bộ cài Windows: `MARIS-Worker-Setup-<v>.exe`, `MARIS-GPU-Worker-Setup-<v>.exe`, `MARIS-Code-Runner-Setup-<v>.exe`.
4. Bộ cài MARIS Desktop Pro.
5. `SHA256SUMS-<v>.txt` cho mọi tệp, rồi tạo **bản nháp** GitHub Release. Bản nháp chưa ai thấy ngoài người có quyền kho.

Dựng gói máy chủ trên máy (không cần tag): `deploy/package.sh dist/release`.

## 5. Đưa lên Release Server

Trên bản cài của chủ hệ thống, trang **Release Server** (`/updates/publish`), khung **Tạo gói cập nhật**: mỗi tệp của bản nháp là
một gói, chọn đúng thành phần (Máy chủ, Desktop, Worker, Code Runner), phiên bản, kênh đã duyệt, ghi thay đổi và cách quay về, tải
tệp lên rồi phát hành gói. MARIS ký bản kê bằng khóa Ed25519 của bên cấp bản quyền;
khóa này chỉ nằm trên Release Server, không có trong CI hay trong kho.

Kiểm lại: SHA-256 trên trang khớp `SHA256SUMS-<v>.txt`; một bản cài thử (kênh demo trước) thấy bản mới ở **Cập nhật phần mềm**,
**Tải và xác minh** báo chữ ký hợp lệ, `maris.sh update` chạy xong và `maris.sh status` báo đúng phiên bản.

## 6. Sau khi phát hành

- Công khai bản nháp GitHub Release (nút Publish) nếu muốn có trang tải về.
- Cập nhật `PROJECT_STATUS.md` (giai đoạn, phiên bản) và ghi phiên bản kế tiếp vào [ROADMAP.md](ROADMAP.md).
- Có lỗi sau phát hành: khách quay về bằng `maris.sh rollback`; bản sửa là phiên bản mới (1.0.1), không thay tệp của bản đã phát hành.

## Chưa có

- Bộ cài Windows chưa ký số (SmartScreen cảnh báo). Có chứng thư ký mã thì thêm bước ký vào quy trình `Release` trước bước 5.
- Đưa tệp lên Release Server làm bằng tay trên trang Release Server.
