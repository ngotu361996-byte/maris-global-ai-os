# Danh mục bàn giao

Đối chiếu 26 sản phẩm bàn giao của đặc tả Phần 42 với nơi chúng nằm trong kho mã. Bản này lập ở Sprint 50 (Giai đoạn 13).
`apps/api/test/sprint50.e2e-spec.ts` kiểm danh mục còn đủ 26 mục và mọi đường dẫn bên dưới còn tồn tại.

Cột **Trạng thái**: *Có* là đã bàn giao đầy đủ; *Có, có giới hạn* là dùng được nhưng còn thiếu phần ghi ở cột Ghi chú (chi tiết ở
[Lộ trình](ROADMAP.md)).

| # | Sản phẩm | Ở đâu | Trạng thái | Ghi chú |
| --- | --- | --- | --- | --- |
| 1 | Toàn bộ mã nguồn | [README](../README.md), thư mục [apps](../apps), [packages](../packages) | Có | Monorepo pnpm + Turborepo: API NestJS, web Next.js, Worker, Desktop (Tauri), SDK, migration |
| 2 | Kiến trúc tổng thể | [ARCHITECTURE.md](ARCHITECTURE.md), [ADR](adr/0001-modular-monolith.md) | Có | Modular Monolith; mỗi giai đoạn có một mục |
| 3 | Sơ đồ hệ thống | [SYSTEM_DIAGRAM.md](SYSTEM_DIAGRAM.md) | Có | Sơ đồ thành phần, luồng request có tenant, luồng Worker, luồng phát hành |
| 4 | Database Schema | [DATABASE.md](DATABASE.md), [migrations](../packages/db/migrations) | Có | Sinh tự động từ database sau migration; RLS từng bảng |
| 5 | API Documentation | [API.md](API.md), [api-contract.json](../apps/api/test/api-contract.json) | Có | Sinh tự động từ router: mọi route, quyền, trường body |
| 6 | Extension SDK | [EXTENSION_SDK.md](EXTENSION_SDK.md), [packages/sdk](../packages/sdk) | Có | Plugin khai báo (Skill, Workflow, Connector); chưa chứa mã chạy |
| 7 | Agent Templates | [TEMPLATES.md](TEMPLATES.md#ai-agent-34-agentsts) | Có | 34 Agent theo Phần 09 |
| 8 | Skill Templates | [TEMPLATES.md](TEMPLATES.md) | Có | |
| 9 | Workflow Templates | [TEMPLATES.md](TEMPLATES.md) | Có | |
| 10 | Connector Templates | [TEMPLATES.md](TEMPLATES.md) | Có | Cài vào luôn ở trạng thái **Chưa kích hoạt** |
| 11 | Docker Compose | [docker-compose.yml](../docker-compose.yml) (phát triển), [deploy/compose.yaml](../deploy/compose.yaml) (máy chủ) | Có | |
| 12 | Server Deployment Package | [deploy](../deploy/README.md) (`maris.sh`, `maris.ps1`, Dockerfile) | Có, có giới hạn | Một máy chủ; image dựng từ mã nguồn trên máy chủ |
| 13 | Desktop Installer | [DESKTOP.md](DESKTOP.md), [apps/desktop](../apps/desktop) | Có, có giới hạn | Windows 64-bit; bộ cài chưa ký số |
| 14 | GPU Worker Installer | [WORKER.md](WORKER.md#cài-trên-windows-bằng-bộ-cài), [installers/windows](../installers/windows) | Có, có giới hạn | Windows 64-bit; chưa ký số, chưa tự cập nhật |
| 15 | Code Runner Installer | [WORKER.md](WORKER.md#máy-chạy-mã-code-runner), [installers/windows](../installers/windows) | Có, có giới hạn | Như mục 14; cần Docker trên máy |
| 16 | Update Server | [ARCHITECTURE.md](ARCHITECTURE.md#release-server-và-cập-nhật-giai-đoạn-11), trang `/updates`, `/updates/publish` | Có | Gói ký Ed25519, SHA-256, kênh stable/beta/demo |
| 17 | License Management | [ARCHITECTURE.md](ARCHITECTURE.md#license-engine-giai-đoạn-11), trang `/license`, `/license/issue` | Có, có giới hạn | Chưa có cổng thanh toán, tự gia hạn |
| 18 | Test Suite | [apps/api/test](../apps/api/test), [Hướng dẫn lập trình](DEVELOPER_GUIDE.md#kiểm-thử) | Có | 520+ test API, test Worker, SDK, DB, Desktop; CI 6 job |
| 19 | Test Reports | [Báo cáo các giai đoạn](phases), [LOAD_TEST.md](LOAD_TEST.md), [RECOVERY.md](RECOVERY.md#kết-quả-đo) | Có | |
| 20 | Security Reports | [SECURITY.md](SECURITY.md), [Báo cáo Giai đoạn 12](phases/phase-12-security-testing.md) | Có, có giới hạn | Chưa có kiểm thử xâm nhập của bên thứ ba |
| 21 | Backup và Recovery Guide | [RECOVERY.md](RECOVERY.md) | Có | RPO, RTO đo được |
| 22 | User Guide tiếng Việt | [USER_GUIDE.md](USER_GUIDE.md), [DEMO.md](DEMO.md) | Có | |
| 23 | Developer Guide | [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) | Có | |
| 24 | Administrator Guide | [ADMIN_GUIDE.md](ADMIN_GUIDE.md) | Có | |
| 25 | Release Notes | [RELEASE_NOTES.md](RELEASE_NOTES.md), [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) | Có | Bản 1.0.0 chờ phê duyệt; cách phát hành ở danh sách kiểm tra |
| 26 | Roadmap phát triển tiếp theo | [ROADMAP.md](ROADMAP.md) | Có | |

## Hai yêu cầu chung của Phần 42

- **Không bàn giao mã giả lập thay chức năng thật.** Màn hình không điền số mẫu: chưa có nguồn dữ liệu thì ghi "Chưa kết nối".
  Bản DEMO chỉ nạp dữ liệu người dùng tự nhập được (khách hàng, nội dung, chi phí…), có chữ "(mẫu)", trong một doanh nghiệp riêng
  có nhãn DEMO; không có doanh thu, đơn hàng, số liệu kênh giả ([DEMO.md](DEMO.md)).
- **Connector chưa có quyền hoặc chưa được xét duyệt phải ghi rõ là chưa kích hoạt.**
  - Connector Hub: mọi Connector mới, cài từ mẫu, nhập từ tệp, hoặc vừa đổi địa chỉ, khóa, thao tác đều ở "Chưa kích hoạt" cho tới khi
    người có quyền `ai.approve` bấm Kích hoạt.
  - Kênh Meta, Google, TikTok, cửa hàng: chức năng nào chưa được cấp quyền (hoặc ứng dụng chưa được nền tảng xét duyệt) thì hiện là chưa dùng được
    trong trung tâm của kênh đó.
  - Trang Nghiệm thu DEMO ghi "chưa kích hoạt" cho trung tâm thiếu kết nối, đọc từ kết nối thật của doanh nghiệp.
