# Báo cáo nghiệm thu Giai đoạn 10 – AI Development Studio

Ngày: 2026-11-29 · Sprint 35–38 · PR #45, #46, #48 (đã merge) và PR Sprint 38

Mẫu theo đặc tả Phần 41: Mục tiêu, Phạm vi, Danh sách nhiệm vụ, Mã nguồn, Kiểm thử, Tiêu chí nghiệm thu, Báo cáo, Rủi ro, Điều kiện còn thiếu, Phương án rollback.

## 1. Mục tiêu

Theo đặc tả, Giai đoạn 10 xây Universal Coding Engine, Code Runner, Git Manager, AI IDE và hệ thống tự nâng cấp (Phần 28–31, M36). Cụ thể là:

- MARIS làm việc với kho mã nguồn qua Git, mỗi thay đổi trong một nhánh riêng, không bao giờ sửa thẳng nhánh chính hay bản đang chạy.
- AI lập trình đọc, tìm và sửa mã trong nhánh đó, có AI thứ hai kiểm tra chéo, dùng AI Provider có trong MARIS.
- Chạy cài đặt, build và kiểm thử trong sandbox trên máy Code Runner; đọc lỗi kèm file và dòng; AI tự sửa và chạy lại.
- Tự nâng cấp theo ba cấp (Phần 30): cấp 3 bắt buộc duyệt trước khi phát hành; AI không tự sửa cơ chế phê duyệt hay tự cấp quyền phát hành.
- Phát hành có phiên bản, ký số, hoàn tác được.

## 2. Phạm vi

Có trong giai đoạn này:

- **Kho mã nguồn và Git Manager** (Sprint 35):
  - Thêm kho qua https với token trong Secret Vault; nhánh làm việc `maris/...` là worktree riêng.
  - Cây thư mục, xem và sửa file (chống ghi đè khi file đã đổi), tìm trong mã, thay đổi so với nhánh gốc, commit, đẩy nhánh.
  - Chặn đường dẫn ra ngoài worktree, `.git`, liên kết tượng trưng; cấu hình Git cứng (không hook, không lệnh ngoài).
- **Universal Coding Engine** (Sprint 36):
  - AI trả một thao tác JSON mỗi lượt (đọc, tìm, ghi, sửa, xóa, xong); mọi thao tác đi qua Git Manager.
  - Chế độ một AI hoặc hai AI (lập trình và kiểm tra chéo); nhật ký từng bước, chi phí, giới hạn ngân sách, dừng khẩn cấp.
- **Test Center và Error Center** (Sprint 37):
  - Cấu hình kiểm thử theo kho: ảnh Docker, lệnh cài đặt, các bước, dịch vụ PostgreSQL và Redis.
  - Chạy trên bản chụp nhánh, trong Docker của máy Code Runner (không đặc quyền, không Internet ở bước kiểm thử).
  - Đọc lỗi TypeScript, ESLint, Jest/Vitest, node --test, pytest, traceback; Error Center; AI chạy kiểm thử, sửa, chạy lại.
- **Tự nâng cấp có phê duyệt, Approval Center, Release Manager** (Sprint 38):
  - Trình duyệt commit đã chốt của một nhánh; tự xếp cấp 1–3 theo file thay đổi; người trình chỉ nâng được cấp.
  - Kiểm tra: ảnh hưởng, chạm cơ chế phê duyệt, quét bí mật, kiểm thử trên đúng bản đó, kiểm tra chéo, chi phí.
  - Duyệt, từ chối có lý do, phát hành bằng commit gộp, thẻ phiên bản, ký Ed25519, đẩy lên kho; hoàn tác bằng commit đảo ngược.

Không có trong giai đoạn này:

- Build DEMO và bản xem trước chạy thử (Phần 30 bước 14–15).
- Phân phối cập nhật tới máy đang chạy MARIS và giám sát sau phát hành (bước 20–21; Update Server thuộc Giai đoạn 11).
- Gọi Claude Code, Codex, Aider dạng CLI; AI chỉ dùng AI Provider qua API.
- Kho qua SSH; tạo Pull Request trên GitHub (phát hành gộp thẳng vào nhánh sau khi duyệt trong MARIS).
- Bộ nhớ đệm thư viện giữa các lần kiểm thử; kiểm thử tự động khi commit.

## 3. Danh sách nhiệm vụ

| Sprint | Nội dung | PR |
| --- | --- | --- |
| 35 | Kho mã nguồn, nhánh làm việc, Git Manager, sửa mã, commit, đẩy | #45 |
| 36 | Universal Coding Engine: AI lập trình, kiểm tra chéo, chi phí | #46 |
| 37 | Test Center, Error Center, kiểm thử trên Code Runner, AI tự sửa lỗi | #48 |
| 38 | Tự nâng cấp ba cấp, Approval Center, Release Manager, ký số, hoàn tác, nghiệm thu | Sprint 38 |

## 4. Mã nguồn

- **API:** `apps/api/src/dev/`
  - `dev.service.ts` (Git Manager, chốt bản trình duyệt, gộp và hoàn tác phát hành), `git.ts` (chạy Git không qua shell)
  - `coding.service.ts`, `coding-rules.ts` (Universal Coding Engine)
  - `tests.service.ts`, `test-rules.ts` (Test Center, đọc lỗi)
  - `releases.service.ts`, `release-rules.ts` (Approval Center, Release Manager, xếp cấp, quét bí mật, ký số)
- **Worker:** `apps/worker/src/devtest.ts` (chạy kiểm thử trong Docker)
- **Hợp đồng dữ liệu (Zod):** `packages/contracts/src/dev.ts`
- **Migration:** `packages/db/migrations/0034` đến `0037`
- **Web:** `/dev`, `/dev/repo`, `/dev/workspace` (tab AI lập trình, Mã nguồn, Kiểm thử, Thay đổi, Lịch sử, Trình duyệt), `/dev/errors`, `/dev/approvals`, `/dev/releases`

## 5. Kiểm thử

Lệnh `pnpm build && pnpm typecheck && pnpm lint && pnpm test` cho kết quả:

- 447 test của API qua (61 bộ), gồm 5 test e2e và 6 test đơn vị mới của Sprint 38.
- 14 test của Worker (12 qua, 2 bỏ qua khi máy không có Docker), 5 của SDK, 2 của DB qua.

Những điều có test trong giai đoạn:

- **Git Manager:** đường dẫn `..`, `.git`, liên kết tượng trưng bị chặn; sửa file đã đổi bị từ chối; token không lộ trong lỗi hay nhật ký; tenant khác không thấy kho.
- **AI lập trình:** thao tác không hợp lệ bị trả lại; AI phải đọc trước khi ghi đè; khóa nhánh khi AI đang làm; AI kiểm tra chéo không có thao tác nào; chi phí và dừng khẩn cấp.
- **Kiểm thử:** chỉ máy Code Runner nhận việc; cần `infra.code`; bản chụp có thay đổi chưa commit, bỏ file bị ignore; đọc lỗi đúng file, dòng; AI chạy kiểm thử, sửa, chạy lại; Worker chạy Docker thật (chạy thử trên máy đám mây).
- **Tự nâng cấp (Sprint 38):**
  - Phải commit hết trước khi trình; mỗi nhánh một bản đang chờ; không hạ được cấp.
  - Xếp cấp đúng cho tài liệu, mã ứng dụng, migration, xác thực, CI, thư viện, backend, file phân quyền.
  - Bí mật trong thay đổi chặn duyệt và phát hành, kiểm tra lại không xóa được.
  - Cấp 1 phát hành ngay; cấp 3 bị chặn tới khi được duyệt và kiểm thử đạt trên đúng tree đó.
  - Trên kho từ xa: commit gộp hai cha, thẻ có chú thích, nội dung đúng; xung đột thì không đổi gì trên kho.
  - Chữ ký hợp lệ; sửa bản kê thì chữ ký báo không khớp; khóa riêng không lưu dạng rõ.
  - Hoàn tác: commit mới trên cùng, tree bằng tree trước khi phát hành, thẻ `-rollback`; không hoàn tác hai lần.
  - Thành viên không trình, không duyệt, không phát hành, không hoàn tác được (403); AI trả thao tác `approve`, `release` thì bị coi là không hợp lệ; chỉ Owner và Administrator có `dev.approve`.

Ảnh chụp: `screenshots/sprint35/` đến `screenshots/sprint38/` trong thư mục dự án.

## 6. Tiêu chí nghiệm thu

| Tiêu chí | Kết quả |
| --- | --- |
| Git làm hệ thống quản lý mã nguồn (Phần 31) | Đạt |
| Mỗi thay đổi trong nhánh riêng, AI không sửa thẳng Production (Phần 30) | Đạt. AI chỉ ghi trong worktree `maris/...`, không commit, không đẩy |
| Universal Coding Engine, nhiều AI, kiểm tra chéo (Phần 29) | Đạt. Qua AI Provider; chưa có adapter CLI |
| Code Runner chạy build và kiểm thử trong sandbox | Đạt. Docker trên máy Code Runner, không Internet ở bước kiểm thử |
| Error Center đọc lỗi, AI tự sửa | Đạt |
| Ba cấp nâng cấp, cấp 3 bắt buộc duyệt trước khi phát hành (Phần 30) | Đạt. Cấp 3 cần thêm kiểm thử đạt trên đúng bản đó |
| AI không tự thay đổi cơ chế phê duyệt hay tự cấp quyền phát hành | Đạt. Không có thao tác AI nào tới phê duyệt; file cơ chế phê duyệt luôn cấp 3 và được cảnh báo |
| Kiểm tra bảo mật trước khi phát hành | Đạt. Quét bí mật theo mẫu; chưa quét lỗ hổng thư viện |
| Ký số bản phát hành | Đạt. Ed25519 theo doanh nghiệp, kiểm lại mỗi lần xem |
| Rollback | Đạt. Commit đảo ngược, không xóa lịch sử |
| Build DEMO, xem trước, phân phối cập nhật, giám sát | Chưa. Ghi ở mục 9 |
| Dữ liệu tenant tách biệt, mọi thay đổi ghi audit | Đạt |

## 7. Báo cáo

Giai đoạn 10 cho MARIS một xưởng lập trình riêng: chủ hệ thống thêm kho mã nguồn, giao việc cho AI trong một nhánh tách biệt, xem từng bước AI làm, cho AI thứ hai kiểm tra, chạy kiểm thử trên máy Code Runner của mình, rồi trình bản nâng cấp để duyệt. MARIS tự xếp cấp theo file thay đổi, quét bí mật, chỉ tính kiểm thử chạy trên đúng mã sẽ phát hành, và chặn phát hành cấp 3 khi chưa duyệt. Phát hành là một commit gộp có phiên bản, ký số và đẩy lên kho; hoàn tác là một commit đảo ngược. AI không có đường nào tới phê duyệt hay phát hành. Việc đưa bản mới vào máy đang chạy MARIS vẫn do người vận hành làm (cập nhật từ kho), cho tới khi có Update Server ở Giai đoạn 11.

## 8. Rủi ro

- **Xếp cấp theo đường dẫn:** một thay đổi nguy hiểm đặt trong thư mục lạ được xếp cấp 2. Mặc định của mã lạ là cấp 2, mọi thư mục lõi đã biết là cấp 3; người duyệt luôn thấy danh sách file và nâng được cấp.
- **Quét bí mật theo mẫu:** không bắt được mọi dạng bí mật (ví dụ mật khẩu ngắn, khóa mã hóa lạ). Không thay được việc người duyệt đọc thay đổi.
- **Một người vừa trình vừa duyệt:** Owner tự duyệt được bản của mình (doanh nghiệp nhỏ thường chỉ có một người). Muốn tách vai trò thì chỉ cấp `dev.approve` cho người khác.
- **Kiểm thử chạy trên máy của doanh nghiệp:** Code Runner chạy mã của kho; Docker giới hạn quyền nhưng không bằng máy riêng biệt. Chỉ người có `infra.code` chạy được.
- **Phát hành lỗi giữa chừng:** nếu đẩy lên kho xong mà ghi database lỗi, thẻ đã có trên kho; cần xóa thẻ tay rồi phát hành lại.
- **Kho chỉ có trong MARIS:** không có kho từ xa thì bản phát hành chỉ nằm trên máy chủ MARIS; cần sao lưu thư mục `DEV_WORKSPACE_DIR`.

## 9. Điều kiện còn thiếu

- Build DEMO và bản xem trước chạy thử trước khi duyệt.
- Phân phối cập nhật đã ký tới máy chủ, Desktop, Worker và giám sát sau phát hành (Update Server, Giai đoạn 11).
- Adapter CLI cho Claude Code, Codex, Aider; kho qua SSH; Pull Request trên GitHub.
- Quét lỗ hổng thư viện phụ thuộc; bộ nhớ đệm thư viện cho kiểm thử.
- Mục nhỏ còn lại của Giai đoạn 2: gửi email lời mời, song ngữ vi/en, xoay vòng khóa `VAULT_MASTER_KEY`.

## 10. Phương án rollback

- **Một bản phát hành:** bấm Hoàn tác ở Release Manager (commit đảo ngược, thẻ `-rollback`), rồi cập nhật bản đang chạy từ kho.
- **Mã nguồn MARIS:** quay về commit trước của `main` (`git checkout <commit>`, `pnpm install`, `pnpm build`), rồi chạy lại API và web.
- **Database:** migration chỉ đi tiến.
  - 0034 đến 0037 thêm schema `dev`, bảng, quyền `dev.*` và chính sách RLS.
  - Mã cũ vẫn chạy trên database mới.
  - Muốn trả về đúng trạng thái trước thì khôi phục bản `pg_dump` chụp trước khi migrate.
- **Tắt nhanh mà không cần rollback:**
  - Gỡ `dev.approve` khỏi mọi vai trò để không ai phát hành được.
  - Gỡ `dev.write`, `infra.code` để dừng AI lập trình và kiểm thử; tắt Worker Code Runner (chạy không có `--allow-code`).
