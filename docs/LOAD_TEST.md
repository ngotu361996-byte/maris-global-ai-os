# Kiểm thử tải MARIS

Đặc tả Phần 40: kiểm thử với 10, 100 và 1.000 tenant mô phỏng, không dùng API Production, báo rõ giới hạn đã thử và kết quả đo.

## Cách chạy

```bash
pnpm --filter @maris/loadtest build
pnpm loadtest -- --tenants 100 --seconds 60 --md ket-qua.md
```

- Chỉ chạy với database có tên chứa `loadtest` (hoặc nêu rõ `--allow-db <tên>`) và API trên máy này (hoặc `--allow-remote-api` cho bản cài thử nghiệm được phép). Mặc định: `DATABASE_ADMIN_URL`, API `http://localhost:4000/api/v1`.
- Mỗi tenant mô phỏng được tạo thẳng trong database: Owner (mật khẩu không dùng được), các vai trò có sẵn chép từ tenant đầu tiên, một phiên đăng nhập. Database trống thì tạo tenant đầu bằng bootstrap.
- Mỗi tenant có `--users-per-tenant` người (mặc định 1), mỗi người thao tác rồi nghỉ `--think-ms` (mặc định 1.000 ms, dao động ±50 %), từ địa chỉ riêng của tenant (`X-Forwarded-For`, API cần `TRUST_PROXY`), nên giới hạn tần suất theo IP áp dụng như thật.
- Thao tác (theo tỉ trọng): `auth/me`, tenant hiện tại, bảng điều khiển, danh sách và thêm khách hàng (ghi kèm audit), AI Provider, Skill, nội dung, workflow, thiết bị, doanh thu 30 ngày, nhật ký audit.
- Sau khi chạy: mỗi tenant đã thêm khách hàng đọc lại danh sách của mình; thấy khách của tenant khác, hoặc thiếu khách của mình, là rò rỉ.
- Lỗi khi: có rò rỉ, có lỗi máy chủ (5xx hoặc mất kết nối), hoặc p95 vượt `--max-p95`. Bị giới hạn tần suất (429) được báo, không tính là lỗi.
- CI: job `load-test` chạy 100 tenant trong 60 giây ở mỗi PR, p95 phải dưới 1.000 ms; bảng kết quả nằm trong Summary của lần chạy.

## Kết quả đo (2026-11-30)

Một tiến trình API (`NODE_ENV=production`), PostgreSQL 16 và Redis trên cùng một máy 4 CPU (Intel Xeon 2.10 GHz), 16 GB RAM. Mỗi lần 60 giây.

| Tenant × người | Nghỉ giữa hai thao tác | Thao tác/giây | p50 ms | p95 ms | p99 ms | Lỗi | Rò rỉ (tenant đã kiểm) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 10 × 1 | 1 giây | 9,5 | 9,8 | 24,3 | 41,5 | 0 | 0 (10) |
| 100 × 1 | 1 giây | 96,7 | 9,3 | 30,3 | 46,4 | 0 | 0 (100) |
| 300 × 1 | 1 giây | 275,7 | 27,9 | 182,2 | 892,2 | 0 | 0 (300) |
| 1.000 × 1 | 5 giây | 177,7 | 14,5 | 67,3 | 202,4 | 0 | 0 (738) |
| 1.000 × 1 | 1 giây | 308,8 | 2.065 | 3.094,6 | 3.745,5 | 0 | 0 (901) |

100 tenant, từng thao tác (ms):

| Thao tác | p50 | p95 | p99 |
| --- | ---: | ---: | ---: |
| auth/me | 6,2 | 12,1 | 22,3 |
| danh sách khách hàng | 8,6 | 17,7 | 29,8 |
| thêm khách hàng (ghi, audit) | 19,4 | 34,3 | 52,2 |
| bảng điều khiển | 26,2 | 48,7 | 84,2 |
| doanh thu 30 ngày | 10,9 | 20,8 | 31,5 |

Số tenant được kiểm rò rỉ là số tenant đã thêm được ít nhất một khách hàng trong lần chạy.

## Đọc kết quả

- Không lần nào có lỗi máy chủ hay dữ liệu lẫn giữa các tenant, kể cả khi quá tải.
- Một tiến trình API phục vụ khoảng **300 thao tác/giây** trên máy này; giới hạn là CPU của tiến trình Node (một luồng), không phải database. Quá mức đó thì yêu cầu xếp hàng: chậm đi (1.000 người bấm mỗi giây: p95 khoảng 3 giây) nhưng không lỗi.
- Ước lượng: người dùng văn phòng thao tác trung bình mỗi 5–10 giây, nên một máy chủ như trên phục vụ thoải mái khoảng 1.000 người dùng đồng thời.

## Giới hạn đã biết

- Chưa đo với nhiều tiến trình API. Muốn chạy nhiều tiến trình phải chuyển các việc nền đang chạy theo chu kỳ trong API (gửi sự kiện, đồng bộ Meta, TikTok, YouTube, website, cửa hàng, quảng cáo) sang một vai trò riêng, để không bị chạy trùng.
- Chưa đo AI (gọi nhà cung cấp tính phí), xuất video, Worker và tệp lớn; kiểm thử tải chỉ gồm thao tác thường ngày.
- Máy tạo tải và máy chủ là một, nên số đo bao gồm cả phần CPU của bộ tạo tải.
- Mỗi lần chạy 60 giây; chưa chạy dài (rò rỉ bộ nhớ, database lớn dần).

## Lỗi tìm thấy khi kiểm thử tải

`TRUST_PROXY=1` (gói cài máy chủ đặt sẵn sau Caddy) bị Express hiểu là danh sách địa chỉ `"1"` thay vì “tin một bước proxy”. Hệ quả: mọi người dùng sau Caddy dùng chung một giới hạn tần suất (600 lần/phút cho cả hệ thống), và nhật ký audit, phiên đăng nhập ghi địa chỉ của Caddy thay vì của người dùng. Đã sửa (`trustProxy` trong `apps/api/src/bootstrap-app.ts`, test `sprint45.e2e-spec.ts`).
