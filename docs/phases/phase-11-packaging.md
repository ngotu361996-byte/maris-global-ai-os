# Báo cáo nghiệm thu Giai đoạn 11 – Đóng gói

Ngày: 2026-11-29 · Sprint 39–43 · PR #51, #52, #53 (đã merge), PR #54 (Sprint 42) và PR Sprint 43

Mẫu theo đặc tả Phần 41: Mục tiêu, Phạm vi, Danh sách nhiệm vụ, Mã nguồn, Kiểm thử, Tiêu chí nghiệm thu, Báo cáo, Rủi ro, Điều kiện còn thiếu, Phương án rollback.

## 1. Mục tiêu

Theo đặc tả (Phần 36–37), Giai đoạn 11 biến MARIS thành sản phẩm cài được và bán được:

- Bản quyền có chữ ký: cấp, kích hoạt, kiểm tra trực tuyến, thu hồi, giới hạn theo gói.
- Release Server và cập nhật có chữ ký: kênh, triển khai theo đợt, checksum, hoàn tác.
- Gói cài máy chủ và Docker image.
- Bộ cài Windows cho Worker, GPU Worker, Code Runner.
- MARIS Desktop Pro.
- Gói Plugin và Skill.
- Không nhúng API Key, Token hay mật khẩu vào bộ cài.

## 2. Phạm vi

Có trong giai đoạn này:

- **License Engine** (Sprint 39):
  - Bản quyền `MARIS-LICENSE-1.` ký Ed25519, gói Starter, Business, Enterprise, giới hạn người dùng, thiết bị, chi phí AI, dung lượng, module.
  - Kích hoạt, kiểm tra trực tuyến mỗi ngày, thu hồi, gia hạn 7 ngày; chỉ bản cài của chủ hệ thống cấp được bản quyền.
- **Release Server và cập nhật** (Sprint 40):
  - Gói có phiên bản, kênh Stable, Beta, DEMO, thành phần, nhật ký thay đổi, SHA-256, chữ ký, tương thích, phương án migration và hoàn tác, báo cáo kiểm thử, SBOM.
  - Canary, triển khai theo phần trăm, tạm dừng, rút bản (mời quay về bản trước).
  - Bản cài khách chỉ tin danh sách và bản kê có chữ ký của khóa bên cấp.
- **Gói cài máy chủ và Docker image** (Sprint 41):
  - Image API, Web, Worker; `compose.yaml` với Postgres, Redis, Caddy.
  - `maris.sh` (`maris.ps1`): cài, trạng thái, nhật ký, sao lưu, khôi phục, cập nhật từ gói đã duyệt, tự quay về bản cũ khi lỗi.
- **Bộ cài Worker cho Windows** (Sprint 42):
  - Ba bộ cài NSIS (Worker, GPU Worker, Code Runner) kèm Node.js ghim SHA-256, cài cho người dùng hiện tại.
  - Ghép nối trong bộ cài, cấu hình được cấp `maris-worker.ini`, cài không hỏi.
- **MARIS Desktop Pro** (Sprint 43):
  - Ứng dụng Tauri, bộ cài NSIS; kết nối máy chủ, ghim khóa bên cấp, xác thực thiết bị với khóa trong Windows Credential Manager, kiểm tra phần cứng.
  - Mở MARIS trong cửa sổ ứng dụng; tự hỏi cập nhật, kiểm chữ ký và SHA-256, chạy bộ cài mới.
- **Gói Plugin và Skill** (có từ Giai đoạn 4, dùng lại):
  - `pnpm ext pack|sign|verify`: gói Plugin có checksum và chữ ký Ed25519, nhà phát hành tin cậy, duyệt trước khi kích hoạt.
  - Skill xuất ra tệp `.maris-skill.json` (`maris.skill/v1`), nhập lại có kiểm checksum; Skill đi trong Plugin được ký cùng Plugin.

Không có trong giai đoạn này:

- Ký số bộ cài Windows (Authenticode); cần chứng chỉ của doanh nghiệp.
- Registry image dựng sẵn; chạy nhiều máy chủ, Kubernetes.
- Cổng thanh toán, tự gia hạn bản quyền.
- Worker tự cập nhật; Desktop cho macOS, Linux.

## 3. Danh sách nhiệm vụ

| Sprint | Nội dung | PR |
| --- | --- | --- |
| 39 | License Engine: cấp, kích hoạt, kiểm tra, thu hồi bản quyền | #51 |
| 40 | Release Server, cập nhật có chữ ký, triển khai theo đợt, SBOM, hoàn tác | #52 |
| 41 | Gói cài máy chủ, Docker image, `maris.sh` | #53 |
| 42 | Bộ cài Windows cho Worker, GPU Worker, Code Runner | #54 |
| 43 | MARIS Desktop Pro, cập nhật Desktop, nghiệm thu giai đoạn | Sprint 43 |

## 4. Mã nguồn

- **API:**
  - `apps/api/src/license/` (License Engine, `license-rules.ts`)
  - `apps/api/src/updates/` (Release Server, cập nhật, `update-rules.ts`, `desktop-updates.service.ts`)
- **Hợp đồng dữ liệu (Zod):** `packages/contracts/src/license.ts`, `packages/contracts/src/updates.ts`
- **Migration:** `packages/db/migrations/0038`, `0039`
- **Web:** `/license`, `/license/issue`, `/updates`, `/updates/publish`; `next.config.ts` chuyển `/api/v1/*` tới API khi chạy riêng
- **Đóng gói:**
  - `deploy/` (Dockerfile, compose.yaml, Caddyfile, maris.sh, maris.ps1)
  - `installers/windows/` (bộ cài Worker)
  - `apps/desktop/` (MARIS Desktop Pro: `core`, `src-tauri`, `ui`, `test-install.ps1`)
- **Tài liệu:** `docs/WORKER.md`, `docs/DESKTOP.md`, `docs/EXTENSION_SDK.md`

## 5. Kiểm thử

Lệnh `pnpm build && pnpm typecheck && pnpm lint && pnpm test` cho kết quả:

- 472 test của API qua (67 bộ), gồm 2 test e2e mới của Sprint 43.
- 7 test của lõi Desktop (Rust) qua.
- 14 test của Worker (12 qua, 2 bỏ qua khi máy không có Docker), 5 của SDK, 2 của DB qua.

CI (mỗi PR):

- `build-test`: quét bí mật, build, typecheck, migrate, test, kiểm tra lỗ hổng thư viện.
- `server-package`: cài cả hệ thống bằng `maris.sh install`, kiểm tra qua Caddy, không có secret trong image, sao lưu, image Worker.
- `windows-installers`, `windows-installers-test`: dựng ba bộ cài Worker, cài thật trên Windows, ghép nối với máy chủ giả, xử lý ảnh, ghép nối sai, gỡ cài đặt.
- `desktop-windows`: test lõi Desktop, dựng bộ cài, cài không hỏi, `--version`, `--self-test` (Credential Manager, phần cứng), gỡ cài đặt.

Những điều có test trong giai đoạn:

- **Bản quyền:** chữ ký sai, khóa lạ, sai bản cài, hết hạn, gia hạn, thu hồi trực tuyến; giới hạn người dùng, thiết bị, AI, dung lượng; module tắt thì mất quyền.
- **Cập nhật:** chỉ tin bản kê có chữ ký; SHA-256 sai thì bỏ tệp; canary và phần trăm triển khai ổn định; rút bản mời quay về; “Chuẩn bị cài” từ chối khi có việc đang chạy.
- **Máy chủ:** cài mới, cập nhật, quay về bản cũ khi API không lên (CI và chạy thử).
- **Desktop (Sprint 43):**
  - `GET /about` công khai; bản Desktop chỉ được mời khi đã “Chuẩn bị cài”, chữ ký kiểm được bằng khóa trong `/about`, tệp đúng SHA-256.
  - Không có khóa thiết bị, khóa sai, thiết bị bị thu hồi: 401.
  - Lõi Rust: chuẩn hóa địa chỉ, ghim khóa (không thay hết khóa), chữ ký Node kiểm được trong Rust, chữ ký sai hoặc khóa khác bị từ chối, bản không mới hơn bị bỏ, tên tệp an toàn.
  - Chạy thật trên máy đám mây: kết nối, xác thực, phần cứng, hộp thoại cập nhật bản 0.44.0, mở MARIS và đăng nhập trong ứng dụng.

Ảnh chụp: `screenshots/sprint39/`, `screenshots/sprint40/`, `screenshots/sprint43/` trong thư mục dự án.

## 6. Tiêu chí nghiệm thu

| Tiêu chí | Kết quả |
| --- | --- |
| Bản quyền có chữ ký, giới hạn theo gói, thu hồi được (Phần 36) | Đạt |
| Release Server: phiên bản, kênh, checksum, chữ ký, SBOM, rollback (Phần 37) | Đạt |
| Triển khai theo đợt, canary, tạm dừng, rút bản | Đạt |
| Gói cài máy chủ, Docker image | Đạt. Dựng image trên máy chủ từ mã nguồn |
| Bộ cài Worker, GPU Worker, Code Runner cho Windows | Đạt. Chưa ký số |
| MARIS Desktop Pro: kết nối máy chủ, xác thực thiết bị, kiểm tra phần cứng, tự cập nhật | Đạt. Chỉ Windows, chưa ký số |
| Gói Plugin và Skill | Đạt (từ Giai đoạn 4) |
| Không nhúng API Key, Token hay mật khẩu vào bộ cài | Đạt. CI kiểm image; bộ cài chỉ có mã, Node.js và thư viện; khóa sinh lúc cài hoặc lúc ghép nối |
| Cập nhật chỉ cài bản đã duyệt và có chữ ký hợp lệ | Đạt. Máy chủ, Desktop kiểm lại chữ ký và SHA-256 |
| Dữ liệu tenant tách biệt, mọi thay đổi ghi audit | Đạt |

## 7. Báo cáo

Giai đoạn 11 đóng gói MARIS thành sản phẩm. Chủ hệ thống cấp bản quyền có chữ ký cho khách hàng, phát hành bản cập nhật có chữ ký qua Release Server và triển khai dần. Khách hàng cài máy chủ bằng một lệnh `maris.sh install`, cập nhật bằng `maris.sh update` từ bản đã duyệt, quay về bản cũ khi lỗi. Máy Worker và máy nhân viên cài bằng bộ cài Windows, ghép nối bằng chuỗi dùng một lần. MARIS Desktop Pro cho máy tính văn phòng một cửa sổ MARIS riêng, xác thực máy với khóa trong kho khóa của Windows, và tự cập nhật bằng bản quản trị viên đã duyệt. Không bộ cài nào chứa khóa hay mật khẩu.

## 8. Rủi ro

- **Bộ cài chưa ký số:** Windows SmartScreen cảnh báo; người dùng phải bấm Run anyway. Cần chứng chỉ ký mã của doanh nghiệp.
- **Khóa bên cấp là gốc tin cậy:** lộ khóa riêng của bên cấp thì kẻ khác ký được bản quyền và bản cập nhật. Khóa niêm phong trong Secret Vault; cần sao lưu và quy trình thay khóa.
- **Ghim khóa lần đầu (Desktop):** lần kết nối đầu tin máy chủ đã nhập. Nhập nhầm máy chủ giả thì Desktop ghim khóa giả; cấp sẵn `maris-desktop.json` giảm rủi ro này.
- **Quay về bản cũ của máy chủ:** khôi phục dữ liệu lúc trước khi cập nhật, thay đổi sau đó mất.
- **Một máy chủ:** chưa có dự phòng; cần sao lưu định kỳ ra ngoài máy.

## 9. Điều kiện còn thiếu

- Ký số Authenticode cho bộ cài Worker và Desktop.
- Worker tự cập nhật; Desktop cho macOS, Linux; Worker chạy dạng Windows Service.
- Registry image dựng sẵn; nhiều máy chủ.
- Cổng thanh toán, tự gia hạn bản quyền; thay khóa bên cấp có kế hoạch.
- Build DEMO và giám sát sau phát hành (từ Giai đoạn 10).
- Mục nhỏ còn lại của Giai đoạn 2: gửi email lời mời, song ngữ vi/en, xoay vòng khóa `VAULT_MASTER_KEY`.

## 10. Phương án rollback

- **Máy chủ đã cài:** `maris.sh rollback` quay về bản trước; cập nhật lỗi tự quay về và khôi phục bản sao lưu.
- **Một bản cập nhật:** rút bản trên Release Server, bản cài đang dùng được mời quay về bản trước.
- **Desktop, Worker:** cài lại bộ cài bản trước (cài đè giữ cấu hình và khóa thiết bị). Thu hồi thiết bị trên Hạ tầng để cắt kết nối.
- **Mã nguồn MARIS:** quay về commit trước của `main`, `pnpm install`, `pnpm build`, chạy lại API và web.
- **Database:** migration chỉ đi tiến. 0038, 0039 thêm schema `license`, `updates` và RLS; mã cũ vẫn chạy trên database mới. Muốn trả về đúng trạng thái trước thì khôi phục bản `pg_dump` chụp trước khi migrate.
- **Tắt nhanh:** gỡ `updates.manage` để không ai “Chuẩn bị cài” bản mới; Desktop không nhận bản nào chưa được chuẩn bị cài.
