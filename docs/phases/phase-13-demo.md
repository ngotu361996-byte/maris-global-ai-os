# Báo cáo nghiệm thu Giai đoạn 13 – DEMO

Ngày: 2026-11-30 · Sprint 48–50 · PR #60, #61 (đã merge) và PR của Sprint 50

Mẫu theo đặc tả Phần 41: Mục tiêu, Phạm vi, Danh sách nhiệm vụ, Mã nguồn, Kiểm thử, Tiêu chí nghiệm thu, Báo cáo, Rủi ro, Điều kiện còn thiếu, Phương án rollback.

## 1. Mục tiêu

Đặc tả: "Tạo bản DEMO hoàn chỉnh để chủ hệ thống nghiệm thu." Cụ thể:

- Bản nâng cấp nào cũng có bản DEMO chạy thật để người duyệt xem trước khi phát hành (Phần 30, bước 14–15).
- Một bản cài DEMO có dữ liệu mẫu, để chủ hệ thống thử 40 trung tâm (Phần 05) và ghi kết quả từng trung tâm.
- Đủ sản phẩm bàn giao của Phần 42.

## 2. Phạm vi

Có trong giai đoạn này:

- **Build DEMO và bản xem trước** (Sprint 48):
  - Cấu hình kiểm thử của kho có thêm phần DEMO: lệnh chạy, cổng, tối đa 8 trang.
  - Sau khi kiểm thử đạt, máy Code Runner chạy ứng dụng trong sandbox, trình duyệt không giao diện chụp từng trang.
  - Ảnh hiện trong tab Kiểm thử và Approval Center. Trang lỗi làm lần kiểm thử lỗi nên bản đó không phát hành được.
- **Bản cài DEMO và nghiệm thu** (Sprint 49):
  - Doanh nghiệp đánh dấu DEMO, dải "DEMO – dữ liệu mẫu" trên mọi màn hình.
  - `pnpm demo:seed` và `maris.sh demo-seed` nạp dữ liệu mẫu qua API. Không bịa doanh thu, đơn hàng hay số liệu kênh.
  - Trang Nghiệm thu DEMO: 40 trung tâm, "chưa kích hoạt" đọc từ kết nối thật, kết quả Đạt, Chưa đạt, Bỏ qua có ghi chú và audit.
  - Trang Nhật ký kiểm toán (M40), trước đó chỉ có qua API.
- **Tài liệu bàn giao** (Sprint 50):
  - Danh mục 26 sản phẩm của Phần 42 ([HANDOVER.md](../HANDOVER.md)).
  - Tài liệu sinh từ mã: API (414 route, quyền, trường body), Database Schema, mẫu Agent, Skill, Workflow, Connector.
  - Hướng dẫn sử dụng tiếng Việt, hướng dẫn quản trị, hướng dẫn lập trình, sơ đồ hệ thống, Release Notes, Roadmap.

Không có trong giai đoạn này:

- Chủ hệ thống thử từng trung tâm và ghi kết quả: việc này người làm, trên trang Nghiệm thu DEMO.
- Phát hành (Giai đoạn 14, cần phê duyệt rõ ràng).

## 3. Danh sách nhiệm vụ

| Sprint | Nhiệm vụ | PR | Trạng thái |
| --- | --- | --- | --- |
| 48 | Build DEMO, ảnh chụp từng trang, kiểm tra DEMO trong Release Manager | #60 | Đã merge |
| 49 | Doanh nghiệp DEMO, dữ liệu mẫu, trang Nghiệm thu, trang Nhật ký kiểm toán | #61 | Đã merge |
| 50 | Tài liệu bàn giao Phần 42, báo cáo này | Sprint 50 | Chờ merge |

## 4. Mã nguồn

- Migration `0040` (`dev.test_runs.demo`, `dev.test_previews`), `0041` (`identity.tenants.is_demo`, `demo.acceptance`, quyền `acceptance.manage`).
- Worker: `apps/worker/src/devtest.ts` (`runDemo`, `DEMO_SHOT_SCRIPT`).
- API: `apps/api/src/dev/tests.service.ts` (ảnh DEMO), `apps/api/src/demo` (nghiệm thu, dữ liệu mẫu, `seed-cli.ts`).
- Web: `components/DemoPreview.tsx`, `app/acceptance`, `app/audit`, dải DEMO trong `components/Shell.tsx`.
- Danh sách 40 trung tâm: `packages/contracts/src/demo.ts` (`MARIS_CENTERS`).
- Tài liệu sinh tự động: `apps/api/test/handover-docs.ts`.

## 5. Kiểm thử

| Test | Nội dung |
| --- | --- |
| `sprint48.e2e-spec.ts` (5) | Ảnh DEMO: chỉ PNG, ≤ 5 MB, đúng trang, đúng máy; quyền xem; trang lỗi chặn phát hành |
| `worker.test.ts` (2 mới) | Build DEMO chạy thật trong Docker với trình duyệt, trang lỗi được báo |
| `sprint49.e2e-spec.ts` (5) | Doanh nghiệp DEMO; dữ liệu mẫu chỉ vào DEMO, không có doanh thu giả; 40 trung tâm, "chưa kích hoạt" theo kết nối thật; ghi kết quả, audit, quyền, RLS |
| `sprint50.e2e-spec.ts` (5) | Tài liệu API, Database, mẫu khớp với mã; danh mục đủ 26 mục; không đường dẫn hỏng |

Toàn bộ: API 72 bộ, 520 test đạt trước Sprint 50; Worker 16 test; CI 6 job xanh ở PR #60, #61.

Đã chạy thử thật: `pnpm demo:seed` với API đang chạy (tạo doanh nghiệp, nạp 34 Agent, 6 Skill, 2 Workflow, 6 khách hàng, 4 nội dung,
4 chi phí, 3 ghi nhớ, 1 việc chờ duyệt); chụp màn hình trang Nghiệm thu và Nhật ký kiểm toán.

## 6. Tiêu chí nghiệm thu

| Tiêu chí | Kết quả |
| --- | --- |
| Bản nâng cấp có bản DEMO chạy thật, xem được trước khi duyệt (Phần 30 bước 14–15) | Đạt (Sprint 48) |
| Tình huống 22 của Phần 40 "Tạo bản DEMO" | Đạt (sprint40 kênh DEMO, sprint48, worker) |
| Bản cài DEMO có dữ liệu mẫu, tách khỏi dữ liệu thật, có nhãn DEMO | Đạt (Sprint 49) |
| Không có số liệu giả thay chức năng thật (Phần 42) | Đạt: dữ liệu mẫu chỉ là dữ liệu người dùng tự nhập được, có chữ "(mẫu)"; test kiểm không có đơn hàng |
| Connector chưa có quyền ghi rõ chưa kích hoạt (Phần 42) | Đạt: Connector Hub, trang Nghiệm thu, mẫu Connector |
| Chủ hệ thống ghi được kết quả nghiệm thu từng trung tâm | Đạt (Sprint 49) |
| Đủ 26 sản phẩm bàn giao của Phần 42 | Đạt, 6 mục có giới hạn ghi trong [HANDOVER.md](../HANDOVER.md) |
| Chủ hệ thống nghiệm thu 40 trung tâm | **Chờ chủ hệ thống** thử và ghi kết quả |

## 7. Báo cáo

Bản DEMO sẵn sàng để nghiệm thu. Cách làm: [DEMO.md](../DEMO.md). Kết quả nghiệm thu lưu trong MARIS (trang Nghiệm thu DEMO) và nhật ký kiểm toán.

## 8. Rủi ro

- Trung tâm cần kết nối thật (Meta, Google, TikTok, cửa hàng, Worker, Code Runner) chỉ thử được khi đã kết nối; trên bản DEMO
  chúng hiện "chưa kích hoạt". Nghiệm thu các trung tâm này cần tài khoản thật và ứng dụng đã được nền tảng xét duyệt.
- Năm trung tâm (M11, M12, M14, M15, M30) không có màn hình riêng mà nằm trong Kho thành phẩm; M29 nằm trong trung tâm Meta và Google.
  Người nghiệm thu có thể cho rằng thiếu.
- Test Build DEMO chạy Docker thật nên chậm và phụ thuộc máy; một lần chạy song song có trang trả lời chậm hơn chờ đợi.

## 9. Điều kiện còn thiếu

- Kết quả nghiệm thu 40 trung tâm của chủ hệ thống.
- Các mục có giới hạn trong [ROADMAP.md](../ROADMAP.md) (bộ cài chưa ký số, chưa kiểm thử xâm nhập của bên thứ ba…).

## 10. Phương án rollback

- Sprint 48–49 thêm cột và bảng mới (migration 0040, 0041), không đổi dữ liệu cũ. Quay về bản trước: `maris.sh rollback`
  (khôi phục database lúc trước khi cập nhật). Máy chạy từ mã nguồn: `git checkout` bản trước, `pnpm build`; cột, bảng mới không ảnh hưởng bản cũ.
- Doanh nghiệp DEMO là doanh nghiệp thường có cờ DEMO; bỏ nó không ảnh hưởng doanh nghiệp thật.
- Sprint 50 chỉ thêm tài liệu và test.
