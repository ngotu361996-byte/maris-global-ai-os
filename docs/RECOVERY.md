# Sao lưu, khôi phục và Disaster Recovery

Đặc tả Phần 39 (sao lưu và khôi phục) và Phần 40 (Recovery Test, Update Test). Áp dụng cho MARIS Server cài bằng `maris.sh` (Docker, xem `deploy/README.md`).

## Bản sao lưu có gì

| Phần 39 | Nằm ở đâu | Trong bản sao lưu |
| --- | --- | --- |
| Database | PostgreSQL `maris` | `database.dump` (`pg_dump -Fc`, mọi tenant) |
| Media | volume `/data/uploads` | `data.tar.gz` |
| Cấu hình | `.env` (địa chỉ, cổng, khóa bản quyền); cấu hình tenant trong database | `env`, `database.dump` |
| Workflow, Agent, Skill, Plugin | database | `database.dump` |
| Source Code | kho Git của AI Development Studio ở `/data/dev`; mã nguồn MARIS của phiên bản đang chạy | `data.tar.gz`, `release.tar.gz` |
| Release Metadata | schema `updates`, `dev` (Release Server, bản đã cài) | `database.dump`, `version` |
| Secret Vault | database, đã mã hóa AES-256-GCM; khóa `VAULT_MASTER_KEY` trong `.env` | `database.dump` (vẫn mã hóa), `env` (khóa) |

Không sao lưu: Redis (giới hạn tần suất, hàng đợi đang chạy; tự tạo lại), chứng chỉ HTTPS của Caddy (tự lấy lại).

Mỗi bản có `SHA256SUMS`, thư mục quyền 700, `env` quyền 600. Bản sao lưu được ghi vào `<tên>.partial` rồi mới đổi tên, nên bản bị ngắt giữa chừng không bao giờ được dùng.

**Quy trình an toàn cho Secret Vault:** `env` và `database.dump` cùng nhau mở được mọi secret. Giữ thư mục sao lưu như giữ mật khẩu: chỉ quản trị viên đọc được; bản chép ra ngoài máy chủ phải được mã hóa (ví dụ ổ đĩa mã hóa, hoặc `gpg -c`) và để ở nơi khác với máy chủ. Mất `env` thì dữ liệu vẫn khôi phục được nhưng mọi secret phải nhập lại.

## Sao lưu

- **Định kỳ:** `maris.sh backup-schedule 02:30 --keep 14` thêm lịch cron chạy mỗi ngày, giữ 14 bản gần nhất (`backup-schedule off` để tắt). Windows: Task Scheduler chạy `maris.ps1 backup --keep 14`.
- **Trước thay đổi quan trọng:** `maris.sh update` luôn sao lưu trước khi đổi phiên bản (`backups/<thời điểm>-before-<phiên bản>`, không bị xoay vòng). Trước khi sửa cấu hình lớn, chạy `maris.sh backup`.
- **Kiểm tra khôi phục thật:** sau mỗi lần sao lưu, `maris.sh` khôi phục `database.dump` vào một database tạm cạnh database thật, đếm bảng, tenant, người dùng, migration cuối, rồi xóa database tạm. Kết quả ở `verify.txt`. Bản không khôi phục được thì lệnh sao lưu báo lỗi (cron ghi vào `backups/backup.log`). Kiểm lại một bản bất kỳ: `maris.sh verify <thư mục>`.
- `maris.sh status` cho biết bản sao lưu gần nhất và đã khôi phục thử được chưa.

## Khôi phục

| Sự cố | Làm gì |
| --- | --- |
| Dữ liệu sai, xóa nhầm | `maris.sh restore backups/<thời điểm>`: thay database và tệp bằng bản sao lưu |
| Bản mới lỗi sau khi cập nhật | `maris.sh rollback`: về bản trước, dữ liệu lúc trước khi cập nhật |
| Cập nhật lỗi khi đang cài (migration hỏng, API không lên) | Tự quay về bản cũ, không cần làm gì |
| Cập nhật bị ngắt giữa chừng (mất điện, tắt cửa sổ) | `maris.sh status` báo; `start`, `update`, `backup` từ chối chạy; `maris.sh recover` đưa về bản cũ |
| Mất máy chủ, hỏng ổ đĩa | Máy mới có Docker, chép bản sao lưu sang, `tar -xzf <bản>/release.tar.gz -C maris-src`, rồi `maris-src/deploy/maris.sh install --from-backup <bản>` (thêm `--domain` hoặc `--url` nếu đổi địa chỉ) |

Khôi phục bản của phiên bản cũ hơn: MARIS đang chạy nâng dữ liệu lên khi khởi động. Bản của phiên bản mới hơn: bị từ chối (cập nhật lên phiên bản đó trước).

Sau khi khôi phục: công việc đang chạy lúc sao lưu (AI, workflow, Worker, lập trình) không tự chạy tiếp; `maris.sh` báo số lượng để hủy và tạo lại. Dựng lại trên máy mới với địa chỉ khác: cập nhật địa chỉ ở Worker, Desktop, webhook của Meta và các nền tảng.

## RPO và RTO

- **RPO (dữ liệu có thể mất):** bằng khoảng cách giữa hai lần sao lưu. Mặc định đề xuất mỗi ngày một lần: tối đa 24 giờ. Cần ít hơn thì thêm lịch cron chạy `maris.sh backup` thường hơn (mỗi lần chụp toàn bộ database và tệp). Mất cả máy chủ lẫn thư mục `backups/` thì RPO là lần chép ra ngoài gần nhất, nên chép bản sao lưu sang nơi khác mỗi ngày.
- **RTO (thời gian đưa hệ thống chạy lại):** đo bằng bài kiểm thử phục hồi (bên dưới) trên dữ liệu kiểm thử. Thời gian tăng theo dung lượng database và tệp; quản trị viên nên đo lại trên dữ liệu thật bằng `maris.sh verify` (`seconds` trong `verify.txt`) và một lần dựng lại thử trên máy khác mỗi quý.

## Kiểm thử phục hồi

`deploy/test-recovery.sh <thư mục cài> <cổng>` chạy trong CI (job `server-package`) sau khi cài bằng `maris.sh install`. Mỗi bước kiểm dữ liệu thật (khách hàng trong CRM, một tệp tải lên so SHA-256, phiên đăng nhập còn dùng được, phiên bản đang chạy), không chỉ mã thoát của lệnh:

1. Sao lưu và khôi phục thử; thư mục và `env` không ai khác đọc được.
2. Bản sao lưu bị sửa một byte: bị từ chối.
3. Thêm dữ liệu sau khi sao lưu, khôi phục: dữ liệu như lúc sao lưu.
4. Cập nhật lên phiên bản mới, thêm dữ liệu, `rollback`: về bản cũ, dữ liệu lúc trước khi cập nhật.
5. Cập nhật lên phiên bản có migration hỏng: tự quay về bản cũ, dữ liệu còn nguyên.
6. Cập nhật bị giết (`kill -9`) sau khi đã bắt đầu đổi phiên bản: `status` báo, `start` từ chối, `recover` đưa về bản cũ.
7. Xóa toàn bộ bản cài và volume Docker, dựng lại từ một bản sao lưu chép ra ngoài bằng `install --from-backup`: dữ liệu, tệp và phiên đăng nhập còn nguyên.

Thời gian mỗi bước nằm trong Summary của lần chạy CI.

### Kết quả đo

Lần chạy 2026-11-30 trên máy thử nghiệm 4 CPU, 16 GB RAM, dữ liệu kiểm thử (113 bảng, bản sao lưu 53 MB, phần lớn là mã nguồn phiên bản). Thời gian gồm cả chờ API khởi động lại.

| Tình huống | Thời gian | Kết quả |
| --- | ---: | --- |
| Sao lưu (kèm khôi phục thử) | 5 giây | 53M, 113 bảng |
| Bản sao lưu bị hỏng | bị từ chối | checksum không khớp |
| Khôi phục bản sao lưu | 8 giây | khách hàng, tệp, phiên đăng nhập như lúc sao lưu |
| Cập nhật 0.1.0 → 0.1.1 | 18 giây | gồm sao lưu trước khi cập nhật |
| Quay về bản trước (rollback) | 15 giây | dữ liệu lúc trước khi cập nhật |
| Cập nhật lỗi (migration hỏng) | 29 giây | tự quay về 0.1.0, dữ liệu còn nguyên |
| Cập nhật bị ngắt giữa chừng | 15 giây | maris.sh recover đưa về 0.1.0 |
| Dựng lại trên máy mới từ bản sao lưu | 16 giây | dữ liệu, tệp, phiên cũ; đăng nhập MFA được (khóa mã hóa trong .env) |

Trên dữ liệu kiểm thử này: **RTO khoảng 10–20 giây** khi máy chủ còn (khôi phục, quay về bản trước), khoảng 16 giây cộng thời gian dựng image (5–10 phút lần đầu) khi dựng lại trên máy mới.

## Giới hạn đã biết

- Sao lưu là bản chụp toàn bộ (không có sao lưu liên tục WAL hay point-in-time recovery); RPO nhỏ nhất thực tế là vài phút đến một giờ tùy dung lượng.
- Bản sao lưu nằm trên cùng máy chủ cho tới khi quản trị viên chép ra ngoài; `maris.sh` chưa tự gửi lên kho lưu trữ khác.
- `rollback` và quay về tự động khôi phục dữ liệu lúc trước khi cập nhật: thay đổi sau đó mất.
- Khôi phục thử chỉ kiểm database; tệp được kiểm bằng checksum và `gzip -t`. Khôi phục toàn bộ (database và tệp) được kiểm trong bài kiểm thử phục hồi.
- Windows (`maris.ps1`): chưa có lệnh đặt lịch; bài kiểm thử phục hồi chỉ chạy trên Linux.
