# Cài MARIS Server bằng Docker

Gói máy chủ MARIS (`maris-server-<phiên bản>.tar.gz`) là mã nguồn của một phiên bản. Trên máy chủ, `maris.sh` dựng image Docker từ mã đó và chạy cả hệ thống: Postgres, Redis, API, Web và Caddy (cổng vào duy nhất, tự lấy chứng chỉ HTTPS khi có tên miền).

Gói và image không chứa khóa, token hay mật khẩu nào. Lúc cài, `maris.sh` tạo mật khẩu database và khóa mã hóa ngẫu nhiên vào `.env` của chính máy đó (quyền 600).

## Cần có

- Máy Linux 64-bit, 4 GB RAM trở lên, Docker Engine và Docker Compose v2 (`docker compose version`).
- Windows: Docker Desktop và Git for Windows, dùng `maris.ps1` thay `maris.sh` (cùng lệnh).
- Có tên miền thì trỏ về máy này và mở cổng 80, 443.

## Cài lần đầu

```bash
mkdir maris-src && tar -xzf maris-server-1.2.0.tar.gz -C maris-src && cd maris-src
sudo ./deploy/maris.sh install --version 1.2.0 --domain maris.congty.vn --license-key "<khóa công khai bên cấp bản quyền>"
```

- Không có tên miền: bỏ `--domain`, MARIS chạy http trên mạng nội bộ (địa chỉ máy chủ, cổng 80; đổi bằng `--http-port`, ghi đúng địa chỉ bằng `--url http://192.168.1.10`).
- `--license-key`: khóa công khai hiện ở trang Cấp bản quyền của bên cấp. Bỏ trống là bản cài của chủ hệ thống.
- Mặc định cài vào `/opt/maris` (`--dir` để đổi). Windows: `powershell -ExecutionPolicy Bypass -File deploy\maris.ps1 install`, cài vào `C:\maris`.

Xong thì mở địa chỉ MARIS, chọn **Khởi tạo chủ hệ thống**, rồi kích hoạt bản quyền ở trang Bản quyền.

## Dùng hằng ngày

```bash
/opt/maris/maris.sh status        # phiên bản, địa chỉ, các dịch vụ
/opt/maris/maris.sh logs api      # nhật ký
/opt/maris/maris.sh stop | start
/opt/maris/maris.sh backup        # sao lưu vào /opt/maris/backups/<thời điểm>, rồi khôi phục thử
/opt/maris/maris.sh backup-schedule 02:30 --keep 14   # sao lưu tự động mỗi ngày (cron)
/opt/maris/maris.sh restore /opt/maris/backups/<thời điểm>
```

Một bản sao lưu gồm cơ sở dữ liệu (mọi tenant: CRM, workflow, Agent, Skill, Plugin, Release Server, Secret Vault vẫn mã hóa), tệp tải lên và kho mã nguồn của AI Development Studio, `.env` và mã nguồn của phiên bản đang chạy, kèm `SHA256SUMS`. Sau mỗi lần sao lưu, `maris.sh` khôi phục thử cơ sở dữ liệu vào một database tạm rồi ghi kết quả vào `verify.txt`; `maris.sh status` cho biết bản gần nhất. **Giữ bản sao lưu an toàn và chép một bản ra máy khác**: `.env` có khóa mở Secret Vault, mất khóa là mất mọi secret đã lưu.

Mất máy chủ: chép thư mục sao lưu sang máy mới (có Docker), rồi:

```bash
mkdir maris-src && tar -xzf <thư mục sao lưu>/release.tar.gz -C maris-src
sudo ./maris-src/deploy/maris.sh install --from-backup <thư mục sao lưu> [--domain …]
```

Kế hoạch đầy đủ, RPO và RTO: [docs/RECOVERY.md](../docs/RECOVERY.md).

## Cập nhật

1. Trong MARIS, trang **Cập nhật phần mềm**: Kiểm tra cập nhật, **Tải và xác minh** bản máy chủ (chữ ký và SHA-256), rồi **Chuẩn bị cài** (từ chối khi đang có việc AI, workflow, Worker hay lập trình chạy).
2. Trên máy chủ: `/opt/maris/maris.sh update`

`maris.sh update` lấy đúng gói đã chuẩn bị, kiểm lại SHA-256 theo bản kê có chữ ký, kiểm lại việc đang chạy, dựng image phiên bản mới, **sao lưu**, chạy migration rồi khởi động. Bản mới không chạy được thì tự quay về bản cũ và khôi phục dữ liệu lúc trước khi cập nhật.

Gói lấy theo cách khác (bản cài của chủ hệ thống, máy không ra Internet): `maris.sh update maris-server-1.3.0.tar.gz --sha256 <checksum trong bản kê>`.

Quay về bản trước sau khi đã cập nhật xong: `maris.sh rollback` (khôi phục dữ liệu lúc trước khi cập nhật; thay đổi sau đó sẽ mất).

Cập nhật bị ngắt giữa chừng (mất điện, tắt cửa sổ): `maris.sh status` báo, `start`, `update`, `backup` từ chối chạy, và `maris.sh recover` đưa về bản cũ với dữ liệu lúc trước khi cập nhật.

## Dựng gói máy chủ

Người làm phát hành: `deploy/package.sh [thư mục ra] [commit]` tạo `maris-server-<phiên bản>.tar.gz` và `SHA256SUMS-server-<phiên bản>.txt`
từ mã đã commit (không có `.env`, `node_modules`, dữ liệu). Cùng commit cho ra cùng tệp. Phát hành đầy đủ:
[docs/RELEASE_CHECKLIST.md](../docs/RELEASE_CHECKLIST.md).

## Image

`deploy/Dockerfile` có ba image, đều chạy bằng người dùng không phải root:

| Image | Nội dung |
|---|---|
| `maris/api:<phiên bản>` | API và migration (`node packages/db/dist/migrate-cli.js`), có git cho AI Development Studio. Dữ liệu ở `/data` |
| `maris/web:<phiên bản>` | Web (Next.js standalone), gọi API cùng địa chỉ qua `/api/v1` |
| `maris/worker:<phiên bản>` | Worker cho máy Linux, có FFmpeg: `docker run -v maris-worker:/home/node/.maris-worker maris/worker pair "<chuỗi>" --server https://…` rồi `run` |

Dựng riêng: `docker build -f deploy/Dockerfile --target api -t maris/api:1.2.0 .` Mạng có proxy kiểm tra TLS: thêm `--secret id=ca,src=<tệp CA>`.
