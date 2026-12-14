# Trạng thái dự án

Cập nhật: 2026-12-06 · Giai đoạn hiện tại: **15 – Media AI (Sprint 119, làm video tự động bằng một nút)**; bản 1.0.0 chờ nghiệm thu DEMO và phê duyệt

| Giai đoạn | Trạng thái |
| --- | --- |
| 0–1. Audit và Architecture | Xong (báo cáo đã duyệt Q1–Q6) |
| 2. Core Platform | Sprint 1, 2 và màn hình quản trị đã merge; còn vài mục nhỏ (bên dưới) |
| 3. AI Central Command | Xong: Sprint 3–8 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-3-ai-central-command.md) |
| 4. Skills, Workflow, Connector, Plugin | Xong: Sprint 9–12 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-4-open-ecosystem.md). Plugin chạy mã chờ sandbox ở Giai đoạn 5 |
| 5. Hạ tầng | Xong: Sprint 13–15 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-5-infrastructure.md) |
| 6. Content Factory | Xong: Sprint 16–20 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-6-content-factory.md) |
| 7. Meta Platform | Xong: Sprint 21–25 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-7-meta-platform.md) |
| 8. Multi-Platform | Xong: Sprint 26–30 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-8-multi-platform.md) |
| 9. Business Intelligence | Xong: Sprint 31–34 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-9-business-intelligence.md) |
| 10. AI Development Studio | Xong: Sprint 35–38 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-10-ai-development-studio.md) |
| 11. Đóng gói | Xong: Sprint 39–43 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-11-packaging.md) |
| 12. Bảo mật và Kiểm thử | Xong: Sprint 44–47 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-12-security-testing.md) |
| 13. DEMO | Xong: Sprint 48–50 đã merge. [Báo cáo nghiệm thu](docs/phases/phase-13-demo.md); chờ chủ hệ thống nghiệm thu 40 trung tâm |
| 14. Release | Sprint 51: chuẩn bị 1.0.0, chưa phát hành (chờ nghiệm thu DEMO và phê duyệt). [Danh sách kiểm tra](docs/RELEASE_CHECKLIST.md) |
| B2B Engine V1.0 (GĐ07.4.9) | Chủ hệ thống mở 2026-12-13, chọn phương án MARIS B2B Hybrid. Hồ sơ PHASE 01–03 ở [docs/b2b](docs/b2b/README.md). Sprint B1: đăng ký, xác minh, duyệt đối tác và cổng `/partner` (migration 0051, cờ `B2B_ENABLED` tắt mặc định, chỉ DEMO). Sprint B2: đối tác gửi giấy tờ, mời người, hạng đại lý (migration 0052) |
| 15. Media AI (AI sửa ảnh, video) | Chủ hệ thống chọn làm ngay sau Sprint 51 (2026-11-30), theo bản thiết kế 5 sprint A–E. Sprint 52 (A, đã merge): kế hoạch chỉnh sửa, Media AI, tách nền, phóng to. Sprint 53 (B, đã merge): phụ đề tự động. Sprint 54 (đã merge): che chữ cũ trên video. Sprint 55 (đã merge): AI tự tìm chữ cũ, phụ đề đè lên vùng che. Sprint 56 (đã merge): lồng tiếng theo phụ đề. Sprint 57 (đã merge): cắt khoảng lặng (`vid.silence_cut`). Sprint 58 (đã merge): chia cảnh video (`vid.analyze`, phần chia cảnh và ảnh đại diện). Sprint 59 (đã merge): AI mô tả từng cảnh (phần còn lại của `vid.analyze`). Sprint 60 (đã merge): agent AI Phụ đề và Bản địa hóa (một lần bấm: nghe lời, dịch, lồng tiếng). Sprint 61 (đã merge): dựng video từ nhiều đoạn, thêm nhạc nền (`vid.assemble`, phần nối đoạn và nhạc). Sprint 62 (đã merge): chuyển cảnh mờ dần và chữ trên video dựng. Sprint 63 (đã merge): giọng đọc trong video dựng, nhạc tự nhỏ lại khi có giọng (`vid.assemble`, phần còn lại). Sprint 64 (đã merge): thêm đoạn dựng bằng cách bấm vào cảnh đã chia, giọng đọc bắt đầu ở thời điểm tùy chọn. Sprint 65 (đã merge): chống rung và chỉnh màu trong Xử lý video (`vid.stabilize_color`, chưa có LUT thương hiệu). Sprint 66 (đã merge): nhiều biến thể của một video dựng để thử quảng cáo (`vid.variants`: đổi cảnh mở đầu, chữ kêu gọi, giọng đọc). Sprint 67 (đã merge): agent AI Biên tập video đề xuất bản dựng từ các cảnh đã mô tả (chọn cảnh, thứ tự, chữ), người dùng duyệt rồi mới dựng. Sprint 68 (đã merge): khung hình bám theo chủ thể khi đổi khung video (`vid.smart_reframe`, chỉ dùng FFmpeg, chưa nhận dạng người bằng AI). Sprint 69 (mở đầu Sprint D, sửa ảnh): đặt sản phẩm đã tách nền lên ảnh nền có sẵn trong kho, có bóng đổ (`img.scene`: phần "ảnh có sẵn" của `img.replace_bg` và `img.product_scene`, chưa tạo nền bằng AI). Sprint 70: bố cục ảnh quảng cáo theo mẫu (`img.layout`: tiêu đề, dòng phụ, giá, nút kêu gọi, logo; chữ do người nhập, không do AI vẽ). Sprint 71: một lần lập ra nhiều kế hoạch, mỗi cỡ nền tảng một ảnh (`img.market_variants`, phần theo cỡ nền tảng). Sprint 72: AI trên mây vẽ lại ảnh theo lời mô tả (`img.edit_prompt`, khả năng `image.edit` của OpenAI, trả tiền theo lần); chủ hệ thống đã chạy bằng key thật ngày 2026-12-01 (kiểu Kỹ, chất lượng Cao, khoảng 0,05 USD). Sprint 73: AI dịch chữ có sẵn trong ảnh sang ngôn ngữ khác (`img.translate_text`). Sprint 74: AI xóa vật thừa trong các vùng người dùng khoanh (`img.erase_object`, có mặt nạ); chủ hệ thống đã xóa sạch vật thừa bằng key thật ngày 2026-12-01. Sprint 75: AI chỉnh ánh sáng cho ảnh sản phẩm (`img.relight`), việc cuối của phần sửa ảnh trong Sprint D; chủ hệ thống đã chỉnh được bằng key thật ngày 2026-12-01. Sprint 76 (mở đầu Sprint E): AI so ảnh thành phẩm với ảnh gốc và ghi khác biệt vào Kiểm định tự động (`qa.visual`, phần ảnh). Chủ hệ thống chọn tự đăng ký Kling API (2026-12-02). Sprint 77: AI làm video ngắn từ một ảnh trong kho bằng Kling (`vid.image_to_video`), trả tiền theo giây; chủ hệ thống đã chạy được với key Kling thật ngày 2026-12-02. Sprint 78: AI so một video thành phẩm với ảnh gốc qua một bảng khung hình do trình duyệt lấy (`qa.visual` cho video); chủ hệ thống đã chạy với gpt-4o ngày 2026-12-02. Sprint 79: AI vẽ nền mới quanh sản phẩm theo lời tả cảnh, giữ nguyên phần trong khung khoanh (`img.replace_bg` theo lời mô tả). Sprint 80: hai giọng người Việt của Azure Speech cho giọng đọc và lồng tiếng, theo phản hồi của chủ hệ thống rằng giọng OpenAI đọc tiếng Việt chưa hay; chủ hệ thống đã lồng tiếng được bằng giọng HoaiMy với key Azure thật ngày 2026-12-02. Sprint 81: video Kling có thể kết thúc ở một ảnh thứ hai trong kho (khung hình cuối, chỉ `kling-4.0`); chủ hệ thống đã chạy với key Kling thật ngày 2026-12-02. Sprint 82: agent AI Đạo diễn sáng tạo lập kế hoạch từ một yêu cầu bằng lời (chọn tệp, công cụ, ước chi phí), người dùng tự chạy từng bước; chủ hệ thống đã chạy với gpt-4o-mini ngày 2026-12-03. Sprint 83: mỗi bước của kế hoạch mở thẳng khung công cụ của nó, có điền sẵn. Sprint 84: kế hoạch có bước được lưu lại, xem lại được sau khi rời trang, người dùng đánh dấu bước đã làm; chủ hệ thống đã chạy trên máy mình ngày 2026-12-03. Sprint 85: nút "Mở công cụ này" cuộn thẳng tới đúng phần của khung dài (che chữ cũ, chống rung, bản địa hóa). Sprint 86: phong cách đọc cho giọng đọc và lồng tiếng, thêm hai giọng tiếng Việt biểu cảm MAI-Voice của Azure (bản thử nghiệm). Sprint 87: nhạc nền trong khung "Xử lý video" (nhạc tự lặp, nhỏ dần ở cuối, tự nhỏ lại khi có giọng đọc), theo phản hồi của chủ hệ thống; chủ hệ thống đã thấy ô nhạc trên máy mình ngày 2026-12-03 nhưng báo "không thấy nhạc". Sprint 88: Worker đưa mọi bài nhạc về cùng một độ to trước khi trộn, âm lượng nhạc mặc định 35%; chủ hệ thống cập nhật rồi báo "ok rồi" ngày 2026-12-03. Sprint 89: "Làm bản theo ngôn ngữ (tự động)" chọn được giọng đọc và phong cách đọc; chủ hệ thống đã thấy hai ô này trên máy mình ngày 2026-12-03. Sprint 90: ô "Xong thì tự xử lý video" để bản tự động làm xong là gửi luôn biểu mẫu xử lý video (kèm nhạc nền đã chọn). Sprint 91: "Dựng video từ nhiều đoạn" che được chữ cũ của từng đoạn, theo phản hồi của chủ hệ thống ngày 2026-12-03; sau đó vùng che được nới cho trùm hết dòng chữ dài (chủ hệ thống gửi ảnh vùng che đã trùm hết cùng ngày). Sprint 92: chữ tự gõ của video dựng đặt được vào đúng vùng che. Sprint 93: phụ đề đã dịch của từng video in lên các đoạn của video dựng, nằm trên vùng che. Sprint 94: chọn màu chữ, màu viền và màu dải che của video dựng. Sprint 95: phụ đề trên dải che tự xuống dòng và đọc được, bỏ được dải che AI tìm sai. Sprint 96: che chữ cũ đúng lúc chữ hiện |

## Nâng giới hạn gói BUSINESS lên 100 (2026-12-04)

Theo yêu cầu của chủ hệ thống: mỗi nền tảng cho tối đa 100 trang hoặc tài khoản đang bật, vẫn chọn bật hay tắt từng cái (chỉ cái đang bật được tính).

- Meta: 100 Page (đặc tả: 20) và 100 tài khoản quảng cáo (đặc tả: 10). Hạn mức ngày tăng theo tỷ lệ: 300 bài mỗi ngày (vẫn 3 bài mỗi Page), 2.000 lượt trả lời, 15.000 lượt gọi API; ngân sách mỗi nhóm của API Governor gấp 5 (vẫn chỉnh được)
- TikTok: 100 tài khoản (trước 10). Google: 100 tài khoản Google, 100 kênh YouTube đang bật (trước 10 và 10)
- Google Ads và TikTok Ads: 100 tài khoản mỗi nền tảng, tính riêng (trước 30 chung cho cả hai)
- Website: 100 (trước 20). Cửa hàng Shopify và POSCake: 100 (trước 10)
- Không có migration. Giới hạn nằm ở `packages/contracts` (`META_LIMITS`, `API_GROUP_INFO`, `TIKTOK_LIMITS`, `GOOGLE_LIMITS`, `ADS_MULTI_LIMITS.accountsPerPlatform`, `WEB_LIMITS`, `COMMERCE_LIMITS`)

## Sprint 1 (đã merge)

- Monorepo pnpm + Turborepo, Docker Compose (PostgreSQL 16 + pgvector, Redis, MinIO)
- Migration `0001`: schema `identity`, `security`, Row-Level Security theo tenant, role runtime `maris_app`
- Bootstrap Owner, đăng nhập, khóa tài khoản, MFA TOTP, Tenant qua `X-Tenant-Id`, RBAC 4 vai trò, audit log chuỗi hash
- Web: đăng nhập, khung giao diện 5 vùng; CI đầy đủ

## Sprint 2

- Migration `0002`: lời mời, Secret Vault, outbox, quyền `secrets.read` / `secrets.manage`
- Mời thành viên (token dùng một lần, 7 ngày), chấp nhận lời mời, đổi vai trò, gỡ thành viên
- Secret Vault chỉ ghi: `POST/GET/DELETE /api/v1/secrets`, trả về `secret://<id>`
- Outbox → BullMQ `maris-events`
- Rate limit trên Redis (toàn API, đăng nhập, chấp nhận lời mời, MFA)
- Phiên trình duyệt bằng cookie httpOnly + header chống CSRF; web không còn giữ token

## Màn hình quản trị (web)

- `/secrets`: thêm, xem danh sách, xóa key; giá trị không bao giờ hiển thị lại
- `/members`: mời (đường dẫn `/invite#token`, token nằm sau `#` nên không đi vào log máy chủ), đổi vai trò, gỡ, hủy lời mời
- `/invite`: người được mời đặt tên và mật khẩu, hoặc đăng nhập nếu đã có tài khoản

## Còn lại của Giai đoạn 2

- Gửi email lời mời (hiện Owner tự chia sẻ đường dẫn/token)
- next-intl (vi, en); audit cho sự kiện cấp người dùng (đăng nhập, bật MFA)
- Xoay vòng khóa `VAULT_MASTER_KEY` (cột `key_version` đã có)

## Sprint 3 – AI Gateway và AI Chat (Giai đoạn 3)

- Migration `0003`: schema `ai` (providers, conversations, messages, provider_calls), quyền `ai.chat` (mọi vai trò mặc định) và `ai.manage` (owner, administrator)
- Universal AI Provider Gateway: OpenAI, Anthropic (Claude), Gemini, Ollama, mọi API tương thích OpenAI (OpenRouter, DeepSeek, Qwen, Grok). Key lấy từ Secret Vault theo `secret://`
- AI Router: thứ tự dự phòng chỉnh trên giao diện, retry + backoff cho lỗi tạm thời, timeout theo thời gian im lặng, circuit breaker trên Redis (3 lỗi/60 giây → bỏ qua 30 giây). Chỉ chuyển AI trước khi có chữ đầu tiên; lỗi 400 không chuyển AI
- Chống SSRF cho base URL (https công khai; Ollama loopback; `AI_ALLOW_PRIVATE_URLS` cho mạng nội bộ), không theo redirect
- AI Chat: hội thoại riêng từng người (RLS theo user), stream SSE, dừng giữa chừng, lịch sử làm ngữ cảnh, system prompt không cho thực thi hành động
- Token và chi phí: ghi mỗi lượt gọi (kể cả lỗi) vào `ai.provider_calls`, giá theo USD/1 triệu token do người dùng nhập; `GET /api/v1/ai/usage`
- Web: `/chat`, `/ai` (AI Provider), khung AI Chat bên phải mọi trang

## Sprint 4 – AI Agent, chế độ chat, bộ nhớ dự án (Giai đoạn 3)

- Migration `0004`: `ai.agents` + `ai.agent_versions` (mỗi lần sửa lưu một phiên bản), `ai.projects`, `ai.memories`, cột `agent_id` / `project_id` / `mode` cho hội thoại; quyền mới `ai.memory` (owner, administrator, manager)
- AI Agent: tên, vai trò, prompt, Provider/Model riêng, tiêu chí đánh giá, trạng thái, phiên bản. 34 Agent mẫu theo Phần 09 cài bằng một nút (chạy lại không tạo trùng)
- Chế độ chat: Trao đổi, Nghiên cứu, Điều hành, Chuyên gia, Lập trình, Giám sát, Phát triển phần mềm
- Bộ nhớ dự án lưu trong MARIS (không phụ thuộc AI Provider), mục ghim đọc trước, tối đa 16.000 ký tự mỗi lượt; được rào trong `<project_memory>` và luôn đứng sau quy tắc an toàn của MARIS
- Thứ tự chọn AI: Provider chọn trong hội thoại > Provider của Agent > thứ tự dự phòng
- Web: `/agents`, `/memory`; chọn Agent, chế độ, dự án trong Chat; câu trả lời hiển thị chữ đậm, danh sách, mã (không chèn HTML thô)

## Sprint 5 – Giao việc có phê duyệt, Dừng khẩn cấp, Cost Governor (Giai đoạn 3)

- Migration `0005`: `ai.tasks`, `ai.budgets`, `ai.controls`, cột `task_id` cho `ai.provider_calls`; quyền mới `ai.approve` (owner, administrator)
- Structured Task: mục tiêu, phạm vi, quyền hạn (hiện chỉ `ai.generate_text`), ngân sách USD, tiêu chí hoàn thành, Agent, dự án. Chờ duyệt → duyệt → chạy trên hàng đợi BullMQ `maris-tasks` → hoàn thành / lỗi. Tạm dừng, chạy tiếp (cần `ai.approve`), hủy (người tạo hoặc người duyệt). Lấy công việc bằng `UPDATE … WHERE status='queued'` nên job trùng không chạy hai lần
- Dừng khẩn cấp: ai có `ai.chat` đều bấm được; chặn chat (HTTP 423) và duyệt việc, ngắt câu trả lời và công việc đang chạy trong khoảng 0,5 giây (cờ Redis), chuyển việc đang mở sang tạm dừng; chỉ `ai.approve` bật lại
- Cost Governor: ngân sách tháng (UTC) cho toàn tenant hoặc từng Provider; 80% gửi sự kiện `ai.budget.threshold_reached` một lần mỗi tháng; Provider hết ngân sách bị bỏ qua (chuyển AI dự phòng); tenant hết ngân sách thì chặn mọi AI (HTTP 402)
- Web: `/tasks`, nút “Giao việc” dưới câu trả lời trong chat, thanh Công việc đang chạy cập nhật mỗi 5 giây, nút Dừng khẩn cấp, ô ngân sách trên trang AI Provider
- Giới hạn: ngân sách của một công việc được kiểm tra trước mỗi lần chạy (một lần chạy có thể vượt một chút); nếu API dừng giữa lúc duyệt và lúc đưa vào hàng đợi, công việc nằm ở “chờ chạy” cho tới khi bấm Tạm dừng rồi Chạy tiếp

## Sprint 6 – Danh mục model và Hội đồng AI (Giai đoạn 3)

- Migration `0006`: `ai.models`, `ai.councils`, `ai.council_turns` (chỉ INSERT), cột `council_id` cho `ai.provider_calls`
- Model Registry và Capability Registry: mỗi model của một AI có khả năng (trò chuyện, suy luận sâu, lập trình, ngữ cảnh dài, đọc hình ảnh, nhanh, giá rẻ), giá riêng, ngữ cảnh tối đa, bật/tắt. Chế độ Lập trình và Phát triển phần mềm ưu tiên model “Lập trình”; Nghiên cứu, Chuyên gia và Giao việc ưu tiên “Suy luận sâu”. Model do người dùng hoặc Agent chọn thì giữ nguyên. Model tắt không bao giờ được dùng. Giá model thay giá AI khi tính chi phí và ngân sách
- Hội đồng AI (`/council`): 2–4 thành viên (AI + model) trả lời độc lập song song → phản biện lẫn nhau (tùy chọn, cần ít nhất 2 câu trả lời) → một AI tổng hợp (các thành viên khác là dự phòng). Giới hạn chi phí mỗi phiên kiểm tra trước mỗi bước; hủy bởi người tạo hoặc người duyệt; Dừng khẩn cấp ngắt phiên đang họp. Bản tổng hợp tách đồng thuận và bất đồng, và ghi rõ đồng thuận không phải bằng chứng (đặc tả Phần 10)
- Chạy trên hàng đợi BullMQ `maris-council`, cùng cờ `AI_TASK_WORKER_ENABLED`
- Giới hạn: một bước đang chạy có thể vượt giới hạn chi phí một chút vì giới hạn được kiểm tra giữa các bước; vòng lặp tự cải tiến (Planner → Worker → Grader → …) chưa làm

## Sprint 7 – Tải tệp lên và nhập bằng giọng nói (Giai đoạn 3)

- Migration `0007`: `ai.files` (tên hiển thị, loại phát hiện từ nội dung, kích thước, SHA-256, khóa lưu trữ, tin nhắn đính kèm, xóa mềm)
- Tệp lưu trên ổ đĩa của máy chủ (`FILE_STORAGE_DIR`, mặc định `./data/uploads`), dưới khóa `<tenant>/<id tệp>` do MARIS tạo; tên tệp người dùng không bao giờ thành đường dẫn. Giới hạn `FILE_MAX_MB` (mặc định 25). Giao diện `FileStorage` để thay bằng MinIO/S3 sau
- Loại tệp đoán từ nội dung (magic bytes), không tin tên tệp hay trình duyệt: ảnh PNG/JPG/GIF/WEBP, văn bản TXT/MD/CSV/JSON (phải là UTF-8), PDF, Word/Excel/PowerPoint, video MP4/MOV/WEBM, âm thanh MP3/M4A/WAV/OGG. HTML, SVG và tệp chạy được bị từ chối. Tải về luôn là tệp đính kèm với CSP `sandbox`
- Tệp chỉ người tải lên xem, tải về, xóa và đính kèm được. Nhật ký kiểm toán ghi loại và kích thước, không ghi tên tệp
- Chat: nút 📎 hoặc dán ảnh vào ô nhập để đính kèm (tối đa 8 tệp mỗi tin). AI đọc được ảnh (tới 5 MB, gửi dạng ảnh cho OpenAI/Anthropic/Gemini) và văn bản (tổng 100.000 ký tự, đặt trong thẻ `<attached_file>` như dữ liệu, không như lệnh). PDF, Office, video, âm thanh được lưu và ghi chú cho AI là chưa đọc được
- Nút 🎤: nhận dạng giọng nói tiếng Việt của trình duyệt (Edge, Chrome). Âm thanh đi tới dịch vụ nhận dạng của hãng trình duyệt, không qua MARIS; nút ghi rõ điều này
- Giới hạn: chưa đọc nội dung PDF/Word/Excel, chưa chép lời video/âm thanh; tệp chưa đính kèm không tự xóa. Sao lưu thư mục `data/uploads` cùng với `.env`

## Sprint 8 – AI Tổng điều hành và mức quyền Agent (Giai đoạn 3, đã merge)

- Migration `0008`: `ai.plans`; cột `access_level` cho `ai.agents`; `plan_id`, `step_index`, `required_level` cho `ai.tasks`; `plan_id` cho `ai.provider_calls`
- Mức quyền theo đặc tả Phần 06: Chỉ đọc < Phân tích < Lập kế hoạch < Chuẩn bị < Thực thi < Điều khiển < Phát triển < Phát hành. Chỉ người có `ai.manage` đổi được mức quyền của Agent (ghi audit riêng `ai.agent.access_level_changed`); AI không đổi được. Công việc ở giai đoạn này chỉ cần tối đa “Chuẩn bị” vì AI chỉ soạn văn bản. Agent dưới mức công việc cần thì bị từ chối khi tạo việc và khi chạy
- Trang `/command`: nhập mục tiêu kinh doanh, ngân sách và dự án → MARIS lập kế hoạch 1–8 bước (hàng đợi `maris-plans`), giao mỗi bước cho Agent đang bật có đủ quyền. Kế hoạch do AI trả về được kiểm tra lại: Agent không tồn tại hoặc thiếu quyền thì bỏ giao và ghi lý do; ngân sách các bước được thu lại cho vừa tổng
- Người tạo hoặc người duyệt bấm tạo công việc: mỗi bước thành một công việc chờ duyệt (một transaction, không tạo trùng). Duyệt từng việc như trước; trang hiện tiến độ và kết quả từng bước
- Khi mọi việc đã kết thúc, MARIS tổng hợp báo cáo (kết quả, việc chưa xong, rủi ro, đề xuất cải tiến, bước tiếp theo cần duyệt). Kết quả công việc được đưa vào thẻ `<task_result>` như dữ liệu
- Giới hạn: chưa sửa được từng bước trước khi tạo công việc (bỏ kế hoạch và lập lại); các bước chạy độc lập, chưa có thứ tự phụ thuộc; chưa có Skill/Workflow/Worker để chọn (Giai đoạn 4–5)

## Sprint 9 – Skill (Giai đoạn 4, đã merge)

- Migration `0009`: bảng `ai.skills` (RLS theo tenant); cột `skill_id`, `skill_version`, `skill_prompt`, `timeout_sec` cho `ai.tasks`
- Skill theo đặc tả Phần 23: mã, tên, phiên bản, tác giả, mô tả, ô nhập (văn bản, đoạn dài, số, lựa chọn), hướng dẫn cho AI, tiêu chí đạt, quyền xin, phụ thuộc, tương thích, ví dụ, mức quyền, ngân sách, thời gian tối đa, checksum, trạng thái
- Skill chỉ là khai báo: không chạy mã, không tự kết nối ra ngoài, quyền duy nhất được xin là `ai.generate_text`. Chạy Skill tạo một công việc chờ duyệt như mọi công việc khác; thời gian tối đa được áp khi chạy (quá giờ thì lỗi `TASK_TIMEOUT`)
- Trang `/skills`: thêm 6 Skill mẫu bán hàng, tạo/sửa (mỗi lần sửa tăng phiên bản và checksum), bật/tắt, xóa, xem chi tiết, chạy bằng biểu mẫu sinh từ ô nhập
- Xuất Skill ra tệp `.maris-skill.json`; nhập tệp có kiểm tra định dạng, quyền, phụ thuộc và checksum (tệp bị sửa sau khi xuất bị từ chối). Skill nhập vào luôn ở trạng thái tắt cho tới khi quản trị viên đọc và bật
- Dữ liệu người dùng nhập vào Skill được bọc trong thẻ `<skill_input>` như dữ liệu, không phải mệnh lệnh
- Chỉ `ai.manage` tạo, sửa, nhập, xóa Skill; ai có `ai.chat` xem, xuất và chạy được
- Giới hạn: chưa có phụ thuộc giữa các Skill, chưa có chữ ký số của tác giả (chỉ checksum), chưa có kho Skill chung; AI Tổng điều hành chưa tự chọn Skill

## Sprint 10 – Workflow Studio (Giai đoạn 4, đã merge)

- Migration `0010`: `work.workflow_definitions`, `work.workflow_versions` (không sửa được sau khi ghi), `work.workflow_runs`, `work.workflow_run_steps` (RLS theo tenant); cột `workflow_run_id`, `workflow_node_id` cho `ai.tasks`
- Các loại bước: Bắt đầu (ô nhập), AI, Skill, Điều kiện (7 phép so sánh, rẽ nhánh, quay lại để lặp), Duyệt, Chờ (tối đa 1 ngày), Điểm lưu, Kết thúc. Bước dùng `{{input.x}}` và `{{steps.y}}`; dữ liệu đưa cho AI được bọc trong `<workflow_data>`
- Trang `/workflows`: tạo, sửa từng bước (mỗi lần lưu là một phiên bản), sao chép, xuất/nhập tệp `maris.workflow/v1` (kiểm tra checksum, Skill và Agent phải có sẵn; nhập vào ở trạng thái tắt), khôi phục phiên bản cũ, 2 Workflow mẫu dùng Skill mẫu
- Chạy thử: đi theo dây chuyền với kết quả giả, không gọi AI, không tốn tiền, báo số bước AI và chi phí tối đa
- Chạy thật: chỉ người có `ai.approve` bắt đầu được; bắt đầu chạy là duyệt chi phí tới ngân sách đã nhập. Bước AI/Skill thành công việc đã duyệt sẵn (vẫn qua Dừng khẩn cấp, ngân sách tháng, mức quyền Agent). Bước Duyệt dừng chờ người có `ai.approve`
- Xem đầu vào, đầu ra, chi phí từng bước; tạm dừng, tiếp tục, hủy (hủy cả công việc AI đang chạy), chạy tiếp từ điểm lưu sau khi lỗi hoặc hủy
- Giới hạn số lượt chạy bước mỗi lần (mặc định 50, tối đa 200) chặn vòng lặp; ngân sách lần chạy chặn chi phí
- Giới hạn: thiết kế bằng danh sách bước (chưa kéo thả trên sơ đồ); chưa có bước Hẹn giờ, Dữ liệu, Song song, Gộp, Worker, Thông báo, Xử lý lỗi (cần sandbox); chưa chia sẻ giữa các workspace ngoài xuất/nhập tệp. Bước Connector và Webhook có từ Sprint 11

## Sprint 11 – Connector Hub (Giai đoạn 4, đã merge)

- Migration `0011`: schema `integration` với `connectors`, `connector_calls`, `webhook_events` (RLS theo tenant)
- Connector gọi API (REST; GraphQL qua POST): địa chỉ gốc, cách đăng nhập (Bearer, header riêng, tham số, khóa trong đường dẫn) lấy khóa từ Secret Vault theo **tên**, header cố định, thời gian tối đa (1–60 giây)
- Capability Registry: mỗi thao tác khai báo phương thức, đường dẫn, tham số, nội dung JSON, ô nhập và mức rủi ro (chỉ đọc / gửi ra ngoài). Ô nhập chỉ điền vào chỗ được đánh dấu: trong đường dẫn được mã hóa thành một đoạn (chặn `..`), trong JSON được thoát ký tự để không phá cấu trúc
- Permission Scope: quản lý (`ai.manage`) tạo, sửa, thử thao tác chỉ đọc; thử thao tác gửi ra ngoài và Kích hoạt cần `ai.approve`. Connector mới, mẫu, nhập từ tệp, hoặc vừa đổi địa chỉ/khóa/thao tác đều quay về “Chưa kích hoạt”. Dừng khẩn cấp chặn mọi lần gọi
- Chống SSRF: chỉ https tới địa chỉ công khai; địa chỉ IP được kiểm tra lúc kết nối (chống đổi DNS); không theo chuyển hướng; tối đa 256 KB kết quả. `CONNECTOR_ALLOW_PRIVATE_URLS=true` cho n8n trên máy hoặc mạng nội bộ
- Nhật ký gọi: địa chỉ đã che khóa, mã HTTP, thời gian, kết quả (khóa bị che nếu bên kia trả lại); audit mỗi lần gọi. Ô nhập không lưu vào nhật ký
- Bước **Connector** trong Workflow: gọi một thao tác của Connector đang bật, ô nhập dùng `{{input.x}}`/`{{steps.y}}`; kết quả là dữ liệu, được bọc `<workflow_data>` khi đưa cho AI. Chạy thử không gọi ra ngoài
- Connector **nhận Webhook**: `POST /api/v1/hooks/<tenant>/<connector>` với header `X-Maris-Token` (chỉ lưu SHA-256 của mã, mã hiện một lần, đổi mã là mã cũ hết hiệu lực); có thể chạy một Workflow dưới tên người đã Kích hoạt (phải còn `ai.approve`), chỉ lấy các ô trùng tên ô nhập, ngân sách mỗi lần tối đa $5; giới hạn 60 lần/phút mỗi IP
- 4 Connector mẫu: Telegram Bot, GitHub, n8n, Nhận đánh giá từ bên ngoài. Xuất/nhập tệp `maris.connector/v1` (không chứa khóa, kiểm tra checksum)
- Trang `/connectors` (mục M35): danh sách, Chuẩn bị trước khi kích hoạt, Thử gọi, Nhật ký gọi, Webhook (địa chỉ, mã bí mật, lần nhận gần đây); bước Connector trong trình thiết kế Workflow
- Giới hạn: chưa có OAuth (đăng nhập bằng tài khoản Google, Meta…), MCP Gateway, CLI Adapter, Local Worker; thao tác soạn bằng JSON; thao tác gửi ra ngoài trong Workflow không tự thử lại (tránh gửi trùng); nếu API dừng giữa lúc gọi, bước đó báo lỗi “bị ngắt giữa chừng”

## Sprint 63 – Giọng đọc trong video dựng (Giai đoạn 15)

- Phần còn lại của kỹ năng `vid.assemble`; chủ hệ thống đã dựng được video có nhạc, chuyển cảnh và chữ trên máy thật (chữ tiếng Việt có dấu hiện đúng trên Windows) rồi bảo làm tiếp. Không thêm quyền, không có migration, không đổi `run.py`, không thêm đường dẫn API
- Việc `media.assemble` nhận thêm `voiceItemId` (một mục âm thanh của kho thành phẩm: giọng AI đọc, giọng lồng tiếng theo phụ đề, hoặc tệp tải lên), `voiceVolume` (mặc định 1) và `duckMusic` (mặc định bật). MARIS kiểm tra mục đó như giọng đọc của Xử lý video (`MEDIA_VOICE_INVALID`) và ghi `voiceVersion` lúc giao việc, nên phiên bản mới hơn của giọng đọc không đổi việc đang chờ; người gọi không tự đặt được `voiceVersion`
- Worker: giọng đọc phát từ đầu video, cắt ở chỗ video kết thúc, trộn với tiếng các đoạn và nhạc. Khi có nhạc và `duckMusic` bật, nhạc bị nén theo giọng đọc bằng bộ lọc `sidechaincompress` của FFmpeg (lùi xuống khi có tiếng nói, trở lại sau khoảng nửa giây)
- Tính năng Worker mới `media.assemble.voice`, cùng cách với Sprint 62: việc có giọng đọc chỉ giao cho Worker ghi tính năng này; việc không có thì Worker cũ vẫn nhận và bốn trường mới bị bỏ khỏi đầu vào trao cho nó. Worker của việc tải giọng đọc qua `GET /agent/jobs/:id/items/:itemId` (đúng mục và phiên bản của việc, mục khác 404)
- Video dựng ghi nguồn gồm cả các nguồn của giọng đọc, nên quyền sử dụng của chúng được xét khi duyệt video; ghi chú phiên bản nêu tên giọng đọc. Audit `content.media.requested` ghi thêm `voiceItemId`, `voiceVersion`
- Web: ô "Giọng đọc", thanh âm lượng giọng đọc, ô "Nhạc nền tự nhỏ lại khi có giọng đọc". Sửa kèm: tên video rất dài không còn làm khung dựng video tràn ngang
- Test: `sprint63.e2e-spec.ts` (6 test: mặc định; tính năng cần và đầu vào cho Worker cũ; chỉ nhận mục âm thanh có tệp; Worker cũ không nhận, Worker mới nhận đúng phiên bản và chỉ tải được giọng đọc của việc; nguồn của giọng đọc theo vào video; việc thường vẫn tới Worker cũ). Worker: test dựng thật bằng FFmpeg đo từng dải tần (giọng đọc nghe được trong giây của nó, nhạc lùi hơn 6 dB khi có giọng, không lùi khi tắt)
- Sửa sau Sprint 63 (2026-12-01): với giọng đọc thu to, nhạc nền bị ép xuống khoảng 30 dB nên gần như mất hẳn. Nay mức giảm có trần: nhạc nhỏ đi khoảng 6 đến 8 dB khi có giọng đọc, dù giọng to hay nhỏ, và vẫn nghe được. Kiểm thử FFmpeg thật có thêm trường hợp giọng đọc ở mức to nhất
- Giới hạn: tiếng gốc của các đoạn không tự nhỏ lại theo giọng đọc (chỉnh tay bằng thanh âm lượng). Hai giới hạn còn lại của sprint này (giọng đọc luôn bắt đầu ở đầu video; chưa chọn đoạn bằng cách bấm vào cảnh) đã được làm ở Sprint 64

## Sprint 64 – Chọn đoạn theo cảnh, giờ bắt đầu giọng đọc (Giai đoạn 15)

- Hai giới hạn còn lại của Sprint 63, làm sau khi chủ hệ thống xác nhận nhạc nền đã nghe được cùng giọng đọc trên máy thật. Không thêm quyền, không có migration, không đổi `run.py`, không thêm đường dẫn API
- Việc `media.assemble` nhận thêm `voiceStartSec` (mặc định 0, tối đa bằng độ dài lớn nhất của video dựng): giọng đọc bắt đầu ở giây đó của video dựng, trước đó không có giọng; nhạc cũng chỉ nhỏ lại từ lúc đó. Worker làm bằng bộ lọc `adelay` của FFmpeg. Giọng đọc đặt bắt đầu sau khi video hết thì việc báo lỗi `MEDIA_VOICE_START_LATE` kèm độ dài thật của video, không lặng lẽ bỏ giọng đọc
- Tính năng Worker mới `media.assemble.voice_start`: chỉ việc có giọng đọc bắt đầu muộn mới cần; giọng đọc từ đầu video vẫn tới Worker của Sprint 63 và trường mới bị bỏ khỏi đầu vào trao cho nó. Audit `content.media.requested` ghi thêm `voiceStartSec`
- Web, khung dựng video: phần "Thêm đoạn bằng cách chọn cảnh" chọn một video, hiện các cảnh đã chia (dùng lại bảng cảnh của Xử lý video, có nút Chia cảnh và AI mô tả), bấm một hay nhiều cảnh liền nhau rồi bấm "Thêm thành đoạn" để thêm một đoạn có sẵn "Từ" và "Đến"; sau mỗi lần thêm, lựa chọn cảnh được xóa để chọn đoạn kế tiếp. Ô "Giọng đọc bắt đầu ở" (giây hoặc phút:giây) hiện khi đã chọn giọng đọc
- Test: `sprint64.e2e-spec.ts` (5 test: mặc định và giới hạn của `voiceStartSec`; tính năng cần và đầu vào cho Worker cũ; từ chối giá trị sai; Worker Sprint 63 không nhận việc có giọng bắt đầu muộn, Worker mới nhận; giọng từ đầu video vẫn tới Worker cũ không kèm trường mới). Worker: test dựng thật bằng FFmpeg (giọng đọc lùi đúng một giây, video không dài ra; đặt quá độ dài video thì báo lý do). Thử trên trình duyệt: thêm hai đoạn bằng cách bấm cảnh rồi dựng với giọng đọc bắt đầu ở 0:02
- Giới hạn: mỗi lần bấm "Thêm thành đoạn" lấy các cảnh liền nhau làm một đoạn (cảnh rời nhau thì thêm nhiều lần); chỉ có một giọng đọc cho một video dựng


## Sprint 65 – Chống rung và chỉnh màu video (Giai đoạn 15)

- Kỹ năng `vid.stabilize_color` của bản thiết kế Media AI, làm bằng FFmpeg trên CPU. Không thêm quyền, không có migration, không đổi `run.py`, không thêm đường dẫn API
- Việc `media.video` (Xử lý video) nhận thêm `stabilize` (mặc định tắt) và `color` (`none`, `vivid`, `warm`, `cool`, `bright`, `mono`; mặc định `none`)
- Chống rung dùng vid.stab hai lượt: lượt đầu đo độ rung của đoạn được giữ (`vidstabdetect`, một lần cho mọi tỉ lệ khung), lượt sau làm hình đứng yên (`vidstabtransform`, tự phóng to vừa đủ để giấu mép). Thứ tự khi chống rung: che vùng chữ cũ, chống rung, rồi mới bỏ khoảng lặng, vì lượt sau phải đọc đúng các khung hình lượt đầu đã đo; vùng che vì thế di chuyển cùng hình như chữ bên dưới nó
- Bộ lọc `deshake` có sẵn của FFmpeg đã được thử làm phương án dự phòng và bị loại: trên video thử nó chỉ bớt khoảng một phần tư độ rung (vid.stab bớt khoảng ba phần tư). Vì vậy Worker chỉ ghi tính năng `media.video.stabilize` khi FFmpeg trên máy có vid.stab; máy không có thì không nhận việc chống rung và danh sách việc ghi rõ cần FFmpeg bản đầy đủ
- Chỉnh màu là các bộ lọc `eq`, `colorbalance`, `hue` có trong mọi bản FFmpeg, đặt trước bước đổi khung nên màu nền (khi giữ trọn hình) không đổi theo. Tính năng Worker `media.video.color`
- Lỗi bắt được khi thử trên trình duyệt: dùng cả chống rung lẫn kiểu màu ấm hoặc mát thì FFmpeg dừng hẳn (vid.stab không nhận định dạng RGB mà bộ lọc màu đòi). Đã cố định định dạng hình ở hai phía của vid.stab và thêm trường hợp này vào test FFmpeg thật
- Ghi chú phiên bản của video nêu "chống rung" và kiểu màu; audit `content.media.requested` ghi thêm `stabilize`, `color`
- Web: trong Xử lý video có ô "Chống rung" và ô chọn "Màu sắc"
- Test: `sprint65.e2e-spec.ts` (5 test: mặc định và các kiểu màu; Worker cũ nhận việc thường không kèm trường mới; từ chối giá trị lạ; máy được chọn có Worker cũ thì 409; việc chỉnh màu tới Worker biết màu, việc chống rung chỉ tới Worker có vid.stab). Worker: test thứ tự bộ lọc, và test FFmpeg thật trên một video rung (độ rung sau chống rung dưới 40% ban đầu, kể cả khi kèm màu ấm; từng kiểu màu được đo trên hình). Thử trên trình duyệt: video rung, chọn Chống rung và màu ấm, việc xong, độ rung đo được giảm từ 10,9 xuống 2,7
- Giới hạn: chưa có LUT thương hiệu (tệp `.cube` của riêng thương hiệu), mới có 5 kiểu màu dựng sẵn; chưa áp dụng cho video dựng từ nhiều đoạn (làm từng đoạn ở Xử lý video trước); chống rung làm việc chạy lâu hơn khoảng gấp đôi và hình bị phóng to một chút


## Sprint 66 – Nhiều biến thể của video dựng (Giai đoạn 15)

- Kỹ năng `vid.variants` của bản thiết kế Media AI ("gọi lại `vid.assemble`, render hàng loạt"). Không đổi Worker, không thêm quyền, không có migration, không đổi `run.py`
- Đường dẫn mới `POST /content/assemble/variants` (quyền `content.manage`, tối đa 10 lần một phút): nhận một bản dựng như `POST /content/assemble` kèm `variants` gồm `openings` (vị trí các đoạn lần lượt làm cảnh mở đầu: đoạn đó được đưa lên đầu, các đoạn khác giữ thứ tự), `endTexts` (các chữ kêu gọi cuối video: thay chữ "cuối video" đang có, hoặc thêm một dòng ở dưới trong 3 giây nếu chưa có) và `voiceItemIds` (các giọng đọc, `null` là biến thể không có giọng). Mỗi cách kết hợp là một việc `media.assemble` riêng, từ 2 đến 8 việc một lần
- Hàm `assemblyVariants` trong `packages/contracts` tính các biến thể và trả lý do bằng tiếng Việt khi không làm được (dưới 2, quá 8, đoạn mở đầu không có, hết chỗ cho chữ cuối); API trả 400 `ASSEMBLE_VARIANTS_INVALID`. Mọi biến thể được kiểm tra và xếp hàng trong một transaction: một biến thể không hợp lệ (giọng đọc sai, đoạn quá ngắn cho chuyển cảnh) thì không việc nào được tạo
- Tên mỗi video là tên bản dựng (hoặc tên video của đoạn đầu khi để trống) kèm "· Biến thể n". Audit `content.media.requested` của mỗi việc ghi thêm `variant`, `variants`, `opening`, `endText`
- `ContentAssembleService.assemble` được tách thành `longEnough` và `queue` để hai đường dẫn dùng chung; hành vi của `POST /content/assemble` không đổi
- Web, khung dựng video: phần "Làm nhiều biến thể để thử quảng cáo" có ô đánh dấu cảnh mở đầu theo từng đoạn, ô chữ kêu gọi (mỗi dòng một biến thể), ô đánh dấu giọng đọc, dòng báo sẽ dựng bao nhiêu video và nút "Dựng n biến thể"
- Test: `sprint66.e2e-spec.ts` (8 test: mọi cách kết hợp và thứ tự đoạn; thay chữ cuối video; đổi giọng kể cả không giọng; các lý do từ chối; cần đăng nhập; không tạo việc nào khi một biến thể sai; 4 việc đúng tên, đúng audit, Worker nhận như việc dựng thường; đặt tên theo đoạn đầu). Thử trên trình duyệt: 2 cảnh mở đầu và 2 chữ kêu gọi cho ra 4 video, cả 4 việc chạy xong
- Giới hạn: chưa có biến thể theo độ dài (thiết kế có nêu); các biến thể tạo cùng lúc có thể hiện không đúng thứ tự số trong danh sách; chưa có báo cáo so sánh hiệu quả giữa các biến thể (thuộc phần xuất bản và đo lường)

## Sprint 67 – AI đề xuất bản dựng (Giai đoạn 15)

- Phần đầu của agent "AI Biên tập video" trong bản thiết kế Media AI: từ các cảnh đã chia (Sprint 58) và đã được AI mô tả (Sprint 59), AI đề xuất nên dùng cảnh nào, theo thứ tự nào, chữ mở đầu và chữ kêu gọi cuối video, tên video. Không đổi Worker, không thêm quyền, không có migration, không đổi `run.py`
- Đường dẫn mới `POST /content/assets/:id/analyze/draft` (quyền `content.generate`, tối đa 20 lần một phút), nhận `goal` (mục tiêu, tối đa 300 ký tự, có thể trống) và `maxSec` (5–180 giây, mặc định 20). AI chỉ đọc chữ mô tả, không gửi ảnh; lời gọi đi qua bộ định tuyến AI như mọi lời gọi khác (ngân sách, dừng khẩn cấp, ghi `ai.provider_calls`)
- Đề xuất chỉ là dữ liệu để điền biểu mẫu dựng video: không tạo việc Worker, không tạo nội dung, không lưu gì ngoài nhật ký. Người dùng xem, sửa rồi mới bấm "Dựng video". Audit `content.media.assembly.drafted` ghi mục tiêu, độ dài, các cảnh được chọn, model
- `packages/contracts`: `assemblyDraftSchema`, `ASSEMBLY_DRAFT_RULES` (không bịa giá, khuyến mãi, thương hiệu, công dụng), `assemblyDraftPrompt`, `parseAssemblyDraft`. MARIS không tin câu trả lời: cảnh lặp chỉ tính một lần, cảnh ngắn hơn 0,5 giây bị bỏ, cảnh ở cuối bị bỏ dần cho tới khi vừa độ dài (luôn giữ ít nhất một cảnh), chữ bị cắt ở 120 ký tự; số cảnh không có trong video thì từ chối
- Lỗi: 400 `SCENES_NOT_READY` (chưa chia cảnh), 400 `SCENES_NOT_DESCRIBED` (chưa có mô tả của lần chia cảnh mới nhất), 409 `NO_PROVIDER`, 502 `DRAFT_AI_UNREADABLE` hoặc `DRAFT_AI_FAILED`
- Web, khung dựng video, phần "Thêm đoạn bằng cách chọn cảnh": ô "Mục tiêu của video", ô "Dài tối đa (giây)" và nút "AI đề xuất bản dựng". Đề xuất thay danh sách đoạn, thay chữ mở đầu và chữ cuối (giữ chữ hiện suốt video), điền tên video nếu đang trống, và hiện lý do của AI
- Test: `sprint67.e2e-spec.ts` (11 test: nội dung yêu cầu gửi AI; đọc câu trả lời; cảnh lặp, cảnh quá ngắn, giữ độ dài; các câu trả lời bị từ chối; cần đăng nhập, quyền, cảnh, mô tả, provider; đề xuất đúng và không tạo việc nào; đề xuất gửi thẳng được cho `POST /content/assemble`; bỏ cảnh cho vừa độ dài; AI trả lời sai hoặc lỗi; dừng khẩn cấp và video không được dùng; chia cảnh lại thì cần mô tả lại). Thử trên trình duyệt với AI giả lập: chia cảnh, AI mô tả, AI đề xuất 2 đoạn kèm chữ và tên, bấm Dựng video, việc chạy xong
- Giới hạn: mới đề xuất từ một video nguồn (chưa ghép cảnh của nhiều video); AI chỉ biết mô tả bằng chữ của từng cảnh nên chất lượng đề xuất phụ thuộc mô tả; chưa tự chọn nhạc, giọng đọc, khung hình; chưa có `vid.smart_reframe`

## Sprint 68 – Khung hình bám theo chủ thể (Giai đoạn 15)

- Kỹ năng `vid.smart_reframe` của bản thiết kế Media AI ("đổi 16:9 sang 9:16 mà khung bám theo người hoặc sản phẩm"), làm theo hướng CPU trước: chỉ dùng FFmpeg, không cần Media AI, không cần GPU. Không thêm quyền, không có migration, không đổi `run.py`, không thêm đường dẫn API
- Việc `media.video` nhận thêm `reframe` (mặc định tắt). Khi bật, với mỗi khung khác hình dạng video gốc và cách đưa vào khung là cắt cho vừa, phần hình được giữ lại đi theo chủ thể thay vì luôn ở giữa
- Worker (`video.ts`): xem đoạn video ở dạng khung xám 64×36, 4 khung một giây (`reframeFrameArgs`); `scanReframe` tính với từng khung chỗ nào quan trọng: nơi hình thay đổi (gộp 0,75 giây mỗi phía, trong cùng một cảnh quay), và khi hình đứng yên thì nơi nhiều chi tiết; `reframePath` chọn vị trí khung chứa nhiều thứ quan trọng nhất, đặt chủ thể vào giữa, rồi cho khung đi như máy quay điềm tĩnh: đứng yên tới khi chủ thể lệch quá 15% khoảng có thể dịch, lướt 0,8 giây tới chỗ chủ thể sẽ ở, và nhảy ngay khi video chuyển cảnh; `reframeExpr` viết đường đi thành biểu thức `crop` của FFmpeg. Mỗi khung đầu ra (dọc, vuông…) có đường đi riêng; khi cắt khoảng lặng thì đường đi được tính lại theo các đoạn giữ lại (`reframeThroughParts`)
- Tính năng Worker mới `media.video.reframe`: việc có `reframe` chỉ giao cho Worker ghi tính năng này; Worker cũ vẫn nhận việc thường và không thấy trường mới; chọn đích danh máy có Worker cũ thì 409 `MEDIA_WORKER_OUTDATED`
- API từ chối (400 `MEDIA_REFRAME_INVALID`) khi bật mà không có gì để dịch (giữ trọn hình, hoặc chỉ có "Giữ khung gốc") và khi dùng cùng phụ đề đặt đè lên vùng che (vị trí vùng che được tính cho khung đứng giữa). Ghi chú phiên bản của video nêu "khung hình bám theo chủ thể"; audit `content.media.requested` ghi `reframe`
- Web: trong Xử lý video có ô "Khung hình bám theo chủ thể"
- Test: `sprint68.e2e-spec.ts` (5 test: mặc định và tính năng; các trường hợp từ chối; Worker cũ nhận việc thường; máy được chọn có Worker cũ thì 409; việc chờ Worker mới, đầu vào, audit và ghi chú phiên bản). Worker: test đường đi (đứng yên, lướt một lần, nhảy khi chuyển cảnh, qua các đoạn cắt khoảng lặng, biểu thức crop), và test FFmpeg thật: một hình người sáng đi từ trái sang phải trong video ngang, bản dọc bám theo thấy người ở cả 5 thời điểm đo, bản cắt giữa chỉ thấy lúc người đi ngang qua. Thử trên trình duyệt: tích ô, việc xong, video dọc 1080×1920 giữ người trong khung suốt 8 giây
- Giới hạn: chưa nhận dạng người hay sản phẩm bằng AI; "chủ thể" là nơi có chuyển động (hoặc nhiều chi tiết khi hình đứng yên), nên có thể sai khi nền chuyển động nhiều hơn người, khi có hai người ở hai phía, hoặc khi máy quay lia mạnh. Chưa dùng được với video dựng từ nhiều đoạn và với phụ đề đặt đè lên vùng che. Khi kèm chống rung, chủ thể được tìm trên hình chưa chống rung

## Sprint 69 – Đặt sản phẩm lên ảnh nền có sẵn (Giai đoạn 15)

- Mở đầu Sprint D (sửa ảnh bằng AI) của bản thiết kế Media AI, phần làm được ngay trên CPU: `img.replace_bg` với "ảnh có sẵn" và `img.product_scene` ở dạng giữ nguyên sản phẩm. Nền do AI vẽ theo lời mô tả cần GPU hoặc API tạo ảnh, chưa làm. Không thêm quyền, không có migration, không thêm đường dẫn API, không đổi `run.py`
- Skill mới `img.scene` trong kế hoạch sửa ảnh: `assetId` (ảnh nền, một ảnh khác của kho nội dung gốc), `sizePct` (20–100, mặc định 70: sản phẩm chiếm tối đa bấy nhiêu phần trăm bề ngang và bề cao ảnh nền), `position` (`bottom` đứng ở phía dưới như đặt trên bàn, `center`), `shadow` (mặc định có). Phải đứng sau `img.remove_bg` và không dùng cùng `img.background`
- Worker (`edit.ts`, `placeOnScene`, chỉ dùng sharp): cắt bỏ phần trong suốt quanh chủ thể, đổi cỡ, đặt lên ảnh nền (ảnh nền thu về cạnh dài tối đa 2160 px, bản xem trước 512 px), thêm bóng đổ là chính hình dáng chủ thể làm mờ và hạ xuống một chút. Điểm ảnh của sản phẩm chỉ được đổi cỡ, không vẽ lại. Kết quả có cỡ của ảnh nền
- API: `EditPlansService.checkScene` kiểm ảnh nền (là ảnh, chưa lưu trữ, không bị đánh dấu Không được dùng, khác ảnh đang sửa: 400 `EDIT_SCENE_INVALID`) khi tạo kế hoạch, khi làm lại bản xem trước và khi duyệt; Worker đang chạy việc được tải thêm đúng ảnh nền của kế hoạch đó, không ảnh nào khác
- Tính năng Worker mới `media.ai.image.scene`: kế hoạch có bước này chỉ giao cho Worker ghi tính năng đó (Worker có Media AI bản cũ vẫn nhận kế hoạch thường); chọn đích danh máy có Worker cũ thì 409 `MEDIA_WORKER_OUTDATED`
- Web, phần Sửa ảnh bằng AI: ô Công thức có thêm "Đặt sản phẩm lên ảnh nền có sẵn" với ô chọn ảnh nền, cỡ sản phẩm, vị trí, bóng đổ
- Test: `sprint69.e2e-spec.ts` (5 test: các trường hợp từ chối bước và ảnh nền; máy được chọn có Worker cũ; mặc định, audit, chỉ Worker mới nhận; Worker tải được ảnh gốc và ảnh nền, không tải được ảnh khác; kiểm lại ảnh nền khi duyệt). Worker: test ghép thật bằng sharp (cỡ kết quả, màu sản phẩm giữ nguyên, bóng tối hơn nền ngay dưới sản phẩm, không bóng khi tắt, bản xem trước nhỏ, lỗi khi không còn chủ thể). Thử trên trình duyệt: chọn công thức, chọn ảnh nền, kế hoạch được lập và chờ Worker. Chưa chạy trọn với mô hình tách nền thật trong sandbox (không có Docker), bước ghép được thử riêng
- Giới hạn: nền chỉ là ảnh có sẵn, chưa tạo nền theo lời mô tả; bóng là bóng mềm quanh và dưới sản phẩm, chưa theo hướng sáng của ảnh nền (`img.relight` chưa làm); sản phẩm luôn ở giữa theo chiều ngang; chất lượng viền phụ thuộc bước tách nền

## Sprint 70 – Bố cục ảnh quảng cáo (Giai đoạn 15)

- Kỹ năng `img.layout` của Sprint D trong bản thiết kế Media AI: banner, thumbnail, ảnh quảng cáo theo mẫu; chữ, giá, lời kêu gọi đặt bằng mẫu, không do AI vẽ. Chạy trên CPU của Worker bằng sharp. Không thêm quyền, không có migration, không thêm đường dẫn API, không đổi `run.py`
- Skill mới `img.layout` trong kế hoạch sửa ảnh: `template` (`band_bottom` dải màu ở dưới, `band_top` dải màu ở trên, `shade_bottom` chữ trên ảnh với phía dưới tối dần), `headline` (bắt buộc, tối đa 80 ký tự), `sub` (120), `price` (30), `cta` (30), `color` (màu dải, mặc định `#111827`), `accent` (màu giá và nút, mặc định `#f59e0b`), `logoAssetId` (một ảnh khác của kho, có thể bỏ trống). Phải là bước cuối; chỉ bước này được đứng sau `img.resize_platform` (chữ được vẽ ở cỡ cuối cùng). Khoảng trắng thừa trong chữ được gom lại, ngoài ra chữ giữ đúng như người gõ
- Worker (`edit.ts`, `layoutImage`): mỗi dòng chữ được dựng bằng phông Arial (hoặc phông thay thế của máy) cho vừa ô của nó, tự xuống dòng; dải cao vừa đủ nội dung; chữ trắng hoặc đậm tùy độ sáng của màu dải; giá bên trái, nút bo tròn bên phải; logo thu về tối đa 20% bề ngang và 10% bề cao, đặt ở góc đối diện phần chữ. Ảnh gốc không bị vẽ lại. Máy không có phông chữ thì việc báo lỗi rõ thay vì ra ảnh thiếu chữ
- API: `EditPlansService.checkScene` (nay dùng `editStepAssets` của contracts) kiểm cả logo (là ảnh, chưa lưu trữ, không bị đánh dấu Không được dùng, khác ảnh đang sửa: 400 `EDIT_LAYOUT_INVALID`) khi tạo kế hoạch, khi làm lại bản xem trước và khi duyệt; Worker đang chạy việc được tải thêm đúng logo của kế hoạch đó
- Tính năng Worker mới `media.ai.image.layout`: kế hoạch có bước này chỉ giao cho Worker ghi tính năng đó; chọn đích danh máy có Worker cũ thì 409 `MEDIA_WORKER_OUTDATED`
- Web, phần Sửa ảnh bằng AI: ô Công thức có thêm "Thêm chữ quảng cáo (tiêu đề, giá, lời kêu gọi)" với các ô tiêu đề, dòng phụ, giá, lời kêu gọi, mẫu, cỡ ảnh (giữ cỡ gốc hoặc một cỡ nền tảng, cắt cho vừa), logo, màu dải, màu giá và nút
- Test: `sprint70.e2e-spec.ts` (5 test: các trường hợp từ chối bước, thứ tự và logo; máy được chọn có Worker cũ; chữ giữ nguyên, mặc định, audit, chỉ Worker mới nhận; Worker tải được ảnh gốc và logo, không tải được ảnh khác; kiểm lại logo khi duyệt). Worker: test vẽ thật bằng sharp (cỡ kết quả, ảnh phía trên dải giữ nguyên, logo đúng góc, dải tối có chữ trắng và giá, nút màu nhấn, hai mẫu còn lại, bản xem trước nhỏ, lỗi khi không tải được logo); phần vẽ được bỏ qua trên máy không có phông chữ. Thử trên trình duyệt: điền các ô, kế hoạch được lập và chờ Worker. Ba mẫu đã được xem bằng mắt trên ảnh dựng sẵn trong môi trường phát triển (Linux); chưa chạy trên máy Windows thật và chưa chạy trọn qua Worker có Media AI
- Giới hạn: việc `media.ai.image` vẫn chỉ giao cho Worker đã cài Media AI, kể cả khi kế hoạch chỉ có bước đặt chữ; ba mẫu cố định, chưa chọn được phông, cỡ chữ hay vị trí từng dòng; chưa có nhiều biến thể theo thị trường (`img.market_variants`) và chưa dịch chữ có sẵn trong ảnh (`img.translate_text`)

## Sprint 71 – Nhiều cỡ ảnh quảng cáo trong một lần (Giai đoạn 15)

- Kỹ năng `img.market_variants` của Sprint D, phần theo cỡ nền tảng: cùng một bộ bước, lập một lần ra 2 đến 5 kế hoạch, mỗi cỡ một kế hoạch. Không thêm quyền, không có migration, không đổi Worker, không đổi `run.py`; người dùng chỉ cần cập nhật API và Web
- Đường dẫn mới `POST /content/assets/:id/edit-plans/variants` (quyền `content.manage`, 20 lần mỗi phút): `steps` (không có bước đổi cỡ), `presets` (2–5 cỡ nền tảng khác nhau, không có "giữ cỡ gốc"), `fit` (mặc định `cover`), `background`, `title`, `format` (mặc định JPEG), `folderId`, `targetDeviceId`. Trả về `{ plans }`
- Bước đổi cỡ được chèn ngay trước `img.layout` (để chữ được vẽ ở đúng từng cỡ), hoặc ở cuối khi không có bố cục (`editVariantSteps` trong contracts). Tên mỗi kế hoạch thêm tên cỡ, ví dụ "… · Dọc 9:16"
- Mỗi biến thể là một kế hoạch riêng, có bản xem trước, duyệt, từ chối riêng như mọi kế hoạch. Tất cả được lập trong một transaction: một cái sai (logo không dùng được, máy được chọn có Worker cũ, bước không hợp lệ: 400 `EDIT_VARIANTS_INVALID`) thì không cái nào được lập. Audit `content.edit_plan.created` của từng kế hoạch ghi thêm `preset` và `variantOf`
- `EditPlansService.create` và `variants` dùng chung một hàm lập kế hoạch (`make`), nên mọi kiểm tra của kế hoạch thường áp dụng cho từng biến thể
- Web, công thức "Thêm chữ quảng cáo": ô Cỡ ảnh thành các ô tích; không tích là giữ cỡ gốc, tích một là một kế hoạch, tích từ hai là mỗi cỡ một kế hoạch (tối đa 5)
- Test: `sprint71.e2e-spec.ts` (4 test: các trường hợp từ chối và không lập dở dang; mỗi cỡ một kế hoạch với bước đổi cỡ trước bố cục, tên, audit; không có bố cục thì đổi cỡ ở cuối, giữ định dạng yêu cầu, Worker cũ nhận được; cần đăng nhập). Thử trên trình duyệt: tích 3 cỡ, 3 kế hoạch được lập và chờ Worker. Chưa chạy trọn qua Worker có Media AI trong môi trường phát triển
- Giới hạn: biến thể mới chỉ khác nhau về cỡ; chưa có biến thể theo thị trường (ngôn ngữ, tiền tệ, chữ khác nhau cho từng nước) và chưa duyệt cả nhóm trong một lần bấm

## Sprint 72 – AI sửa ảnh theo lời mô tả qua OpenAI (Giai đoạn 15)

- Kỹ năng `img.edit_prompt` và nhà cung cấp `image.edit` của Sprint D. Chủ hệ thống chọn OpenAI (key đang có) trên thẻ quyết định ngày 2026-12-01. Chạy trên máy chủ API như giọng đọc AI, không cần Worker, Docker hay GPU. Không thêm quyền, không có migration
- Đường dẫn mới `POST /content/assets/:id/ai-edit` (quyền `content.generate`, 20 lần mỗi phút): `prompt` (3–2000 ký tự), `model` (`gpt-image-2.6-flare` mặc định, `gpt-image-2.6-sunburst`), `quality` (`low`, `medium` mặc định, `high`), `size` (`auto` mặc định, `1024x1024`, `1024x1536`, `1536x1024`), `title`, `folderId`
- `ContentImageEditService`: kiểm Emergency Stop, ảnh gốc (là ảnh PNG, JPEG hoặc WebP, tối đa 10 MB, chưa lưu trữ, không bị đánh dấu Không được dùng), AI Provider loại OpenAI đang bật, Cost Governor; gửi ảnh và lời mô tả tới `POST {baseUrl}/images/edits` (JSON, key chỉ gửi tới đúng provider đó, qua kiểm tra URL); ảnh trả về thành một thành phẩm ảnh ở trạng thái nháp, gắn thẻ `ai-image`, ghi nguồn là ảnh gốc và ghi lời yêu cầu vào ghi chú phiên bản. Ảnh gốc không đổi
- Chi phí: tính từ số token nhà cung cấp báo về (5 USD mỗi triệu token chữ vào, 8 USD ảnh vào, 30 USD ảnh ra, theo bảng giá OpenAI đọc ngày 2026-12-01), ghi vào `ai.provider_calls` và audit `content.image_edit.created` trong cùng transaction với thành phẩm. Lần gọi lỗi cũng được ghi; lần gọi trả về thứ không phải ảnh vẫn ghi chi phí vì đã bị tính tiền
- Web, khi chọn một ảnh trong Kho nội dung gốc: khung "AI sửa ảnh theo lời mô tả (trả tiền theo lần)" với ô mô tả, kiểu AI, chất lượng, cỡ ảnh; nêu rõ mỗi lần bấm đều tốn tiền và AI có thể vẽ sai sản phẩm, chữ, logo; hiện chi phí lần vừa rồi
- Test: `sprint72.e2e-spec.ts` (5 test với OpenAI giả: các trường hợp từ chối và không gọi nhà cung cấp; ảnh và lời mô tả được gửi đúng, thành phẩm nháp có thẻ, nguồn, chi phí, audit, ảnh gốc giữ nguyên; chọn model, cỡ, tên; lỗi nhà cung cấp và trả về không phải ảnh; Emergency Stop). Thử trên trình duyệt với OpenAI giả: bấm nút, thành phẩm được tạo, hiện chi phí. Thử trên trình duyệt với OpenAI giả: chọn Nắng chiều ấm, Từ bên trái, gửi đúng hai lựa chọn. Chưa gọi OpenAI thật trong môi trường phát triển: tên model, dạng yêu cầu và giá lấy từ tài liệu OpenAI, cần chủ hệ thống thử bằng key thật
- Giới hạn: chỉ OpenAI (Gemini chưa làm); không có mặt nạ giữ nguyên sản phẩm, nên AI có thể đổi chi tiết sản phẩm; không có bản xem trước miễn phí (mỗi lần thử là một lần trả tiền, chất lượng Thấp là rẻ nhất); `img.relight`, `img.erase_object`, `img.translate_text` chưa làm; `qa.visual` so với ảnh gốc thuộc Sprint E

## Sprint 73 – AI dịch chữ trong ảnh (Giai đoạn 15)

- Kỹ năng `img.translate_text` của Sprint D, làm bằng chính lần gọi `image.edit` của Sprint 72 (chủ hệ thống đã thử bằng key thật: AI viết lại chữ tiếng Việt có dấu đúng). Không thêm quyền, không có migration, không đổi Worker
- Đường dẫn mới `POST /content/assets/:id/ai-translate` (quyền `content.generate`, 20 lần mỗi phút): `language` (một trong 11 ngôn ngữ của phụ đề), `keep` (các chữ giữ nguyên như tên thương hiệu, mã hàng; tối đa 300 ký tự), `model` (mặc định `gpt-image-2.6-sunburst` vì cần chữ nhỏ chính xác), `quality`, `size`, `title`, `folderId`
- Lời gửi cho AI do hệ thống viết (`imageTranslatePrompt` trong contracts), người dùng không tự gõ: dịch mọi chữ sang ngôn ngữ đích, giữ vị trí, kiểu chữ, màu; giữ nguyên số, giá, đơn vị; không đổi sản phẩm, logo, nền, bố cục; không thêm chữ mới
- Kết quả: thành phẩm ảnh nháp ở ngôn ngữ đích, thẻ `ai-image` và `ai-translated`, nguồn là ảnh gốc, ghi chú phiên bản nhắc cần so với ảnh gốc. Chi phí, Emergency Stop, Cost Governor, ghi `ai.provider_calls` như Sprint 72 (hai đường dẫn dùng chung một hàm `run`); audit `content.image_translate.created` ghi `language`, `keep`
- Web: khung "AI sửa ảnh hoặc dịch chữ trong ảnh" có ô Việc cần làm; chọn "Dịch chữ trong ảnh sang ngôn ngữ khác" thì hiện ô Dịch sang và ô Giữ nguyên các chữ
- Test: `sprint73.e2e-spec.ts` (4 test với OpenAI giả: các trường hợp từ chối; lời gửi cho AI, ngôn ngữ, thẻ, nguồn, audit, chi phí; tiếng Việt có dấu và các lựa chọn; lỗi nhà cung cấp). Thử trên trình duyệt với OpenAI giả. Chưa gọi OpenAI thật cho việc dịch trong môi trường phát triển
- Giới hạn: AI vẽ lại cả ảnh nên có thể đổi nhẹ chi tiết ngoài chữ, và có thể dịch sai hoặc viết sai chữ nhỏ: người duyệt cần đọc lại từng dòng; chưa có bước đọc chữ riêng (OCR) để người sửa bản dịch trước khi vẽ; mỗi ngôn ngữ là một lần trả tiền

## Sprint 119 – Làm video tự động bằng một nút (Giai đoạn 15)

Chủ hệ thống chọn "một nút làm video tự động" (2026-12-06): các bước của khung dựng video (Sprint 112–116) chạy liền một mạch.

- **Kho nội dung gốc**, bấm vào một video, nút **Làm video tự động** (đứng đầu hàng nút công cụ): tích thêm video cùng sản phẩm
  (video cùng thư mục, hoặc mọi video), mục tiêu (không bắt buộc), độ dài, ngôn ngữ, giọng đọc (mặc định giọng nữ ElevenLabs
  `eleven-nu`), nhạc nền, logo. Lựa chọn giọng, nhạc, logo được nhớ trong trình duyệt.
- Sáu bước, hiện từng bước trên trang: AI xem video (chia cảnh, mô tả cảnh, tìm chữ cũ, nghe lời nói nếu có Worker nghe được;
  việc nào chưa có hoặc hỏng thì gửi lại một lần), viết kịch bản, đọc lời, chọn cảnh, dựng video, AI tự kiểm tra video dựng
  (bảng 12 khung hình như nút kiểm tra ở Kho thành phẩm). Video tìm chữ cũ không được thì giữ chữ cũ và báo trên trang.
- Thân việc dựng do `autoVideoAssembly` (contracts, `auto-video.ts`) làm: cảnh cắt theo thời gian đọc từng câu (`storyboardCuts`),
  lời in một chỗ cố định, mọi vùng chữ cũ tìm được đều xóa và vá nền (`erase`), giọng từ đầu video, tiếng gốc 20%, nhạc 20%,
  logo cũ bị xóa và logo của chủ hệ thống đặt vào đúng góc đó (`logoCorner`); ảnh trong kho có chữ "logo" ở tên hay tag được chọn sẵn làm logo. Câu AI không chọn cảnh được nhận cảnh sạch chữ, dài nhất chưa dùng (`autoVideoLines`);
  quá số đoạn cho phép thì câu nhiều cảnh nhất bỏ cảnh ngắn nhất.
- Trang phải mở tới khi xong. Kịch bản, lời đọc, cảnh đã chọn và việc dựng đang chạy được giữ trong trình duyệt theo bộ video và
  lựa chọn: bấm lại sau khi dừng, lỗi hay tải lại trang thì các bước đã xong không làm lại (không trả tiền đọc lời hai lần). Làm
  xong thì lần bấm sau làm một video mới.
- Không thêm đường dẫn API, không migration, không đổi Worker. Test: `sprint119.e2e-spec.ts` (3 test hàm, 1 test chạy đủ các
  bước qua API với Worker giả). Thử trên trình duyệt với Worker giả và AI giả: chạy trọn 6 bước, video ra ở Kho thành phẩm.

## Sprint 118 – Gọn giao diện hai kho (Giai đoạn 15)

Chủ hệ thống chạy được giọng ElevenLabs rồi yêu cầu "tối ưu lại phần video cho gọn giao diện, bỏ những phần không cần thiết
trong kho nội dung và thành phẩm" (2026-12-06). Không bỏ tính năng nào, chỉ thu lại cho tới khi cần:

- **Kho nội dung gốc**: khung "Thêm nội dung gốc" thành một nút (mở sẵn khi kho trống). Chi tiết một tệp chỉ còn xem trước, các
  nút Tải về, Tạo thành phẩm, Lưu trữ và một hàng nút công cụ: video có **Phụ đề**, **Xử lý video**, **Thông tin, quyền sử dụng**;
  ảnh có Xử lý ảnh, Sửa ảnh bằng AI, AI sửa ảnh, AI làm video từ ảnh. Bấm nút nào mở công cụ đó (bấm lại để đóng); công cụ vẫn
  chạy ngầm khi đóng. Bước của AI Đạo diễn sáng tạo tự mở đúng công cụ (`TOOL_HINTS`). AI Đạo diễn sáng tạo thu thành một nút.
  Trang chi tiết video ngắn từ khoảng 5.000 px xuống khoảng 1.200 px.
- **Kho thành phẩm**: phiên bản hiện tại đứng ngay dưới các nút trạng thái và tự hiện ảnh hay video, không phải bấm "Xem";
  phiên bản cũ ẩn sau "Xem N phiên bản cũ". Thành phẩm video, ảnh, âm thanh có nút "+ Tải lên phiên bản mới" thay cho khung
  nhập chữ luôn mở; bài viết, quảng cáo giữ khung như cũ.
- Bảng nghiệm thu DEMO (M11) chỉ đúng chỗ của Xử lý video. Không đổi API, không migration, không đổi Worker.

## Sprint 117 – Giọng đọc ElevenLabs (Giai đoạn 15)

Chủ hệ thống thích giọng "cô gái hoạt ngôn và thanh niên tự tin" và hỏi gắn CapCut; CapCut không cho phần mềm khác dùng giọng của
họ, nên chủ hệ thống chọn ElevenLabs (2026-12-06):

- Giọng mới ở mọi chỗ chọn giọng (đọc bài, lồng tiếng phụ đề, giọng đọc khi dựng video, bản tự động), đọc được mọi ngôn ngữ:
  bốn chỗ cho giọng riêng `eleven-nu` (cô gái trẻ hoạt ngôn), `eleven-nam` (thanh niên tự tin), `eleven-nu-2`, `eleven-nam-2`,
  và sáu giọng tiếng Anh có sẵn của ElevenLabs (Jessica, Liam, Sarah, Brian, Charlie, Laura; chủ hệ thống xin thêm giọng hay).
- Key trong Secret Vault tên cố định `elevenlabs.api_key` (`ELEVENLABS_SECRET_NAME`); máy chủ là `ELEVENLABS_URL` (mặc định
  `https://api.elevenlabs.io`). Model `eleven_v4` (trang ElevenLabs của chủ hệ thống báo v4 vừa ra); ElevenLabs từ chối model đó (lỗi 400/404/422 có nhắc tới model) thì dùng `eleven_v3` từ đó về sau. Độ ổn định 0,5 ("Natural"). Mã giọng mặc định nằm ở `VOICE_INFO[...].eleven.id`; bốn
  chỗ giọng riêng được thay bằng Voice ID trong secret `elevenlabs.voice_nu`, `_nam`, `_nu_2`, `_nam_2` (ví dụ giọng tiếng Việt từ
  Voice Library).
- Không nhận phong cách hay tốc độ (`voiceHasFixedStyle`); câu dài hơn thời gian của nó vẫn được đọc nhanh lên khi ghép như cũ.
- Bận (429) thì chờ rồi thử lại tối đa 4 lần; từ chối key, hết ký tự của gói, không tìm thấy giọng đều báo rõ bằng tiếng Việt.
  Chi phí ghi trong audit là ước lượng (`usdPerMillionChars` 220, theo gói Creator), không vào ngân sách AI.
- Chưa chạy với tài khoản ElevenLabs thật: tài liệu ElevenLabs bị chặn trong môi trường làm việc, nên địa chỉ, header và tham số
  theo hiểu biết sẵn có; test dùng máy giả lập. Không có migration, không đổi Worker.

## Sprint 116 – AI tự kiểm tra video dựng (Giai đoạn 15)

Khâu 6 của đề xuất "dùng toàn bộ AI" chủ hệ thống chọn ngày 2026-12-06:

- `POST content/items/:id/visual-check-video` nhận ra video dựng từ video khác (nguồn có video): AI chỉ xem bảng khung hình (trình duyệt lấy `ASSEMBLED_CHECK.frames` 12 khung thay vì 6), theo luật `VISUAL_ASSEMBLED_RULES`: chữ cũ hay logo cũ còn sót, dải che quá to hoặc để vệt, lời mới bị cắt hay khó đọc, logo mới có vấn đề. Chữ in trên sản phẩm không tính là chữ cũ.
- Lời mới (`caption` của từng đoạn, mỗi câu một lần) và chỗ, cỡ logo được đọc từ việc `media.assemble` đã làm ra phiên bản (`item_versions.worker_job_id`), để AI không coi chúng là chữ cũ. Video có nguồn là video nhưng không do việc dựng làm ra thì AI được báo là không rõ lời mới.
- `VisualCheckResponse.mode` = `source` | `assembled`; loại lỗi mới `caption` (QA `VISUAL_CAPTION`); cảnh báo ghi "AI tự kiểm tra video dựng – …". Bản ghi audit có `mode`.
- Lời cố định (Sprint 114) dời xuống đúng chỗ phụ đề cũ khi phụ đề cũ nằm thấp (giữa vùng từ 60% chiều cao trở xuống, cả khối cao không quá 20%): một khung đen vừa che chữ cũ vừa mang lời mới, không còn hai khối (video thử lưỡi câu của chủ hệ thống, 2026-12-06). Câu quá dài cho một hàng chia hai hàng gần đều nhau, ưu tiên ngắt ở dấu phẩy (`twoRows`). Sau đó chủ hệ thống xem 3 mẫu quảng cáo phao và yêu cầu "che đúng bằng chỗ cũ thôi": khung lời đúng bằng chỗ phụ đề cũ, chữ thu nhỏ cho vừa (một hoặc hai hàng, không nhỏ hơn `CAPTION_SHRINK_MIN`), khung gần đặc (`1a&H18`) để dải che bên dưới không lộ màu; dải che mỗi dòng chữ cũ chỉ rộng hơn khung chữ 0,15 chiều cao dòng (`BAND_GROW`, trước là 0,35). Lần sau chủ hệ thống vẫn thấy "vẫn to": lời giờ một hàng, cỡ chữ theo chiều cao dòng chữ cũ (`text * 0.62`, trong khoảng 60–100% cỡ cố định), câu dài hiện từng cụm (`oneRowPieces`, ngắt ở dấu câu); khung chỉ ôm chữ mới và dòng chữ cũ đang hiện lúc đó, không ôm cả vùng của mọi dòng. Kiểu xóa (`erase`) có từng dòng (`pieces`) cũng cho chỗ đặt lời theo từng dòng: lời cố định đặt đúng chỗ dòng chữ cũ đã xóa, không có khung, chỉ chữ có viền (chủ hệ thống muốn thử, 2026-12-06). Chủ hệ thống chốt kiểu này: khung dựng giờ mặc định cách che là **xóa chữ, vá nền, lời mới đặt đúng chỗ đã xóa** (`erase`), đứng đầu danh sách. Khi các dòng chữ cũ ở thấp trải quá 20% chiều cao mà đều đã xóa, lời mới đặt lên dòng đã xóa hiện lâu nhất, không có khung (video máy câu 1 của chủ hệ thống). Worker cần chạy lại; không có migration.

## Sprint 115 – AI nghe và đọc video nguồn trước khi viết kịch bản (Giai đoạn 15)

Khâu 1 của đề xuất "dùng toàn bộ AI" chủ hệ thống chọn ngày 2026-12-06:

- `POST content/assemble/storyboard/script` đưa cho AI, với mỗi video, lời nói trong video (phụ đề `speech` mới nhất đã xong, tối đa `STORYBOARD_HEARD_MAX` 600 ký tự) và chữ in trên video (chữ lần tìm chữ mới nhất đọc chắc, mỗi chữ một lần, tối đa 300 ký tự), ngoài tóm tắt cảnh. Luật viết: hiểu rồi dịch ý, lấy thông số và điểm mạnh từ đó, bỏ chỗ máy nghe hay đọc sai, không nêu giá hay khuyến mãi của video gốc.
- Kết quả có thêm `looked` (mỗi video: có mô tả cảnh, có lời nói, có chữ trên video hay không); khung dựng ghi "AI đã dựa vào…".
- Bước 2 của khung dựng có nút **Cho AI xem trước N video**: chia cảnh, mô tả cảnh, tìm chữ và (khi có Worker nghe được) nghe lời nói. Không có Worker nghe lời thì AI vẫn xem hình và đọc chữ.
- Khâu "chọn cảnh ít chữ cũ" đã có từ Sprint 112 (AI ưu tiên cảnh Sạch rồi Dễ che). Không có migration, không đổi Worker.

## Sprint 114 – Lời cố định một chỗ, logo riêng, hỏi chữ chưa chắc (Giai đoạn 15)

Theo đề xuất chủ hệ thống chọn ngày 2026-12-06 sau khi xem video thử hai máy câu ("sửa đi"):

- **Lời của kịch bản nằm cố định một chỗ** (`captionAt: 'fixed'`, mặc định của khung dựng): giữa khung tối hơi trong ở 76% chiều cao, mỗi lần một cụm tối đa hai dòng, ngắt ở chỗ câu nghỉ (`CAPTION_FIXED_Y`, `CAPTION_FIXED_SIZE` 0.72). Dải che nằm dưới khung thì khung trùm luôn dải đó. Bỏ trống `captionAt` (hoặc `band`) giữ cách Sprint 112.
- **Dải che sát mép**: dải cách mép khung dưới 3% thì kéo tới mép (`BAND_EDGE_SNAP`); dải ở góc (chạm hai mép) như logo được giữ tới cao 30%, rộng 50% (`BAND_CORNER_MAX_H/W`), không còn bị bỏ vì cao quá 20%, và không dùng làm chỗ đặt lời.
- **Logo riêng** (`logoAssetId`, `logo`): ảnh trong kho đặt lên cả video, dưới chữ; khung dựng tự chọn góc có logo cũ. Ảnh phải là ảnh dùng được; Worker cũ không nhận việc có logo (tính năng `media.assemble.logo`).
- **Chữ AI đọc chưa chắc** (0,5 tới dưới 0,85): kết quả tìm chữ có thêm `maybeCovers`/`maybeTexts`, chỉ gồm các dòng đứng yên từ 1,5 giây và rộng từ 8% (`MAYBE_TEXT`). Khung dựng hiện chúng ở ô "Có thể là chữ", mặc định không tích.
- Tính năng Worker mới: `media.assemble.caption_place`, `media.assemble.logo`. Không có migration. Worker phải cập nhật (git pull, pnpm build, chạy lại Worker); không cần `media-ai setup`.
## Sprint 113 – Sửa 6 lỗi khung dựng video theo kịch bản (Giai đoạn 15)

Từ đợt kiểm toán phần video ngày 2026-12-05; chủ dự án chọn sửa cả 6 lỗi.

- Giọng đọc theo kịch bản (điền từ bước 5) tự bắt đầu cùng đoạn đầu tiên: chọn hay đổi ảnh mở đầu ở bước 10 sau khi điền thì giọng
  vẫn khớp hình (trước đây giọng phát ngay từ ảnh mở đầu, mỗi câu sớm hơn cảnh của nó). Ô "Giọng đọc bắt đầu ở" khóa lại khi đó
- Khi giọng là giọng đọc theo kịch bản: chuyển cảnh giữ "Nối thẳng" (mờ dần bớt 0,5 giây mỗi chỗ nối, lời chạy trước hình và câu
  cuối bị cắt), và biến thể "đổi cảnh mở đầu" bị ẩn (đổi thứ tự làm lời lệch hình); có lời giải thích trên khung. Chọn giọng khác
  thì dùng lại được như cũ
- Các bước 1 và 6 đến 11 (video đã tích, các đoạn, giọng, nhạc, ảnh, chữ, khung hình, tên) được giữ trong trình duyệt
  (`maris.assemble.form`), tải lại trang không mất
- Worker: tiếng gốc, nhạc và giọng đọc của video dựng sau khi cộng đi qua bộ chặn đỉnh `alimiter` ở −1 dBFS
  (`ASSEMBLE_LIMITER`), không còn rè khi cả ba cùng to; không làm to phần còn lại
- Gỡ đường cũ `POST content/assemble/storyboard/voice` (Sprint 110, web không còn dùng): câu dài hơn cảnh của nó bị đọc chồng lên
  câu sau. Dùng `storyboard/read` rồi `storyboard/scenes` (Sprint 112)
- Không đổi run.py, Dockerfile hay migration: không cần chạy lại `media-ai setup`

## Sprint 112 – Che vừa đủ chỗ chữ cũ; dựng video theo thứ tự kịch bản, giọng đọc, chia cảnh, chọn cảnh, nhạc (Giai đoạn 15)

Video chủ dự án dựng sau Sprint 111 (bộ ba phao câu, phụ đề cũ một dòng): khung lời mới cao bốn dòng, to hơn nhiều so với phụ đề
cũ, vì cả câu dài được in một lần. Chủ dự án yêu cầu "che chỗ nào cần che thôi" và đề xuất thứ tự: kịch bản, giọng đọc, chia cảnh
và tính chỗ xóa chữ, logo trong từng cảnh, chọn cảnh, rồi mới đến nhạc.

- Worker `captionPieces`: một câu kịch bản đọc qua nhiều đoạn là một lượt; câu được chia thành từng cụm ngắn ngắt ở chỗ nghỉ của
  câu (`phraseRows`: cuối cụm, trước từ nối), mỗi cụm một dòng, hai dòng khi dải che cao đủ hai dòng (`CAPTION_ROWS_MAX`); thời
  gian mỗi cụm theo số chữ. Khung cùng màu dải chỉ nới đủ cho cụm rộng nhất của lượt và giữ nguyên trong cả lượt, nên chỉ to bằng
  chỗ chữ cũ; đoạn không có chữ cũ thì không có khung, lời ở dưới
- API (contracts `storyboardScriptPrompt`, `storyboardSlots`, `storyboardScenesPrompt`, `parseStoryboardScenes`, `storyboardShort`):
  `POST content/assemble/storyboard/script` viết kịch bản từ mục tiêu, tên video và tóm tắt video đã mô tả (chưa cần chia cảnh);
  `POST content/assemble/storyboard/read` đọc kịch bản, mỗi câu giữ một quãng video dài đúng lúc đọc cộng chút trước và sau;
  `POST content/assemble/storyboard/scenes` AI chọn cảnh cho từng câu theo số giây, ưu tiên cảnh sạch, trả thêm độ dài video.
  Cả ba có quyền `content.generate`, ghi chi phí AI và audit (`content.media.storyboard.scripted`, `.scenes_picked`,
  `content.storyboard_voice.created`). Hai đường cũ `storyboard` và `storyboard/voice` vẫn giữ (`storyboard/voice` gỡ ở Sprint 113)
- Web: khung dựng video có 11 bước: 1 video nguồn, 2 kịch bản (AI viết hoặc tự viết, sửa từng câu), 3 giọng đọc, 4 chia cảnh, tìm
  chữ và logo (mỗi video hiện số cảnh sạch, dễ che, khó che và chữ sẽ che), 5 chọn cảnh (mỗi câu ghi cần bao nhiêu giây hình, báo
  câu thiếu hình; chỉ điền vào khung dựng khi đủ), 6 xem lại các đoạn, 7 nhạc nền và âm thanh, 8 che chữ cũ và phụ đề (chỉnh
  thêm), 9 chữ trên video, 10 ảnh mở đầu và kết, 11 khung hình
- Test: `sprint112.e2e-spec.ts` (7 test: quãng của từng câu, cắt cảnh và báo thiếu hình, lời gửi AI, đọc lời, chọn cảnh, audit);
  worker: cụm lời, khung không cao hơn dải cần, không in cả câu một lần. Thử trên video phao câu của chủ dự án bằng bộ tìm chữ thật
  và trình dựng thật: khung chỉ một dòng, cỡ gần bằng phụ đề cũ
- Không đổi run.py, Dockerfile hay migration: không cần chạy lại `media-ai setup`
- Chủ dự án yêu cầu "dải che gọn sát vùng che nhất có thể": khung lời không còn lấy dải rộng nhất của đoạn mà lấy dải của dòng chữ cũ đang hiện lúc đó (`PartSpot.bands`, `TimedSpot`), cùng màu dải đó; chữ mới thu nhỏ để nằm trong dải, nhỏ nhất 70% cỡ thường (`CAPTION_SHRINK_MIN`), khung chỉ nới ra khi chữ ở cỡ đó vẫn không vừa; lề khung còn 0,3 cỡ chữ hai bên và 0,08 trên dưới. Thử trên video phao câu: khung bằng đúng chỗ phụ đề cũ ở cảnh chữ dài, chữ cũ ngắn thì khung chỉ hơi rộng hơn chữ cũ
- Sau khi gộp, chủ dự án báo khu vực bước 2 đến 5 "bấm cái mất luôn": việc của bước 2 đến 5 (kịch bản, giọng đọc đã đọc, cảnh đã chọn) giờ được giữ trong trình duyệt theo bộ video đã tích, nên rời trang, tải lại trang hay chờ chia cảnh lâu không làm mất. Thử trên trình duyệt: viết, đọc, chia cảnh, tải lại trang, kịch bản và giọng đọc vẫn còn, chọn cảnh được

## Sprint 111 – Che chữ cũ bằng dải gọn theo từng dòng, lời mới in lên dải (Giai đoạn 15)

Thử trên hai video của chủ dự án (phụ đề nhỏ; tiêu đề to, logo, dòng có gạch chân): bộ tìm chữ tìm đúng chỗ, nhưng xóa chữ và vá
nền (delogo, cả cách vá OpenCV thử thêm) để lại sọc rõ trên chữ to. Chủ dự án chọn "Dải che + chữ mới đè lên".

- Worker: dải che (`mode: color`) có `pieces` được đặt **từng dòng**, đúng lúc dòng hiện, lớn hơn hộp chữ `BAND_GROW` = 0.35
  chiều cao dòng (`bandOfLine`); các dải hiện cùng lúc và sát nhau gộp thành một dải một màu (`mergeBands`), nên hai dòng của một
  tiêu đề hay các câu phụ đề nối nhau không thành mảng chắp vá. Lời của đoạn (`caption`) nằm trên dải rộng nhất **hiện trong
  đoạn đó** (`partBands`), không phải dải ở chỗ khác của video.
- Media AI (`run.py`, cần chạy lại `media-ai setup` và tìm lại chữ): hộp của mỗi dòng không còn bị giới hạn trong hộp vùng (vùng
  chỉ giữ lõi chữ nên dải hụt đầu và chân chữ to). Mỗi dòng có màu nền quanh nó lúc nó hiện (`pieces[].color`).
- Tính năng Worker `media.cover_bands`: Worker cũ nhận dải không kèm màu từng dòng.
- `COVER_SURE_MIN` = 0.85: chữ đọc không chắc (chữ in trên sản phẩm, hộp; 0.77 ở video thử) không bị che.
- Lời kịch bản (`caption`) in cùng một cỡ dễ đọc ở mọi đoạn (`CAPTION_SIZE` 0.85 cỡ chữ thường), giữa dải và trong khung
  hình; trước đó nó co theo dải mỏng của phụ đề cũ nhỏ nên không đọc được (video chủ dự án dựng 12-05).
- Chữ hiện thoáng qua (Sprint 111, video thứ 2 của chủ dự án): một chỗ có logo rồi đến một tiêu đề nối tiếp bị bỏ vì sáng
  quá lâu. Giờ mỗi chỗ được tách thành từng quãng chữ hiện (`brief_stretches`, tách khi chỗ sáng dời đi, tối đa 3 quãng, chỉ
  tính phần ngoài chữ cố định) và hộp được nới 0.6 chiều cao dòng để đọc (tiêu đề mờ đọc 0.74 thành 0.97). Tối đa 12 vùng
  chữ (`TEXT_AREAS_MAX`, `VIDEO_COVERS_MAX`, `COVER_REVIEW_LIMITS.areasMax`; trước là 4). Worker cũ nhận tối đa 4 vùng.
- Dải che cao nhất `BAND_MAX_H` = 20% khung hình: dải cao hơn bị bỏ, và các dải không gộp quá mức đó (video thứ 3 của chủ dự
  án có một dải che gần hết hình).
- Lời kịch bản nằm gọn trong một hộp cùng màu dải (theo yêu cầu chủ dự án): hộp là dải đo được, nới vừa đủ để chứa lời với lề
  quanh (vẽ bằng ASS `\p1` dưới lời), nên chữ mới không tràn ra ngoài dải và chữ cũ vẫn bị che. `CoverSpot.color`.
- Web: cách che mặc định và khi áp dụng AI dựng video là **Dải màu giống nền**; bước 4 chỉ còn một câu và tình trạng từng
  video, phần chỉnh tay gấp trong "Chỉnh tay vùng che". Video tìm chữ bằng bản cũ được nhắc bấm "Tìm lại chữ cũ".

## Sprint 110 – AI dựng video: viết lời trước, hình theo lời (Giai đoạn 15)

- Chủ hệ thống (2026-12-05 13:14): "làm lại đi, tôi thấy không đúng, đề xuất lại cho cách dựng toàn bộ video". Cách cũ chọn cảnh trước rồi mới viết lời nhét vừa, nhiều nút bấm tay. Chủ hệ thống chọn "Lời trước, hình theo lời"
- `POST /content/assemble/storyboard` (content.generate, 200, audit `content.media.storyboard.drafted`): nhận các video (ví dụ cả thư mục), mục tiêu, độ dài muốn (10 đến 90 giây) và ngôn ngữ. Lấy mọi cảnh đã chia và đã được AI mô tả của các video đó (bỏ cảnh dưới 0,8 giây, tối đa 80 cảnh, ưu tiên cảnh sạch), kèm mức chữ cũ khi video đã được tìm chữ. AI viết kịch bản 2 đến 8 câu theo mạch gây chú ý, điểm mạnh, kêu gọi mua, và chọn 1 đến 3 cảnh cho mỗi câu, tối đa 12 cảnh (`parseStoryboard`). Video chưa chia cảnh hoặc chưa mô tả được liệt kê ở `skipped`. Không lưu gì ngoài nhật ký
- `POST /content/assemble/storyboard/voice` (content.generate, 201, audit `content.storyboard_voice.created`): đọc từng câu trước, đo thời gian đọc thật, rồi cắt cảnh của câu cho vừa (`storyboardCuts`: 0,15 giây hình trước lời, 0,35 giây sau, 0,8 giây ở câu cuối; nhiều cảnh chia theo độ dài của chúng; câu dài hơn cảnh thì đoạn chạy tiếp phần sau cảnh trong video đó). Giọng đọc lưu thành mục âm thanh nháp như lồng tiếng; trả về các đoạn (video, từ, đến, lời in) và thời điểm từng câu
- Dựng video: mỗi đoạn có thêm `caption`, lời in trên suốt đoạn như phụ đề (trên vùng che chữ cũ khi có), thay cho phụ đề của video đó. Tính năng Worker `media.assemble.captions`: **cần cập nhật Worker** (Worker cũ không nhận việc có lời in)
- Web: khung "AI dựng video: viết lời trước, hình theo lời" (bước 2 của Dựng video), làm với các video đã tích ở bước 1 (cả thư mục). Nút 1 "Chuẩn bị N video" gửi chia cảnh và tìm chữ cũ cho video còn thiếu, rồi nhờ AI mô tả cảnh, mỗi video hiện tình trạng từng việc. Nút 2 "AI viết kịch bản và chọn cảnh": bảng các câu, mỗi câu sửa được lời, đổi cảnh, thêm hoặc bỏ cảnh. Nút 3 "Đọc lời, cắt cảnh và điền vào khung dựng": điền các đoạn (mỗi đoạn có ô "Lời in trên đoạn"), giọng đọc, bật che chữ cũ, tiếng gốc 20%, rồi cuộn tới các bước để xem lại và bấm Dựng
- Chủ hệ thống (13:41): "tôi muốn đọc hay mượt mà và sắp xếp thứ tự làm việc từ trên xuống cho hợp lý". Giọng đọc: mỗi câu vẫn đọc riêng (để đo thời gian), nhưng giọng được dặn đọc như một lời quảng cáo liền mạch (`STORYBOARD_VOICE_STYLE`) và biết câu trước, câu này là câu thứ mấy, còn câu sau không (`storyboardLineHint`), để không lên xuống giọng như từng câu rời; khoảng nghỉ sau mỗi câu rút còn 0,2 giây; AI được dặn viết văn nói có từ nối, không ký hiệu khó đọc. Thứ tự khung Dựng video thành 8 bước: 1. Chọn các video nguồn, 2. AI dựng video (a. chuẩn bị, b. viết kịch bản, c. đọc và điền), 3. Xem lại các đoạn (chọn cảnh bằng tay gấp lại trong bước này), 4. Che chữ cũ và phụ đề, 5. Âm thanh, 6. Chữ trên video, 7. Ảnh mở đầu, ảnh kết và chuyển cảnh, 8. Khung hình, chất lượng và tên video
- Không migration, không đổi `run.py`
- Kiểm thử: `apps/api/test/sprint110.e2e-spec.ts` (8 bài)

## Sprint 109 – AI viết lời đọc cho từng đoạn của video dựng (Giai đoạn 15)

- Chủ hệ thống (2026-12-05, có ảnh Xử lý video): "không chia có chọn nhiều video thì làm sao giọng đọc video bên dưới ăn khớp được". Giọng đọc lồng tiếng đi theo phụ đề của một video, nên khi các đoạn lấy từ nhiều video, lời không khớp với hình nữa. Chủ hệ thống chọn cách 1: AI viết lời mới cho từng đoạn
- `POST /content/assemble/script` (content.generate, 200, tối đa 20 lần/phút, audit `content.media.assembly.scripted`): nhận các đoạn của biểu mẫu dựng (video, từ, đến), độ dài ảnh mở đầu, có mờ chuyển cảnh không, mục tiêu và ngôn ngữ. API tính lúc mỗi đoạn hiện trong video dựng (`scriptSlots`: sau ảnh mở đầu, mỗi chỗ nối mờ dần chồng 0,5 giây) và số ký tự đọc vừa (khoảng 14 ký tự một giây với tiếng Việt, ít hơn với tiếng Trung, Nhật, Hàn); đoạn dưới 1,2 giây không có lời. Mỗi đoạn được gửi kèm mô tả các cảnh nó chiếu (mô tả của "AI mô tả các cảnh", tối đa 6 cảnh một đoạn). AI trả mỗi đoạn một câu (`parseAssemblyScript`, câu dài quá được cắt ở chỗ cách). Không lưu gì ngoài nhật ký: lời chỉ điền vào biểu mẫu để người dùng sửa. Lỗi: `SCRIPT_PART_LENGTH` (video chưa chia cảnh mà không ghi "Đến"), `SCENES_NOT_DESCRIBED` (không có mô tả cảnh và không có mục tiêu), `NO_PROVIDER`, `SCRIPT_AI_UNREADABLE` / `SCRIPT_AI_FAILED` (502)
- `POST /content/assemble/voice` (content.generate, 201, audit `content.assembly_voice.created`): đọc các dòng (đã sửa) bằng một giọng, mỗi dòng đặt đúng lúc của nó, lưu thành một mục âm thanh nháp như lồng tiếng (Sprint 56), nguồn là các video của các đoạn. Dùng chung phần đọc và ghép của lồng tiếng (`ContentVoiceService.read`); giọng OpenAI hoặc Azure (Azure chỉ tiếng Việt), phong cách đọc như Sprint 89
- Web, bước 6 "Âm thanh" của Dựng video: khung "AI viết lời đọc theo từng đoạn" với ô mục tiêu, ngôn ngữ, nút "AI viết lời"; mỗi đoạn một ô sửa lời, ghi thời điểm đọc và số ký tự trên số gợi ý (đỏ khi quá); chọn giọng, phong cách, nút "Đọc thành giọng đọc". Xong thì giọng đọc mới được chọn sẵn ở ô "Giọng đọc", bắt đầu từ 0:00, và "Tiếng gốc của các đoạn" hạ xuống tối đa 30%
- Không migration, không đổi Worker
- Kiểm thử: `apps/api/test/sprint109.e2e-spec.ts` (8 bài)

## Sprint 108 – Rà soát phần che chữ cũ và phụ đề khi dựng (Giai đoạn 15)

- Chủ hệ thống (2026-12-04 14:51, có ảnh bước 3 của Dựng video): "phần này nữa rà soát lại xem còn lỗi gì"
- Lỗi tìm thấy: (1) video chưa có phụ đề chỉ được báo "làm phụ đề ở khung Phụ đề của video đó trước", phải mở từng video một, không hợp khi dựng từ nhiều video; (2) danh sách phụ đề chỉ đọc một lần khi chọn ngôn ngữ, làm phụ đề xong ở chỗ khác không thấy cập nhật; (3) tên video dài (tên dán từ Douyin) làm dòng báo rất dài
- Sửa: nút "AI làm phụ đề <ngôn ngữ> cho N video còn thiếu" ngay trong bước 3 (gọi `POST /content/assets/:id/localize` sẵn có với `dub: false`: Worker nghe lời nói, AI dịch, không đọc giọng); mỗi video hiện bước đang làm, xong tự đọc lại phụ đề; lỗi của từng video hiện tại chỗ. Nút "Xem lại phụ đề". Tên video rút gọn còn 48 ký tự (`shortTitle`), đủ tên khi rê chuột, ở cả phần che chữ cũ
- Chủ hệ thống (14:54): "các phần khác nữa từ trong kho nội dung và thành phẩm". Chạy thử cả hai trang trên trình duyệt với video của chủ hệ thống (tên tiếng Trung dài) và sửa: (4) bước 1 của Dựng video tràn ngang, cắt mất nút và chữ khi tên video dài (thêm `min-w-0`, rút gọn tên trong mọi ô chọn video); (5) Dựng video nằm dưới khung Chi tiết rất dài: đổi thứ tự thành danh sách, Dựng video, Chi tiết, AI Đạo diễn; bấm một dòng thì trang cuộn tới Chi tiết; tên dài trong danh sách gói tối đa 2 dòng; (6) trong Chi tiết của video, khung Phụ đề nằm sau nút "Xử lý 1 video" dù phải làm phụ đề trước: chuyển Phụ đề lên trên Xử lý video, sửa chữ "bên dưới" thành "ở trên"; (7) ô Màu nền của Xử lý video giãn hết bề ngang thành một thanh trống: thu lại thành ô màu nhỏ; (8) Kho thành phẩm: biểu mẫu thêm thành phẩm đẩy danh sách xuống dưới: danh sách lên đầu, biểu mẫu gấp lại sau nút "+ Thêm thành phẩm" (tự mở khi đến từ "Tạo thành phẩm từ nội dung này"); lời nhắc nói cả video và Dựng video; danh sách nội dung gốc có ô lọc theo tên khi nhiều hơn 8 mục, tên dài một dòng
- Chỉ đổi Web: không migration, không thêm đường dẫn, không đổi Worker. Đường `localize` với `dub: false` đã có kiểm thử ở `sprint60.e2e-spec.ts`

## Sprint 107 – Làm việc từ một thư mục video (Giai đoạn 15)

- Chủ hệ thống (2026-12-04 14:26, có ảnh phần chọn cảnh của Sprint 106): "nhầm rồi, tôi muốn ngay từ lúc tải file gốc lên trong thư mục có nhiều video và bắt đầu làm việc từ đó"
- Thêm nội dung gốc: ô "Chia cảnh các video ngay khi tải xong, rồi tích sẵn chúng ở phần Dựng video" (bật sẵn). Tải nhiều video một lần vào thư mục đang chọn; xong thì mỗi video được gửi chia cảnh (`POST /content/assets/:id/analyze` sẵn có), khung Dựng video tự mở, các video mới được tích và trang cuộn tới đó. Dòng nhắc cách gom video của một sản phẩm vào một thư mục
- Dựng video: khi đang mở một thư mục, danh sách video ở bước 1 chỉ hiện video của thư mục đó và tích sẵn tất cả (mỗi lần đổi thư mục); có nút "Hiện mọi video trong kho" và "Tích hết". Nút mở khung ghi "Mở phần dựng video với các video trong thư mục …"
- Chỉ đổi Web: không migration, không thêm đường dẫn, không cần cập nhật Worker
- Kiểm thử: `apps/api/test/sprint107.e2e-spec.ts` (tải nhiều video vào thư mục, lọc theo thư mục, mỗi video một việc chia cảnh)

## Sprint 106 – Tích nhiều cảnh, nhiều video nguồn khi dựng (Giai đoạn 15)

- Chủ hệ thống (2026-12-04 13:46, có ảnh phần chọn cảnh): "không tích chọn nhiều cảnh được. Với muốn thêm nhiều video nguồn vào cùng chỗ tách cảnh này được không?". Trước đây bấm cảnh thứ hai là chọn cả dãy từ cảnh này đến cảnh kia, và chỉ xem được cảnh của một video
- Dựng video, phần "Thêm đoạn bằng cách chọn cảnh": mỗi lần bấm một cảnh là tích hoặc bỏ tích riêng cảnh đó (☑/☐), không cần liền nhau; các cảnh liền nhau được tích gộp thành một đoạn (`sceneRuns` trong contracts)
- Chủ hệ thống (13:53): "lúc chia cảnh cũng có mục tích chọn chia cảnh từ nhiều video". Danh sách video của kho có ô tích; mỗi video được tích có phần cảnh riêng, xếp dưới video trước, có nút "Bỏ video này". Nút "Chia cảnh các video đã tích (N video)" gửi chia cảnh cho mọi video chưa có cảnh và chưa đang chia (video đã có cảnh giữ nguyên), mỗi video một việc như trước. Một nút "+ Thêm các cảnh đã chọn (N đoạn)" thêm mọi đoạn đã tích, theo thứ tự video rồi thời gian, tối đa 12 đoạn một video dựng (quá thì báo số đoạn không thêm được)
- Nút của Sprint 105 thành "Tích các cảnh sạch và dễ che (N cảnh)": tích sẵn các cảnh đó để người dùng bỏ bớt hoặc tích thêm trước khi thêm
- "AI đề xuất bản dựng" vẫn làm từ một video; khi có nhiều video thì chọn video ở ô "AI đề xuất từ video"
- Chủ hệ thống (13:58): "phần phụ đề và che chữ cũng gần đó, xem sắp xếp lại các mục trong kho nội dung của tôi khoa học chút". Khung dựng video chia thành 7 bước đánh số theo thứ tự làm: 1. Chọn cảnh từ các video nguồn, 2. Các đoạn sẽ nối, 3. Che chữ cũ và phụ đề (ngay dưới các đoạn), 4. Chữ trên video, 5. Ảnh mở đầu, ảnh kết và chuyển cảnh, 6. Âm thanh, 7. Khung hình, chất lượng và tên video; biến thể và nút Dựng ở cuối. Trang Kho nội dung: khung Chi tiết của nội dung đang chọn chuyển lên ngay dưới danh sách, rồi mới tới Dựng video và AI Đạo diễn sáng tạo
- Phần cắt video đơn (Xử lý video) giữ cách chọn cũ: một cảnh, hoặc từ cảnh này đến cảnh kia
- Chỉ đổi Web và contracts: không migration, không thêm đường dẫn, không cần cập nhật Worker
- Kiểm thử: `apps/api/test/sprint106.e2e-spec.ts` (5 bài)

## Sprint 105 – AI chấm cảnh sạch, dễ che, khó che (Giai đoạn 15)

- Chủ hệ thống (2026-12-04 12:48): "vẫn chưa được, có thể dùng AI tính lấy cảnh sạch và dễ che không". Video của chủ hệ thống có phụ đề suốt video, có lúc chữ nằm trên nền tối trơn, có lúc đè lên tay
- Worker: khi tìm chữ, đo thêm độ lẫn của nền quanh từng dòng (mảnh của Sprint 104), `pieces[].busy`. Không đổi `run.py`
- `textSpans` (contracts): các quãng có chữ cũ, theo từng dòng khi có, mỗi quãng "khó" khi nền lẫn hơn `COVER_ERASE_BUSY_MAX` (hoặc chưa đo, kết quả tìm trước Sprint 102). `sceneTextLevel`: mỗi cảnh là `clean` (Sạch), `easy` (Dễ che) hoặc `hard` (Khó che) theo chữ tệ nhất trong cảnh; chữ chỉ lấn vào cảnh dưới 0,3 giây (hoặc nửa độ dài của nó) không tính. `cleanSceneRuns`: các dãy cảnh liền nhau không khó che thành các đoạn
- `GET /content/assets/:id/find-text` trả thêm `search.spans`
- Web, phần chọn cảnh: mỗi cảnh ghi Sạch, Dễ che hoặc Khó che; dòng đếm số cảnh mỗi loại; trong Dựng video có nút "+ Chỉ lấy cảnh sạch và dễ che (N đoạn)" thêm các dãy cảnh đó thành đoạn
- "AI đề xuất bản dựng": mỗi cảnh trong lời nhờ AI ghi mức chữ cũ; luật dặn ưu tiên Sạch và Dễ che, tránh Khó che trừ khi không còn cảnh nào cho ý đó
- Đo trên video gốc của chủ hệ thống: 16 dòng phụ đề, 2 dòng đè lên tay (khoảng 20,5–23,5 giây và 26,5–29,5 giây) là khó che; tiêu đề đầu video đè lên tay cũng khó che
- Không migration, không thêm đường dẫn, không cần cài lại Media AI; Worker phải cập nhật và bấm tìm lại chữ cũ
- Kiểm thử: `apps/api/test/sprint105.e2e-spec.ts` (5 bài); bài mô hình thật trong CI kiểm mỗi dòng có độ lẫn của nền

## Sprint 104 – Xóa chữ cũ gọn theo từng dòng (Giai đoạn 15)

- Chủ hệ thống (2026-12-04 12:07, có ảnh video dựng): "phần xóa chữ đè nền cũng dùng AI nhận diện và đo chính xác chỗ cần đè và che cho nhỏ gọn chứ". Ở Sprint 102 vùng xóa là cả dải phụ đề (rộng bằng dòng dài nhất), vá suốt video nên thấy một ô chữ nhật mờ quanh phụ đề mới
- Media AI (`run.py find_text`, `text_pieces`): với mỗi vùng tìm được, xét từng khung hình xem chữ nằm ở đâu; các khung liền nhau mà khung chữ gần như đứng yên (lệch không quá 3% bề ngang hoặc 8 điểm ảnh) là một dòng, gọi là một "mảnh" với khung riêng. Tối đa 60 mảnh một vùng (quá thì gộp hai mảnh gần nhau nhất). **Cần chạy lại `pnpm worker media-ai setup`** vì `run.py` đổi, rồi bấm tìm lại chữ cũ
- Worker đổi khung hình của mảnh ra giây (`textPieceSeconds`: từ khung trước tới khung sau, để không sót chữ cũ giữa hai lần nhìn). Vùng xóa chữ có mảnh thì xóa từng mảnh, mỗi mảnh đúng lúc của nó, viền vá 0,3 bề cao thay vì 0,6. Dải màu và làm mờ không dùng mảnh (dải là nền cho phụ đề mới)
- `videoCoverSchema.pieces` (tùy chọn, tối đa `COVER_PIECES_MAX` = 60). Tính năng Worker `media.cover_pieces`: Worker cũ không được thấy mảnh, vẫn nhận việc và xóa cả vùng như trước (không phải chờ cập nhật)
- Web: dòng vùng che ghi "AI chọn xóa chữ, vá nền gọn theo từng dòng (N lần)"; nút "Che suốt video" bỏ cả mảnh
- Thử trên video gốc của chủ hệ thống: dòng phụ đề dưới có 16 mảnh (mỗi câu một khung riêng, rộng từ 21% tới 75%); ảnh so sánh gốc, Sprint 102, Sprint 104 ở `/mnt/project-files/sprint104/xoa-gon-theo-dong.png`
- Không migration, không thêm đường dẫn
- Kiểm thử: `apps/api/test/sprint104.e2e-spec.ts` (4 bài); bài Worker (giây của mảnh, bộ lọc từng mảnh, Worker cũ, FFmpeg thật: dòng dài rồi dòng ngắn, cả hai sạch, cạnh dòng ngắn giữ nguyên); selftest Media AI có một dòng dài rồi một dòng ngắn; bài mô hình thật trong CI kiểm mỗi vùng có mảnh
- Chưa làm: chữ chạy ngang khung hay chữ có hiệu ứng lớn (phóng to, nhấp nháy). Mảnh theo được chữ đổi chỗ trong một vùng, nhưng chữ lướt qua cả khung chưa được tìm thành vùng

## Sprint 103 – Ảnh mở đầu và ảnh kết cho video dựng (Giai đoạn 15)

- Chủ hệ thống: "thay ảnh bìa và phần cuối video nữa" (2026-12-04). Hiểu là: một ảnh trong Kho nội dung gốc (ảnh bìa, ảnh sản phẩm) hiện đứng yên vài giây trước đoạn đầu, và một ảnh kết sau đoạn cuối; chữ mở đầu và lời kêu gọi cuối video in lên đó như các dòng chữ hiện có
- `POST /content/assemble` (và `/content/assemble/variants`) nhận thêm `intro`, `outro`: `{ assetId, seconds }`, từ 1 đến 10 giây, mặc định 3 (`ASSEMBLE_LIMITS.stillSec*`). Máy chủ kiểm ảnh là ảnh của công ty, chưa lưu trữ, không bị đánh dấu Không được dùng (`usableFile`). Audit `content.media.requested` ghi thêm `intro`, `outro`; danh sách việc dựng trả thêm hai trường này. Video làm ra ghi nguồn gồm cả hai ảnh, ghi chú "có ảnh mở đầu, có ảnh kết"
- Worker: ảnh được đọc lặp với tốc độ khung của video dựng (`-loop 1 -framerate 30 -t giây`), vừa khung như các đoạn (cắt hoặc thêm nền), tiếng im lặng; mờ dần sang đoạn bên cạnh như mọi đoạn (`withStills`). Phụ đề của các đoạn dời theo; giọng đọc và nhạc nền vẫn tính từ đầu video. Tính năng Worker `media.assemble.stills`: việc có ảnh chỉ giao cho Worker đã cập nhật; Worker cũ không thấy hai trường mới
- Sửa thiếu của Sprint 102: máy chủ chưa kiểm tính năng `media.cover_erase` khi giao việc (chỉ báo "Worker cần cập nhật"), nên Worker cũ có thể nhận việc xóa chữ rồi báo lỗi. Nay việc có vùng xóa chữ chỉ giao cho Worker có tính năng đó
- Web: Dựng video có "Ảnh mở đầu" và "Ảnh kết" (chọn ảnh trong kho nội dung gốc, thanh kéo số giây)
- Không migration. Không đổi `run.py`, không cần cài lại Media AI
- Kiểm thử: `apps/api/test/sprint103.e2e-spec.ts` (7 bài); bài Worker (tham số FFmpeg, giới hạn độ dài, FFmpeg thật: ảnh trắng 1,5 giây, đoạn xám 2 giây, ảnh đen 1 giây, có và không mờ dần); các bài cũ so đầu vào cho Worker cũ nay bỏ hai trường mới
- Chủ hệ thống thử xóa chữ, vá nền trên máy (12:05, có ảnh): chỗ vá là một ô chữ nhật rộng bằng dòng phụ đề dài nhất, nằm suốt video; muốn AI tìm đúng chỗ và vá gọn. Làm ở Sprint 104 cùng chữ chuyển động: dò chữ theo từng khoảng ngắn, mỗi lúc chỉ xóa khung dòng chữ đang hiện

## Sprint 102 – Xóa chữ cũ, vá nền; AI chọn cách che sạch nhất (Giai đoạn 15)

- Chủ hệ thống thử bản sửa tìm tiêu đề trên máy (2026-12-04 11:34, có ảnh: thấy 2 dải, có tiêu đề "犀瓦力DC水滴轮" che lúc 0:00–0:00.2) và nói "được rồi nhưng không đẹp". Chủ hệ thống chọn "Cả hai" (xóa chữ, vá nền và chữ chuyển động; chia 2 sprint), dặn "thêm tính năng đi để yên dải màu" và "AI đề xuất cách làm sạch nhất". Thêm yêu cầu thay ảnh bìa và phần cuối video (Sprint 103); chữ có hiệu ứng, chuyển động để Sprint 104
- Cách che mới `erase` ("Xóa chữ, vá nền", `VIDEO_COVER_MODES`): bộ lọc `delogo` của FFmpeg lấp vùng chữ từ các điểm ảnh quanh mép; vùng nới thêm 0,6 lần bề cao (ít nhất 4 điểm ảnh) để mép là hình chứ không phải viền hay vầng sáng của chữ. Dải màu và làm mờ vẫn giữ nguyên. Dải màu, làm mờ được vẽ trước, xóa chữ làm sau, để vùng xóa lấy mép từ dải bên cạnh. Tính năng Worker `media.cover_erase`: việc có vùng xóa chữ chỉ giao cho Worker đã cập nhật
- AI chọn cách sạch nhất: khi tìm chữ, Worker đo độ lẫn của nền quanh từng vùng trong lúc chữ hiện (`surroundBusy`, độ lệch chuẩn độ sáng, 0 là nền trơn). Nền trơn (không quá `COVER_ERASE_BUSY_MAX` = 45) thì xóa chữ, vá nền; nền nhiều chi tiết (bàn tay, sản phẩm) thì dải màu giống nền như trước, vì vá nền ở đó để lại vệt. Ngưỡng đo trên video gốc của chủ hệ thống: dòng phụ đề dưới (38) vá sạch, tiêu đề đè lên bàn tay (72) để lại vệt
- Web: Dựng video, "Cách che" có 4 lựa chọn: "Theo AI (cách sạch nhất cho từng vùng)" (mặc định), "Xóa chữ, vá nền", "Dải màu giống nền quanh chữ cũ", "Dải một màu tự chọn"; mỗi dải ghi AI chọn cách nào. Xử lý video: mỗi vùng có thêm cách "Xóa chữ, vá nền"
- Kết quả tìm chữ trước bản này không có độ lẫn của nền nên vẫn là dải màu; muốn AI chọn thì bấm tìm lại. Không đổi `run.py`, **không cần cài lại Media AI**; Worker phải cập nhật và chạy lại. Không migration
- Kiểm thử: hai bài cũ (Sprint 54, 91) dùng "erase" làm ví dụ cách che không có, nay đổi sang "paint"; bài Worker mới (bộ lọc, cách AI chọn, tính năng Worker, độ lẫn của nền, FFmpeg thật xóa một khối chữ trắng trên nền xám). Đã chạy mã Worker trên video gốc của chủ hệ thống: dòng phụ đề được xóa sạch, tiêu đề đè trên bàn tay thành dải màu tối; ảnh trước và sau ở `/mnt/project-files/sprint102/xoa-chu-va-nen-truoc-sau.png`
- Giới hạn: vá nền lấy từ mép nên chỉ sạch trên nền trơn hoặc chuyển màu nhẹ; chưa có AI vẽ lại nền (inpainting) cho nền phức tạp

## Sprint 101 – AI viết chú thích cho TikTok và YouTube, tìm cả chữ hiện ngắn (Giai đoạn 15)

- Chủ hệ thống bảo làm tiếp ("làm tiếp nào", 2026-12-04 10:07) sau khi cập nhật máy với Sprint 99 và 100. Sprint này gỡ giới hạn "chưa có nút này ở phần đăng TikTok và YouTube" của Sprint 100
- `POST /content/items/:id/caption-draft` nhận thêm `platform` (`meta`, `tiktok`, `youtube`; mặc định `meta` như Sprint 100). Mỗi nơi có lời dặn riêng cho AI (`captionRules`): TikTok là chú thích ngắn, 3 đến 6 hashtag; YouTube là tiêu đề, mô tả và thẻ theo mẫu "TIÊU ĐỀ / MÔ TẢ / THẺ"
- YouTube: câu trả lời được tách và cắt cho vừa luật YouTube (`parseYoutubeDraft`): tiêu đề không có hashtag, tối đa 100 ký tự; mô tả tối đa 5.000 byte; thẻ bỏ dấu #, bỏ trùng, tổng tối đa 500 ký tự. Kết quả có thêm `title`, `tags`; số liệu trong tiêu đề cũng được kiểm. Audit `content.item.caption_drafted` ghi thêm `platform`
- Web: khung "Đăng lên TikTok" có ô gợi ý và nút "AI viết chú thích" trên ô Chú thích (ô cao hơn, 5 dòng); khung "Đăng lên YouTube" có nút "AI viết tiêu đề, mô tả, thẻ" điền cả ba ô (ô Mô tả 6 dòng)
- Không migration, không thêm đường dẫn
- Kiểm thử: `apps/api/test/sprint101.e2e-spec.ts` (6 bài, với OpenAI giả); `docs/API.md` ghi thêm `platform`
- Giới hạn: chưa gọi OpenAI thật trong môi trường phát triển; chú thích TikTok ở chế độ "gửi vào hộp nháp" không có ô nên không có nút
- **Tìm cả chữ hiện ngắn** (báo lỗi của chủ hệ thống 2026-12-04 10:15, có ảnh video dựng lúc 10:12): dòng tiêu đề tiếng Trung to "犀瓦力DC水滴轮" chỉ hiện khoảng 1,5 giây đầu video gốc nên không bị che. Nguyên nhân đọc từ mã: AI tìm chữ chỉ xem 24 khung hình (video 35 giây là 1,5 giây một khung) và chỉ giữ chữ thấy ở ít nhất một phần bảy số khung (4 khung)
- Worker: xem 2 khung mỗi giây (`textFrameCount`: ít nhất 24, nhiều nhất 120 khung; video trên 1 phút xem thưa hơn). Media AI (`run.py find_text`): khi có mô hình đọc chữ, xét thêm chữ chỉ thấy ở 2 khung, ở những chỗ không trùng các dải chữ hiện lâu (dải đó vẫn ôm sát như trước); bỏ chỗ không đọc ra chữ, giữ 4 chỗ mạnh nhất, dải hiện lâu trước. Giờ che chính xác hơn (khoảng nửa giây). **Cần chạy lại `pnpm worker media-ai setup`** vì `run.py` đổi, rồi bấm tìm lại chữ cũ cho video đã tìm trước đây
- **Sửa thêm sau khi chủ hệ thống thử trên máy** (2026-12-04 10:48, ảnh video dựng lúc 10:47 vẫn còn tiêu đề): tiêu đề nằm sát ngay trên dòng phụ đề cũ nên khi xét chữ hiện ngắn, hai dòng nhập thành một khung cao, trùng dải phụ đề và bị bỏ. Nay chữ hiện ngắn được tìm sau khi đã trừ các dải chữ hiện lâu, nên tiêu đề thành một dải riêng; chữ hiện ngắn phải đọc ra ít nhất 3 chữ với độ chắc từ 0,8 (hình chuyển động hay tạo chữ giả ở vài khung). Đã thử với mô hình thật trên video giống video của chủ hệ thống (tiêu đề "犀瓦力DC水滴轮" 1,5 giây ngay trên dòng phụ đề): tìm thấy tiêu đề, che từ đầu tới 1,3 giây, không thêm vùng giả. Bài mô hình thật trong CI thêm một tiêu đề 0,8 giây sát trên dòng phụ đề
- **Sửa lần ba, với video gốc của chủ hệ thống** (gửi lúc 11:09): tiêu đề "犀瓦力DC水滴轮" chỉ hiện ở 3 khung hình đầu tiên (0,1 giây, cũng là ảnh bìa video), không phải 1,5 giây như đã đoán. Bộ lọc `fps` của FFmpeg giữ khung cuối của mỗi khoảng nên không bao giờ lấy khung đầu. Nay `textFrameArgs` lấy khung đầu của mỗi khoảng (bộ lọc `select`, nên có cả khung đầu video); chữ hiện ngắn chỉ cần thấy ở 1 khung, phải nằm trong một quãng liền (không quá một phần bảy số khung, để bỏ chữ phản chiếu của hộp lúc có lúc không) và đọc rõ như trên. Chạy mô hình thật trên đúng video đó: tìm thấy dòng phụ đề và tiêu đề (đọc "犀瓦力DC水滴轮", độ chắc 0,99), che tiêu đề từ đầu tới 0,2 giây, không thêm vùng nào khác. Bài mô hình thật trong CI đổi thành tiêu đề chỉ hiện ở 2 khung đầu
- Kiểm thử thêm: bài Worker cho số khung; selftest Media AI có tiêu đề chỉ hiện ở 2 trong 24 khung (có mô hình đọc chữ thì tìm thấy, không có thì bỏ như trước). Giới hạn: có thể tìm thêm chữ in trên sản phẩm hiện thoáng qua; bấm "AI xem lại vùng che" hoặc bỏ dấu dải đó. Tìm chữ lâu hơn khoảng 3 lần với video 35 giây

## Sprint 100 – AI viết chú thích khi đăng (Giai đoạn 15)

- Theo yêu cầu của chủ hệ thống ngày 2026-12-04 (có ảnh khung "Đăng lên Facebook và Instagram"): "phần chú thích này tôi muốn AI đề xuất viết bài cho tôi". Phần AI viết bài sẵn có (Sprint 17) chỉ tạo phiên bản cho thành phẩm dạng chữ, chưa nối với ô Chú thích khi đăng video hay ảnh
- Đường dẫn mới `POST /content/items/:id/caption-draft` (quyền `content.generate`, 20 lần mỗi phút): `hint` (gợi ý, tối đa 500 ký tự), `productAssetIds` (thông tin sản phẩm đã xác minh, thêm vào những sản phẩm thành phẩm đã dùng). AI nhận tên thành phẩm, ghi chú phiên bản, tên các tệp nguồn, phụ đề tiếng Việt mới nhất của video nguồn (tối đa 3.000 ký tự) và dữ liệu sản phẩm đã xác minh; viết một chú thích tiếng Việt kèm 5 đến 10 hashtag, tối đa 2.200 ký tự và 30 hashtag (`CAPTION_RULES`, `captionPrompt`, `tidyCaption`)
- Chỉ trả về bản nháp, không lưu. Số liệu không có trong dữ liệu được nêu thành cảnh báo (`factWarnings` như Sprint 17). Đi qua Emergency Stop, Cost Governor, AI Router (ưu tiên model có khả năng "chat" trong Model Registry); ghi `ai.provider_calls` và audit `content.item.caption_drafted`
- Web: trong khung "Đăng lên Facebook và Instagram", trên ô Chú thích có ô "Gợi ý cho AI" và nút "AI viết chú thích"; bài AI viết thay chữ trong ô, kèm tên model, chi phí và cảnh báo; ô Chú thích cao hơn (6 dòng)
- Không migration, không đổi Worker
- Kiểm thử: `apps/api/test/sprint100.e2e-spec.ts` (4 bài, với OpenAI giả); `docs/API.md` và `api-contract.json` thêm đường dẫn mới
- Giới hạn: chưa có nút này ở phần đăng TikTok và YouTube; chưa gọi OpenAI thật trong môi trường phát triển

## Sprint 99 – AI xem lại vùng che trong Xử lý video (Giai đoạn 15)

- Chủ hệ thống chạy Sprint 98 trên máy (2026-12-04 09:38, có ảnh): nút "AI xem lại vùng che" hiện trong Dựng video, danh sách dải ghi chữ máy đọc được; chủ hệ thống tự bỏ dấu dải chữ trên hộp sản phẩm rồi bảo làm tiếp. Sprint này gỡ giới hạn "chưa có nút trong Xử lý video" của Sprint 98
- Web (khung "Che chữ cũ trên video" của Xử lý video): nút "AI xem lại vùng che" khi có vùng che, gửi mọi vùng đang có (kể cả vùng tự vẽ) qua `POST content/assets/:id/review-covers` của Sprint 98. Vùng AI nói không cần che được bỏ khỏi danh sách, hiện lý do và nút "Che lại"; vùng còn lại ghi chữ máy đọc được và lời AI
- Không đổi API, Worker, cơ sở dữ liệu. Chỉ cần cập nhật và build lại
- Kiểm thử: build, typecheck, lint. Chưa thử trên trình duyệt với AI thật

## Sprint 98 – AI xem lại vùng che (Giai đoạn 15)

- Phần thứ hai của lựa chọn "Cả hai" ngày 2026-12-03 (AI đọc chữ trên máy ở Sprint 97, AI OpenAI xem lại ở sprint này). Chủ hệ thống bảo làm tiếp ("làm tiếp", 2026-12-04 08:34). Trước đó chủ hệ thống chọn "Giữ như hiện tại": dải che mỏng thì phụ đề vẫn nằm trong dải dù chữ nhỏ (bản thử in phụ đề ở dưới đã bỏ, không merge)
- Đường dẫn mới `POST /content/assets/:id/review-covers?areas=…` (quyền `content.generate`, 20 lần mỗi phút, chung giới hạn với so ảnh): thân là một ảnh JPEG do trình duyệt tạo, mỗi ô là một khung hình lúc chữ của một vùng đang hiện, vùng được khoanh đỏ và ghi "Vùng N"; `areas` (JSON, 1 đến 4 vùng) cho biết vị trí, giây của khung, chữ máy đã đọc (`coverReviewQuerySchema`)
- AI có xem ảnh (ưu tiên mô hình đánh dấu "vision" trong Model Registry, như Sprint 76 và 78) trả lời từng vùng: cần che (phụ đề, tiêu đề, hashtag, logo hay chữ mờ của nền tảng, chữ in đè) hay không cần che (chữ in trên sản phẩm, bao bì, biển hiệu; vùng khoanh nhầm không phải chữ); không chắc thì che (`COVER_REVIEW_RULES`, `coverReviewPrompt`, `parseCoverReview`: vùng AI không nói tới thì che). Đi qua Emergency Stop, Cost Governor, AI Router; ghi `ai.provider_calls` và audit `content.asset.covers_reviewed` (số vùng, kết luận từng vùng, mã băm của ảnh). Không lưu kết quả, không migration
- Web (Dựng video, phần "Che chữ cũ trong các đoạn"): mỗi video đã tìm chữ có nút "AI xem lại vùng che"; AI nói không cần che thì vùng đó tự bỏ dấu, kèm lý do; người dùng vẫn đánh dấu lại được. Danh sách vùng ghi thêm chữ máy đã đọc. Ảnh gửi AI do `coverSheet` (`apps/web/lib/video-frames.ts`) tạo
- Không đổi Worker, không cần cài lại Media AI. Mỗi lần bấm là một lần gọi AI có xem ảnh (tốn phí theo nhà cung cấp)
- Kiểm thử: `apps/api/test/sprint98.e2e-spec.ts` (4 bài, với OpenAI giả); `docs/API.md` và `api-contract.json` thêm đường dẫn mới
- Giới hạn: chưa có nút này trong khung "Che chữ cũ trên video" của Xử lý video; AI chỉ thấy một khung cho mỗi vùng; chưa gọi OpenAI thật trong môi trường phát triển

## Sprint 97 – Phụ đề gọn trong dải che, AI đọc chữ cũ (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03 sau Sprint 96 ("đã hiện thị đúng sau mấy giây nhưng không đẹp"): phụ đề phải bố trí vừa khung dải che, phần nhận diện chỉ che chỗ cần thiết, thêm AI để đo chữ chính xác. Chủ hệ thống chọn "Cả hai" (AI đọc chữ chạy trên máy và AI OpenAI xem lại), nói rõ "không tự nới dải che", "thu chữ lại hơn" và "tính câu chữ để bố trí cho đẹp". Một bản thử nới dải che cho vừa chữ đã bị bỏ theo ý đó
- Worker (`fitToBand`): chữ luôn nằm trọn trong dải che, chừa lề (90% bề ngang, 70% bề cao chia cho số dòng), thu nhỏ tới mức cần thiết thay vì giữ cỡ tối thiểu 45% rồi tràn ra ngoài như Sprint 95. Dải không bao giờ bị nới
- Ngắt dòng theo câu chữ (`wrapRows`, `rowsCost`): thử mọi cách chia 1 đến 4 dòng, chọn cách có dòng dài nhất ngắn nhất, ưu tiên ngắt sau dấu câu hoặc trước từ mở đầu cụm ("trong", "các", "và", "để"…), tránh tách từ hai tiếng như "hướng dẫn", tránh để một từ đứng riêng một dòng, các dòng dài gần bằng nhau
- Media AI (`run.py find_text`): thêm AI đọc chữ PP-OCRv4 (mô hình nhận dạng lấy từ cùng gói `rapidocr.whl` đã tải, không tải thêm). Mỗi vùng được đọc từng dòng ở tối đa 4 khung hình có chữ; vùng không đọc được ít nhất 2 chữ cái với độ chắc từ 0,5 thì bỏ (máy tìm chữ đôi khi nhầm hàng rào, hoa văn là chữ). Kết quả có thêm `text`, `sure`. **Cần chạy lại `pnpm worker media-ai setup`** vì `run.py` đổi
- API: kết quả tìm chữ (`TextSearchResponse`) có thêm `texts`, chữ AI đọc được ở từng vùng (`textsFromTextAreas`, cùng thứ tự với `covers`). Web: dòng "AI tìm thấy N vùng có chữ" ghi thêm "AI đọc được (gần đúng, có thể thiếu dấu): «…»"
- Không migration, không thêm đường dẫn API, không thêm tính năng Worker (Worker cũ trả kết quả không có chữ đọc được, vẫn dùng như trước). **Worker phải cập nhật, cài lại Media AI rồi chạy lại**
- Kiểm thử: `apps/api/test/sprint97.e2e-spec.ts` (4 bài); bài Worker cho `fitToBand` nay kiểm chữ nằm trong dải và cách ngắt dòng; selftest Media AI có thêm mô hình đọc chữ giả (giải mã CTC, đọc từng dòng, bỏ vùng không có chữ). Đã thử với mô hình thật trên khung hình có chữ tiếng Việt: đọc đúng "SALE 50%", "Chu y nhin, chiec phao nay" (độ chắc 0,98 đến 1,0), mỗi lần tìm thêm khoảng 1 giây
- Giới hạn: mô hình đọc chữ là bản tiếng Trung và tiếng Anh, nên đọc tiếng Việt mất dấu; chỉ dùng để biết vùng có chữ thật, chưa dùng nội dung để quyết định che. **Sprint sau (đã hứa):** AI OpenAI xem ảnh các vùng và chữ đã đọc để chọn vùng nào cần che (ví dụ giữ chữ in trên sản phẩm)

## Sprint 96 – Che chữ cũ đúng lúc chữ hiện (Giai đoạn 15)

- Phần đã hứa ở Sprint 95, sau báo lỗi của chủ hệ thống ngày 2026-12-03 ("có 1 dòng chữ mà đè 2"): một vùng chữ chỉ hiện vài giây vẫn bị che suốt cả video. Chủ hệ thống bảo làm tiếp ("tiếp tục", 22:17). Trong lúc đó chủ hệ thống gửi ảnh khung Xử lý video còn 2 vùng; sprint này cũng đưa cách đặt phụ đề của Sprint 95 sang khung đó
- Media AI (`run.py find_text`): ngoài vùng chữ, trả thêm `first`/`last`, tức khung hình đầu và cuối (trong 24 khung đã xem) có chữ ở vùng đó. **Cần chạy lại `pnpm worker media-ai setup`** vì `run.py` đổi
- Worker đổi ra giây (`textAreaSeconds`: nửa đường tới khung không có chữ ở mỗi bên; thấy từ khung đầu thì che từ đầu video, thấy tới khung cuối thì che tới hết). Vùng che (`videoCoverSchema`) có thêm `fromSec`, `toSec` (không bắt buộc; không có thì che suốt video như trước)
- FFmpeg: `coverFilters` thêm `enable='between(t,…)'` theo giờ của đoạn đang xử lý (trừ điểm bắt đầu cắt, hoặc điểm bắt đầu của đoạn trong video dựng); vùng mà chữ đã hết trước khi đoạn bắt đầu thì bỏ hẳn. Khi có cắt khoảng lặng, vùng có giờ được che trước khi bỏ khoảng lặng
- Tính năng Worker mới `media.cover_times` cho cả `media.video` và `media.assemble`: việc có vùng che theo giờ chỉ giao cho Worker đã cập nhật; vùng không có giờ vẫn giao cho Worker cũ
- Xử lý video: phụ đề "Đè lên vùng che" nằm ở vùng **rộng nhất** (trước đây: diện tích lớn nhất) và tự xuống dòng bằng `fitToBand` như video dựng
- Web: danh sách vùng che (Xử lý video và Dựng video) ghi "che lúc 0:03–0:05"; nút "Che suốt video" để bỏ giờ khi AI đoán sai. Kết quả tìm chữ cũ trước bản này không có giờ: muốn che theo giờ thì bấm tìm lại
- Không migration, không đổi đường dẫn API. **Worker phải cập nhật, cài lại Media AI rồi chạy lại**
- Kiểm thử: `apps/api/test/sprint96.e2e-spec.ts` (6 bài); bài Worker mới gồm FFmpeg thật (màu che chỉ hiện từ giây 1 tới giây 2); selftest Media AI có thêm hai chữ hiện ở hai lúc khác nhau; hai bài cỡ phụ đề trên vùng che cũ nay mong đợi chữ xuống dòng to hơn
- Giới hạn: giờ chỉ chính xác tới nửa khoảng giữa hai khung đã xem (video 60 giây là khoảng 1,25 giây); chưa thử trên máy chủ hệ thống

## Sprint 95 – Phụ đề đọc được trên dải che, bỏ được dải che sai (Giai đoạn 15)

- Từ báo lỗi của chủ hệ thống ngày 2026-12-03 sau Sprint 94 (có ảnh): video chỉ có một dòng chữ cũ mà bị che hai dải, phụ đề in vào dải ở giữa và nhỏ tới mức không đọc được. Nguyên nhân đọc từ mã: (1) vùng che áp dụng suốt cả video, nên chữ chỉ hiện vài giây ở chỗ khác cũng thành một dải che cả đoạn; (2) chữ được đặt vào dải có diện tích lớn nhất; (3) cả câu bị ép vào một dòng trong bề ngang của dải
- Worker: chữ "Trên vùng che" và phụ đề của đoạn nay nằm ở dải **rộng nhất** (bằng nhau thì dải thấp hơn), vì dòng phụ đề cũ thường rộng còn logo hay nhãn thì không. `fitToBand` xếp chữ vào dải: giữ nguyên nếu vừa ở cỡ thường, nếu không thì chia thành tối đa 4 dòng đều nhau và chọn cách cho chữ to nhất; chữ không nhỏ hơn 45% cỡ thường, dải quá mỏng thì chữ tràn ra ngoài dải thay vì nhỏ không đọc được
- Web (phần "Che chữ cũ trong các đoạn"): video có từ hai dải trở lên thì liệt kê từng dải (phía trên, ở giữa, phía dưới, kèm bề rộng và bề cao) với ô đánh dấu; dải bỏ dấu không được gửi đi. Tìm lại chữ cũ thì các dấu trở về ban đầu
- Không migration, không đổi API, không thêm tính năng Worker. **Worker phải cập nhật và chạy lại** để phụ đề xuống dòng; không cần cài lại Media AI
- Kiểm thử: bài Worker mới cho `fitToBand`, cách chọn dải và dòng phụ đề (một trường hợp lấy theo kích thước trong ảnh báo lỗi); bài dòng chữ dài của Sprint 92 nay mong đợi hai dòng
- Thử trên trình duyệt với Worker thật (phần tìm chữ do Worker giả lập trả lời hai dải cho một video): bỏ dấu dải ở giữa, video dựng ra chỉ còn dải dưới, phụ đề dài nằm gọn hai dòng trong dải
- **Chưa làm (đã đề xuất với chủ hệ thống, sprint kế tiếp):** che theo thời gian, tức mỗi dải chỉ hiện trong khoảng chữ cũ xuất hiện; cần sửa Media AI (`run.py`) và cài lại. Dòng "sẽ che N vùng chữ" chưa trừ dải đã bỏ dấu

## Sprint 94 – Chọn màu chữ, màu viền và màu dải che của video dựng (Giai đoạn 15)

- Chủ hệ thống xác nhận Sprint 93 chạy được trên máy của mình ("đã ok", 2026-12-03) và bảo làm tiếp; sprint này gỡ giới hạn "chữ trắng viền đen, chưa chọn được màu dải" của Sprint 92 và 93
- Việc `media.assemble` có thêm `textColor` và `textOutline` (dạng `#rrggbb`, mặc định trắng và đen, lưu chữ thường; sai dạng thì 400). Worker ghi hai màu này vào kiểu chữ của tệp ASS (`assColour`), dùng cho cả chữ tự gõ và phụ đề của các đoạn
- Tính năng Worker mới `media.assemble.text_color`: chỉ cần khi việc có in chữ hoặc phụ đề **và** màu khác mặc định; Worker cũ không được gửi hai trường mới, nên việc giữ màu mặc định vẫn giao cho Worker cũ như trước
- Màu dải che: làm ở web, không đổi Worker. Ô "Màu dải che" trong phần "Che chữ cũ trong các đoạn" có hai lựa chọn: theo AI (giữ màu AI lấy quanh chữ cũ) hoặc tự chọn một màu cho mọi dải (`bandCovers` đổi các vùng che thành `mode: color` với màu đó trước khi gửi)
- Web (khung "Dựng video từ nhiều đoạn"): hai ô "Màu chữ" và "Màu viền chữ" hiện khi có chữ hoặc đã chọn ngôn ngữ phụ đề
- Không migration, không thêm đường dẫn API. **Worker phải cập nhật và chạy lại** để dùng màu chữ khác mặc định; không cần cài lại Media AI
- Kiểm thử: `apps/api/test/sprint94.e2e-spec.ts` (6 bài); bài Worker cho `assColour`, dòng kiểu chữ và một khung hình dựng bằng FFmpeg thật (chữ vàng, viền xanh, không còn điểm trắng); các bài sprint61–64, 93 so khớp chính xác được cập nhật theo trường mới
- Thử trên trình duyệt với Worker thật (phần tìm chữ do Worker giả lập trả lời): chọn dải che xanh đậm, chữ vàng viền nâu; video dựng ra đúng các màu đó
- Giới hạn: một màu chữ và một màu dải cho cả video dựng, chưa chọn riêng từng dòng hay từng đoạn; chưa chọn phông và cỡ chữ; chữ tự gõ và phụ đề cùng nằm một chỗ vẫn đè lên nhau; chưa chạy trên máy chủ hệ thống

## Sprint 93 – Phụ đề đã dịch chạy trên vùng che của video dựng (Giai đoạn 15)

- Phần thứ hai của lựa chọn "Cả hai" của chủ hệ thống ngày 2026-12-03 (Sprint 92 là phần chữ tự gõ)
- Mỗi đoạn của việc `media.assemble` có thêm `subtitleId`: phụ đề của chính video của đoạn đó (sai video hoặc chưa sẵn sàng thì 400 `MEDIA_SUBTITLE_INVALID`, chưa tạo việc nào). Worker chỉ lấy phần lời nằm trong đoạn, dời về đúng lúc đoạn đó chiếu trong video dựng (`assembleCues`), và in từng dòng vào giữa vùng che của đoạn, cỡ chữ tự thu nhỏ cho vừa; đoạn không có vùng che thì phụ đề nằm phía dưới
- Worker lấy phụ đề qua `GET /agent/jobs/:id/subtitle?subtitleId=…`: với việc dựng video chỉ trả phụ đề mà một đoạn của việc đó nêu tên
- Tính năng Worker mới `media.assemble.subtitles`: việc có phụ đề chỉ giao cho Worker đã cập nhật; Worker cũ không được gửi trường mới. Ghi chú phiên bản có thêm "có phụ đề"
- Web (khung "Dựng video từ nhiều đoạn"): ô "In phụ đề của từng video lên các đoạn" chọn một ngôn ngữ; mỗi video dùng phụ đề sẵn sàng mới nhất ở ngôn ngữ đó, video chưa có thì được báo và đoạn của nó không có phụ đề
- Không migration, không thêm đường dẫn API. **Worker phải cập nhật và chạy lại**; không cần cài lại Media AI
- Kiểm thử: `apps/api/test/sprint93.e2e-spec.ts` (4 bài); bài Worker cho `assembleCues` và bài FFmpeg thật; các bài sprint61–64, 91 so khớp chính xác dữ liệu đoạn được cập nhật theo trường mới
- Thử trên trình duyệt với Worker thật: hai video có phụ đề tiếng Việt nhập sẵn, bật che chữ cũ (phần tìm chữ do Worker giả lập trả lời) và chọn phụ đề Tiếng Việt; video dựng ra có phụ đề của từng đoạn nằm trong dải che của đoạn đó
- Giới hạn: một ngôn ngữ cho cả video dựng, chưa chọn riêng từng đoạn; chữ trắng viền đen, chưa chọn màu hay phông; chữ tự gõ đặt "Trên vùng che" và phụ đề cùng lúc sẽ đè lên nhau; chưa chạy trên máy chủ hệ thống

## Sprint 92 – Chữ đặt đúng vào vùng che của video dựng (Giai đoạn 15)

- Từ yêu cầu của chủ hệ thống ngày 2026-12-03 (có ảnh: vùng che đã trùm hết chữ cũ nhưng là một dải màu trống): muốn đặt chữ vào đúng dải đó cho đẹp. Chủ hệ thống chọn làm cả hai loại chữ: chữ tự gõ (sprint này) và phụ đề đã dịch của video (sprint kế tiếp, **chưa làm**)
- Chữ trên video dựng có thêm vị trí `cover` ("Trên vùng che chữ cũ"). Worker tính vùng che lớn nhất của từng đoạn rơi vào đâu trong khung video dựng (`assembleSpots`) và in chữ vào giữa vùng đó, cỡ chữ tự thu nhỏ cho vừa bề ngang và bề cao của vùng. Chữ hiện qua nhiều đoạn thì theo vùng che của đoạn đang chiếu; đoạn không có vùng che thì chữ nằm phía dưới như trước
- Tính năng Worker mới `media.assemble.text_on_cover`: việc có chữ như vậy chỉ giao cho Worker đã cập nhật
- Web: ô vị trí của từng dòng chữ có thêm lựa chọn này, kèm lời nhắc phải bật "Che chữ cũ trong các đoạn"
- Không migration, không thêm đường dẫn API. **Worker phải cập nhật và chạy lại**; không cần cài lại Media AI
- Kiểm thử: `apps/api/test/sprint92.e2e-spec.ts` (2 bài); bài Worker cho `assembleSpots` và tệp chữ; bài FFmpeg thật (chữ nằm trong dải che của đoạn đầu, nằm dưới ở đoạn không che). Đã xem một khung hình mẫu dựng bằng FFmpeg
- Giới hạn: chữ trắng viền đen, chưa chọn được màu hay phông; dải che vẫn là màu AI lấy quanh chữ cũ, chưa chọn được màu dải trong khung dựng; chưa chạy trên máy chủ hệ thống

## Sau Sprint 91 – Vùng che trùm hết dòng chữ dài (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03 sau khi dùng Sprint 91 trên máy mình (có ảnh chụp): vùng che nằm giữa dòng phụ đề cũ, còn sót vài chữ ở hai đầu
- Nguyên nhân theo mã (**chưa xác nhận lại trên video của chủ hệ thống**): việc tìm chữ chỉ tính những chỗ có chữ trong ít nhất một phần bảy số khung hình. Phụ đề đổi theo từng câu và nằm giữa khung, nên hai đầu của câu dài chỉ xuất hiện trong một hai khung hình và bị bỏ ra ngoài vùng
- Sửa trong `apps/worker/media-ai/run.py` (`text_areas`): sau khi khoanh chỗ có chữ thường xuyên, vùng được nới sang hai bên tới hết chỗ từng thấy chữ trong cùng các hàng đó (cách nhau không quá 3 ô). Chữ hiếm ở chỗ khác trong hình vẫn bị bỏ qua như trước
- Web (ô "Che chữ cũ trong các đoạn"): thêm nút "Tìm lại chữ cũ" cho các video đã tìm, vì kết quả tìm cũ vẫn là vùng hẹp
- `run.py` đổi nên ảnh Media AI đổi mã: **trên máy Worker phải chạy lại `pnpm worker media-ai setup`**, rồi chạy lại Worker và tìm lại chữ cũ cho video
- Kiểm thử: phần tự kiểm của `run.py` thêm trường hợp câu dài chỉ thấy trong một khung hình (chạy trong job CI `media-ai`); ở môi trường phát triển chỉ chạy được riêng hàm `text_areas` bằng Python, không có Docker
- Giới hạn: câu dài hơn mọi câu trong 24 khung hình được lấy mẫu vẫn có thể sót; khi đó khoanh tay trong "Xử lý video"

## Sprint 91 – Che chữ cũ trong video dựng từ nhiều đoạn (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03: phần che chữ chỉ có ở khung "Xử lý video" của từng video, còn video dựng từ các cảnh thì không che được chữ cũ
- Mỗi đoạn của việc `media.assemble` có thêm `covers` (tối đa 4 vùng, cùng kiểu vùng che của Sprint 54: làm mờ hoặc tô màu, tính theo phần trăm khung hình của chính video đó). Worker che trên hình gốc của từng đoạn trước khi cắt hoặc đệm cho vừa khung video dựng
- Tính năng Worker mới `media.assemble.covers`: việc có vùng che chỉ giao cho Worker đã cập nhật (dòng chờ nói rõ lý do); việc không che gì vẫn giao cho Worker cũ, và Worker cũ không được gửi trường `covers`
- Ghi chú phiên bản của video dựng có thêm "có che chữ cũ"; nhật ký `content.media.requested` ghi vùng che của từng đoạn (trong `clips`)
- Web (khung "Dựng video từ nhiều đoạn"): ô đánh dấu "Che chữ cũ trong các đoạn". Khi bật, mỗi video của các đoạn hiện kết quả lần "AI tự tìm chữ cũ" gần nhất; video chưa tìm thì bấm một nút để tìm cho tất cả. Bấm "Dựng video" khi còn video chưa tìm xong thì bị từ chối kèm lý do. Vùng che của một video áp dụng cho mọi đoạn lấy từ video đó, kể cả các biến thể
- Không migration, không thêm đường dẫn API. **Worker phải cập nhật và chạy lại**
- Kiểm thử: `apps/api/test/sprint91.e2e-spec.ts` (5 bài); bài Worker dựng đồ thị FFmpeg và bài FFmpeg thật (đoạn có vùng che bị che, đoạn khác của cùng video thì không)
- Thử trên trình duyệt với Worker thật dựng video; phần tìm chữ do một Worker giả lập trả lời vì môi trường phát triển không có Docker cho Media AI
- Giới hạn: vùng che lấy từ lần tìm của cả video, không riêng cho từng cảnh; chưa tự khoanh vùng bằng tay trong khung dựng (muốn khoanh tay thì dùng "Xử lý video"); việc tìm chữ cần Worker có Media AI; chưa chạy trên máy chủ hệ thống

## Sprint 90 – Bản tự động làm xong thì tự xử lý video (Giai đoạn 15)

- Giới hạn còn lại của Sprint 89: bản tự động dừng ở phụ đề và giọng đọc, người dùng phải quay lại bấm "Xử lý video". Chủ hệ thống đồng ý làm tiếp ngày 2026-12-03 (đã thấy ô giọng và phong cách của Sprint 89 trên máy mình cùng ngày)
- Web (ô "Làm bản theo ngôn ngữ (tự động)"): thêm ô đánh dấu "Xong thì tự xử lý video", mặc định tắt. Khi bật, lúc lần chạy kết thúc trong khi trang đang mở, phụ đề và giọng đọc mới được chọn vào biểu mẫu rồi biểu mẫu "Xử lý video" tự được gửi đi với các lựa chọn đang có (tỉ lệ khung hình, nhạc nền, logo…), đúng như khi người dùng tự bấm nút
- Chỉ gửi một lần cho mỗi lần chạy, và chỉ khi lần chạy kết thúc trong lúc trang theo dõi nó: mở lại trang với một bản đã xong từ trước, hoặc bấm "Chọn phụ đề… của bản này", không tự gửi. Biểu mẫu thiếu lựa chọn bắt buộc thì trình duyệt báo như khi bấm tay, không gửi gì
- Chỉ đổi Web (`LocalizeBox.tsx`, `VideoProcessor.tsx`). Không đổi API, contracts, Worker; không migration
- Thử trên trình duyệt với Worker thật và Azure giả lập: đánh dấu ô, chọn nhạc nền, bấm "Làm bản tự động"; khi lần chạy xong có đúng một yêu cầu `process-video` tự gửi đi, mang phụ đề, giọng đọc, nhạc nền (âm lượng 35%); Worker nhận và làm xong video; bấm chọn lại bản đó bằng tay không gửi thêm yêu cầu nào
- Kiểm tra: `pnpm --filter @maris/web typecheck`, lint và build. Chưa có bài test tự động cho luồng này (Web chưa có bộ test giao diện); API, contracts, Worker không đổi so với lần chạy đủ của Sprint 89
- Giới hạn: việc tự gửi do trang web làm, không phải máy chủ, nên đóng trang hoặc rời khung trước khi bản tự động xong thì video không tự được xử lý; chưa chạy trên máy chủ hệ thống

## Sprint 89 – Giọng đọc và phong cách trong bản tự động (Giai đoạn 15)

- Giới hạn còn lại của Sprint 86: nút "Làm bản theo ngôn ngữ (tự động)" luôn dùng giọng tự chọn, không dặn được cách đọc. Chủ hệ thống đồng ý làm tiếp ngày 2026-12-03
- `POST /content/assets/:id/localize` nhận thêm `style` (tối đa 300 ký tự; `voice` đã có từ trước). Với giọng MAI-Voice của Azure, phong cách phải là của chính giọng đó (sai thì 400, chưa tạo lần chạy nào); với giọng OpenAI là lời dặn; không lồng tiếng thì phong cách không được giữ. Câu trả lời của lần chạy có thêm `voice`, `style`
- Lần chạy giữ phong cách tới lúc lồng tiếng: cột mới `content.localizations.style` (migration `0050_localization_style.sql`). Nhật ký `content.localization.started` ghi `style`
- `localizeSchema` nay nằm ở `packages/contracts/src/content.ts` (cạnh các giọng đọc); `subtitles.ts` giữ `localizeBaseSchema`
- Web (ô "Làm bản theo ngôn ngữ (tự động)"): khi chọn "Lồng tiếng" có thêm ô giọng đọc và ô phong cách đọc, đổi theo giọng như ở nút "Lồng tiếng" của khung Phụ đề; chọn ngôn ngữ khác tiếng Việt thì các giọng Azure được ẩn đi. Dòng trạng thái ghi tên giọng. Lời hướng dẫn nhắc chọn nhạc nền ở ô "Nhạc nền" bên dưới trước khi xử lý video
- Có migration: sau khi cập nhật phải chạy `pnpm db:migrate`. Không đổi Worker
- Kiểm thử: `apps/api/test/sprint89.e2e-spec.ts` (4 bài, với Azure giả lập)
- Thử trên trình duyệt: ô giọng và ô phong cách đổi đúng theo giọng (Grant: 4 phong cách; HoaiMy: ô bị khóa), chọn tiếng Anh thì các giọng Azure biến mất, bấm "Làm bản tự động" gửi đúng giọng Grant và phong cách "narrator", dòng trạng thái ghi "giọng Grant"
- Giới hạn: bản tự động vẫn dừng ở phụ đề và giọng đọc, người dùng tự bấm "Xử lý video" (và tự chọn nhạc nền ở biểu mẫu); chưa gọi Azure thật trong sprint này

## Sprint 88 – Nhạc nền nghe rõ dưới giọng đọc (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03 sau khi dùng nhạc nền của Sprint 87 trên máy mình: "không thấy nhạc". Chủ hệ thống chưa cho biết thêm chi tiết, nên nguyên nhân dưới đây là điều tái hiện được ở môi trường phát triển, **chưa được xác nhận trên máy chủ hệ thống**
- Tái hiện bằng FFmpeg: các tệp nhạc to nhỏ rất khác nhau, và có bài mở đầu rất nhỏ (một trong ba bài chủ hệ thống tải lên là nhạc cổ điển mở đầu nhỏ dần lên). Với âm lượng 20% và nhạc tự nhỏ lại khi có giọng đọc, một bài mở đầu nhỏ nằm dưới giọng đọc 25 dB trở lên: coi như không nghe thấy
- Worker: trước khi trộn, nhạc được đưa về cùng một độ to (`MUSIC_LEVEL`, bộ lọc `loudnorm` của FFmpeg, −16 LUFS, đoạn nhỏ và đoạn to gần nhau hơn). Từ đó "âm lượng nhạc nền" có cùng nghĩa với mọi tệp. Áp dụng cho cả "Xử lý video" và "Dựng video từ nhiều đoạn" (ở đó bài nhạc vốn rất to nay sẽ nhỏ hơn trước, bài vốn nhỏ sẽ to hơn)
- Âm lượng nhạc mặc định của việc xử lý video: 35% (trước là 20%), cả ở API và trên giao diện. Video dựng giữ 20%
- Không migration, không đổi đường dẫn API, không thêm tính năng Worker. **Worker phải cập nhật và chạy lại**
- Kiểm thử: bài FFmpeg thật của Worker thêm một tệp nhạc nhỏ hơn 27 dB, kết quả phải to gần bằng tệp kia; các bài dựng đồ thị âm thanh đổi theo
- Giới hạn: giọng đọc không được đưa về một độ to chuẩn, nên tương quan nhạc và giọng vẫn tùy giọng; chưa có nút nghe thử trước khi xử lý; chưa chạy trên máy chủ hệ thống

## Sprint 87 – Nhạc nền trong khung "Xử lý video" (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03 sau khi lồng tiếng một video thật: "chưa có nhạc nền". Trước đây nhạc nền chỉ có ở "Dựng video từ nhiều đoạn" (Sprint 61); nay việc xử lý một video cũng lồng được nhạc
- `POST /content/assets/:id/process-video` nhận thêm `musicAssetId` (một tệp âm thanh của kho, hoặc một video để lấy tiếng), `musicVolume` (0 đến 1, mặc định 0,2) và `duckMusic` (mặc định bật). Nhạc phải dùng được (đúng loại, không bị đánh dấu "Không được dùng", chưa lưu trữ) và khác video đang xử lý (`MEDIA_MUSIC_INVALID`). Nhật ký `content.media.requested` ghi `musicAssetId`; phiên bản của video kết quả ghi "có nhạc nền" và truy được về tệp nhạc
- Worker (`videoArgs`): nhạc chạy dưới cả video, ngắn hơn thì tự lặp lại, nhỏ dần trong giây cuối; có giọng đọc lồng vào thì nhạc tự nhỏ lại trong lúc giọng đọc nói (cùng cách của video dựng, `sidechaincompress`), rồi trở lại sau đó. Video không có tiếng thì nhạc là tiếng của nó; video có tiếng gốc ngắn hơn hình thì nhạc vẫn chạy tới hết. Khi cắt khoảng lặng, nhạc được lồng sau khi cắt nên không bị giật ở chỗ cắt
- Tính năng Worker mới `media.video.music`: việc có nhạc chỉ giao cho Worker đã cập nhật; Worker cũ nhận việc không có nhạc như trước và không được báo các trường mới. Worker đang chạy việc chỉ tải được video, logo và đúng tệp nhạc của việc đó
- Web (khung "Xử lý video"): ô "Nhạc nền" dưới phần giọng đọc, thanh âm lượng nhạc, và ô "Nhạc nền tự nhỏ lại khi có giọng đọc" khi có chọn giọng đọc
- Không migration, không thêm đường dẫn API. **Worker phải cập nhật và chạy lại** mới nhận việc có nhạc
- Kiểm thử: `apps/api/test/sprint87.e2e-spec.ts` (6 bài); Worker thêm 2 bài, trong đó một bài chạy FFmpeg thật và đo độ to của nhạc trong video kết quả (nhạc lặp lại, nhỏ dần ở cuối, nhỏ đi dưới giọng đọc rồi trở lại)
- Thử trên trình duyệt với một Worker thật chạy cùng máy (FFmpeg thật): chọn một video 6 giây và một tệp nhạc 2 giây trong khung "Xử lý video", bấm xử lý; Worker nhận việc và trả về video 6 giây, đo lại thấy nhạc có ở đầu video, vẫn có sau giây thứ 2 (đã lặp lại) và nhỏ dần ở cuối
- Sửa sau khi chủ hệ thống thử trên máy mình ngày 2026-12-03 (tải 3 tệp mp3 lên rồi mà ô "Nhạc nền" vẫn trống): danh sách nhạc trước đây chỉ đọc một lần khi mở video; nay tự đọc lại mỗi 10 giây và khi bấm vào ô, và có thêm nhóm "Lấy tiếng của một video" (nhạc lưu dạng .mp4)
- Giới hạn: MARIS không có kho nhạc sẵn, người dùng tự tải lên nhạc mình có quyền dùng; nhạc chỉ nhỏ lại theo giọng đọc lồng vào, không theo lời nói có sẵn trong tiếng gốc của video; "Làm bản theo ngôn ngữ (tự động)" chưa chọn được nhạc; chưa chạy trên máy chủ hệ thống

## Sprint 86 – Phong cách đọc khi lồng tiếng (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03 sau khi lồng tiếng một video thật: "giọng nghe vẫn chưa có phong cách" (và chưa có nhạc nền: để sprint sau). Nguyên nhân: nút "Lồng tiếng" không có chỗ dặn cách đọc, và hai giọng Azure của Sprint 80 (HoaiMy, NamMinh) không có phong cách nào (bảng giọng của Azure để trống cột Style cho hai giọng này, đọc ngày 2026-12-03)
- Hai giọng mới của Azure Speech cho tiếng Việt, dòng MAI-Voice 2.1 (Microsoft Learn "MAI-Voice in Azure Speech", đọc ngày 2026-12-03; Azure ghi là **bản thử nghiệm công khai**): `azure-mai-grant` (nam; phong cách người dẫn chuyện, giảng giải, trợ lý, tổng đài, trung tính) và `azure-mai-harper` (nữ; đọc sách, trung tính). Dùng chung key `azure.speech_key` và cùng địa chỉ; phong cách gửi bằng SSML `mstts:express-as`
- `style` của `POST /content/items/:id/voiceover` và `POST /content/subtitles/:id/voiceover`: với giọng MAI-Voice phải là một phong cách của chính giọng đó (sai thì 400); với giọng OpenAI là lời dặn như trước; với HoaiMy, NamMinh thì bị bỏ qua như trước. `LOCALIZATION_VOICES` có thêm hai giọng mới
- `VOICE_STYLE_PRESETS`: bốn lời dặn có sẵn cho giọng OpenAI (bán hàng sôi nổi, review thân thiện, kể chuyện nhẹ nhàng, chuyên gia tin cậy)
- Web: cạnh ô giọng của nút "Lồng tiếng" (khung Phụ đề) có ô "Phong cách đọc", đổi theo giọng đang chọn; khung "Giọng đọc AI" của Kho thành phẩm cũng vậy (giọng OpenAI vẫn tự viết được lời dặn)
- Không migration, không thêm đường dẫn API, không đổi Worker
- Kiểm thử: `apps/api/test/sprint86.e2e-spec.ts` (3 bài, với Azure giả lập)
- Thử trên trình duyệt: ô "Phong cách đọc" đổi đúng theo giọng (giọng tự chọn và OpenAI: 4 lời dặn; Grant: 4 phong cách; Harper: 1; HoaiMy: ô bị khóa), đổi giọng thì phong cách về mặc định, bấm "Lồng tiếng" gửi đúng giọng và phong cách
- Giới hạn: **chưa gọi Azure thật**, nên chưa biết tài nguyên Speech của chủ hệ thống (nhất là gói miễn phí F0) có dùng được MAI-Voice không và giọng nghe ra sao; trang giá của Azure ngày 2026-12-03 không ghi giá MAI-Voice, MARIS ghi chi phí theo giá giọng neural (15 USD mỗi triệu ký tự) nên có thể thấp hơn thực tế; MAI-Voice tiếng Việt không có phong cách "sôi nổi, bán hàng"; "Làm bản theo ngôn ngữ (tự động)" vẫn dùng giọng tự chọn, chưa chọn được giọng và phong cách; nhạc nền trong khung "Xử lý video" chưa làm (Sprint 87 làm)

## Sprint 85 – Mở công cụ cuộn tới đúng phần cần dùng (Giai đoạn 15)

- Từ phản hồi của chủ hệ thống ngày 2026-12-03 ("phần xóa chữ tôi chưa thấy được"): khung "Xử lý video" dài, nút "Mở công cụ này" chỉ cuộn tới đầu khung nên phần "Che chữ cũ trên video" nằm khuất bên dưới. Chỉ đổi Web và một dòng của danh mục công cụ; không đổi API, không migration, không đổi Worker
- `HintSpot` (`apps/web/app/content/tool-hint.tsx`): phần của khung nơi một bước được làm; khi bước đó được mở, chính phần này cuộn vào giữa màn hình, có viền nổi và dòng "Bước … của kế hoạch làm ở đây". Dùng cho che chữ cũ (`vid.cover_text`), chống rung và chỉnh màu (`vid.stabilize_color`) và bản địa hóa (`vid.localize`)
- Sửa sai của Sprint 83: bước "Bản địa hóa video" trước đây mở khung "Phụ đề", nhưng nút làm bản theo ngôn ngữ nằm ở khung "Xử lý video" ("Làm bản theo ngôn ngữ (tự động)"). Nay bước này mở đúng phần đó; `CREATIVE_TOOLS['vid.localize'].where` đổi thành "Xử lý video". Kế hoạch đã lưu trước bản này vẫn ghi tên khung cũ trong dòng chữ, nhưng nút vẫn mở đúng chỗ mới
- Bước đổi khung (`vid.reframe`) vẫn cuộn tới đầu khung vì các tỉ lệ khung hình nằm ở đó; lời nhắc nói rõ ô "Khung hình bám theo chủ thể" đã được đánh dấu ở phía dưới
- Thử trên trình duyệt với AI giả lập, màn hình cao 800 điểm: 5 bước (che chữ, chống rung, đổi khung, bản địa hóa, phụ đề), mỗi lần bấm thì đúng phần đó nằm trong màn hình
- Giới hạn: chưa chạy trên máy chủ hệ thống; chưa có bài kiểm tra tự động cho phần Web này; các khung khác ngắn nên vẫn cuộn tới đầu khung

## Sprint 84 – Lưu kế hoạch của AI Đạo diễn sáng tạo (Giai đoạn 15)

- Tiếp Sprint 82 và 83: trước đây kế hoạch chỉ nằm trên màn hình, tải lại trang là mất. Nay mỗi kế hoạch **có bước** được lưu lại (bảng `content.creative_plans`, migration `0049_creative_plans.sql`, có RLS theo tenant). Kế hoạch không có bước nào thì chỉ trả lời, không lưu (`id` là null)
- API: `POST /content/creative-brief` trả thêm `id`, `request`, `createdAt` và `done` ở từng bước; `GET /content/creative-plans` (`content.read`) liệt kê 20 kế hoạch mới nhất; `PATCH /content/creative-plans/:id` (`content.generate`, thân `step`, `done`) đánh dấu hoặc bỏ đánh dấu một bước; `DELETE /content/creative-plans/:id` (`content.generate`) xóa kế hoạch. Đánh dấu không chạy gì cả: không tạo việc cho Worker, không tạo nội dung
- Nhật ký: `content.creative_brief.drafted` nay trỏ tới kế hoạch đã lưu; thêm `content.creative_plan.step_done`, `content.creative_plan.step_undone` (chỉ ghi khi có thay đổi) và `content.creative_plan.deleted`, cùng transaction
- Web (khung "AI Đạo diễn sáng tạo"): danh sách "Kế hoạch đã lưu" (yêu cầu, giờ lập, đã xong mấy bước, nút Xóa), mở trang thì hiện lại kế hoạch mới nhất; mỗi bước có ô "Tôi đã làm xong bước này", bước đã xong hiện mờ đi
- Kiểm thử: `apps/api/test/sprint84.e2e-spec.ts` (4 bài: lưu và liệt kê, đánh dấu, RLS, xóa và giới hạn 20)
- Thử trên trình duyệt với AI giả lập: lập hai kế hoạch, đánh dấu bước 1 và 3, tải lại trang thì kế hoạch mới nhất và hai dấu vẫn còn; mở lại kế hoạch cũ, nút "Mở công cụ này" vẫn mở đúng khung; bỏ dấu, xóa kế hoạch, tải lại trang còn một kế hoạch
- Giới hạn: các bước lưu đúng như lúc lập (tên tệp, giá ước tính không tự cập nhật về sau); ô đánh dấu do người bấm, MARIS chưa tự biết một bước đã chạy xong; chưa nối kết quả của bước trước sang bước sau; một bước "× 3" vẫn cần bấm chạy ba lần; kế hoạch cũ hơn 20 kế hoạch mới nhất không hiện ra và chưa có việc dọn tự động
- Chủ hệ thống đã chạy trên máy mình ngày 2026-12-03: kế hoạch 9 bước được lưu, rồi làm xong bước che chữ cũ trên một video thật (AI tìm được vùng chữ, phụ đề tiếng Việt đè lên vùng che)

## Sprint 83 – Mở công cụ từ kế hoạch của AI Đạo diễn sáng tạo (Giai đoạn 15)

- Tiếp Sprint 82: mỗi bước của kế hoạch có nút **"Mở công cụ này"**. Bấm vào thì tệp của bước được mở, khung công cụ tương ứng tự cuộn vào tầm nhìn, có viền nổi và một dòng nhắc lời dặn của AI, và các ô điền được thì được điền sẵn. Không có gì tự chạy: người dùng xem lại rồi tự bấm. Chỉ đổi Web và danh mục công cụ; không đổi API, không migration, không đổi Worker
- Điền sẵn theo công cụ: video từ ảnh (lời mô tả, số giây); vẽ nền mới (chọn việc, lời tả cảnh); xóa vật thừa (chọn việc, lời tả); chỉnh sáng và dịch chữ trong ảnh (chọn việc); tách nền, ảnh sàn chuẩn, bố cục quảng cáo (chọn công thức); che chữ cũ trên video (mở sẵn phần khoanh vùng); chống rung, đổi khung (đánh dấu ô); dựng video và biến thể (mở phần dựng, chọn video để xem cảnh, điền mục tiêu cho "AI đề xuất bản dựng"). Phụ đề, bản địa hóa và ảnh theo cỡ nền tảng chỉ cuộn tới và nhắc lời dặn
- `apps/web/app/content/tool-hint.tsx`: `ToolHint`, `useToolHint`, `HintNote`; mỗi khung công cụ nhận thêm `hint`. Bấm một dòng trong danh sách tệp thì bỏ lời nhắc
- Sửa danh mục `CREATIVE_TOOLS` cho đúng với những gì giao diện làm được: bỏ `img.upscale` (phóng to chỉ có trong công thức "Ảnh sàn thương mại chuẩn") và thay bằng `img.marketplace`; bỏ `img.market_variants` (nhiều cỡ một lần chỉ có trong bố cục quảng cáo, nay ghi trong `img.layout`) và thêm `img.resize_platform` (khung "Xử lý ảnh")
- Thử trên trình duyệt với AI giả lập: kế hoạch 6 bước, bấm lần lượt từng nút, cả 6 khung đều mở đúng, cuộn vào tầm nhìn và điền đúng (đã kiểm từng ô); bấm một dòng trong danh sách thì lời nhắc mất
- Giới hạn: chủ hệ thống đã dùng nút này trên máy mình ngày 2026-12-03 và báo không tìm thấy phần che chữ, vì khung "Xử lý video" dài mà nút chỉ cuộn tới đầu khung (Sprint 85 sửa); một bước "× 3" vẫn cần bấm chạy ba lần; chưa có bài kiểm tra tự động cho phần Web này (kho mã chưa có bộ kiểm tra giao diện), chỉ thử bằng tay trên trình duyệt; kế hoạch chưa được lưu lại (Sprint 84 làm)

## Sprint 82 – AI Đạo diễn sáng tạo (Giai đoạn 15)

- Phần đầu của agent "AI Đạo diễn sáng tạo" trong bản thiết kế Media AI ("nhận yêu cầu bằng lời, chia việc, ước chi phí"): người dùng viết điều mình cần, AI đề xuất **dùng công cụ nào của MARIS trên tệp nào trong kho**, MARIS tính chi phí và thời gian ước lượng. Không đổi Worker, không thêm quyền, không có migration
- Đường dẫn mới `POST /content/creative-brief` (quyền `content.generate`, 200, tối đa 20 lần một phút): `request` (10 đến 1000 ký tự), `folderId` (không bắt buộc: chỉ xét tệp của một thư mục kho gốc)
- AI chỉ được cho biết **tên và mô tả** của tối đa 40 ảnh, video mới nhất có tệp, chưa lưu trữ và không bị đánh dấu "Không được dùng"; không gửi tệp, không gửi mã tệp. Lời gọi đi qua bộ định tuyến AI như mọi lời gọi khác (ngân sách, dừng khẩn cấp, ghi `ai.provider_calls`)
- Danh mục 16 công cụ cố định (Sprint 83 sửa hai mục cho đúng với giao diện: `img.upscale` thành `img.marketplace`, `img.market_variants` thành `img.resize_platform`) `CREATIVE_TOOLS` (`packages/contracts/src/creative.ts`), mỗi công cụ là một tính năng đã có: tách nền, phóng to, bố cục quảng cáo, cỡ theo nền tảng, vẽ nền mới, chỉnh sáng, xóa vật thừa, dịch chữ trong ảnh, video từ ảnh (Kling), phụ đề, bản địa hóa, che chữ cũ và đặt chữ mới trên video, dựng video, biến thể, đổi khung, chống rung và chỉnh màu. Mỗi công cụ có loại tệp, giá và tên khung giao diện nơi người dùng chạy nó
- MARIS không tin câu trả lời (`parseCreativePlan`): bước có công cụ hoặc tệp không có trong danh sách, hoặc công cụ sai loại tệp, bị bỏ và được đếm; tối đa 12 bước; số lượng mỗi bước 1 đến 5; số giây video 3 đến 15. AI được phép trả về kế hoạch không có bước kèm lời nói rõ kho còn thiếu gì
- Chi phí (`creativeStepCostUsd`): công cụ chạy trên Worker 0 USD; ảnh AI trên mây khoảng 0,05 USD mỗi ảnh (theo các lần chạy thật của chủ hệ thống ngày 2026-12-01); video Kling theo giây, tính kiểu Flash 720p; bản địa hóa trả tiền AI theo lượng dùng nên không cộng vào tổng mà được đếm riêng (`unpriced`)
- Kế hoạch chỉ là đề xuất: **không tạo việc Worker, không tạo nội dung, không gọi Kling hay AI vẽ ảnh, không lưu gì ngoài nhật ký**. Audit `content.creative_brief.drafted` ghi yêu cầu, số tệp, các bước, ước tính, model
- Lỗi: 409 `CREATIVE_NO_ASSETS` (kho hoặc thư mục chưa có ảnh, video dùng được), 409 `NO_PROVIDER`, 502 `CREATIVE_AI_UNREADABLE` hoặc `CREATIVE_AI_FAILED`, 423 khi dừng khẩn cấp
- Web, trang Kho nội dung gốc: khung "AI Đạo diễn sáng tạo: lập kế hoạch từ một yêu cầu" (theo thư mục đang mở). Mỗi bước có nút "Mở tệp này" đưa tới phần chi tiết của tệp và nêu tên khung cần dùng; cuối kế hoạch là tổng ước tính
- Test: `sprint82.e2e-spec.ts` (7 test: lời gửi AI; đọc và lọc câu trả lời, tính giá; kế hoạch rỗng và câu trả lời bị từ chối; cần đăng nhập, quyền, tệp, provider; AI chỉ biết tệp được phép dùng, kế hoạch có giá, không tạo việc hay nội dung; kế hoạch không có bước; AI trả lời sai, lỗi, dừng khẩn cấp). Thử trên trình duyệt với AI giả lập: lập kế hoạch 3 bước, bỏ 1 bước sai loại tệp, tổng khoảng 1,46 USD, bấm "Mở tệp này" mở đúng tệp
- Chủ hệ thống chạy với AI thật (gpt-4o-mini) ngày 2026-12-02, yêu cầu "làm 3 video chạy quảng cáo… chữ cũ trên video thay bằng chữ tiếng Việt": AI trả lời kho không có video phù hợp và không đề xuất bước nào, dù kho có video. Hai nguyên nhân đã sửa ngay sau đó: danh mục thiếu công cụ che chữ cũ trên video (`vid.cover_text`, tính năng của Sprint 54–55), và lời dặn khiến AI bỏ cuộc khi tên tệp không nói rõ nội dung (nay AI được dặn chọn tệp đúng loại theo phỏng đoán và nói rõ là phỏng đoán). Chủ hệ thống chạy lại bản sửa ngày 2026-12-03 với gpt-4o-mini: AI chọn 3 video và đề xuất `vid.cover_text` cho từng video
- Giới hạn: kế hoạch chưa tự chạy, người dùng làm từng bước bằng tay và chưa có nút điền sẵn biểu mẫu của từng công cụ; AI chỉ biết tên và mô tả nên tệp đặt tên kiểu "image (3)" sẽ khó được chọn đúng; số phút là ước lượng thô chưa đo; chi phí video tính theo kiểu Flash (chọn Kling 4.0 sẽ đắt hơn); chưa dùng thông tin sản phẩm đã xác minh; kế hoạch không được lưu lại

## Sprint 81 – Ảnh kết thúc cho video Kling (Giai đoạn 15)

- Mở rộng `vid.image_to_video` của Sprint 77: ngoài ảnh bắt đầu, người dùng chọn thêm **một ảnh khác trong kho để video kết thúc ở đó** (khung hình cuối). Không thêm đường dẫn, không thêm quyền, không đổi Worker
- `POST /content/assets/:id/ai-video` nhận thêm `endAssetId` (không bắt buộc). Chỉ `kling-4.0` nhận: theo tài liệu Kling (đọc ngày 2026-12-02) Kling 4.0 nhận `first_frame` và `last_frame`, còn Kling 4.0 Flash chỉ làm video từ khung hình đầu, nên Flash kèm ảnh kết thúc bị từ chối 400 ngay ở bước kiểm tra dữ liệu
- Ảnh kết thúc phải qua đúng các điều kiện của ảnh bắt đầu: cùng công ty, được phép dùng, PNG hoặc JPEG, tối đa 10 MB, mỗi cạnh từ 300 px, tỉ lệ 2:5 đến 5:2; trùng ảnh bắt đầu thì 400 `VIDEO_GEN_SAME_IMAGE`. Gửi Kling theo thứ tự lời mô tả, `first_frame`, `last_frame`
- Migration `0048`: cột `end_asset_id` trên `content.video_generations`. Audit `content.video_gen.started` và `content.video_gen.created` ghi `endAssetId`; thành phẩm video nháp có nguồn là **cả hai ảnh** và ghi chú nêu tên ảnh kết thúc
- Giá mỗi giây không đổi: bảng giá Kling (đọc ngày 2026-12-02) không có dòng riêng cho khung hình cuối
- Web: khung "AI làm video từ ảnh này" có ô "Ảnh kết thúc (không bắt buộc)", chỉ bật khi chọn Kling 4.0; danh sách lần làm ghi tên ảnh kết thúc
- Test: `sprint81.e2e-spec.ts` (4 test với Kling giả: điều kiện của ảnh kết thúc; gửi hai ảnh đúng thứ tự và lưu lại; thành phẩm truy về cả hai ảnh; không có ảnh kết thúc thì như cũ)
- Chủ hệ thống đã chạy với key Kling thật ngày 2026-12-02 (Kling 4.0, 720p, 5 giây): video ra đúng, thành phẩm ghi nguồn là cả hai ảnh
- Giới hạn: tài liệu Kling không nói hai ảnh khác tỉ lệ khung thì video ra sao, nên giao diện chỉ khuyên chọn ảnh cùng tỉ lệ; Kling 4.0 đắt hơn Flash (0,157 so với 0,094 USD mỗi giây ở 720p); chưa có khung hình giữa (`middle_frame`)

## Sprint 80 – Giọng đọc tiếng Việt của Azure (Giai đoạn 15)

- Chủ hệ thống nhận xét giọng OpenAI đọc tiếng Việt chưa hay (2026-12-01) và chọn thêm giọng Azure (2026-12-02). Thêm hai giọng người Việt của Azure Speech: `azure-hoaimy` (`vi-VN-HoaiMyNeural`, nữ) và `azure-namminh` (`vi-VN-NamMinhNeural`, nam). Không thêm đường dẫn, quyền, migration; không đổi Worker
- Dùng được ở ba chỗ có sẵn: giọng đọc từ văn bản (`POST /content/items/:id/voiceover`), lồng tiếng theo phụ đề (`POST /content/subtitles/:id/voiceover`) và bản địa hóa một lần bấm (`localize`, chỉ khi ngôn ngữ đích là tiếng Việt). "Tự động" vẫn chỉ luân phiên các giọng OpenAI
- Key của Azure nằm trong Secret Vault dưới tên cố định `azure.speech_key` (`AZURE_SPEECH_SECRET_NAME`). Máy chủ Azure là `AZURE_SPEECH_URL`, mặc định vùng Southeast Asia (`https://southeastasia.tts.speech.microsoft.com`): tài nguyên Speech tạo ở vùng khác thì đổi biến này trong `.env`
- `ContentVoiceService.engine` chọn nơi đọc theo giọng; `speakAzure` gửi SSML (`azureSsml`: chữ được mã hóa an toàn, tốc độ thành `prosody rate`) tới `/cognitiveservices/v1` với header `Ocp-Apim-Subscription-Key`; nhận MP3 cho giọng đọc và PCM 24 kHz cho lồng tiếng. Giọng Azure không cần AI Provider OpenAI
- Gói miễn phí F0 của Azure nhận 20 lần gọi mỗi phút và 500.000 ký tự mỗi tháng (tài liệu Azure, đọc ngày 2026-12-02): lồng tiếng bằng Azure đọc 2 dòng cùng lúc và khi Azure báo 429 thì chờ rồi thử lại tối đa 4 lần trước khi báo lỗi có hướng dẫn
- Lỗi: chưa có key 400 `VOICE_NO_AZURE_KEY`; nội dung hoặc phụ đề không phải tiếng Việt 400 `VOICE_LANGUAGE`; Azure từ chối key hoặc quá tải 502 `VOICE_PROVIDER_ERROR` kèm lý do. Emergency Stop vẫn chặn
- Chi phí ghi trong audit theo giá giọng neural chuẩn 15 USD mỗi triệu ký tự (`AZURE_SPEECH.usdPerMillionChars`); audit ghi `model: "azure-neural-tts"`, `providerId: null`
- Web: hai giọng Azure hiện trong danh sách giọng của khung "Giọng đọc AI" và nút "Lồng tiếng" khi nội dung là tiếng Việt, kèm lời nhắc về secret
- Test: `sprint80.e2e-spec.ts` (5 test với máy chủ Azure giả: SSML; cần key và tiếng Việt, không cần OpenAI; giọng đọc thành mục âm thanh nháp; lồng tiếng từng dòng và thử lại khi bận; Azure từ chối key hoặc bận mãi)
- Chủ hệ thống đã chạy với key Azure thật ngày 2026-12-02 (tài nguyên Speech gói F0, vùng Southeast Asia): lồng tiếng theo phụ đề bằng giọng HoaiMy
- Giới hạn: tiền trả thẳng cho Azure nên **không tính vào Cost Governor** và không có trong thống kê chi phí AI; giọng Azure không theo ô "Phong cách đọc"; chỉ tiếng Việt, chỉ hai giọng; phụ đề dài trên gói F0 có thể bị Azure từ chối vì quá 20 lần mỗi phút

## Sprint 79 – AI vẽ nền mới quanh sản phẩm (Giai đoạn 15)

- Phần còn thiếu của `img.replace_bg` từ Sprint 69 (khi đó nền chỉ là ảnh có sẵn): người dùng khoanh **một khung ôm sản phẩm** và tả cảnh nền, AI trên mây vẽ nền mới ở phần còn lại của ảnh. Không thêm quyền, không migration, không đổi Worker
- Đường dẫn mới: `POST /content/assets/:id/ai-background` (quyền `content.generate`, 201, 20 lần mỗi phút): `keep` (một khung, tính theo phần của chiều rộng và chiều cao; chiếm từ 2% đến 90% ảnh), `scene` (3 đến 500 ký tự), `model`, `quality`, `title`, `folderId`. Không nhận lời mô tả tự do và không nhận cỡ ảnh (ảnh mới giữ cỡ ảnh gốc)
- `ContentImageEditService.background` dùng chung lần gọi trả tiền của Sprint 72 (`run`): Emergency Stop, Cost Governor, ghi lần gọi AI, thành phẩm nháp có nguồn là ảnh gốc. Mặt nạ là mặt nạ của Sprint 74 **đảo ngược** (`maskPng(..., 'outside')`): đóng bên trong khung, mở ở mọi chỗ khác. Lời gửi do hệ thống viết (`imageBackgroundPrompt`): giữ nguyên sản phẩm, vẽ cảnh mới quanh nó, khớp hướng sáng, thêm bóng tiếp đất, không thêm chữ, logo, người
- Thành phẩm có thẻ `ai-image` và `ai-background`; audit `content.image_background.created` ghi cảnh nền, khung giữ lại và chi phí
- Web: khung "AI sửa ảnh…" ở Kho nội dung gốc có thêm việc "Vẽ nền mới quanh sản phẩm": kéo chuột khoanh một khung xanh "Giữ nguyên", nhập cảnh nền, bấm "Cho AI vẽ nền mới (tốn tiền)"
- Test: `sprint79.e2e-spec.ts` (4 test: điều kiện và từ chối; mặt nạ đóng trong khung và mở bên ngoài, lời gửi, thẻ, audit; kiểu AI, chất lượng, tiêu đề, và xóa vật thừa vẫn mở bên trong; nhà cung cấp từ chối)
- Đã chạy thật: ngày 2026-12-02 chủ hệ thống vẽ nền mặt nước cho ảnh phao câu bằng key OpenAI của mình (kiểu Kỹ, chất lượng Vừa); sản phẩm và chữ trong khung được giữ
- Giới hạn: khung là hình chữ nhật nên phần nền cũ nằm trong khung vẫn còn, khoanh càng sát càng đẹp (chưa dùng đường viền tách nền của Media AI làm mặt nạ); nhà cung cấp có thể vẫn đổi nhẹ mép sản phẩm, cần so với ảnh gốc (`qa.visual`); chỉ OpenAI; mỗi lần thử là một lần trả tiền

## Sprint 78 – AI so video thành phẩm với ảnh gốc (Giai đoạn 15)

- Phần còn lại của kỹ năng `qa.visual` trong Sprint E: AI biết đọc hình so một **video** thành phẩm với ảnh nó được làm ra (ví dụ video Kling của Sprint 77). Không thêm quyền, không migration, không đổi Worker
- API không có FFmpeg, nên **trình duyệt của người duyệt** (vốn phát được video) lấy 6 khung hình cách đều (`VIDEO_CHECK_LIMITS.frames`, giữa mỗi phần sáu của video), xếp thành một bảng JPEG 3 cột, mỗi khung ghi số thứ tự và giây ở góc (`apps/web/lib/video-frames.ts`), rồi gửi bảng đó lên
- Đường dẫn mới: `POST /content/items/:id/visual-check-video?times=0.4,1.2,2` (quyền `content.generate`, 201, 20 lần mỗi phút, thân là tệp JPEG dạng `application/octet-stream`). `times` là giây của từng khung, tăng dần, 1 đến 12 khung, không thì 400 `VALIDATION_FAILED`
- `ContentVisualCheckService.checkVideo`: gửi cho AI ảnh gốc và bảng khung hình cùng `VISUAL_VIDEO_RULES` (chuyển động không phải lỗi; mỗi ý phải nói khung số mấy, giây thứ mấy; không kết luận về những giây không có trong bảng). Chọn model, Emergency Stop, Cost Governor, ghi lần gọi AI và cách đọc câu trả lời dùng chung với so ảnh (Sprint 76)
- Kết quả lưu vào `content.visual_checks` theo phiên bản, hiện ở khung "AI so với ảnh gốc" và thành cảnh báo `VISUAL_*` trong Kiểm định tự động của video; không chặn gửi duyệt. Phiên bản mới bắt đầu không có kết quả
- Audit `content.item.visual_checked` ghi thêm `frames` (các giây), `framesFrom: "browser"` và `sheetSha256` của bảng đã gửi, để biết AI đã xem gì
- Lỗi: thành phẩm không phải video có tệp 400 `VISUAL_NOT_VIDEO`; không có ảnh gốc trong kho 400 `VISUAL_NO_SOURCE`; bảng không phải JPEG, cạnh dưới 64 px hoặc lớn hơn 3 MB 400 `VISUAL_FRAMES_INVALID`; AI trả lời không đọc được 502 `VISUAL_AI_UNREADABLE`, AI lỗi 502 `VISUAL_AI_FAILED` (kết quả cũ được giữ)
- Web: trang Kho thành phẩm, video có ảnh nguồn có khung "AI so với ảnh gốc" với nút "Cho AI so với ảnh gốc"; lời nhắc nói rõ AI chỉ thấy vài khung hình và không nghe tiếng
- Test: `sprint78.e2e-spec.ts` (3 test: điều kiện, `times` sai, bảng sai, Emergency Stop; AI nhận ảnh gốc và đúng bảng đã gửi, cảnh báo, audit; hỏi lại, AI lỗi, phiên bản mới)
- Giới hạn: bảng khung hình do trình duyệt gửi nên máy chủ **không tự kiểm được** các khung có đúng là của video đó không (audit ghi rõ nguồn và mã băm); AI chỉ thấy 6 khung thu nhỏ (cạnh dài 512 px), nên lỗi chớp nhoáng giữa các khung và chữ rất nhỏ có thể bị sót; không nghe tiếng; trình duyệt phải phát được định dạng video đó; người duyệt vẫn phải tự xem hết video

## Sprint 77 – AI làm video từ ảnh bằng Kling (Giai đoạn 15)

- Kỹ năng `vid.image_to_video` của Sprint E: một ảnh trong Kho nội dung gốc và lời mô tả được gửi tới Kling, Kling làm ra một video ngắn bắt đầu từ ảnh đó. Không thêm quyền, không đổi Worker
- Dùng API kiểu mới của Kling (tài liệu chính thức `kling.ai/document-api`, đọc ngày 2026-12-02): máy chủ `https://api-singapore.klingai.com` (biến môi trường `KLING_API_URL`, chỉ đổi khi test), xác thực `Authorization: Bearer <API key>`; tạo việc `POST /image-to-video/<model>` với `contents` (lời mô tả và `first_frame` là ảnh dạng Base64), `settings` (`resolution`, `duration`), `options.external_task_id`; hỏi kết quả `GET /tasks?task_ids=<id>`
- API key của Kling nằm trong Secret Vault dưới tên cố định `kling.api_key` (`KLING_SECRET_NAME`); không nằm trong mã nguồn, không trả về cho trình duyệt. Chưa có key thì 400 `VIDEO_GEN_NO_KEY` kèm hướng dẫn
- Migration `0047_video_generations.sql`: bảng `content.video_generations` (ảnh nguồn, model, độ nét, số giây, lời mô tả, trạng thái `submitted`, `processing`, `succeeded`, `failed`, mã việc của Kling, lý do lỗi, thành phẩm, chi phí; RLS theo tenant)
- Đường dẫn mới: `GET /content/assets/:id/ai-video` (quyền `content.read`: đã có key chưa và 20 lần làm gần nhất của ảnh); `POST /content/assets/:id/ai-video` (quyền `content.generate`, 201, 20 lần mỗi phút): `prompt` (3 đến 2000 ký tự), `model` (`kling-4.0-flash` mặc định, hoặc `kling-4.0`), `resolution` (`720p` mặc định; `1080p` chỉ có ở `kling-4.0`), `durationSec` (3 đến 15, mặc định 5), `title`, `folderId`; `POST /content/ai-videos/:id/refresh` (quyền `content.generate`, 60 lần mỗi phút): hỏi Kling, khi xong thì tải video về
- Kling cần vài phút nên việc tạo chỉ gửi yêu cầu và lưu một dòng; mỗi lần "refresh" hỏi Kling một lần. Khi Kling báo xong, video được tải về (chỉ https tới địa chỉ công khai, mỗi lần chuyển hướng đều được kiểm tra, tối đa 3 lần; phải đúng là tệp video) và thành một **thành phẩm video nháp**, thẻ `ai-video`, nguồn là ảnh gốc, ghi chú có model, độ nét, số giây và lời mô tả. Hai người hỏi cùng lúc vẫn chỉ ra một thành phẩm (khóa dòng). Lần làm đã kết thúc thì không hỏi Kling nữa
- Chi phí: `videoGenCostUsd` tính theo bảng giá Kling đọc ngày 2026-12-02 (Kling 4.0 Flash 720p 0,094 USD mỗi giây; Kling 4.0 720p 0,157 và 1080p 0,235 USD mỗi giây). Trước khi chạy là ước tính theo số giây yêu cầu, khi xong tính theo số giây Kling ghi (`usage.output_duration`). Lần làm lỗi ghi chi phí trống
- Việc tạo đi qua Dừng khẩn cấp. Audit: `content.video_gen.started`, `content.video_gen.created`, `content.video_gen.failed`
- Lỗi: ảnh không phải PNG, JPEG 400 `VIDEO_GEN_FORMAT`; ảnh quá 10 MB 400 `VIDEO_GEN_TOO_LARGE`; cạnh dưới 300 px hoặc tỉ lệ ngoài 2:5 đến 5:2 400 `VIDEO_GEN_IMAGE_SHAPE`; ảnh "Không được dùng" 400 `MEDIA_RIGHTS_RESTRICTED`; Kling từ chối 502 `VIDEO_GEN_PROVIDER_ERROR` với lời giải thích tiếng Việt cho các mã thường gặp (key sai, hết gói tài nguyên, quá số video chạy cùng lúc, nội dung bị chặn, IP chưa được cho phép); tải video hỏng 502 `VIDEO_GEN_DOWNLOAD_FAILED`
- Web: trang Kho nội dung gốc, khi chọn một ảnh có khung "AI làm video từ ảnh này (Kling, trả tiền theo giây)": lời mô tả, Kiểu AI, Độ nét, Độ dài, ước tính chi phí cạnh nút, hướng dẫn thêm key khi chưa có; danh sách các lần làm với trạng thái, tự hỏi lại mỗi 15 giây khi đang chạy, nút "Kiểm tra ngay", đường dẫn mở thành phẩm
- Test: `sprint77.e2e-spec.ts` (6 test với máy chủ Kling giả: điều kiện và quyền; Kling từ chối; gửi đúng ảnh, lời và key; theo dõi trạng thái; tải video thành thành phẩm nháp, hai lần hỏi cùng lúc ra một thành phẩm; Kling báo lỗi và tệp không phải video)
- Sửa nhỏ (2026-12-02, chủ hệ thống bấm nút mà "không báo gì"): thông báo của trang nằm ở đầu trang, ngoài tầm nhìn khi đang ở khung video; khung "AI làm video" nay hiện kết quả và lỗi ngay dưới nút
- Đã chạy thật: ngày 2026-12-02 chủ hệ thống làm được một video 10 giây (Kling 4.0 Flash, 720p) bằng key của mình. Key phải là API key tạo ở `kling.ai/dev/api-key` (cặp AK/SK kiểu cũ bị từ chối, mã 1002) và tài khoản phải có gói tài nguyên cho **video** (gói ảnh không dùng được, mã 1102)
- Giới hạn: máy phát triển không gọi được Kling nên test tự động dùng máy chủ Kling giả; tiền trả thẳng cho Kling nên **không tính vào Cost Governor** và không có trong thống kê chi phí AI, số tiền hiển thị là ước tính theo bảng giá; chưa có khung hình cuối, 4K, HDR, âm thanh; `qa.visual` cho video có từ Sprint 78; video Kling giữ 30 ngày, nếu không mở lại trang trong thời gian đó thì video không được tải về

## Sprint 76 – AI so ảnh thành phẩm với ảnh gốc (Giai đoạn 15)

- Mở đầu Sprint E của bản thiết kế Media AI: kỹ năng `qa.visual`, phần so ảnh với ảnh gốc. Không thêm quyền, không đổi Worker
- Migration `0046_visual_checks.sql`: bảng `content.visual_checks` (một dòng cho mỗi phiên bản của một thành phẩm, khóa `item_id, version`, xóa theo thành phẩm; RLS theo tenant). So lại thì thay dòng cũ; phiên bản mới bắt đầu chưa có kết quả
- Đường dẫn mới `POST /content/items/:id/visual-check` (quyền `content.generate`, 201, 20 lần mỗi phút): gửi **ảnh gốc** (ảnh nguồn đầu tiên của phiên bản hiện tại mà AI đọc được) và **ảnh thành phẩm** cho một AI Provider đang bật, kèm ghi chú của phiên bản (`VISUAL_CHECK_RULES`, `visualCheckPrompt`). Qua Dừng khẩn cấp, Cost Governor và AI Router như mọi lần gọi AI; mỗi lần gọi ghi `ai.provider_calls`; audit `content.item.visual_checked` trong cùng transaction với kết quả
- AI trả lời JSON (`parseVisualCheck`, không tin AI): kết luận `same`, `minor` hoặc `changed`; tối đa 10 khác biệt, mỗi cái thuộc loại `product`, `text`, `logo`, `person`, `artifact`, `other` (loại lạ thành `other`, ý rỗng bị bỏ); "same" mà vẫn liệt kê khác biệt thì đọc là `minor`
- Mỗi khác biệt thành một **cảnh báo** `VISUAL_<LOẠI>` trong Kiểm định tự động của phiên bản đó (`withVisualFindings`). Không bao giờ là lỗi, nên không chặn Gửi duyệt hay Duyệt: AI có thể sai, người duyệt quyết định. Mã cảnh báo được ghi trong audit khi gửi duyệt và duyệt
- Chi tiết thành phẩm trả thêm `visualCheck` (kết luận, khác biệt, tóm tắt, model, thời điểm)
- Lỗi: không phải ảnh PNG, JPEG, WebP 400 `VISUAL_NOT_IMAGE`; ảnh quá 10 MB 400 `VISUAL_TOO_LARGE`; không có ảnh gốc trong kho 400 `VISUAL_NO_SOURCE`; chưa có AI Provider 409 `NO_PROVIDER`; AI lỗi 502 `VISUAL_AI_FAILED`; AI trả lời không dùng được 502 `VISUAL_AI_UNREADABLE`. Khi lỗi, kết quả đã có được giữ nguyên
- Web: trang Kho thành phẩm, dưới Kiểm định tự động có khung "AI so với ảnh gốc" cho thành phẩm ảnh có nguồn: nút "Cho AI so với ảnh gốc", kết luận và thời điểm so
- Test: `sprint76.e2e-spec.ts` (5 test với AI giả: điều kiện, quyền và Dừng khẩn cấp; gửi đúng hai ảnh theo thứ tự, lưu, cảnh báo trong kiểm định, audit, vẫn gửi duyệt được; so lại và trả lời sạch; trả lời hỏng và Provider lỗi; phiên bản mới)
- Sửa nhỏ sau khi chủ hệ thống thử với gpt-4o-mini ngày 2026-12-02 (chạy được, nhưng nhận xét chung chung và sót một vệt đỏ mới xuất hiện): lời dặn AI (`VISUAL_CHECK_RULES`) yêu cầu so lần lượt từng vùng, soi vệt và đốm màu lạ chỉ có trong ảnh mới, và mỗi ý phải nói rõ vật gì, ở đâu, ảnh gốc ra sao, ảnh mới ra sao
- Sửa nhỏ thứ hai (2026-12-02, gpt-4o-mini vẫn sót vệt đỏ sau khi sửa lời dặn): việc so ảnh ưu tiên model được đánh dấu **Đọc hình ảnh** (`vision`) trong Danh mục model của AI Provider, thay cho model mặc định; chưa đánh dấu model nào thì vẫn dùng model mặc định. Khung "AI so với ảnh gốc" trên web nói rõ cách chọn model mạnh hơn
- Giới hạn: cần model nhìn được ảnh (ví dụ gpt-4o-mini); AI có thể sót hoặc báo sai, không thay người duyệt; chỉ so với một ảnh gốc (ảnh nguồn đầu tiên), nên ảnh ghép nền chỉ được so với ảnh sản phẩm; chưa so với "thông tin đã xác minh", chưa kiểm video (khung hình và lời nói), chưa tự chạy sau mỗi lần AI vẽ. Thử trên trình duyệt với AI giả: bấm nút, kết luận hiện ra và hai khác biệt vào Kiểm định tự động. Chưa thử với AI thật trong môi trường phát triển

## Sprint 75 – AI chỉnh ánh sáng ảnh sản phẩm (Giai đoạn 15)

- Kỹ năng `img.relight` của Sprint D, qua cùng lần gọi `image.edit` trả tiền của Sprint 72. Không thêm quyền, không có migration, không đổi Worker
- Đường dẫn mới `POST /content/assets/:id/ai-relight` (quyền `content.generate`, 20 lần mỗi phút): `light` (`match_scene` mặc định: sản phẩm khớp ánh sáng của nền; `studio_soft`, `daylight`, `warm_sunset`, `dramatic`), `from` (hướng sáng chính: `auto` mặc định, `left`, `right`, `top`, `front`, `back`), `model` (mặc định `gpt-image-2.6-sunburst`), `quality`, `size`, `title`, `folderId`. Không nhận lời mô tả tự do
- Lời gửi cho AI do hệ thống viết (`imageRelightPrompt`): chỉnh ánh sáng theo kiểu và hướng đã chọn, chỉ đổi sáng và bóng (bản đầu còn cho thêm phản chiếu, đã bỏ, xem mục Sửa nhỏ); hình dáng, màu riêng, nhãn, logo, chữ của sản phẩm và nền giữ nguyên
- Kết quả: thành phẩm ảnh nháp, thẻ `ai-image` và `ai-relit`, nguồn là ảnh gốc; audit `content.image_relight.created` ghi `light`, `from`. Chi phí và các kiểm tra như Sprint 72 (chung hàm `run`)
- Web: ô Việc cần làm có thêm "Chỉnh ánh sáng cho sản phẩm" với hai ô chọn Kiểu ánh sáng và Hướng sáng chính
- Test: `sprint75.e2e-spec.ts` (4 test với OpenAI giả: các trường hợp từ chối; mặc định khớp ánh sáng nền, lời gửi, thẻ, ghi chú, audit, chi phí; kiểu sáng, hướng sáng, kiểu AI, cỡ, tên tự chọn; lỗi nhà cung cấp). Thử trên trình duyệt với OpenAI giả: chọn Nắng chiều ấm, Từ bên trái, gửi đúng hai lựa chọn. Chưa gọi OpenAI thật trong môi trường phát triển
- Sửa nhỏ (2026-12-02, chủ hệ thống chỉnh sáng ảnh phao câu trên nền phẳng bằng key thật): lời gửi cũ bảo AI "thêm hoặc sửa bóng đổ và phản chiếu", nên AI vẽ một vệt đỏ là bóng phản chiếu của sản phẩm, lặp cả chữ, trên nền. `imageRelightPrompt` nay chỉ cho chỉnh bóng đổ mềm đã có, cấm thêm phản chiếu, ánh màu, vệt màu và cấm lặp lại sản phẩm hay chữ. `VISUAL_CHECK_RULES` thêm: bóng phản chiếu hoặc "bóng ma" lặp lại sản phẩm là lỗi hình phải nêu, kể cả khi ghi chú nói đã chỉnh ánh sáng (gpt-4o-mini và gpt-4o đều đã bỏ qua vệt này)
- Giới hạn: AI vẽ lại cả ảnh, không có mặt nạ giữ nguyên sản phẩm, nên có thể đổi nhẹ chi tiết sản phẩm: cần so với ảnh gốc; "khớp với nền" dựa vào việc AI tự đọc hướng sáng của nền, chưa đo hướng sáng bằng thuật toán; phần sửa ảnh của Sprint D đến đây là đủ, còn `qa.visual` và video AI thuộc Sprint E

## Sprint 74 – AI xóa vật thừa trong vùng khoanh (Giai đoạn 15)

- Kỹ năng `img.erase_object` của Sprint D, qua cùng lần gọi `image.edit` trả tiền của Sprint 72 nhưng kèm mặt nạ. Không thêm quyền, không có migration, không đổi Worker
- Đường dẫn mới `POST /content/assets/:id/ai-erase` (quyền `content.generate`, 20 lần mỗi phút): `regions` (1–5 hình chữ nhật, mỗi số là phần của bề ngang hoặc bề cao ảnh; mỗi cạnh ít nhất 1%, tổng diện tích tối đa 60% ảnh), `what` (vật cần xóa, không bắt buộc), `model` (mặc định `gpt-image-2.6-sunburst`), `quality`, `title`, `folderId`
- Mặt nạ (`mask-png.ts`): máy chủ API tự viết một tệp PNG đúng cỡ ảnh gốc, đục kín mọi nơi và trong suốt bên trong các vùng khoanh, gửi trong trường `mask` của `images/edits`. Viết tay bằng zlib của Node, không thêm thư viện ảnh. Ảnh lớn hơn 16 triệu điểm ảnh thì từ chối (400 `IMAGE_EDIT_TOO_LARGE`)
- Lời gửi cho AI do hệ thống viết (`imageErasePrompt`): xóa vật trong vùng mặt nạ, lấp bằng nền xung quanh, không thêm gì, không đổi gì bên ngoài
- Kết quả: thành phẩm ảnh nháp, thẻ `ai-image` và `ai-erased`, nguồn là ảnh gốc; audit `content.image_erase.created` ghi `what`, `regions`. Chi phí và các kiểm tra như Sprint 72 (chung hàm `run`)
- Web: ô Việc cần làm có thêm "Xóa vật thừa trong vùng khoanh"; kéo chuột trên ảnh để khoanh (`RegionPicker`), bỏ từng vùng, gõ vật cần xóa
- Test: `mask-png.spec.ts` (2 test: mở đúng trong vùng, kín bên ngoài, tệp kết thúc hợp lệ), `sprint74.e2e-spec.ts` (4 test với OpenAI giả: các trường hợp từ chối; mặt nạ đúng cỡ 1080×1080 và mở đúng từng điểm ảnh ở mép vùng, lời gửi, thẻ, audit; không nêu vật cần xóa, sửa theo lời mô tả không gửi mặt nạ; lỗi nhà cung cấp). Thử trên trình duyệt với OpenAI giả: khoanh 3 vùng, bỏ 1, gửi đúng 2 vùng. Chưa gọi OpenAI thật với mặt nạ trong môi trường phát triển
- Giới hạn: vùng khoanh là hình chữ nhật, chưa vẽ tự do; nhà cung cấp có thể vẫn đổi nhẹ ngoài vùng mặt nạ, cần so với ảnh gốc; ảnh JPEG chụp bằng điện thoại có ghi hướng xoay có thể bị lệch mặt nạ (kích thước đọc từ tệp chưa xét hướng xoay); `img.relight` chưa làm

## Sprint 62 – Chuyển cảnh và chữ trên video dựng (Giai đoạn 15)

- Phần tiếp của kỹ năng `vid.assemble`; chủ hệ thống đã dựng được video có nhạc trên máy thật rồi bảo làm tiếp. Không thêm quyền, không có migration, không đổi `run.py`, không thêm đường dẫn API
- Việc `media.assemble` nhận thêm `transition` (`none` mặc định, `fade`: mỗi chỗ nối mờ dần 0,5 giây cả hình lẫn tiếng, video ngắn đi 0,5 giây mỗi chỗ nối, mỗi đoạn dài ít nhất 1 giây) và `texts` (tối đa 3 dòng, mỗi dòng tối đa 120 ký tự: hiện lúc mở đầu, cuối video hoặc suốt video; ở trên, giữa hoặc dưới; 1–10 giây)
- Worker: chuyển cảnh bằng bộ lọc `xfade` và `acrossfade` của FFmpeg thay cho `concat`; chữ viết thành tệp ASS (`assembleTexts`: chữ trắng đậm viền đen, cỡ theo bề ngang khung, libass tự xuống dòng trong lề, hiện và tắt mờ dần) rồi in bằng bộ lọc `subtitles`. Ngoặc nhọn và dấu gạch chéo ngược trong chữ được đổi để không thành mã ASS
- Worker bản Sprint 61 không hiểu hai trường mới, nên có hai tính năng `media.assemble.transition` và `media.assemble.texts`: việc dùng chuyển cảnh hay chữ chỉ giao cho Worker ghi tính năng đó; việc không dùng thì vẫn giao cho Worker cũ và hai trường bị bỏ khỏi đầu vào trao cho nó (`jobInputFor`). Việc đang chờ vì chưa Worker nào làm được thì danh sách ghi "Worker cần cập nhật để …" (`waitingNote`)
- API từ chối sớm (400 `ASSEMBLE_PART_TOO_SHORT`) khi chọn mờ dần mà có đoạn ghi rõ điểm kết thúc ngắn hơn 1 giây; Worker kiểm tra lại theo độ dài thật của tệp. Audit `content.media.requested` ghi thêm kiểu chuyển cảnh và các dòng chữ
- Web: khung dựng video thêm ô "Chuyển cảnh giữa các đoạn" và phần "Chữ trên video" (+ Thêm chữ)
- Test: `sprint62.e2e-spec.ts` (5 test: mặc định và giới hạn; tính năng cần và đầu vào cho Worker cũ; từ chối đoạn quá ngắn; Worker cũ không nhận việc có chuyển cảnh hoặc chữ nhưng nhận việc thường, Worker mới nhận đủ; việc chỉ có chữ). Worker: test dựng thật bằng FFmpeg kiểm tra độ dài sau khi mờ dần, hình xám giữa chỗ nối, chữ chỉ hiện ở giây cuối
- Giới hạn: chỉ một kiểu chuyển cảnh; chữ một kiểu (trắng viền đen, phông Arial hoặc phông thay thế của máy), chưa chọn màu, cỡ, phông; chưa tự giảm nhạc khi có giọng đọc; chưa chọn đoạn bằng cách bấm vào cảnh đã chia

## Sprint 61 – Dựng video từ nhiều đoạn (Giai đoạn 15)

- Kỹ năng `vid.assemble` trong bản thiết kế Media AI, phần nối đoạn và nhạc nền; chủ hệ thống bảo làm tiếp sau Sprint 60 (mục AI xóa chữ cần GPU nên để sau). Không thêm quyền, không có migration, không đổi `run.py`
- Loại việc Worker mới `media.assemble` (việc nội bộ, tối đa 3600 giây): tối đa 12 đoạn, mỗi đoạn là một video trong kho nội dung gốc kèm điểm bắt đầu và kết thúc (để trống là từ đầu, tới hết), mỗi đoạn dài ít nhất 0,5 giây, tổng không quá 10 phút. Cùng một video dùng được cho nhiều đoạn
- Worker (`assembleParts`, `assembleArgs` trong `apps/worker/src/video.ts`): tải mỗi video một lần, đưa mọi đoạn về cùng khung hình (cắt cho vừa hoặc thêm nền), 30 hình/giây, nối thẳng theo thứ tự bằng FFmpeg. Đoạn không có tiếng được thêm tiếng lặng. Nhạc nền là một tệp âm thanh trong kho: tự lặp khi ngắn hơn video, nhỏ dần ở cuối, trộn dưới tiếng gốc (mặc định nhạc 20%, tiếng gốc 100%; tiếng gốc đặt 0 là tắt)
- `POST /content/assemble` (`content.manage`, 202, tối đa 20 lần/phút), `GET /content/assemble` (`content.read`: 10 lần dựng mới nhất và các Worker làm được), `POST /content/assemble/:id/cancel` (`content.manage`). Audit `content.media.requested` ghi trên video của đoạn đầu, kèm danh sách đoạn
- MARIS kiểm tra từng video và tệp nhạc trước khi giao việc: đúng loại, chưa lưu trữ, không bị đánh dấu "Không được dùng". Worker chỉ tải được đúng các video và tệp nhạc của việc đó. Kết quả gửi về (`assembled`) phải là video, chỉ nhận một lần, thành một mục video **bản nháp** ghi nguồn là mọi video và tệp nhạc đã dùng (audit `content.media.output_saved`); người duyệt vẫn duyệt như mọi thành phẩm
- Worker cũ không nhận việc này: Worker phải ghi `media.assemble` trong tính năng và gửi lại khi xin việc
- Web: khung "Dựng video từ nhiều đoạn" ở trang Kho nội dung gốc (thêm đoạn, đổi thứ tự, Từ/Đến, khung hình, nhạc nền, âm lượng, tên video; danh sách lần dựng kèm tiến độ, nút Hủy và đường tới video mới)
- Test: `sprint61.e2e-spec.ts` (5 test: mặc định và giới hạn; quyền và các trường hợp từ chối; Worker cũ không nhận, Worker mới chỉ tải đúng tệp; lưu một lần thành mục nháp đủ nguồn; hủy và đặt tên). Worker: 2 test mới, trong đó một test dựng video thật bằng FFmpeg từ hai đoạn và nhạc
- Sau Sprint 61 (chủ hệ thống có nhạc nền lưu dạng .mp4, MARIS xếp là Video gốc nên không chọn được): nhạc nền nhận cả một video trong kho, chỉ lấy phần tiếng
- Giới hạn: chưa có hiệu ứng chuyển cảnh, lớp chữ, lời kêu gọi cuối video và tự giảm nhạc khi có giọng đọc (phần còn lại của `vid.assemble`); chưa chọn đoạn bằng cách bấm vào cảnh đã chia; trong môi trường phát triển đã thử trên trình duyệt với Worker và FFmpeg thật (ba đoạn từ hai video khác khung, một video không có tiếng, có nhạc: ra video 1080x1920 dài 9 giây), chưa thử trên máy Windows thật

## Sprint 60 – AI Phụ đề làm bản theo ngôn ngữ (Giai đoạn 15)

- Agent "AI Phụ đề và Bản địa hóa" trong bản thiết kế Media AI; chủ hệ thống bảo làm tiếp sau Sprint 59. Không thêm quyền, không đổi Worker hay `run.py`
- Một lần chạy nối ba việc trước đây làm tay: máy Worker nghe lời nói thành phụ đề (`media.transcribe`), AI dịch sang ngôn ngữ đã chọn (AI task), giọng đọc AI đọc theo thời điểm từng dòng (lồng tiếng Sprint 56). Kết quả vẫn là một bản phụ đề thường và một mục âm thanh **bản nháp**; lần chạy **không** dựng video, không đăng gì
- Migration `0045_localizations.sql`: bảng `content.localizations` (RLS theo tenant) ghi lần chạy đang ở bước nào (`transcribing`, `translating`, `dubbing`, `ready`, `failed`) và đã tạo phụ đề, giọng đọc nào
- `POST /content/assets/:id/localize` (`content.generate`, 201, tối đa 20 lần/phút; body `language` mặc định `vi`, `dub` mặc định bật, `voice`, `budgetUsd`, `targetDeviceId`) và `GET /content/assets/:id/localize` (`content.read`: lần chạy mới nhất). Audit `content.localization.started` và `content.localization.finished`
- Dùng lại cái đã có: phụ đề lời nói đã sẵn sàng (nghe hoặc nhập từ tệp) thì không nghe lại; bản dịch đã có và mới hơn phụ đề gốc thì không dịch lại; lời nói đã đúng ngôn ngữ cần thì bỏ bước dịch. Chưa có phụ đề lời nói thì người chạy phải có thêm `content.manage` (vì phải giao việc cho Worker)
- `ContentLocalizeService` không tự làm bước nào, chỉ chuyển bước: mỗi bước là dịch vụ sẵn có với kiểm tra, audit, Dừng khẩn cấp và Cost Governor của nó. `SubtitlesService.onSettled` báo khi nhận dạng hoặc dịch xong; mỗi lần chuyển bước là một lệnh UPDATE có điều kiện nên hai nơi gọi cùng lúc không chạy một bước hai lần. Một video chỉ có một lần chạy cùng lúc (409 `LOCALIZE_RUNNING`). Bước nào lỗi thì lần chạy dừng kèm lý do của bước đó; lỗi nội bộ không lộ câu truy vấn ra giao diện
- Sửa nhỏ Sprint 59 (chủ hệ thống thử với gpt-4o-mini, câu nào cũng mở đầu "Cảnh một…"): lời dặn AI mô tả cảnh thêm "không mở đầu bằng số thứ tự của cảnh"
- Web: khung "Làm bản theo ngôn ngữ (tự động)" trong Xử lý video (chọn ngôn ngữ, ô Lồng tiếng, các bước đang chạy). Xong thì ô "In phụ đề lên video" và "Giọng đọc lồng vào" được chọn sẵn
- Sau Sprint 60 (chủ hệ thống thử trên máy thật: ba bước xong nhưng hai ô không được chọn sẵn): lần chạy đã xong từ trước khi mở trang cũng điền vào ô còn trống, và có nút "Chọn phụ đề và giọng đọc của bản này"
- Test: `sprint60.e2e-spec.ts` (8 test: mặc định; quyền; chạy đủ ba bước; dùng lại phụ đề; AI dịch hỏng rồi chạy lại; giọng đọc lỗi; Worker không nghe được; Dừng khẩn cấp)
- Giới hạn: chưa thử trên trình duyệt và chưa thử với Whisper, AI dịch, giọng đọc thật trong môi trường phát triển. Máy chủ khởi động lại giữa lúc lồng tiếng thì lần chạy báo lỗi sau 20 phút và phải bấm làm lại. Chưa dịch chữ trên ảnh (phần còn lại của agent này trong bản thiết kế). Để sprint sau: AI xóa chữ, Sprint C

## Sprint 59 – AI mô tả từng cảnh của video (Giai đoạn 15)

- Phần còn lại của kỹ năng `vid.analyze`; chủ hệ thống bảo làm tiếp sau Sprint 58. Không thêm quyền, không đổi Worker hay `run.py`
- Migration `0044_scene_notes.sql`: bảng `content.scene_notes` (một dòng cho mỗi lần chia cảnh, khóa là việc Worker, xóa theo việc; RLS theo tenant). Chia cảnh lại thì bắt đầu chưa có mô tả
- `POST /content/assets/:id/analyze/describe` (`content.generate`, 201, tối đa 20 lần/phút, audit `content.media.analysis.described`): gửi **bảng ảnh các cảnh** của lần chia cảnh mới nhất cho một AI Provider đang bật kèm cách xếp ô và thời gian từng cảnh (`sceneNotePrompt`), nhận về một câu mô tả cho mỗi cảnh và một tóm tắt (`parseSceneNotes`: đúng số cảnh, mỗi cảnh tối đa 300 ký tự). Qua Dừng khẩn cấp, Cost Governor và AI Router như mọi lần gọi AI; mỗi lần gọi ghi `ai.provider_calls`. Gọi lại thì thay mô tả cũ
- Lỗi: chưa chia cảnh xong 400 `SCENES_NOT_READY`; chưa có AI Provider 409 `NO_PROVIDER`; bảng ảnh quá 4 MB 400 `SCENES_SHEET_TOO_LARGE`; AI lỗi 502 `SCENES_AI_FAILED`; AI trả lời không dùng được (sai số cảnh, không phải JSON) 502 `SCENES_AI_UNREADABLE`. Khi lỗi, mô tả đã có được giữ nguyên
- `GET /content/assets/:id/analyze` trả thêm `notes` (mô tả, tóm tắt, model, thời điểm)
- Web: nút "AI mô tả các cảnh" trong khung "Các cảnh của video"; mô tả hiện dưới các ảnh và khi rê chuột lên từng cảnh
- Test: `sprint59.e2e-spec.ts` (10 test: lời nhắc và đọc câu trả lời; điều kiện và quyền; gửi đúng bảng ảnh và lưu; gọi lại; câu trả lời hỏng; Provider lỗi; Dừng khẩn cấp và video cấm dùng; chia cảnh lại)
- Giới hạn: AI chỉ thấy **một khung hình của mỗi cảnh**, ô ảnh không đánh số, nên có thể tả sai hoặc lệch cảnh; cần model nhìn được ảnh (model chỉ đọc chữ sẽ trả lời không dùng được). Chưa thử với AI thật trong môi trường phát triển (không có khóa). Mô tả chưa được dùng để tự chọn cảnh. Để sprint sau: agent AI Phụ đề, AI xóa chữ

## Sprint 58 – Chia cảnh video (Giai đoạn 15)

- Kỹ năng `vid.analyze` trong bản thiết kế Media AI, phần **chia cảnh và ảnh đại diện từng cảnh**; chủ hệ thống bảo làm tiếp sau Sprint 57. Không có migration, không thêm quyền, không đổi `run.py`
- Loại việc Worker mới `media.analyze` (nội bộ, chỉ cần FFmpeg): tìm các chỗ hình thay đổi mạnh (`select='gt(scene,0.3)'` trên hình đã thu nhỏ), gộp cảnh ngắn hơn 1 giây vào cảnh bên cạnh, tối đa 24 cảnh (`SCENE_LIMITS`, `scenesFromCuts`), rồi lấy khung hình giữa mỗi cảnh và ghép thành **một bảng ảnh** (`tile`, 6 ảnh một hàng, ảnh giữ đúng tỉ lệ video)
- Kết quả không có bảng riêng: danh sách cảnh nằm trong `result` của việc Worker (`scenesResultSchema`, API kiểm tra lại); bảng ảnh là một mục ảnh nháp trong kho thành phẩm (thẻ `scenes`, nguồn là video gốc), nối với việc qua `content.media_outputs` (preset `scenes`)
- API: `POST /content/assets/:id/analyze` (`content.manage`, ghi audit `content.media.analysis.requested`) và `GET /content/assets/:id/analyze` (`content.read`: lần chia cảnh mới nhất và các Worker nhận được việc này)
- Web: khung "Các cảnh của video" trong Xử lý video. Bấm một cảnh để giữ riêng cảnh đó, bấm thêm cảnh khác để giữ từ cảnh này đến cảnh kia; ô "Cắt từ" và "Đến" tự điền theo
- Worker cũ không nhận việc này (loại việc mới, được báo kèm mỗi lần xin việc)
- Giới hạn: ngưỡng chuyển cảnh cố định (chuyển cảnh mờ dần chậm có thể không thấy; cảnh quay liên tục một máy là một cảnh). **Chưa làm**: AI nhìn hình mô tả từng cảnh (phần còn lại của `vid.analyze`), để sprint sau cùng agent AI Phụ đề, AI xóa chữ

## Sprint 57 – Cắt khoảng lặng trong video (Giai đoạn 15)

- Kỹ năng `vid.silence_cut` trong bản thiết kế Media AI; chủ hệ thống bảo làm tiếp sau Sprint 56. Không có migration, không thêm route, không thêm quyền, không đổi `run.py`
- `media.video` nhận `cutSilence` (mặc định tắt). Worker tìm khoảng lặng trong tiếng của đoạn được giữ bằng FFmpeg `silencedetect` (nhỏ hơn -35 dB trong ít nhất 0,7 giây, `SILENCE_CUT`), giữ lại 0,15 giây ở mỗi bên để lời không dính nhau, rồi bỏ các khoảng đó khỏi **cả hình lẫn tiếng** (`select`/`aselect`, hình được đưa về tốc độ khung đều trước khi cắt). Khoảng lặng ở đầu và cuối video bỏ hẳn; quá 200 đoạn thì chỉ cắt các khoảng dài nhất; video gần như không có tiếng thì giữ nguyên. Mọi tỉ lệ khung của một việc cắt cùng chỗ
- Phụ đề in lên video **dời theo** phần được giữ (`cuesThroughParts`); dòng rơi trọn vào khoảng lặng bị bỏ. Vùng che áp lên phần được giữ
- Sau Sprint 57 (chủ hệ thống thử trên máy thật: có giọng lồng tiếng thì ô cắt khoảng lặng bị tắt): cắt khoảng lặng dùng được **cùng giọng đọc**. Khi đó khoảng lặng được tìm trong tiếng mà video kết quả sẽ có: riêng giọng đọc (chế độ thay tiếng gốc) hoặc, ở chế độ trộn, quãng trống **giữa các câu đọc** xét theo riêng giọng đọc (tiếng gốc bên dưới còn kêu vẫn cắt), còn trước câu đầu và sau câu cuối thì chỉ cắt chỗ tiếng đã trộn cũng lặng (`voiceSilences`; chủ hệ thống thử ở chế độ trộn và Worker báo không có khoảng lặng); hình, tiếng và phụ đề cắt cùng chỗ. Tính năng Worker mới `media.video.silence_cut_voice`
- Tính năng Worker mới `media.video.silence_cut`: Worker chưa cập nhật không nhận việc này (409 `MEDIA_WORKER_OUTDATED` khi chọn đích danh, ghi chú chờ khi để máy nào rảnh) và vẫn nhận việc thường không kèm trường mới
- Web: ô "Cắt khoảng lặng" trong Xử lý video (dùng được cả khi đã chọn giọng đọc)
- Test: `sprint57.e2e-spec.ts` (4 test); Worker 2 test mới (đọc báo cáo khoảng lặng, tính đoạn giữ, dời phụ đề, bộ lọc; cắt thật bằng FFmpeg: video 8 giây có 4 giây lặng còn khoảng 4,3 giây, hình và tiếng dài bằng nhau, không còn khoảng lặng)
- Giới hạn: ngưỡng lặng cố định (nhạc nền to thì không có gì để cắt); chưa xem trước các chỗ sẽ cắt. Để sprint sau: `vid.analyze`, agent AI Phụ đề, AI xóa chữ

## Sprint 56 – Lồng tiếng theo phụ đề (Giai đoạn 15)

- Chủ hệ thống yêu cầu sau khi làm mẫu video phụ đề tiếng Việt: video ra vẫn là giọng gốc, cần giọng tiếng Việt khớp thời gian. Không có migration, không thêm quyền, không đổi Worker
- `POST /content/subtitles/:id/voiceover` (content.generate, 201, tối đa 20 lần/phút, audit `content.dub.created`): mỗi dòng của một phụ đề đã sẵn sàng được dịch vụ giọng đọc (OpenAI `gpt-4o-mini-tts`, âm thanh thô PCM 24 kHz) đọc riêng, 4 dòng một lúc, rồi API ghép thành **một bản âm thanh WAV** với mỗi dòng đặt đúng thời điểm của nó (`dub-audio.ts`, thuần JavaScript, không cần FFmpeg trên máy chủ): cắt khoảng lặng đầu cuối, dòng dài hơn khoảng trống trước dòng sau được **đọc nhanh hơn tới 1,5 lần mà giữ cao độ** (ghép chồng các đoạn ngắn), vẫn không kịp thì dòng sau chờ. Dòng nhiều chữ trong ít giây được yêu cầu đọc nhịp nhanh ngay từ đầu
- Kết quả là một mục âm thanh **bản nháp** ở Kho thành phẩm (thẻ `ai-voice`, `dub`), nguồn là video gốc; việc video dùng nó như mọi giọng đọc (`voiceItemId`, trộn hoặc thay hẳn tiếng gốc). Qua Dừng khẩn cấp và Cost Governor, ghi một dòng `ai.provider_calls` cho cả lần lồng tiếng. Giới hạn (`DUB_LIMITS`): 300 dòng, 12.000 ký tự, 15 phút. Lỗi dịch vụ giọng đọc: 502, không lưu gì
- Web: ở mỗi bản phụ đề có ô chọn giọng và nút **Lồng tiếng**; ô "Giọng đọc lồng vào" tự đọc lại danh sách. Sửa sau buổi làm mẫu (in nhầm phụ đề tiếng Anh): ô chọn phụ đề và danh sách phụ đề ghi **ngôn ngữ trước** ("Tiếng Việt · AI dịch · 12 dòng"), và "AI dịch" mặc định dịch sang **Tiếng Việt** (trước đây mặc định Tiếng Anh với mọi phụ đề không phải tiếng Anh)
- Test: `sprint56.e2e-spec.ts` (3 test: điều kiện, đọc từng dòng và đặt đúng thời điểm trong tệp WAV, lỗi dịch vụ không lưu gì), `dub-audio.spec.ts` (4 test: WAV, cắt lặng, đọc nhanh giữ cao độ, xếp dòng)
- Giới hạn: một giọng cho cả video (chưa tách người nói); chất lượng đọc nhanh chưa nghe thử với giọng thật trong môi trường phát triển (không có khóa OpenAI); chỉ nhà cung cấp loại OpenAI. Để sprint sau: `vid.silence_cut`, `vid.analyze`, agent AI Phụ đề, AI xóa chữ

## Sprint 55 – AI tự tìm chữ cũ, phụ đề đè lên vùng che (Giai đoạn 15)

- Chủ hệ thống yêu cầu sau khi dùng thật Sprint 54: AI tự tính chỗ có chữ cần che, rồi đặt phụ đề tiếng Việt lên đúng chỗ đó. Không có migration, không thêm quyền
- Việc Worker mới `media.find_text` (nội bộ): Worker lấy 24 khung hình rải đều của video bằng FFmpeg (cạnh dài 960 px), container Media AI (`run.py find_text`) chạy bộ tìm chữ PP-OCRv4 (Apache 2.0, ONNX, CPU, khoảng 0,1 giây mỗi khung, dưới 300 MB RAM) và gộp các chỗ có chữ **đứng yên qua nhiều khung** (ít nhất 1/7 số khung) thành tối đa 4 vùng, tính theo phần trăm khung hình. Chữ chỉ lướt qua trong một hai khung bị bỏ
- Gói mô hình mới `text` (15 MB): tệp wheel `rapidocr-onnxruntime` 1.4.4 tải từ PyPI, kiểm SHA-256; container chỉ đọc tệp mô hình tìm chữ trong đó (không cài, không chạy mã của gói). Ảnh Docker đổi nhãn vì `run.py` đổi, nên máy Worker phải chạy lại `media-ai setup`
- API: `POST /content/assets/:id/find-text` (content.manage, 202, audit `content.media.text_search.requested`), `GET /content/assets/:id/find-text` (content.read: lần tìm gần nhất và các Worker tìm được). Kết quả của Worker được kiểm lại bằng Zod và đổi thành vùng che nằm trong khung hình (`coversFromTextAreas`). Không tự che: người dùng xem các vùng trên hình rồi mới chạy việc video
- Phụ đề: vị trí mới `cover` ("Đè lên vùng che"): chữ nằm giữa vùng che lớn nhất, tính lại theo từng tỉ lệ khung (cắt cho đầy hay đặt trọn hình); vùng bị cắt mất thì phụ đề về phía dưới. Cần ít nhất một vùng che (Zod). Tính năng Worker mới `media.video.subtitle_on_cover`: Worker chưa cập nhật không nhận việc này
- Web: nút "AI tự tìm chữ cũ" trong "Che chữ cũ trên video": hiện tiến độ, điền sẵn các vùng tìm được, mở hình để xem lại, và chuyển vị trí phụ đề sang "Đè lên vùng che"
- Test: `sprint55.e2e-spec.ts` (5 test: chỉ video dùng được, Worker tìm chữ chỉ đọc đúng tệp, vùng đề xuất nằm trong khung, kết quả sai, phụ đề đè lên vùng che); Worker 3 test mới (cỡ khung và vị trí phụ đề, in phụ đề thật vào dải che bằng FFmpeg, mô hình thật tìm thấy dòng phụ đề và watermark trong container, chạy ở CI); `run.py selftest` thêm phần gộp vùng
- Sửa sau khi dùng thật: (1) vùng AI tìm ôm sát chữ: lấy mép theo từng điểm ảnh có chữ rồi nới thêm 0,8 lần chiều cao lõi dòng chữ (bộ tìm chữ chỉ đánh dấu phần lõi), thay cho lề cố định theo ô 8 px; (2) Worker gửi kèm `capabilities` trong mỗi lần xin việc (`POST /agent/jobs/claim`), MARIS chỉ giao theo đúng những gì chương trình đang xin việc nói nó làm được (`claimCapabilities`). Trước đó một Worker bản cũ còn chạy ở cửa sổ khác, dùng chung khóa thiết bị, vẫn giành được việc mới rồi từ chối nó. Lần xin việc không kèm danh sách được coi là Worker cũ: không có tính năng nào và không nhận `media.find_text`
- Giới hạn: AI chọn cả chữ đứng yên in trên sản phẩm hay bảng hiệu, nên cần người xem lại; phụ đề cũ hiện dưới 1/7 thời lượng có thể bị sót; vùng che đứng yên suốt video. Để sprint sau: `vid.silence_cut`, `vid.analyze`, agent AI Phụ đề, AI xóa chữ (vẽ lại hình sau chữ)
- Sửa theo đề xuất chủ hệ thống chọn ("Dải nền đặc, chữ tự co vừa"): vùng làm mờ còn lộ bóng chữ cũ, nên Worker đo **màu quanh mỗi vùng** (`surroundColor`: trung vị từng kênh màu trên một vành quanh vùng, qua mọi khung hình đã lấy) và trả kèm `color`; `coversFromTextAreas` đổi vùng có màu thành vùng `color` (dải màu đặc), vùng không có màu (Worker cũ) vẫn làm mờ. Phụ đề ở vị trí `cover` được Worker viết thành tệp ASS riêng cho từng khung ra (`subtitlesOnCover`): mỗi dòng đặt đúng tâm vùng che (`coverSpot`, kể cả khi vùng lệch trái/phải) và **tự co cỡ chữ** theo chiều cao và chiều rộng vùng (`lineWidth` ước lượng bề rộng chữ Arial), không dưới một nửa cỡ đã chọn, viền chữ mảnh theo. Không đổi `run.py`, không cần chạy lại `media-ai setup`; không route mới, không migration. Test: Worker 1 test mới (màu, cỡ chữ từng dòng, vị trí vùng theo từng khung), test FFmpeg thật kiểm chữ nằm gọn trong một vùng nhỏ lệch trái, test mô hình thật kiểm thêm màu, `sprint55` kiểm vùng có màu

## Sprint 54 – Che chữ cũ trên video (Giai đoạn 15, đã merge)

- Chủ hệ thống yêu cầu sau khi dùng thật Sprint 53 (video nguồn có sẵn phụ đề tiếng Trung in trên hình) và chọn làm cả hai cách: sprint này làm mờ hoặc phủ màu; AI xóa chữ (vẽ lại hình sau chữ) để sprint sau, khi có GPU
- `media.video` nhận `covers`: tối đa 4 vùng của hình nguồn, tính theo phần trăm khung hình như đang hiển thị, mỗi vùng `blur` (làm mờ) hoặc `color` (phủ màu `#RRGGBB`). Kiểm bằng Zod: vùng phải nằm trong khung hình. Không có migration, không thêm route, không thêm quyền
- Worker: `coverFilters` (FFmpeg) che trên hình nguồn trước khi đổi cỡ, gắn logo và in phụ đề mới: phủ màu bằng `drawbox`, làm mờ bằng `crop` + `boxblur` + `overlay`
- Web: "Che chữ cũ trên video" trong Xử lý video: vẽ vùng bằng chuột ngay trên video (nút Vẽ vùng / Xem video), nút "Thêm dải phụ đề dưới", chọn cách che và màu cho từng vùng
- Sửa sau Sprint 53 (PR #66): bản dịch giữ được khi AI sót vài dòng (dòng sót giữ chữ gốc, có ghi chú), in phụ đề ở giữa hình, ô chọn phụ đề tự đọc lại danh sách
- Test: `sprint54.e2e-spec.ts` (3 test: từ chối vùng sai, vùng tới đúng Worker, audit); Worker 2 test mới (bộ lọc, che thật bằng FFmpeg: chữ cũ biến mất khi phủ màu và khi làm mờ). Màn hình chọn vùng đã thử trên trình duyệt thật (vẽ vùng, tọa độ khớp, việc nhận đúng vùng)
- Sửa sau khi dùng thật (Worker chưa cập nhật từ chối việc có trường mới với lỗi khó hiểu): Worker gửi kèm khả năng các **tính năng** nó hiểu (`WORKER_FEATURES`: `media.video.subtitles`, `media.video.covers`). MARIS chỉ giao việc video dùng một tính năng cho Worker có ghi tính năng đó, và bỏ các trường của tính năng Worker chưa biết khỏi dữ liệu giao đi, nên Worker cũ vẫn chạy việc video thường. Chọn đích danh một máy có Worker cũ thì bị từ chối ngay (`409 MEDIA_WORKER_OUTDATED`, ghi tên máy); việc đang chờ mà chưa máy nào đủ tính năng thì ghi "Worker cần cập nhật…" (`waitingNote`). Test: `sprint54-workers.e2e-spec.ts` (4 test), Worker 1 test mới
- Để sprint sau: `vid.silence_cut`, `vid.analyze`, agent AI Phụ đề, AI xóa chữ. Giới hạn: vùng che đứng yên suốt video (chưa theo thời điểm)

## Sprint 53 – Phụ đề tự động (Giai đoạn 15, Sprint B, đã merge)

- Migration `0043`: bảng `content.subtitles` (RLS theo tenant), cột `ai.tasks.subtitle_id`. Không thêm quyền: xem dùng `content.read`, tạo, sửa, xóa dùng `content.manage`, AI dịch dùng `content.generate`
- `vid.transcribe`: việc Worker `media.transcribe`, Whisper large-v3-turbo (MIT, faster-whisper, CPU int8, bỏ khoảng lặng) trong container Media AI với gói mô hình mới `speech` (1,6 GB, kiểm SHA-256); `media-ai setup --pack <gói>`. Tối đa 120 phút
- `vid.subtitle`: nhập SRT/WebVTT, sửa tay từng dòng (kiểm `revision`), tải SRT/VTT, AI dịch sang 11 ngôn ngữ (một AI task, qua cost governor và Emergency Stop, bản dịch là phụ đề mới), in phụ đề lên video trong Xử lý video (cỡ chữ, dưới, giữa hoặc trên, khớp đoạn cắt)
- API: `GET/POST /content/assets/:id/subtitles`, `GET/PATCH/DELETE /content/subtitles/:id`, `GET /content/subtitles/:id/file?format=srt|vtt`, `POST /content/subtitles/:id/retry`, `POST /content/subtitles/:id/translate`; Worker: `POST /agent/jobs/:id/transcript`, `GET /agent/jobs/:id/subtitle`. Body JSON tối đa 1 MB
- Ảnh Docker Media AI mang nhãn theo nội dung Dockerfile và `run.py`, nên Worker cập nhật thì tự dựng lại
- Web: khung "Phụ đề" trong Kho nội dung gốc cho video và âm thanh; ô "In phụ đề lên video" trong Xử lý video
- Test: `sprint53.e2e-spec.ts` (7 test: kiểm đầu vào, Worker chỉ đọc đúng tệp, nhập và tải, sửa tay với revision, AI dịch đủ và thiếu dòng, in lên video, chạy lại, xóa, cách ly tenant, audit); Worker: tham số WAV, bộ lọc phụ đề, in phụ đề và tách tiếng bằng FFmpeg thật, nhận dạng bằng mô hình thật (CI, giọng espeak-ng)
- Để sang Sprint 54: `vid.silence_cut`, `vid.analyze` và agent AI Phụ đề. Giới hạn: chạy bằng CPU; chưa tách người nói; font in phụ đề là Arial (máy Worker cần font có dấu tiếng Việt)

## Sprint 52 – Media AI: kế hoạch chỉnh sửa, tách nền, phóng to (Giai đoạn 15, Sprint A, đã merge)

- Migration `0042`: bảng `content.edit_plans` (RLS theo tenant). Không thêm quyền: lập kế hoạch dùng `content.manage`, duyệt dùng `content.approve`
- Kế hoạch chỉnh sửa: skill cố định `img.remove_bg`, `img.upscale`, `img.background`, `img.resize_platform` có tham số kiểm bằng Zod; công thức "Ảnh sàn thương mại chuẩn" và "Tách nền ra PNG trong suốt". Bản xem trước nhỏ (512 px) trên Worker trước khi duyệt; ảnh đã sửa là thành phẩm bản nháp
- API: `GET/POST /content/assets/:id/edit-plans`, `GET /content/edit-plans/:id`, `GET /content/edit-plans/:id/preview`, `POST /content/edit-plans/:id/preview` (làm lại), `.../approve`, `.../reject`; Worker gửi kết quả ở `POST /agent/jobs/:id/edit-result?stage=preview|final`
- Worker: việc `media.ai.image`; container `maris/media-ai` (Python, ONNX Runtime CPU) dựng bằng `maris-worker media-ai setup`, gói mô hình image-basic (BiRefNet lite MIT, Swin2SR Apache 2.0) tải về và kiểm SHA-256; container không mạng, chỉ đọc, không root. Bộ cài Windows kèm thư mục `media-ai`
- Web: khung "Sửa ảnh bằng AI" trong Kho nội dung gốc (chọn công thức, xem trước, duyệt, từ chối, làm lại)
- Test: `sprint52.e2e-spec.ts` (7 test: kiểm kế hoạch, quyền, quyền sử dụng ảnh, chỉ máy có Media AI nhận, xem trước rồi mới duyệt, thành phẩm bản nháp, từ chối, làm lại, cách ly tenant, audit); Worker 5 test mới (khóa container, kiểm SHA-256 gói mô hình, chạy kế hoạch, selftest container, mô hình thật). CI thêm job `media-ai`
- Giới hạn: chạy bằng CPU (chưa dùng GPU); phóng to chỉ ảnh cạnh dài dưới 1024 px; chưa có agent AI lập kế hoạch (người chọn công thức); chưa tự nhập bước trên giao diện (API đã nhận); máy Worker cần Docker

## Sprint 51 – Chuẩn bị phát hành 1.0.0 (Giai đoạn 14, đã merge)

- Một số phiên bản cho mọi phần: `scripts/version.mjs` (`pnpm version:check`, `pnpm version:set <v>`) đọc và ghi 14 chỗ: `package.json` gốc (nguồn) và của mọi workspace, `MARIS_VERSION` (Plugin kiểm tương thích), `AGENT_VERSION` của Worker, Desktop (`tauri.conf.json`, `Cargo.toml`, `Cargo.lock`). Đặt 1.0.0; CI build-test chạy `version:check`
- `deploy/package.sh`: gói máy chủ `maris-server-<v>.tar.gz` từ `git archive` của một commit, tar sắp thứ tự, chủ và giờ cố định, gzip không tên: cùng commit cho ra cùng tệp. Kèm `SHA256SUMS-server-<v>.txt`. CI server-package dựng gói, kiểm có `deploy/maris.sh`, không có `.env`, `node_modules`
- `.github/workflows/release.yml`: chỉ chạy khi có tag `v<phiên bản>`; kiểm tag trùng phiên bản, dựng gói máy chủ, bộ cài Worker, GPU Worker, Code Runner, Desktop, `SHA256SUMS-<v>.txt`, tạo **bản nháp** GitHub Release. Không ký, không đưa lên Release Server (khóa ký chỉ ở Release Server của chủ hệ thống)
- `docs/RELEASE_CHECKLIST.md`: điều kiện trước khi xin phê duyệt (CI xanh, nghiệm thu DEMO không có "Chưa đạt", khôi phục thử…), phê duyệt, tag, đưa lên Release Server, kiểm lại trên bản cài thử
- Chưa phát hành: chưa có tag, chưa có GitHub Release. Không có migration

## Sprint 50 – Tài liệu bàn giao Phần 42 (Giai đoạn 13, đã merge)

- `docs/HANDOVER.md`: 26 sản phẩm bàn giao, mỗi mục trỏ tới nơi nằm trong kho, trạng thái và giới hạn
- Tài liệu sinh từ mã, test đỏ khi lệch (`UPDATE_DOCS=1` để cập nhật): `docs/API.md` (mọi route, quyền, trường body đọc từ schema Zod), `docs/DATABASE.md` (mọi bảng, cột, RLS từ database đã migrate), `docs/TEMPLATES.md` (Agent, Skill, Workflow, Connector mẫu)
- Viết tay: `USER_GUIDE.md` (tiếng Việt), `ADMIN_GUIDE.md`, `DEVELOPER_GUIDE.md`, `SYSTEM_DIAGRAM.md` (Mermaid), `RELEASE_NOTES.md`, `ROADMAP.md`; README có mục Tài liệu
- `docs/phases/phase-13-demo.md`: báo cáo nghiệm thu Giai đoạn 13
- `sprint50.e2e-spec.ts`: tài liệu sinh khớp mã, danh mục đủ 26 mục, không đường dẫn hỏng trong các tài liệu bàn giao

## Sprint 49 – Bản cài DEMO và nghiệm thu 40 trung tâm (Giai đoạn 13, đã merge)

- Migration `0041`: cột `identity.tenants.is_demo`, schema `demo` với bảng `acceptance` (một kết quả mỗi trung tâm M01–M40, RLS theo tenant), quyền `acceptance.manage` (chủ, quản trị). Quyền này thuộc phần lõi, mở với mọi bản quyền
- Doanh nghiệp DEMO: `POST /auth/tenants` nhận `demo: true`; `/auth/me` và `/tenants/current` trả `isDemo`. Mọi màn hình của doanh nghiệp DEMO có dải "DEMO – dữ liệu mẫu", ô chọn doanh nghiệp ghi `[DEMO]`
- Nạp dữ liệu mẫu: `pnpm demo:seed` (máy phát triển) hoặc `maris.sh demo-seed` (máy chủ). Đăng nhập bằng tài khoản có sẵn, tạo doanh nghiệp "MARIS DEMO" rồi nạp qua API (cùng kiểm tra, quyền và audit như làm tay): 34 AI Agent, Skill và Workflow mẫu, 6 khách hàng có ghi chú, 2 thư mục và 4 nội dung (1 bài chờ duyệt), 4 khoản chi phí cố định tháng này, dự án với 3 ghi nhớ AI, 1 việc chờ duyệt. Không bịa doanh thu, đơn hàng, quảng cáo hay số liệu kênh: các phần đó có khi kết nối thật. Chạy lại thì báo đã có; `--again` tạo thêm một bản
- Trang `/acceptance` "Nghiệm thu DEMO": 40 trung tâm của Phần 05, mỗi trung tâm có màn hình để mở, gợi ý cần thử, và điều kiện (AI Provider, tài khoản Meta, Google, TikTok, kênh YouTube, website, cửa hàng, tài khoản quảng cáo, máy Worker, Code Runner, kho mã) đọc từ kết nối thật của doanh nghiệp; thiếu thì ghi "chưa kích hoạt" kèm đường dẫn tới chỗ kết nối. Chủ hoặc quản trị ghi Đạt, Chưa đạt (bắt buộc ghi lý do) hoặc Bỏ qua kèm ghi chú; mỗi lần ghi có audit `demo.acceptance_recorded`. API: `GET /demo/acceptance` (`tenant.read`), `PUT /demo/acceptance/:center` (`acceptance.manage`)
- Trang `/audit` "Nhật ký kiểm toán" (M40): xem nhật ký mới nhất trước, nút kiểm tra chuỗi mã băm
- Hướng dẫn: `docs/DEMO.md`
- Giới hạn: danh sách 40 trung tâm và điều kiện nằm trong mã (`packages/contracts/src/demo.ts`), chưa sửa được trên giao diện; trung tâm M11, M12, M14, M15, M30 không có màn hình riêng mà dùng Kho thành phẩm; M29 (hạn mức API) xem trong Trung tâm Meta và Google; dữ liệu mẫu không có ảnh, video

## Sprint 48 – Build DEMO và bản xem trước (Giai đoạn 13, đã merge)

- Migration `0040`: cột `dev.test_runs.demo`, bảng `dev.test_previews` (ảnh chụp, RLS theo tenant)
- Cấu hình kiểm thử của kho có thêm "Build DEMO": lệnh chạy ứng dụng, cổng, tối đa 8 trang cần chụp, thời gian chờ. Sau khi các bước đạt, máy Code Runner chạy ứng dụng đã build trong sandbox (không Internet) và một trình duyệt Chromium không giao diện, trong container riêng chỉ thấy ứng dụng, chụp từng trang (Phần 30 bước 14–15)
- Ảnh chụp và mã HTTP từng trang hiện trong tab Kiểm thử của nhánh làm việc và trong Approval Center, ngay dưới phần Kiểm tra. Bản nâng cấp có thêm kiểm tra "Bản DEMO"; trang lỗi (HTTP 400 trở lên, không trả lời, ứng dụng không chạy) làm lần kiểm thử lỗi nên bản đó không phát hành được, và mỗi trang lỗi là một dòng trong Error Center
- Máy chủ chỉ nhận ảnh PNG, tối đa 5 MB, đúng trang trong cấu hình, từ đúng máy đang chạy việc đó; ảnh trả về với `Content-Security-Policy: sandbox` và `nosniff`, chỉ cho người có `dev.read`
- CI tải ảnh `node:22-alpine` và trình duyệt, nên bài kiểm thử chạy thật trong Docker của Worker (kiểm thử và Build DEMO) chạy ở mỗi PR thay vì bị bỏ qua
- Giới hạn: ảnh chụp cố định 1280×800, chưa có bản xem trước tương tác (mở ứng dụng thật trong trình duyệt của người duyệt); ứng dụng cần database thì dùng dịch vụ PostgreSQL, Redis của cấu hình kiểm thử

## Sprint 47 – Hồi quy 32 tình huống, hợp đồng API, nghiệm thu Giai đoạn 12 (đã merge)

- `apps/api/test/part40.ts`: 32 tình huống bắt buộc của Phần 40, mỗi tình huống trỏ tới đúng tên test hoặc bước CI chứng minh nó. `sprint47.e2e-spec.ts` kiểm bảng này: test hoặc bước CI được nhắc tới mà bị đổi tên, bị xóa thì đỏ
- Test mới cho tình huống còn thiếu: đăng ký tenant mới và cách ly với tenant cũ (1, 2), giao việc từ chat chạy sau khi duyệt và giữ liên kết với cuộc trò chuyện (6), tắt một AI Provider thì việc sang AI kế tiếp, bật lại thì về AI chính (15, 16)
- Tạo doanh nghiệp mới: `POST /auth/tenants`, người đã đăng nhập tạo tenant với vai trò có sẵn và trở thành Owner, ghi audit; tối đa 20 tenant mỗi người, 10 lần mỗi giờ mỗi địa chỉ. Web: ô chọn doanh nghiệp ở thanh trên cùng, kèm "+ Tạo doanh nghiệp mới"
- Hợp đồng API: `apps/api/test/api-contract.json` ghim mọi route (410) với quyền của nó; thêm, bớt route hay đổi quyền thì test đỏ cho tới khi chạy `UPDATE_API_CONTRACT=1` và người duyệt xem thay đổi. Mọi route nhận body (138) kiểm bằng schema Zod, trừ 2 webhook kiểm chữ ký trên nội dung gốc; body sai nhận 400 `VALIDATION_FAILED` cùng một dạng lỗi
- Sửa lỗi: công việc AI gắn được với cuộc trò chuyện của người khác hoặc tenant khác (khóa ngoại của Postgres không đi qua RLS). Nay trả 404 `AI_CONVERSATION_NOT_FOUND`
- `docs/phases/phase-12-security-testing.md`: báo cáo nghiệm thu Giai đoạn 12

## Sprint 46 – Sao lưu, khôi phục, Disaster Recovery (Giai đoạn 12, đã merge)

- Bản sao lưu (`maris.sh backup`) thêm mã nguồn phiên bản đang chạy và `SHA256SUMS`; ghi vào `.partial` rồi mới đổi tên. Sau mỗi lần sao lưu, khôi phục thử cơ sở dữ liệu vào một database tạm và ghi `verify.txt` (bảng, tenant, người dùng, migration); không khôi phục được thì báo lỗi. `maris.sh verify <thư mục>` kiểm lại một bản bất kỳ; bản bị sửa bị từ chối
- Sao lưu định kỳ: `maris.sh backup-schedule 02:30 --keep 14` (cron mỗi ngày, giữ N bản; bản trước khi cập nhật không bị xoay vòng). `maris.sh status` cho biết bản gần nhất và đã khôi phục thử được chưa
- Cập nhật bị ngắt giữa chừng: `maris.sh update` ghi lại lần cập nhật trước khi đổi gì; máy dừng giữa chừng thì `status` báo, `start`, `update`, `backup`, `restore` từ chối, `maris.sh recover` đưa về bản cũ với dữ liệu lúc trước khi cập nhật
- Mất máy chủ: `maris.sh install --from-backup <thư mục>` dựng lại trên máy mới cùng phiên bản, cùng `.env` (Secret Vault, MFA còn mở được), cùng dữ liệu; đổi được địa chỉ. Khôi phục bản sao lưu của phiên bản mới hơn bản đang chạy bị từ chối
- `deploy/test-recovery.sh` (CI, job `server-package`): sao lưu, bản hỏng, khôi phục, cập nhật rồi quay về, cập nhật có migration hỏng tự quay về, cập nhật bị `kill -9` rồi `recover`, xóa hết rồi dựng lại từ bản sao lưu. Mỗi bước kiểm dữ liệu thật (khách hàng, tệp tải lên, phiên đăng nhập, đăng nhập MFA). Trên máy thử: khôi phục 8 giây, quay về bản trước 15 giây, dựng lại máy mới 16 giây (chưa tính dựng image)
- `docs/RECOVERY.md`: bản sao lưu có gì (theo Phần 39), quy trình an toàn cho Secret Vault, xử lý từng sự cố, RPO (khoảng giữa hai lần sao lưu, đề xuất 24 giờ) và RTO đo được
- Giới hạn: sao lưu chụp toàn bộ (chưa có WAL, point-in-time); bản sao lưu nằm trên máy chủ cho tới khi quản trị viên chép ra ngoài; công việc đang chạy lúc sao lưu không tự chạy tiếp sau khi khôi phục; Windows chưa có lệnh đặt lịch

## Sprint 45 – Kiểm thử tải 10, 100, 1.000 tenant (Giai đoạn 12, đã merge)

- `packages/loadtest` (`pnpm loadtest -- --tenants 100 --seconds 60`): tạo tenant mô phỏng trong database thử nghiệm (Owner, vai trò có sẵn, phiên đăng nhập), mỗi tenant có người dùng thao tác rồi nghỉ, từ địa chỉ riêng; đo thao tác/giây, p50, p95, p99, lỗi theo từng thao tác; sau đó kiểm mỗi tenant chỉ thấy khách hàng của mình. Từ chối chạy khi database không phải database thử nghiệm hoặc API không ở máy này, trừ khi được nêu rõ
- Kết quả trên một máy 4 CPU, một tiến trình API: 10, 100, 300 và 1.000 tenant đều 0 lỗi máy chủ, 0 rò rỉ dữ liệu giữa tenant. 100 tenant: p95 30 ms. Một tiến trình phục vụ khoảng 300 thao tác/giây; 1.000 người bấm mỗi 5 giây: p95 67 ms; bấm mỗi giây: quá tải, p95 khoảng 3 giây nhưng không lỗi. Chi tiết: `docs/LOAD_TEST.md`
- Sửa lỗi: `TRUST_PROXY=1` của gói cài máy chủ bị hiểu là địa chỉ `"1"`, nên mọi người dùng sau Caddy chung một giới hạn tần suất và audit ghi địa chỉ của Caddy. Nay số là số bước proxy, `true`/`false`, hoặc danh sách địa chỉ
- CI: job `load-test` chạy 100 tenant 60 giây ở mỗi PR (p95 dưới 1.000 ms, không lỗi máy chủ, không rò rỉ), bảng kết quả trong Summary
- Giới hạn: chưa đo nhiều tiến trình API (cần chuyển việc nền theo chu kỳ ra vai trò riêng trước), chưa đo AI, video, Worker; máy tạo tải và máy chủ là một; mỗi lần 60 giây

## Sprint 44 – Quét bảo mật toàn hệ thống (Giai đoạn 12, đã merge)

- Bộ test `sprint44.e2e-spec.ts` đi qua mọi route (hơn 400) và mọi bảng thay vì lấy mẫu:
  - Mọi route có `AuthGuard`, `TenantGuard` và quyền, trừ danh sách route công khai đã xem xét (mỗi route ghi thứ bảo vệ thay thế) và 4 route của chính người dùng
  - Không phiên đăng nhập: 401; khóa thiết bị sai: 401; tenant không phải của mình: 403 ở mọi route; thành viên thiếu quyền: 403 ở mọi route cần quyền; ghi bằng cookie thiếu header CSRF: 403
  - Database: API chạy bằng role không vượt RLS, không sở hữu bảng; mọi bảng có RLS bật, ép và có chính sách; mọi chính sách gắn với tenant trong ngữ cảnh (trừ đúng các việc nền đã liệt kê); ghi một dòng của tenant khác vào từng bảng (108 bảng) bị từ chối; ngữ cảnh tenant khác hoặc không tenant không thấy dòng nào
  - Secret: giá trị không có trong câu trả lời của mọi trang danh sách, nhật ký audit, sự kiện, bảng AI Provider, và không nằm dạng rõ trong Vault
  - Header HTTP, CORS chỉ địa chỉ web, mã web và Desktop không có HTML thô (XSS), API không có SQL thô, chuỗi tấn công SQL vào đăng nhập
- Sửa lỗ hổng SSRF: địa chỉ IPv4 viết trong IPv6 (`[::ffff:127.0.0.1]`, URL chuẩn hóa thành `::ffff:7f00:1`; NAT64 `64:ff9b::`; 6to4 `2002::`) lọt qua bộ chặn mạng nội bộ của AI Provider, Connector, kiểm tra website, kho mã nguồn. Thêm các dải tài liệu, multicast, site-local; địa chỉ không đọc được bị coi là nội bộ
- Web gửi header bảo mật: CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (micro chỉ cho MARIS)
- CI: `cargo audit` (RustSec) cho Desktop, cùng `pnpm audit` và gitleaks đã có. Lần quét đầu báo RUSTSEC-2026-0620 (`curve25519-dalek` 4.1.3, lỗi tính toán ở nhánh AVX-512; bản dựng của MARIS dùng Rust stable nên không chạy nhánh đó): nâng `ed25519-dalek` lên 3 (`curve25519-dalek` 5.1)
- `docs/SECURITY.md`: đối chiếu từng mục Phần 38 với nơi làm và test
- Giới hạn: AI Provider chưa chặn DNS rebinding giữa lúc kiểm và lúc gọi; CSP web chưa giới hạn script; chưa có kiểm thử xâm nhập của bên thứ ba

## Sprint 43 – MARIS Desktop Pro (Giai đoạn 11, đã merge)

- `apps/desktop`: ứng dụng Tauri 2 cho Windows (`MARIS Desktop Pro`), bộ cài NSIS cho người dùng hiện tại, tiếng Việt. Không chứa khóa, token, mật khẩu hay địa chỉ máy chủ. Lõi Rust `apps/desktop/core` (không giao diện) có test riêng
- Lần đầu mở: nhập địa chỉ máy chủ MARIS (hoặc lấy sẵn từ `maris-desktop.json` được cấp), ứng dụng hỏi `GET /about` để chắc đó là MARIS và ghi nhớ khóa bên cấp bản quyền (lần sau máy chủ chỉ được thêm khóa, không được thay hết). Xác thực thiết bị bằng chuỗi ghép nối như Worker; khóa thiết bị cất trong Windows Credential Manager, không ghi ra tệp. Kiểm tra phần cứng (máy, hệ điều hành, CPU, RAM, ổ đĩa); máy gửi tình trạng mỗi phút và hiện ở Hạ tầng
- Mở MARIS trong cửa sổ ứng dụng: đăng nhập, bản quyền và quyền theo tài khoản trên máy chủ như trên trình duyệt. Menu MARIS: Mở MARIS, Kết nối và thiết bị, Kiểm tra cập nhật, Thoát. Web khi chạy riêng chuyển `/api/v1/*` sang API nên một địa chỉ dùng được cho cả hai
- Cập nhật: Desktop hỏi máy chủ của mình (`GET /agent/desktop/update`, xác thực bằng khóa thiết bị) 20 giây sau khi mở rồi mỗi 6 giờ. Máy chủ chỉ mời bản Desktop đã tải từ Release Server, đã kiểm chữ ký và được quản trị viên “Chuẩn bị cài”. Desktop kiểm lại chữ ký Ed25519 bằng khóa đã ghi nhớ, kiểm phiên bản mới hơn, tải tệp, so kích thước và SHA-256, rồi chạy bộ cài mới và thoát. Người dùng bấm Cập nhật hoặc Để sau
- `--version`, `--self-test` (ghi, đọc, xóa thử một khóa trong kho khóa của Windows; đọc phần cứng) cho kiểm tra sau khi cài
- API: `GET /about` (công khai, giới hạn tần suất), `GET /agent/desktop/update?version=`, `GET /agent/desktop/update/:id/file` (thiết bị đã ghép nối, không bị thu hồi)
- CI: job `desktop-windows` chạy test lõi, dựng bộ cài trên Windows, cài không hỏi, chạy `--version` và `--self-test`, gỡ cài đặt; tải bộ cài lên làm artifact
- Giới hạn: bộ cài chưa ký số (SmartScreen cảnh báo); chỉ Windows 64-bit (mã chạy được trên Linux, macOS nhưng chưa đóng gói); ứng dụng không chạy ngoại tuyến (cần máy chủ); bản cài của chủ hệ thống không có khóa bên cấp để Desktop ghi nhớ nên không nhận cập nhật tự động

## Sprint 42 – Bộ cài Worker, GPU Worker, Code Runner cho Windows (Giai đoạn 11, đã merge)

- `installers/windows/build.sh` dựng trên Linux bằng NSIS ba bộ cài `MARIS-Worker-Setup`, `MARIS-GPU-Worker-Setup`, `MARIS-Code-Runner-Setup` (kèm `SHA256SUMS`). Mỗi bộ có Node.js cho Windows (kiểm SHA-256 ghim sẵn), Worker đã build và thư viện cho win32-x64 (sharp); không chứa khóa, token, mật khẩu hay địa chỉ máy chủ
- Cài cho người dùng hiện tại, không cần quyền quản trị. Trang Ghép nối với MARIS: địa chỉ máy chủ và chuỗi ghép nối dùng một lần (xác thực thiết bị: máy nhận khóa riêng), hoặc để ghép nối sau. Cấu hình được cấp: `maris-worker.ini` cạnh Setup.exe điền sẵn địa chỉ. Cài không hỏi: `/S /SERVER= /PAIRING= /AUTOSTART=`, mã thoát 3 khi ghép nối lỗi
- GPU Worker cảnh báo khi không thấy GPU NVIDIA; Code Runner cảnh báo khi chưa có Docker Desktop và chạy với `--allow-code`. Start menu: chạy, Ghép nối lại, Hướng dẫn, Gỡ cài đặt; tùy chọn chạy cùng Windows. Cài đè hỏi đóng Worker đang chạy. Gỡ cài đặt hỏi có xóa khóa thiết bị
- CI: job dựng ba bộ cài trên Linux, job Windows cài thật không hỏi, ghép nối với máy chủ giả, chạy `help`, `status`, xử lý ảnh bằng sharp, thử ghép nối sai, gỡ cài đặt
- Giới hạn: bộ cài chưa ký số (Windows SmartScreen cảnh báo); Worker chưa tự cập nhật (tải bộ cài mới từ Release Server và cài đè); chỉ Windows 64-bit; Worker chạy trong cửa sổ khi đăng nhập, chưa là Windows Service

## Sprint 41 – Gói cài máy chủ và Docker image (Giai đoạn 11, đã merge)

- `deploy/Dockerfile`: image `maris/api` (API, migration, git), `maris/web` (Next.js standalone, gọi API qua `/api/v1` cùng địa chỉ), `maris/worker` (Worker cho Linux, FFmpeg); chạy bằng người dùng không phải root; không chứa khóa, token hay mật khẩu (CI kiểm tra)
- `deploy/compose.yaml`: Postgres 16, Redis (AOF), `migrate` chạy một lần trước API, API, Web, Caddy là cổng vào duy nhất (tên miền: HTTPS tự động; không có: http trong mạng nội bộ). Role `maris_app` tạo lúc khởi tạo database với mật khẩu từ `.env`
- `deploy/maris.sh` (Windows: `maris.ps1` qua Git Bash): `install` tạo `.env` với mật khẩu và khóa ngẫu nhiên (quyền 600), dựng image, chạy và chờ API sẵn sàng; `status`, `logs`, `start`, `stop`, `backup` (database, tệp, `.env`), `restore`
- `maris.sh update`: lấy bản máy chủ người quản trị đã “Chuẩn bị cài” trong MARIS (hoặc tệp kèm `--sha256`), kiểm lại SHA-256, từ chối khi có việc đang chạy, dựng image phiên bản mới, sao lưu, migrate, khởi động; lỗi thì tự quay về bản cũ và khôi phục dữ liệu. `maris.sh rollback` quay về bản trước. MARIS tự ghi nhận bản đã cài qua `MARIS_VERSION`
- Cookie phiên `Secure` khi chạy production trên https; trang http trong mạng nội bộ dùng cookie thường (trước đây không đăng nhập được). Giá trị rỗng trong biến môi trường được coi là chưa đặt
- CI: job `server-package` cài cả hệ thống bằng `maris.sh install`, kiểm tra API và Web qua Caddy, không có secret trong image, sao lưu, dựng image Worker
- Giới hạn: image dựng trên máy chủ từ mã nguồn (chưa có registry image dựng sẵn); một máy chủ (chưa chạy nhiều máy, chưa Kubernetes); `maris.ps1` dựa vào Git Bash; quay về bản cũ khôi phục dữ liệu lúc trước khi cập nhật (thay đổi sau đó mất); tệp tải lên lưu trong volume Docker

## Sprint 40 – Release Server và cập nhật phần mềm (Giai đoạn 11, đã merge)

- Migration `0039`, schema `updates`: `packages` (gói cập nhật của Release Server), `installations` (bản cài đã hỏi và phiên bản chúng chạy), `client` (kênh và danh sách đã ký nhận lần cuối của bản cài này), `downloads` (gói đã tải và xác minh); quyền `updates.read`, `updates.manage` (Owner, Administrator), `updates.publish` (chỉ Owner); RLS theo tenant
- Release Server (Phần 37) chỉ trên bản cài của chủ hệ thống. Mỗi gói có phiên bản theo Semantic Versioning, kênh Stable, Beta hoặc DEMO, thành phần (máy chủ, Desktop, Worker, Code Runner, Plugin, Skill), nhật ký thay đổi, checksum SHA-256, chữ ký Ed25519, tương thích (phiên bản máy chủ tối thiểu, nâng từ phiên bản), phương án migration, phương án hoàn tác, báo cáo kiểm thử, SBOM. Thiếu mục nào thì không phát hành được
- Gói máy chủ tạo thẳng từ một bản phát hành trong Release Manager: mã nguồn đúng commit đó (tar.gz), ghi chú phát hành, kết quả kiểm tra và SBOM lập từ các package.json. Gói khác tải tệp lên
- Ký bằng khóa bản quyền của chủ hệ thống, nên bản cài của khách tin được bằng đúng khóa đã khai báo trong `MARIS_LICENSE_PUBLIC_KEYS`; máy chủ cập nhật suy ra từ bản quyền (`MARIS_UPDATE_URL` để đổi). Khóa không đi qua AI lập trình
- Canary và triển khai theo đợt: bản cài canary nhận trước, rồi một tỉ lệ phần trăm ổn định của các bản cài còn lại (theo mã bản cài); tạm dừng được. Rút một bản: bản cài đang dùng được mời quay về bản trước (hoàn tác)
- Bản cài khách: kiểm tra cập nhật (`POST /updates/feed`, công khai, xác thực bằng bản quyền còn hiệu lực), chỉ tin danh sách và bản kê có chữ ký hợp lệ, tải gói (`GET /updates/download/:id`, chỉ gói đã cấp cho bản cài đó) và giữ lại khi SHA-256 khớp; tùy chọn tự tải (không tự cài). “Chuẩn bị cài” kiểm lại tệp và từ chối khi đang có việc AI, workflow, việc của Worker hay việc lập trình chạy. Phiên bản máy chủ đọc từ mã đang chạy (`MARIS_VERSION`); thành phần khác do người cài xác nhận
- Audit: `updates.package_created`, `updates.file_uploaded`, `updates.package_deleted`, `updates.published`, `updates.rollout_changed`, `updates.withdrawn`, `updates.settings_changed`, `updates.downloaded`, `updates.download_failed`, `updates.ready`, `updates.verify_failed`, `updates.installed`
- API: `GET /updates`, `PUT /updates/settings`, `POST /updates/check`, `POST /updates/offers/:id/download`, `POST /updates/downloads/:id/ready|installed`, `GET /updates/downloads/:id/file`, `GET|POST /updates/packages`, `GET|DELETE /updates/packages/:id`, `POST /updates/packages/:id/file|publish|rollout|withdraw`, `GET /updates/installations`, `POST /updates/feed`, `GET /updates/download/:id`
- Web: Cập nhật phần mềm (`/updates`), Release Server (`/updates/publish`)
- Giới hạn: chưa tự cài gói vào bản đang chạy (bộ cài và trình cập nhật ở Sprint 41–42); người quản trị tải tệp đã xác minh và cài; Worker chưa tự hỏi cập nhật; SBOM ghi phiên bản như khai báo trong package.json, chưa đọc lockfile

## Sprint 39 – License Engine: cấp, kích hoạt, thu hồi bản quyền (Giai đoạn 11, đã merge)

- Migration `0038`: schema `license`, quyền `license.manage` (Owner, Administrator) và `license.issue` (chỉ Owner); bảng `issuer_keys` (khóa ký Ed25519 của bên cấp, khóa riêng niêm phong trong Secret Vault), `issued` (bản quyền đã cấp), `activations` (bản quyền đang dùng của bản cài, mỗi tenant một bản), RLS theo tenant
- Bản quyền là văn bản `MARIS-LICENSE-1.…` chứa nội dung đã ký: khách hàng, gói, ngày bắt đầu, ngày hết hạn, mã bản cài (tùy chọn), giới hạn (người dùng, thiết bị, chi phí AI mỗi tháng, dung lượng tệp), module. Gói mẫu Starter, Business, Enterprise; sửa được từng giới hạn
- Bản cài chỉ tin khóa công khai trong `MARIS_LICENSE_PUBLIC_KEYS` (khai báo lúc cài). Không có khóa nào: bản cài của chủ hệ thống, không cần bản quyền, và chỉ bản cài này mới cấp bản quyền
- Trạng thái: chưa kích hoạt, chưa tới ngày, đang hiệu lực, sắp hết hạn (14 ngày), gia hạn 7 ngày sau khi hết hạn, hết hạn, thu hồi, sai bản cài. Ngoài hiệu lực và gia hạn: chỉ còn quản lý thành viên, vai trò, nhật ký, Secret Vault và bản quyền
- Áp dụng: quyền của module không có trong bản quyền bị bỏ ở TenantGuard (`LICENSE_MODULE`); vượt giới hạn báo `LICENSE_LIMIT` khi mời và nhận lời mời, thêm thiết bị, tải tệp, gọi AI (`LICENSE_AI_LIMIT`). Vai trò vẫn giữ quyền của module bị tắt nên mời thành viên không bị chặn vì leo thang quyền
- Bản quyền trực tuyến kiểm tra mỗi ngày với bên cấp (`POST /license/check`, công khai, giới hạn tần suất), gửi mức dùng và nhận câu trả lời đã ký; bị thu hồi thì khóa ngay và giữ trạng thái thu hồi. Bản quyền ngoại tuyến không kiểm tra
- Audit: `license.activated`, `license.removed`, `license.revoked_by_issuer`, `license.issued`, `license.revoked`
- API: `GET /license`, `POST /license/activate`, `DELETE /license`, `POST /license/refresh`, `GET /license/issuer`, `GET|POST /license/issued`, `POST /license/issued/:id/revoke`, `POST /license/check`
- Web: trang Bản quyền (`/license`), Cấp bản quyền (`/license/issue`), dòng nhắc trên mọi trang khi bản quyền sắp hết hạn hoặc không dùng được
- Giới hạn: chưa có cổng thanh toán hay tự gia hạn; dung lượng tính trên tệp AI và kho nội dung; khóa công khai đổi bằng cách sửa `.env` và khởi động lại; thu hồi bản quyền ngoại tuyến chỉ có hiệu lực khi kích hoạt lại

## Sprint 38 – Tự nâng cấp có phê duyệt, Approval Center, Release Manager (Giai đoạn 10, đã merge)

- Migration `0037`: quyền `dev.approve` (chỉ Owner và Administrator), `dev.upgrades` (bản nâng cấp trình duyệt), `dev.signing_keys` (khóa ký Ed25519 của doanh nghiệp), `dev.releases` (phiên bản đã phát hành), RLS theo tenant
- Trình duyệt (Phần 30): nhánh làm việc đã commit được trình thành một bản nâng cấp; MARIS chốt đúng commit đó. Cấp tự xếp theo file thay đổi: cấp 1 tài liệu, prompt, workflow, agent, cấu hình; cấp 2 mã ứng dụng, plugin, skill, connector; cấp 3 database, migration, xác thực, bảo mật, phân quyền, hạ tầng, CI, thư viện phụ thuộc, backend, Desktop, Worker và chính cơ chế phê duyệt, phát hành. Người trình nâng được cấp, không hạ được. Mỗi nhánh chỉ một bản đang chờ
- Kiểm tra mỗi bản: ảnh hưởng (số file, dòng, theo cấp), chạm cơ chế phê duyệt, quét bí mật trong phần thêm vào (khóa riêng, AWS, GitHub, OpenAI/Anthropic, Slack, Google, Stripe, mật khẩu ghi thẳng, file `.env`, `.pem`, `.key`…), kiểm thử trên đúng bản đó (tree Git trùng), kiểm tra chéo của AI thứ hai, chi phí AI, điểm quay lại
- Quy tắc phát hành: có bí mật hoặc kiểm thử lỗi thì không cấp nào phát hành được (bản có bí mật cũng không duyệt được). Cấp 1–2: người có `dev.approve` phát hành ngay, bấm phát hành là duyệt. Cấp 3: phải duyệt trước và kiểm thử đạt trên đúng bản đó. Từ chối phải có lý do
- Release Manager: phát hành là một commit gộp (2 cha) vào nhánh chính, không đổi lịch sử; xung đột thì từ chối. Thẻ `vX.Y.Z` (cấp 3 tăng số giữa, cấp khác tăng số cuối, đặt tay được nhưng phải sau bản trước), ghi chú phát hành, đẩy nhánh và thẻ cùng lúc (`--atomic`, không ép). Bản kê (manifest) ký Ed25519; khóa riêng niêm phong trong Secret Vault, mỗi lần đọc MARIS kiểm lại chữ ký. Hoàn tác thêm một commit đảo ngược và thẻ `vX.Y.Z-rollback`
- AI lập trình không có thao tác nào để duyệt, phát hành hay đổi cấp; mọi bước cần phiên đăng nhập của người có quyền
- Audit: `dev.upgrade_submitted`, `dev.upgrade_approved`, `dev.upgrade_rejected`, `dev.upgrade_withdrawn`, `dev.released`, `dev.rolled_back`
- API: `GET /dev/upgrades`, `GET /dev/upgrades/:id`, `GET|POST /dev/workspaces/:id/upgrades`, `POST /dev/upgrades/:id/recheck|withdraw|decision|release`, `GET /dev/releases`, `POST /dev/releases/:id/rollback`, `GET /dev/signing-key`
- Web: tab “Trình duyệt” trong nhánh làm việc, Approval Center (`/dev/approvals`), Release Manager (`/dev/releases`)
- Giới hạn: chưa Build DEMO và bản xem trước chạy thử (Phần 30 bước 14–15), chưa phân phối cập nhật tự động tới máy đang chạy MARIS hay giám sát sau phát hành (Giai đoạn 11 Update Server); phát hành gộp vào nhánh trong kho, người vận hành vẫn tự cập nhật bản đang chạy. Nếu đẩy lên kho thành công mà ghi database lỗi, thẻ đã có trên kho và phải xử lý tay

## Sprint 37 – Test Center và Error Center: chạy kiểm thử trong sandbox (Giai đoạn 10, đã merge)

- Migration `0036`: `dev.repositories.test_profile` (cách kiểm thử một kho), `dev.tasks.can_test`, `dev.test_runs` (lần chạy: bản chụp, trạng thái, từng bước, lỗi đọc được), thêm thao tác `test` vào `dev.task_steps`
- Cấu hình kiểm thử của kho (Phần 28): ảnh Docker (`node:22`, `node:22-alpine`, `python:3.12`, `python:3.12-slim`), lệnh cài đặt (có thể dùng Internet), tối đa 10 bước build/kiểm thử, biến môi trường (không phải secret), dịch vụ đi kèm PostgreSQL 16 và Redis 7, giới hạn phút mỗi bước. Có mẫu Node.js (pnpm) và Python (pytest). Sửa cấu hình cần `dev.manage`
- Test Center: chạy kiểm thử trên bản chụp nhánh làm việc lúc bấm (gồm thay đổi chưa commit, bỏ file bị `.gitignore`), không đổi nhánh. Lần chạy là việc Worker loại `dev.test`: chỉ máy Code Runner có `--allow-code` và Docker nhận; người bấm cần `dev.write` và quyền chạy mã `infra.code`. MARIS không bao giờ tự chạy mã của kho
- Worker chạy từng bước trong container Docker mới: người dùng không đặc quyền, bỏ hết Linux capability, hệ thống file chỉ đọc, tối đa 4 GB RAM, 2 CPU, 2048 tiến trình; mã nguồn nằm trong ổ đĩa Docker riêng của lần chạy, không phải thư mục của máy. Bước kiểm thử không có Internet (chỉ thấy postgres/redis của lần chạy qua mạng nội bộ). Dừng ở bước lỗi đầu tiên, giữ phần cuối phần in ra, xóa container, mạng và ổ đĩa khi xong
- Error Center: đọc lỗi từ phần in ra (TypeScript, ESLint, Jest/Vitest, pytest, Python traceback, dạng `file:dòng:cột: error`), kèm file và dòng. Trang Error Center gom lỗi của lần chạy gần nhất chưa đạt ở mọi nhánh đang mở. Nút “Giao AI sửa các lỗi này” điền sẵn việc cho AI lập trình
- AI lập trình có thao tác `test` khi kho có cấu hình kiểm thử và người giao việc có quyền chạy mã: AI chạy kiểm thử, đọc lỗi, sửa rồi chạy lại trước khi xong. AI chờ máy Code Runner nhận việc tối đa 2 phút
- Audit: `dev.test_profile_saved`, `dev.test_started`, `dev.test_cancelled`, `dev.test_finished`
- API: `GET|PUT /dev/repos/:id/test-profile`, `GET|POST /dev/workspaces/:id/test-runs`, `GET /dev/test-runs/:id`, `POST /dev/test-runs/:id/cancel`, `GET /dev/errors`; Worker: `GET /agent/jobs/:id/workspace` (bản chụp .tar.gz, chỉ máy đang chạy việc đó)
- Web: phần “Kiểm thử” ở trang kho, tab “Kiểm thử” trong nhánh làm việc (chạy, xem từng bước, lỗi, dừng, giao AI sửa), trang Error Center (`/dev/errors`)
- Giới hạn: chỉ 4 ảnh Docker có sẵn và 2 dịch vụ; bản chụp tối đa 300 MB; bước cài đặt dùng Internet thì không thấy postgres/redis; chưa có bộ nhớ đệm thư viện giữa các lần chạy (mỗi lần cài lại); chưa chạy kiểm thử tự động khi commit

## Sprint 36 – Universal Coding Engine: AI lập trình trong nhánh riêng (Giai đoạn 10, đã merge)

- Migration `0035`: `dev.tasks` (việc giao cho AI: chế độ, AI lập trình, AI kiểm tra, giới hạn lượt và chi phí, kết quả, nhận xét kiểm tra), `dev.task_steps` (nhật ký từng bước, chỉ thêm), cột `ai.provider_calls.dev_task_id`. Chỉ một việc đang chạy trong một nhánh làm việc (chỉ mục duy nhất): AI làm song song phải ở nhánh làm việc riêng
- Universal Coding Engine (Phần 29, 31): AI trả lời từng lượt bằng một đối tượng JSON với các thao tác đọc thư mục, đọc file (theo dòng), tìm trong mã, tạo/ghi đè file, sửa đúng một đoạn, xóa file, xong. Mọi thao tác đi qua Git Manager của Sprint 35 (kiểm tra đường dẫn, chỉ trong worktree của nhánh `maris/...`). AI không commit, không đẩy, không chạy lệnh; phải đọc file trước khi ghi đè. Lỗi AI tự sửa được (đường dẫn sai, đoạn sửa không khớp) trả lại cho AI làm kết quả
- Trước khi làm, AI đọc tài liệu dự án có trong kho (`AGENTS.md`, `CLAUDE.md`, `PROJECT_STATE.md`, `PROJECT_STATUS.md`, `ROADMAP.md`, `README.md`), các việc AI đã làm trước trong nhánh và danh sách file đã đổi. Hội thoại được dựng lại từ nhật ký mỗi lượt, nên khi chuyển AI (dự phòng) hay giao “Làm tiếp” cho AI khác, ngữ cảnh và tiến độ được giữ
- Chế độ Một AI hoặc Hai AI: AI kiểm tra chéo (khác AI lập trình) đọc việc, tóm tắt và diff, trả “đồng ý” hoặc “cần sửa”; AI lập trình nhận nhận xét và sửa, tối đa 2 lần gửi lại. Tùy chọn dự phòng chuyển sang AI khác đang bật khi AI lỗi
- Giới hạn mỗi việc: số lượt (mặc định 30, tối đa 100), chi phí (mặc định 2 USD, tối đa 50), 3 lần trả lời sai định dạng liền thì dừng; ngân sách tháng của Cost Governor và Dừng khẩn cấp áp dụng. Việc dừng giữa chừng vẫn giữ thay đổi trong nhánh
- Trong lúc AI làm, người dùng không sửa file, commit, đẩy, bỏ nhánh hay gỡ kho được (409 `DEV_TASK_RUNNING`). Audit: `dev.task_created`, `dev.task_cancelled`, `dev.task_finished`; file AI sửa ghi `dev.file_saved`/`dev.file_deleted` kèm `taskId`
- API: `GET /dev/ai`, `GET|POST /dev/workspaces/:id/tasks`, `GET /dev/tasks/:id`, `POST /dev/tasks/:id/cancel` (đọc `dev.read`, giao việc `dev.write`, dừng việc của người khác cần `dev.manage`)
- Web: tab “AI lập trình” trong nhánh làm việc: giao việc, chọn AI và model, theo dõi từng bước, dừng, làm tiếp với AI khác
- Giới hạn: AI chưa chạy kiểm thử hay build (Sprint 37); AI chỉ dùng AI Provider có trong MARIS qua API (chưa gọi Claude Code, Codex, Aider dạng CLI); việc đang chạy khi API khởi động lại được đánh dấu lỗi sau 15 phút khi giao việc mới trong nhánh đó

## Sprint 35 – Kho mã nguồn và Git Manager (Giai đoạn 10, đã merge)

- Migration `0034`: schema `dev` với `repositories` (kho tải từ https hoặc tạo mới trong MARIS; token là tên trong Secret Vault) và `workspaces` (nhánh làm việc); quyền `dev.read`, `dev.write`, `dev.manage` (mặc định chỉ chủ và quản trị)
- Kho nằm trong thư mục làm việc riêng `DEV_WORKSPACE_DIR` (mặc định `./data/dev`), không bao giờ là thư mục MARIS đang chạy. Mỗi việc là một Git worktree trên nhánh riêng `maris/<tên việc>-<mã>`, nên người và AI không ghi đè lên nhau và nhánh chính không bao giờ bị sửa trực tiếp
- Git chạy an toàn: không qua shell, không đọc cấu hình Git của máy hay credential helper, không chạy hook của kho, liên kết tượng trưng thành file thường, chỉ https (http chỉ khi bật `DEV_GIT_ALLOW_PRIVATE_URLS`), không theo chuyển hướng, chặn địa chỉ mạng nội bộ; token gửi qua header của riêng lệnh đó, không nằm trong địa chỉ, `.git/config`, log hay audit
- Git Manager (Phần 28, M36): cây thư mục, trình sửa mã (CodeMirror: tô màu cú pháp, Ctrl+S lưu, Ctrl+F tìm), tìm trong mã (`git grep`), xem thay đổi so với nhánh gốc (diff), commit đứng tên người dùng, lịch sử, đẩy nhánh làm việc lên kho từ xa (không bao giờ đẩy vào nhánh chính), bỏ nhánh, đọc lại kho, gỡ kho. Lưu file kiểm tra file không bị thay đổi từ lúc mở; đường dẫn không ra ngoài thư mục làm việc hay vào `.git`. Mọi thay đổi ghi audit
- Web: `/dev`, `/dev/repo`, `/dev/workspace`; thanh bên thêm nhóm “Phát triển”
- Giới hạn: chưa có AI lập trình (Sprint 36), chưa chạy kiểm thử hay build (Sprint 37), chưa tạo Pull Request hay gộp nhánh trong MARIS (Sprint 38); kho chỉ qua https, chưa hỗ trợ SSH; Git Manager chạy trên máy chủ MARIS nên một bản cài chỉ nên có một tiến trình API

## Sprint 34 – Báo cáo tài chính và đối chiếu quảng cáo (Giai đoạn 9, đã merge)

- Không có migration. Báo cáo kết quả kinh doanh (Phần 21, M27): số đơn, doanh thu gộp và thuần, giá vốn, lợi nhuận gộp, phí nền tảng, phí vận chuyển, quảng cáo, chi phí vận hành, lợi nhuận tạm tính và thực, biên; theo từng tháng của kỳ, cả kỳ, kỳ trước cùng số ngày và mức thay đổi; tỷ lệ doanh thu đã xác nhận. Cùng công thức với trang lợi nhuận
- Đối chiếu với nền tảng quảng cáo: doanh thu thuần và số đơn thật (sau khi bỏ đơn trùng, đơn hủy) cạnh chi tiêu, chuyển đổi và giá trị chuyển đổi Meta (cấp chiến dịch), Google Ads, TikTok Ads tự báo; ROAS thật và ROAS nền tảng báo, phần trăm so với doanh thu thật, theo ngày; nhận xét theo quy tắc (nền tảng báo nhiều hơn doanh thu thật, nhiều chuyển đổi hơn số đơn, chi tiêu không có giá trị). TikTok Ads không gửi giá trị nên không so giá trị. AI không tham gia
- Tải CSV: báo cáo kết quả kinh doanh, đơn hàng, hiệu suất sản phẩm, kênh, thị trường, nhân viên, đối chiếu quảng cáo; UTF-8 có BOM để Excel đọc đúng tiếng Việt, chống chèn công thức; mỗi lần tải ghi audit `finance.exported`. API `GET /finance/statement`, `/finance/reconciliation`, `/finance/export`, quyền `finance.read`
- Web: trang `/finance/reports`; thanh bên thêm “Báo cáo tài chính”
- Giới hạn: chưa gán doanh thu cho từng quảng cáo (không có mã theo dõi trên đơn); chưa xuất PDF hay Excel nhiều trang tính; chưa gửi báo cáo định kỳ qua email

## Sprint 33 – Hiệu suất kinh doanh và bảng điều khiển chính (Giai đoạn 9, đã merge)

- Migration `0033`: đơn hàng thêm nguồn bán (`source`: Shopify `sourceName`, nguồn đơn POSCake), quốc gia và tỉnh giao hàng (`country`, `region`; Shopify `shippingAddress`, đơn mua tại quầy dùng địa chỉ thanh toán), người bán do cửa hàng ghi (`seller`, POSCake). Các cửa hàng đọc lại 60 ngày đơn để có các trường này. Tên trường của POSCake chưa kiểm được với tài liệu (trang tài liệu không mở được từ môi trường build): đọc khi có, thiếu thì để trống
- Hiệu suất (Phần 21, M27): theo sản phẩm (SKU), kênh bán hàng (cửa hàng và nguồn bán), thị trường (tỉnh, quốc gia) và nhân viên (người phụ trách khách trên CRM, nếu chưa có thì người bán do cửa hàng ghi, còn lại “Chưa gán”). Mỗi dòng: số đơn, số sản phẩm, doanh thu thuần, tỷ trọng, giá vốn, phí nền tảng và vận chuyển, lợi nhuận sau phí, biên, giá trị đơn trung bình, đơn hủy, đơn hoàn tiền, sản phẩm chưa có giá vốn. Tiền của đơn chia cho dòng hàng theo giá trị dòng (`splitByLines`), tổng các dòng luôn bằng tổng kỳ. Cùng đơn được tính, đơn trùng, giá vốn và phí như doanh thu và lợi nhuận; không cộng các loại tiền; AI không tham gia. Quảng cáo theo nền tảng so với doanh thu thuần của kỳ
- Bảng điều khiển chính (Phần 34): 16 ô đọc dữ liệu thật: doanh thu thuần, lợi nhuận tạm tính, chi phí quảng cáo tháng này (so với cùng kỳ tháng trước), đơn hàng, nội dung đã sản xuất và đã xuất bản, khách đang chờ trả lời, AI đang chạy, workflow đang chạy, việc chờ duyệt, gọi API nền tảng 24 giờ, chi phí AI tháng này, VPS, GPU Worker, cảnh báo (lỗi 24 giờ, nguồn dữ liệu không đọc được), kênh đã kết nối. Mỗi ô theo quyền của người xem; ô chưa có nguồn hiện “Chưa kết nối”, không có số mẫu. API `GET /dashboard`
- Web: trang `/finance/performance` (bốn nhóm, sắp xếp, tìm), trang chủ `/` dùng bảng điều khiển mới; thanh bên thêm “Hiệu suất kinh doanh”
- Giới hạn: Shopify chưa ghi nhân viên bán (cần quyền `read_users`); quảng cáo chưa gán doanh thu theo từng đơn; chưa so sánh hai kỳ trong bảng hiệu suất

## Sprint 32 – Chi phí và lợi nhuận (Giai đoạn 9, đã merge)

- Migration `0032`: `finance.store_settings` thêm phí nền tảng (phần trăm doanh thu thuần và số tiền mỗi đơn) và phí vận chuyển doanh nghiệp trả mỗi đơn; `finance.unit_costs` (giá vốn của một SKU theo loại tiền, có hiệu lực từ một ngày); `finance.expenses` (chi phí vận hành theo loại, chia đều cho các ngày nó trả cho, xóa là đánh dấu, giữ bản ghi); công thức thêm hai khóa `gross_profit`, `profit`
- Giá vốn: SKU so khớp như `commerce.variants.sku_norm` (bỏ khoảng trắng, chữ hoa); mỗi sản phẩm của đơn dùng giá vốn mới nhất có hiệu lực vào ngày đặt, nên đổi giá vốn không đổi lợi nhuận đơn cũ; đơn hoàn tiền một phần chỉ tính giá vốn phần giữ lại. Nhập hàng loạt (dán từ bảng tính, tối đa 500 dòng), tìm, xóa; SKU đã bán chưa có giá vốn được liệt kê và báo
- Chi phí quảng cáo lấy từ số Meta (chỉ cấp chiến dịch, không cộng nhóm quảng cáo) và Google Ads, TikTok Ads đã đọc ở Giai đoạn 7, 8, theo ngày và loại tiền
- Lợi nhuận (Phần 21, M27): lợi nhuận gộp, lợi nhuận tạm tính (mọi đơn được tính, cả đơn chưa thanh toán), lợi nhuận thực (chỉ đơn đã thanh toán, đã giao hoặc đã xác nhận; quảng cáo và chi phí vận hành tính đủ), biên lợi nhuận, theo ngày và theo loại tiền. Công thức có phiên bản như doanh thu: mặc định gộp = `net_revenue - cogs`, lợi nhuận = `net_revenue - cogs - platform_fees - shipping_cost - ad_spend - operating_cost`. AI không tham gia phép tính. Mọi thay đổi ghi audit
- Web: trang `/finance/profit` (ô số liệu, từ doanh thu đến lợi nhuận, lợi nhuận theo ngày quanh mốc 0, SKU thiếu giá vốn, giá vốn theo SKU, chi phí vận hành, phí theo cửa hàng, cách tính lợi nhuận); thanh bên tách “Doanh thu” và “Chi phí và lợi nhuận”
- Giới hạn: giá vốn nhập tay (chưa đọc giá vốn từ Shopify hay POSCake); phí nền tảng và vận chuyển là mức cố định theo cửa hàng, chưa đọc phí thật từng đơn; chưa quy đổi giữa các loại tiền

## Sprint 31 – Doanh thu (Giai đoạn 9, đã merge)

- Migration `0031`: đơn hàng thêm tiền hàng trước giảm giá, giảm giá, phí giao thu của khách, thuế, đã hoàn tiền, trạng thái thanh toán, thời điểm hủy (Shopify đọc thêm `subtotalPriceSet`, `totalDiscountsSet`, `totalShippingPriceSet`, `totalTaxSet`, `totalRefundedSet`; POSCake đọc `total_discount`, `shipping_fee`, `tax`); các cửa hàng đọc lại 60 ngày đơn để có số tiền này. Schema `finance` với `store_settings` (cửa hàng có tính vào doanh thu không), `formulas` (phiên bản công thức, chỉ thêm), `not_duplicates` (cặp đơn người dùng nói là hai đơn), `closes` (kỳ đã xác nhận cùng tổng lúc xác nhận). Quyền `finance.read` (chủ, quản trị, quản lý), `finance.manage` (chủ, quản trị)
- Doanh thu (Phần 21, M27): doanh thu gộp, doanh thu thuần, doanh thu tạm tính (đơn chưa thanh toán, chưa giao), hoàn tiền, đơn hủy, giảm giá, phí giao, thuế; theo loại tiền (không cộng các loại tiền), theo ngày của thị trường, theo cửa hàng
- Công thức cấu hình được và có phiên bản: mặc định gộp = `subtotal`, thuần = `subtotal - discount - refunded`; sửa là thêm phiên bản mới, giữ các bản cũ, ghi audit; chỉ dùng số, sáu biến của đơn, `+ - * /` và ngoặc. AI không tham gia phép tính
- Tránh tính trùng: đơn cùng khách, cùng số tiền, cách nhau không quá 24 giờ ở hai cửa hàng chỉ tính một lần (giữ đơn của cửa hàng kết nối trước); người dùng có thể nói đó là hai đơn; có thể bỏ hẳn một cửa hàng khỏi doanh thu
- Ba mức dữ liệu: ước tính, chưa đối soát, đã xác nhận. Xác nhận một kỳ đã qua sau khi đối chiếu; MARIS giữ tổng lúc xác nhận, báo khi số liệu của kỳ thay đổi sau đó, mở lại kỳ phải ghi lý do
- Web: trang `/finance` (ô số liệu, thanh mức chắc chắn, biểu đồ theo ngày, theo cửa hàng, đơn trùng, danh sách đơn có lọc, kỳ đã xác nhận, cách tính, nguồn doanh thu); mục M27 trên thanh bên
- Giới hạn: chưa có giá vốn, chi phí và lợi nhuận (Sprint 32, đã làm); chưa quy đổi giữa các loại tiền; POSCake chưa cho biết số tiền hoàn của đơn hoàn một phần

## Sprint 30 – Google Ads, TikTok Ads và lịch xuất bản chung (Giai đoạn 8, đã merge)

- Migration `0030`: schema `ads` với `settings` (tên secret của developer token Google Ads, App ID và tên secret của ứng dụng TikTok for Business), `tiktok_auths` (lần đăng nhập TikTok for Business, mã truy cập niêm phong, nhà quảng cáo được cho phép), `accounts` (tài khoản Google Ads hoặc TikTok Ads), `campaigns`, `campaign_daily` (số liệu theo ngày). Dùng lại quyền `ads.read`, `ads.manage`
- Google Ads (Phần 16): Trung tâm Google thêm dịch vụ Google Ads (scope `adwords`). MARIS gọi Google Ads API `v26` qua `GoogleApiService` với developer token từ Secret Vault, liệt kê tài khoản người đó xem được, kể cả tài khoản con của tài khoản người quản lý (MCC, gửi `login-customer-id`). Lỗi developer token hay quyền tài khoản là lỗi quyền, không làm mất kết nối Google
- TikTok Ads (Phần 17): doanh nghiệp tạo ứng dụng TikTok for Business (Marketing API), đăng nhập một lần cho mỗi người sở hữu nhà quảng cáo, `state` dùng một lần, mã truy cập dài hạn niêm phong. Cổng gọi riêng ghi `integration.api_calls` (nhóm `ads`), không ghi query (App secret), dừng 1 phút khi TikTok báo giới hạn, mã hết hiệu lực thì đánh dấu cần kết nối lại. Mã nhà quảng cáo và chiến dịch 19 chữ số giữ nguyên dạng chữ
- Đọc mỗi `ADS_SYNC_MIN` phút (mặc định 60) và nút Đọc ngay: tên, tiền, múi giờ, trạng thái tài khoản, chiến dịch (trạng thái, kênh hoặc mục tiêu, ngân sách ngày) và 30 ngày số liệu: chi tiêu, hiển thị, nhấp, chuyển đổi, giá trị chuyển đổi (Google). Tối đa 30 tài khoản. Chỉ đọc, không đổi gì trên Google Ads hay TikTok Ads
- Quảng cáo đa nền tảng (Phần 19): Meta, Google Ads, TikTok Ads cạnh nhau, tách theo nền tảng và loại tiền (không cộng tiền khác loại); CTR, CPC, CPM, CPA, ROAS; biểu đồ chi tiêu theo ngày; bảng chiến dịch; cảnh báo: không đọc được tài khoản, số liệu cũ, tài khoản bị nền tảng dừng, chi tiêu không có chuyển đổi, tiêu hết ngân sách ngày, chiến dịch bật mà ngừng chi
- Lịch xuất bản chung (M16): bài Facebook, Instagram, video YouTube và TikTok đã lên lịch hoặc đã đăng, theo ngày giờ thị trường; mỗi nền tảng chỉ hiện với quyền đọc của nó (`meta.read`, `google.read`, `tiktok.read`); bài đã hủy không hiện
- Web: trang `/ads/all`, `/ads/tiktok/callback`, `/calendar`; mục M16 trỏ tới `/calendar`, mục mới “Quảng cáo đa nền tảng”
- Giới hạn: chưa sửa ngân sách hay trạng thái trên Google Ads và TikTok Ads; TikTok chưa đọc giá trị chuyển đổi; lịch chỉ xem, sửa bài ở trung tâm từng nền tảng

## Sprint 29 – Website, GA4 và Search Console (Giai đoạn 8, đã merge)

- Migration `0029`: schema `web` với `sites` (website, liên kết thuộc tính GA4 và Search Console qua một kết nối Google, sitemap Google báo), `ga4_daily`, `gsc_daily` (số liệu theo ngày), `tops` (trang, nguồn, từ khóa, trang trên Google của 28 ngày), `checks` và `check_issues` (kết quả kiểm tra website). Quyền `web.read` (chủ, quản trị, quản lý), `web.manage` (chủ, quản trị)
- Trung tâm Google thêm hai dịch vụ chỉ đọc: Google Analytics 4 (`analytics.readonly`) và Search Console (`webmasters.readonly`); kết nối lại để cấp thêm quyền mà không mất quyền YouTube
- Website và SEO (M21): thêm website (tối đa 20), chọn tài khoản Google, thuộc tính GA4 và thuộc tính Search Console từ danh sách Google trả về. MARIS đọc mỗi 6 giờ (và nút Đọc ngay) 180 ngày số liệu theo ngày: phiên, người dùng, người dùng mới, lượt xem, sự kiện chính, tỷ lệ tương tác; lượt nhấp, lượt hiển thị, CTR, vị trí trung bình; cùng trang xem nhiều, nguồn truy cập, từ khóa và trang trên Google của 28 ngày, và sitemap. Một nguồn lỗi không chặn nguồn kia, lỗi được ghi trên website
- Báo cáo 7, 28 hoặc 90 ngày, so với cùng số ngày liền trước, biểu đồ theo ngày
- Kiểm tra website: đọc trang chủ, `robots.txt`, sitemap và tối đa 25 trang nội bộ, thử tối đa 150 liên kết (HEAD, không được thì GET); báo trang lỗi, liên kết hỏng, chuyển hướng vòng, chưa HTTPS, trang chậm (trên 3 giây), thiếu hoặc quá dài title và meta description, thiếu hoặc nhiều H1, noindex, thiếu viewport, thiếu `lang`, ảnh thiếu alt, title trùng nhau, thiếu sitemap hoặc robots.txt. Chỉ đọc trang công khai: mọi địa chỉ và mọi lần chuyển hướng được kiểm, địa chỉ mạng nội bộ bị chặn (trừ khi bật `WEBSITE_ALLOW_PRIVATE_URLS`)
- Web: trang `/website` (website, liên kết Google, số liệu, danh sách top, sitemap, kết quả kiểm tra); mục M21 trên thanh bên; trang `/google` hướng dẫn bật Google Analytics Data API, Analytics Admin API và Search Console API
- Giới hạn: chỉ đọc, chưa gửi sitemap hay yêu cầu lập chỉ mục; chưa đo Core Web Vitals; kiểm tra website chạy theo yêu cầu, chưa chạy theo lịch

## Sprint 28 – Shopify và POSCake (Giai đoạn 8, đã merge)

- Migration `0028`: schema `commerce` với `stores` (cửa hàng Shopify hoặc POSCake, tên secret, quyền đã cấp, mốc đọc đơn), `locations` (kho, chi nhánh), `products`, `variants` (SKU, giá, tồn), `stock` (tồn theo kho), `orders` (đơn hàng, trạng thái chung), `changes` (lịch sử sửa giá và tồn, chỉ thêm); `integration.api_calls` thêm nhà cung cấp `shopify`, `poscake` và cột `commerce_store_id`; nguồn liên hệ CRM thêm `shopify`, `poscake`, hoạt động CRM thêm `order`. Quyền `commerce.read` (chủ, quản trị, quản lý), `commerce.manage`, `commerce.write` (chủ, quản trị)
- Kết nối Shopify (M22): doanh nghiệp tạo ứng dụng trong Dev Dashboard của cửa hàng và cài lên cửa hàng; MARIS lấy mã truy cập bằng Client ID và Client secret (trong Secret Vault), mã 24 giờ, tự lấy lại khi hết hạn. Báo rõ khi ứng dụng chưa cài, sai secret, hoặc ứng dụng khác tổ chức với cửa hàng. Admin GraphQL `2026-10`, chờ khi Shopify báo hết điểm truy vấn, dừng cửa hàng khi bị chặn tốc độ
- Kết nối POSCake (M26): API key của cửa hàng (Cấu hình → Nâng cao → Kết nối bên thứ 3) trong Secret Vault và mã cửa hàng; chỉ đọc (API ghi của POSCake chưa được kiểm chứng)
- Đồng bộ mỗi 15 phút (và nút Đồng bộ): kho, sản phẩm, SKU, tồn theo kho, đơn hàng mới hoặc vừa đổi (lần đầu 60 ngày). Trạng thái đơn quy về 6 trạng thái chung. Người mua có số điện thoại hoặc email được ghép hoặc tạo liên hệ CRM, đơn mới ghi hoạt động “Đơn hàng”. Tối đa 10 cửa hàng, 20.000 SKU mỗi cửa hàng
- Sửa giá và tồn kho trên Shopify: MARIS đọc lại giá thật trước khi ghi; tồn kho dùng so sánh với số cũ (`changeFromQuantity`) và khóa chống lặp, nên khi ai đó vừa đổi trên Shopify thì MARIS báo xung đột, cập nhật số mới và không ghi đè. Mọi lần sửa ghi lịch sử và audit
- So sánh SKU giữa các cửa hàng (giá, tồn), nút lấy giá của cửa hàng khác; báo cáo doanh thu theo ngày, SKU bán chạy, SKU sắp hết hàng
- Web: trang `/shopify` và `/poscake` (cửa hàng, hướng dẫn kết nối, báo cáo, sản phẩm và tồn kho, so sánh SKU, đơn hàng, lịch sử sửa, lượt gọi); mục M22, M26 trên thanh bên
- Sau khi chạy thật: quyền ghi (`write_products`, `write_inventory`) tính cả quyền đọc tương ứng vì Shopify không liệt kê lại; Shopify báo thiếu quyền thì MARIS lấy mã mới (tối đa 5 phút một lần mỗi cửa hàng) để nhận quyền vừa duyệt mà không cần khởi động lại API
- Giới hạn: chưa tạo hay xóa sản phẩm, chưa xử lý đơn (xác nhận, giao, hoàn), chưa nhận webhook; chưa ghi lên POSCake

## Sprint 27 – Trung tâm TikTok (Giai đoạn 8, đã merge)

- Migration `0027`: schema `tiktok` với `apps` (Client key, tên secret của Client secret, cờ TikTok đã duyệt Direct Post), `accounts` (tài khoản TikTok, refresh token niêm phong, số liệu, thông tin người đăng `creator`), `posts` (bài đăng), `videos` (video của tài khoản và số liệu); `integration.api_calls` thêm nhà cung cấp `tiktok` và cột `tiktok_account_id`. Quyền `tiktok.read`, `tiktok.publish` (chủ, quản trị, quản lý), `tiktok.manage` (chủ, quản trị)
- Kết nối TikTok (đặc tả Phần 17, M19): mỗi doanh nghiệp dùng ứng dụng TikTok for Developers của mình (nền tảng Desktop, nên Redirect URI `http://localhost:3000/tiktok/callback` hợp lệ); Client secret nằm trong Secret Vault. Đăng nhập qua trang Login Kit của TikTok với `state` dùng một lần (10 phút) và PKCE (thách thức SHA-256 dạng hex theo TikTok), xin quyền theo dịch vụ: đăng thẳng (`video.publish`), gửi vào hộp nháp (`video.upload`), số liệu (`user.info.profile`, `user.info.stats`, `video.list`). Chức năng chỉ “sẵn sàng” với quyền TikTok thật sự cấp. Tối đa 10 tài khoản. Refresh token (365 ngày) mã hóa AES-256-GCM; TikTok đổi refresh token khi làm mới thì MARIS lưu token mới. Ngắt kết nối báo TikTok thu hồi
- Cổng gọi TikTok: mọi lượt gọi ghi vào nhật ký, không có token hay mã; địa chỉ tải lên của TikTok không nhận token. TikTok báo giới hạn tốc độ thì dừng tài khoản đó 1 phút; báo quá số bài trong ngày thì chờ 6 giờ; token hỏng thì lấy mã mới một lần, refresh token bị từ chối thì đánh dấu cần kết nối lại. Mã bài đăng 64 bit đọc dạng chữ để không bị làm tròn
- Đăng video (Content Posting API): chỉ thành phẩm video đã duyệt (MP4, MOV, WebM; từ 3 giây; tối đa 4 GB). Hai cách: Đăng thẳng lên trang cá nhân, hoặc Gửi vào hộp nháp để viết chú thích và đăng trong app TikTok. Form theo Hướng dẫn chia sẻ nội dung của TikTok: tên người đăng, “Ai được xem” lấy từ lựa chọn TikTok cho tài khoản và không chọn sẵn, Bình luận/Duet/Stitch tắt mặc định và khóa khi tài khoản đã tắt, khai báo nội dung thương mại (Thương hiệu của bạn, Nội dung có thương hiệu; hợp tác trả phí không để Chỉ mình tôi), khai báo nội dung AI, câu đồng ý Xác nhận sử dụng âm nhạc cạnh nút đăng
- Ứng dụng chưa được TikTok duyệt: đăng thẳng chỉ ở chế độ Chỉ mình tôi (MARIS chặn lựa chọn khác và nói rõ); muốn công khai ngay thì gửi vào hộp nháp
- Bộ đăng chạy mỗi 30 giây: hỏi lại TikTok điều người đăng được phép ngay trước khi đăng, mở bài (`publish_id`), gửi tệp theo phần (tệp tới 64 MB một phần, lớn hơn chia phần 10 MB), lưu số phần đã gửi nên mất kết nối thì gửi tiếp phần sau, không tạo bài thứ hai. Địa chỉ tải lên hết hạn thì hỏi TikTok trạng thái rồi mới bắt đầu lại. Chờ TikTok xử lý tới 60 phút; TikTok báo lỗi thì hiện lý do bằng tiếng Việt, Thử lại mở bài mới. Bài công khai có đường dẫn thì đánh dấu thành phẩm đã đăng
- Hẹn giờ: TikTok không có hẹn giờ qua API nên MARIS giữ bài và gửi đúng giờ (tối đa 30 ngày tới; máy chạy MARIS cần bật). Quá 24 giờ sau giờ hẹn mà chưa gửi được thì dừng và chờ người bấm Thử lại. MARIS gửi tối đa 15 bài mỗi tài khoản trong 24 giờ
- Số liệu: đọc hồ sơ (người theo dõi, lượt thích, số video) và tối đa 60 video gần nhất của mỗi tài khoản với lượt xem, thích, bình luận, chia sẻ; báo cáo 30 ngày với tỷ lệ tương tác và video nổi bật
- Web: trang `/tiktok` (Trung tâm TikTok: ứng dụng, tài khoản, bài đăng, số liệu, lượt gọi), `/tiktok/callback`; khung “Đăng lên TikTok” trong chi tiết thành phẩm video; mục M19 TikTok trên thanh bên
- Giới hạn: chưa đăng ảnh (photo post), chưa đọc hay trả lời bình luận TikTok, chưa có TikTok Shop; TikTok Ads ở Sprint 30

## Sprint 26 – Trung tâm Google và YouTube (Giai đoạn 8, đã merge)

- Migration `0026`: schema `google` với `apps` (OAuth client: Client ID, tên secret của Client secret, hạn mức YouTube mỗi ngày, cờ YouTube đã xét duyệt dự án), `connections` (tài khoản Google, refresh token niêm phong), `channels` (kênh YouTube), `youtube_uploads` (lượt tải lên); `integration.api_calls` thêm nhà cung cấp `google`, phương thức `PUT`, cột `units` (đơn vị hạn mức) và `google_channel_id`. Quyền `google.read`, `google.publish` (chủ, quản trị, quản lý), `google.manage` (chủ, quản trị)
- Kết nối Google (đặc tả Phần 16, M18): mỗi doanh nghiệp dùng dự án Google Cloud của mình; Client secret nằm trong Secret Vault. Đăng nhập qua màn hình đồng ý của Google với `state` dùng một lần (10 phút) và PKCE S256, xin quyền theo từng dịch vụ (hiện có YouTube: xem kênh, tải video). Chức năng chỉ “sẵn sàng” khi Google thật sự cấp quyền. Tối đa 10 tài khoản Google (mỗi kênh thương hiệu một lần đăng nhập). Refresh token mã hóa AES-256-GCM, không về trình duyệt; mã truy cập chỉ giữ trong bộ nhớ. Ngắt kết nối báo Google thu hồi token
- Cổng gọi Google (Phần 15): mọi lượt gọi ghi vào nhật ký với số đơn vị, không có token hay mã; hạn mức YouTube (mặc định 10.000 đơn vị/ngày, tải video 1.600) tính từ nửa đêm giờ Thái Bình Dương; 75% hoãn việc nền, 85% chỉ việc thiết yếu, 90% tạm dừng, không gửi lượt vượt hạn mức. Google báo hết hạn mức thì dừng tới ngày mới; báo giới hạn tốc độ thì dừng theo `Retry-After`; token bị thu hồi thì đánh dấu cần kết nối lại
- Kênh YouTube (Phần 17, M20): đồng bộ tên, đường dẫn, người đăng ký, số video, trạng thái xác minh; bật tối đa 10 kênh
- Tải video lên YouTube: chỉ thành phẩm video đã duyệt, kiểm định không lỗi. Video thường hoặc Shorts (dọc hoặc vuông, tối đa 3 phút), tiêu đề (100 ký tự, không `<` `>`), mô tả (5.000 byte), thẻ (500 ký tự), danh mục, chế độ hiển thị, câu hỏi “dành cho trẻ em” (bắt buộc), khai báo nội dung AI giống thật, ảnh bìa từ thành phẩm ảnh đã duyệt (JPEG/PNG, 2 MB). Kiểm tra hạn mức còn đủ trước khi xếp hàng; mỗi phiên bản một lần mỗi kênh
- Bộ tải lên chạy mỗi 30 giây dùng resumable upload của YouTube: phiên tải lên được niêm phong; mất kết nối thì hỏi YouTube đã nhận bao nhiêu byte và gửi tiếp phần còn lại, không tạo video thứ hai. Sau khi tải xong đặt ảnh bìa (YouTube từ chối thì chỉ cảnh báo) rồi chờ YouTube xử lý tới 60 phút; YouTube từ chối thì báo lỗi kèm lý do
- Hẹn giờ: video được tải lên ngay ở chế độ riêng tư với `publishAt`, YouTube tự công khai đúng giờ nên máy không cần bật lúc đó. Chỉ cho video Công khai và dự án đã được YouTube xét duyệt. Dự án chưa xét duyệt: MARIS tải lên ở chế độ Riêng tư và nói rõ, không giả vờ đăng công khai (đặc tả Phần 17)
- Web: trang `/google` (Trung tâm Google: OAuth client, tài khoản, kênh, hạn mức hôm nay, lượt gọi), `/google/callback`, `/youtube` (Video YouTube: trạng thái, phần trăm đã tải, cảnh báo, Thử lại, Hủy); khung “Đăng lên YouTube” trong chi tiết thành phẩm video; mục M18 Google và M20 YouTube trên thanh bên
- Giới hạn: chưa đọc phân tích video (lượt xem, thời gian xem), chưa quản lý bình luận YouTube, chưa sửa video đã đăng, chưa có danh sách phát; Google Ads, Analytics, Search Console, Merchant Center ở các sprint sau của Giai đoạn 8

## Sprint 25 – Trung tâm quảng cáo và phân tích chi tiêu (Giai đoạn 7, đã merge)

- Migration `0025`: `meta.ad_objects` (chiến dịch, nhóm quảng cáo, quảng cáo), `meta.ad_insights` (số liệu theo ngày của từng chiến dịch), `meta.ad_changes` (mọi thay đổi gửi Meta, ai yêu cầu, ai duyệt); cột `ads_synced_at`, `ads_structure_at`, `ads_daily_cap`, `ads_error` của `meta.assets`. Quyền `ads.read`, `ads.manage` (chủ, quản trị, quản lý), `ads.approve` (chủ, quản trị)
- Đọc quảng cáo (đặc tả Phần 14, 15): mỗi phút một tài khoản quảng cáo tới hạn, mỗi tài khoản `META_ADS_POLL_MIN` phút (mặc định 30) theo vòng quay, qua API Governor nhóm `ads_insights` ưu tiên nền. Chiến dịch, nhóm quảng cáo, quảng cáo đọc mỗi 3 giờ hoặc khi số liệu có chiến dịch mới; số liệu theo ngày lần đầu 30 ngày, sau đó 3 ngày gần nhất (Meta còn sửa số mấy ngày gần). Ngày tính theo múi giờ của tài khoản; ngân sách theo đơn vị của Meta (VND nguyên đồng, USD theo cent). Nút “Đọc Meta ngay”
- Phân tích (đặc tả Phần 19, M23): chi tiêu, hiển thị, nhấp, CTR, CPC, CPM, kết quả (mua + lead + cuộc trò chuyện Messenger), CPA, giá trị mua và ROAS theo Meta báo cáo (ghi rõ không phải doanh thu thực nhận); một lượt mua Meta báo dưới nhiều tên chỉ tính một lần. Chọn 7, 14, 30 ngày, từng tài khoản; biểu đồ chi tiêu theo ngày; so sánh chiến dịch; chi tiết chiến dịch với nhóm quảng cáo và quảng cáo
- Cảnh báo và gợi ý (chỉ báo, không tự sửa): tài khoản không hoạt động, quảng cáo bị Meta từ chối, chi tiêu hôm nay hơn 1,5 lần mức thường, CPA 3 ngày gần đây tăng hơn 1,5 lần, chi 7 ngày ≥ 50 lượt nhấp mà chưa có kết quả, CTR dưới 0,5%, chiến dịch bật mà không hiển thị
- Quản lý (nhóm `ads_manage`, token người dùng): tạm dừng, bật lại, đổi ngân sách hằng ngày của chiến dịch hoặc nhóm quảng cáo. Tạm dừng và giảm ngân sách gửi ngay (tạm dừng ưu tiên thiết yếu). Giới hạn ngân sách hằng ngày mỗi tài khoản (`ads.approve`): tăng vượt giới hạn, hoặc bật lại mục có ngân sách vượt giới hạn, chờ duyệt; chưa đặt giới hạn thì mọi lần tăng và bật lại đều chờ duyệt. Người yêu cầu rút lại được; mỗi mục chỉ một thay đổi đang mở mỗi loại. Quảng cáo bị Meta từ chối không bật lại được từ MARIS. Meta từ chối thì ghi “Lỗi” kèm lý do, không thử lại
- Audit: yêu cầu, duyệt, từ chối, rút, áp dụng, lỗi, đổi giới hạn
- Web: trang `/ads` (M23 Trung tâm quảng cáo) trên thanh bên mục Bán hàng
- Giới hạn: chưa tạo chiến dịch hay quảng cáo mới, chưa sửa đối tượng hay nội dung quảng cáo, chưa đổi ngân sách trọn đời; số liệu theo chiến dịch (chưa theo từng quảng cáo, độ tuổi, vị trí); chưa có Google Ads, TikTok Ads (Giai đoạn 8); chưa đối chiếu với doanh thu thật (Giai đoạn 9)
- Sửa sau khi thử thật: cảnh báo “bị Meta từ chối” chỉ tính quảng cáo của chiến dịch đang bật trong tài khoản đang hoạt động, gộp một dòng mỗi chiến dịch; danh sách tài khoản giữ đủ khi đang chọn một tài khoản (bấm lại để bỏ chọn)
- [Báo cáo nghiệm thu Giai đoạn 7](docs/phases/phase-7-meta-platform.md)

## Sprint 24 – CRM và Lead Ads (Giai đoạn 7, đã merge)

- Migration `0024`: schema `crm` với `contacts` (khách hàng) và `activities` (lịch sử chăm sóc, chỉ thêm, không sửa); `meta.lead_forms`, `meta.leads`; cột `meta.threads.contact_id`, `meta.assets.leads_synced_at`. Quyền `crm.read`, `crm.manage` (cả 4 vai trò). Meta App xin thêm quyền `pages_manage_ads` (cùng `leads_retrieval`) để đọc biểu mẫu
- Khách hàng (M25, đặc tả Phần 20): tên, số điện thoại, email, nguồn (Lead Ads, Messenger, tin nhắn Instagram, bình luận, nhập tay), giai đoạn Mới → Đã liên hệ → Có nhu cầu → Đã mua / Không mua (kèm lý do), người phụ trách, nhãn, giá trị dự kiến, ghi chú. Mỗi số điện thoại (chuẩn hóa `+84 912…` = `0912…`) hoặc email chỉ thuộc một khách đang mở; nhập trùng bị từ chối và chỉ ra khách đã có. Lưu trữ thay vì xóa
- Lead Ads: nhận lead qua webhook `leadgen` (đăng ký cùng nút “Bật webhook cho các Page”) và tự đọc dự phòng mỗi `META_LEADS_POLL_MIN` phút (mặc định 15, thưa gấp 4 khi webhook đang chạy), mỗi lượt một Page, qua API Governor. Mỗi lead lưu một lần; lead cùng số điện thoại hoặc email ghép vào cùng khách hàng, còn thiếu email hay số thì bổ sung. Bật/tắt nhận lead từng biểu mẫu; nút “Đọc lead ngay”
- Hộp thư: nút “Lưu vào CRM” tạo khách hàng từ hội thoại (giữ người đang nhận xử lý làm người phụ trách) hoặc gắn vào khách đã có; hội thoại hiện tên khách hàng CRM
- Audit ghi mọi thay đổi nhưng không ghi tên, số điện thoại, email hay câu trả lời của khách
- Web: trang `/crm` (CRM và bán hàng): ô đếm theo giai đoạn, danh sách lọc theo nguồn, người phụ trách, tìm theo tên, số, email, nhãn; chi tiết khách với lịch sử chăm sóc, hội thoại, lead; tab Lead Ads (biểu mẫu, danh sách lead và câu trả lời, cảnh báo thiếu quyền)
- Giới hạn: chưa xuất hay nhập tệp Excel/CSV, chưa gộp hai khách hàng trùng có sẵn, chưa tự giao lead cho nhân viên, chưa gửi lead sang Shopify/POSCake (Giai đoạn 8); chưa đọc quảng cáo và chi tiêu (Sprint 25)

## Sprint 23 – Hộp thư bình luận và tin nhắn (Giai đoạn 7, đã merge)

- Migration `0023`: `meta.threads` (hội thoại), `meta.messages` (mã Meta duy nhất mỗi tenant, chống trùng), `meta.webhook_events` (mỗi sự kiện một lần, không lưu nội dung), cột webhook của `meta.apps`, `ai.provider_calls.meta_thread_id`. Quyền `inbox.read`, `inbox.reply` (cả 4 vai trò)
- Webhook Meta (đặc tả Phần 15 “Webhook First”, Phần 26 kiểm tra chữ ký): `GET/POST /api/v1/meta/webhook/:tenantId`, xác minh bằng mã riêng của tenant, mỗi lần gửi kiểm `X-Hub-Signature-256` bằng App Secret trên đúng byte nhận được. Nhận Messenger, tin nhắn Instagram, bình luận Page (feed) và Instagram (comments); echo của chính Page được ghi là tin của cửa hàng
- Đọc dự phòng khi webhook im lặng quá 1 giờ (máy không có địa chỉ công khai): mỗi phút xoay vòng 2 Page/tài khoản mỗi tenant, mỗi tài khoản cách nhau `META_INBOX_POLL_MIN` phút (mặc định 15), qua API Governor nhóm `sync` ưu tiên nền. Nút “Đọc tin mới ngay” và “Bật webhook cho các Page” (`subscribed_apps`)
- Trả lời dưới tên Page qua API Governor nhóm `reply`: Messenger/Instagram chỉ trong 24 giờ sau tin cuối của khách (`messaging_type=RESPONSE`), bình luận trả lời ngay dưới bình luận gốc. Tối đa 400 lượt/ngày/tenant theo giờ thị trường; một lần bấm gửi một lần (`clientKey`); Meta từ chối thì không tính, mất kết nối thì tính và đánh dấu “không rõ”, không tự gửi lại
- AI gợi ý trả lời bằng AI Provider của tenant (qua Cost Governor, Dừng khẩn cấp, ghi chi phí): chỉ dùng thông tin trong hội thoại, không bịa giá hay khuyến mãi, đề nghị chuyển nhân viên khi khiếu nại, hoàn tiền hoặc không chắc. AI không tự gửi
- Phân công (Nhận xử lý), đánh dấu xong, tin mới tự mở lại; tên khách Messenger/Instagram hỏi Meta một lần (nhóm `lookup`, cache 1 ngày)
- Web: trang `/inbox` Hộp thư khách hàng (M24); mục Lịch xuất bản (M16) trên thanh bên; khung đăng bài tự cập nhật trạng thái; hướng dẫn Meta App thêm bước “Native or desktop app = Không”
- Giới hạn: chưa ẩn hoặc xóa bình luận, chưa gửi tệp đính kèm, chưa tự trả lời không cần người; CRM và Lead Ads ở Sprint 24

## Sprint 22 – Xuất bản lên Page và Instagram (Giai đoạn 7, đã merge)

- Migration `0022`: bảng `meta.posts` (lịch đăng, trạng thái, số lần thử, bước đã xong, mã bài trên Meta), RLS theo tenant và cho job hệ thống `meta_publisher`. Quyền `meta.publish` (chủ, quản trị, quản lý)
- Chỉ đăng thành phẩm đã duyệt (hoặc đã xuất bản), kiểm định không lỗi, lên Page hoặc Instagram đang bật. Bài chữ thành bài viết trên Page; ảnh thành ảnh trên Page hoặc ảnh Instagram; video thành Reels (3–90 giây) hoặc video thường trên Page, Reels Instagram (3–900 giây). Kiểm tra cỡ tệp, thời lượng, chú thích Instagram (2.200 ký tự, 30 hashtag) trước khi xếp lịch
- Hạn mức: 3 bài mỗi Page hoặc tài khoản mỗi ngày, 60 bài mỗi ngày cho cả doanh nghiệp, tính theo ngày ở `META_TIMEZONE` (mặc định giờ Việt Nam), giữ bằng khóa tư vấn. Mỗi phiên bản chỉ một bài cho mỗi nơi (chỉ mục duy nhất)
- Bộ đăng chạy mỗi 30 giây, nhận tối đa 5 bài đến giờ (`FOR UPDATE SKIP LOCKED`, khóa 30 phút), đăng bằng token Page qua API Governor (nhóm `publish`, thiết yếu). Reels Page 3 bước (start, tải lên `rupload`, finish); ảnh Instagram qua ảnh Page ẩn tạm rồi `media` và `media_publish`; Reels Instagram tải lên dạng resumable rồi chờ Meta xử lý. Mỗi bước xong được lưu nên lần chạy sau không làm lại
- Lỗi: Meta báo lỗi tạm thời thì thử lại tối đa 3 lần (5, 10 phút); Governor hoặc Meta yêu cầu dừng thì lùi 15 phút, không tính lần thử, quá 24 giờ thì dừng. Mất kết nối giữa lúc ghi, hoặc tiến trình dừng giữa chừng, thì không tự đăng lại mà chuyển sang lỗi “không rõ” (hàng đợi lỗi) để người kiểm tra rồi Thử lại hoặc Hủy. Mọi bước ghi audit
- Bài đầu tiên đăng xong chuyển thành phẩm sang “đã xuất bản” kèm đường dẫn bài
- Web: khung “Đăng lên Facebook và Instagram” trong Kho thành phẩm (chọn nơi đăng, Reels hay video, chú thích, đăng ngay hoặc hẹn giờ với khung 09:00, 12:00, 20:00); trang `/meta/posts` Lịch đăng bài (lọc trạng thái, Thử lại, Hủy). Hướng dẫn Meta App bổ sung bước Use case và lỗi App Secret
- Giới hạn: chưa sửa hoặc xóa bài đã đăng, chưa đăng album hay story; chưa nhận webhook trạng thái (Sprint 23)

## Sprint 21 – Kết nối Meta và API Governor (Giai đoạn 7, đã merge)

- Migration `0021`: schema `meta` (`apps`, `connections`, `assets`) và `integration.api_calls`, RLS. Quyền `meta.read` (chủ, quản trị, quản lý) và `meta.manage` (chủ, quản trị)
- Trung tâm Meta (M17, đặc tả Phần 14): mỗi doanh nghiệp khai báo Meta App của mình (App ID; App Secret nằm trong Secret Vault, chỉ ghi tên). Đăng nhập bằng hộp thoại OAuth chính thức của Meta (`state` dùng một lần, 10 phút, gắn với người và tenant), đổi sang token dài hạn khoảng 60 ngày. Không dùng cookie, mật khẩu hay trình duyệt giả lập
- Token người dùng và token Page được mã hóa bằng khóa của Secret Vault (AES-256-GCM, gắn với tenant và dòng), không bao giờ trả về trình duyệt. Mỗi lượt gọi kèm `appsecret_proof`
- Một tài khoản Facebook mỗi doanh nghiệp. Đồng bộ Page (kèm Instagram gắn với Page) và tài khoản quảng cáo, đọc từng trang bằng con trỏ (tối đa 3 trang, mỗi trang 100). Bật tối đa 20 Page và 10 tài khoản quảng cáo; tài sản không còn quyền bị tắt và xóa token
- Kiểm tra token và quyền (`debug_token`, `/me/permissions`); chức năng chỉ “sẵn sàng” khi quyền đã được cấp. Ngắt kết nối báo Meta thu hồi quyền và xóa mọi token
- API Governor (Phần 15) cho mọi lượt gọi Meta: ngân sách 24 giờ theo 8 nhóm (tổng 3.000, chỉnh được), nhóm hết phần thì mượn Dự phòng; ngưỡng 75% hoãn việc nền, 85% chỉ việc thiết yếu, 90% tạm dừng. Đọc `X-App-Usage`, `X-Page-Usage`, `X-Ad-Account-Usage`, `X-Business-Use-Case-Usage`; thiếu số liệu thì ghi UNKNOWN hoặc STALE, không đoán. Meta báo giới hạn (mã 4, 17, 32, 613, 80000–80014) thì dừng cả ứng dụng hoặc nhóm đó đúng thời gian Meta yêu cầu (mặc định 60 phút). Token mất hiệu lực (190) thì đánh dấu kết nối. Cache và gộp lượt đọc trùng (cache lâu hơn khi gần hết hạn mức), thử lại lượt đọc lỗi tạm thời, ngắt mạch sau 5 lỗi trong 1 phút. Mọi lượt gọi và lượt bị từ chối được ghi (chỉ đường dẫn, không có token hay mã)
- Web: `/meta` (Meta App, tài khoản Facebook, chức năng theo quyền, Page/Instagram/tài khoản quảng cáo, hạn mức API, lượt gọi gần đây), `/meta/callback`
- Giới hạn: chưa đăng bài, chưa nhận webhook, chưa đọc quảng cáo (Sprint 22–25). Hàng đợi lỗi (dead letter) và idempotency cho lệnh ghi làm cùng phần xuất bản ở Sprint 22

## Sprint 20 – Dây chuyền kiểm định nội dung (Giai đoạn 6, đã merge)

- Migration `0020`: cột `media_width`, `media_height`, `duration_ms` của `content.item_versions`. Cỡ ảnh (PNG, JPEG, GIF, WebP) và cỡ, thời lượng video MP4/MOV đọc từ 64 KB đầu của tệp khi nhận; video có chỉ mục ở cuối tệp thì để trống
- Kiểm định tự động (đặc tả Phần 12, M30) chạy trên phiên bản hiện tại, không lưu bảng riêng nên luôn khớp với quy tắc mới nhất. Ba mức: lỗi, cảnh báo, thông tin
- Chữ: độ dài và số hashtag theo nền tảng (`PLATFORM_LIMITS`: Instagram 2.200 ký tự, 30 hashtag; TikTok 4.000; YouTube 5.000, 15 hashtag), chỗ chưa điền (`[giá]`, `{{link}}`, TODO) là lỗi. Lời quảng cáo rủi ro theo Luật Quảng cáo và chính sách quảng cáo của nền tảng (“nhất”, “số 1”, “cam kết”, chữa bệnh, giảm cân, trắng da, an toàn tuyệt đối, và tiếng Anh), viết hoa quá nhiều, “!!!”, ngôn ngữ không khớp là cảnh báo
- Tệp: sai loại tệp, ảnh cạnh ngắn dưới 320 px, video dưới 540p, dưới 1 giây hay dài hơn giới hạn nền tảng là lỗi; ảnh dưới 1080 px, video dưới 720p, tỉ lệ khung không hợp nền tảng là cảnh báo; chưa đọc được cỡ hay thời lượng là thông tin
- Lỗi chặn Gửi duyệt (`409 CONTENT_QA_FAILED`) và Duyệt (nằm trong “Chưa duyệt được”). Audit `content.item.submitted` và `content.item.approved` ghi `qa: {status, codes}`
- `GET /content/items/:id` trả `qa`; danh sách trả `qaStatus`; phiên bản trả `media` (cỡ, thời lượng)
- Web: Kho thành phẩm có cột “Kiểm định” (Đạt, Cần xem lại, Chưa đạt) và phần “Kiểm định tự động” trong chi tiết; nút Gửi duyệt tắt khi chưa đạt
- Sửa test Sprint 18: ảnh mẫu đổi từ 1×1 sang 1080×1080 vì ảnh 1×1 nay bị kiểm định chặn
- Giới hạn: chỉ dựa trên quy tắc, có thể báo nhầm hoặc bỏ sót; chưa kiểm định bằng AI, chưa đọc chữ trên ảnh hay lời trong video
- [Báo cáo nghiệm thu Giai đoạn 6](docs/phases/phase-6-content-factory.md)

## Sprint 19 – Xử lý video bằng FFmpeg và giọng đọc AI (Giai đoạn 6, đã merge)

- Migration `0019`: cột `ai.provider_calls.content_item_id` (chi phí giọng đọc gắn với mục văn bản được đọc); chỉ mục việc `media.video` theo video gốc
- Giọng đọc AI (đặc tả Phần 12): `POST /api/v1/content/items/:id/voiceover` (`content.generate`) đọc phiên bản hiện tại của một mục văn bản (tối đa 4.096 ký tự) bằng giọng OpenAI (`gpt-4o-mini-tts`), qua AI Provider loại OpenAI đang bật, Dừng khẩn cấp và ngân sách AI; ghi vào `ai.provider_calls` và audit `content.voiceover.created`
- Sáu giọng: nữ (Nova sôi nổi, Coral ấm áp, Shimmer nhẹ nhàng) và nam (Onyx trầm chắc, Ash nam trẻ tự tin, Echo rõ ràng). Chế độ Tự động luân phiên nữ và nam, không dùng một giọng cho mọi video. Chỉnh được tốc độ (0,5–2×) và phong cách đọc; tiếng Việt và tiếng Anh có phong cách mặc định riêng
- Kết quả là một thành phẩm Âm thanh (bản nháp), “chuyển thể từ” mục văn bản, mang theo nguồn gốc của phiên bản được đọc
- Loại việc Worker mới `media.video`: cắt đoạn, đổi tỉ lệ khung hình (vuông 1:1, dọc 4:5, dọc 9:16, ngang 16:9, giữ khung gốc tối đa 4K), cắt cho vừa khung hoặc giữ trọn hình trên nền màu, giảm nhiễu, tăng nét, gắn logo, lồng giọng đọc (trộn với tiếng gốc nhỏ lại hoặc thay hẳn), làm ảnh bìa từ một khung hình; H.264 + AAC, bỏ metadata
- `POST /api/v1/content/assets/:id/process-video` (`content.manage`): chỉ cho video đã tải lên, không lưu trữ, không bị đánh dấu “Không được dùng”, tối đa 4 GB; logo phải là ảnh; giọng đọc phải là mục âm thanh có tệp, chưa bị từ chối hay lưu trữ (giữ đúng phiên bản lúc giao việc)
- Worker tải video, logo và giọng đọc của việc mình đang chạy (`GET /agent/jobs/:id/files/:assetId`, `GET /agent/jobs/:id/items/:itemId`) ra tệp tạm, gửi từng video và ảnh bìa lên (`preset=cover`). Máy chủ chỉ nhận video cho các tỉ lệ, ảnh cho ảnh bìa
- Mỗi tỉ lệ thành một thành phẩm Video (bản nháp), ảnh bìa thành một thành phẩm Hình ảnh; phiên bản ghi đoạn cắt, giọng đọc, logo, giảm nhiễu và máy làm
- MARIS Worker 0.19: tìm FFmpeg trên PATH hoặc `FFMPEG_PATH`, tự báo nhận việc video khi FFmpeg chạy được (có libx264); báo tiến độ theo phần trăm, dừng FFmpeg khi hủy
- Web: Kho nội dung gốc, chọn một video, phần “Xử lý video”; Kho thành phẩm, mục văn bản có phần “Giọng đọc AI”. Sửa: ô “Phiên bản mới” không còn giữ chữ của mục mở trước
- Giới hạn: chưa ghép nhiều đoạn video, chưa có phụ đề tự động, nhạc nền, AI tạo video; giá giọng đọc là ước tính theo số ký tự

## Sprint 18 – Xử lý ảnh trên Media Worker (Giai đoạn 6, đã merge)

- Migration `0018`: bảng `content.media_outputs` (RLS, mỗi việc và mỗi cỡ ảnh một kết quả); cột `content.item_versions.worker_job_id`
- Loại việc Worker mới `media.image` (đặc tả Phần 13 và 26): chuẩn hóa kích thước theo nền tảng (vuông 1:1, dọc 4:5, dọc 9:16 cho Story/Reels/TikTok, ngang 16:9, thumbnail YouTube 1280×720, giữ cỡ gốc), cắt theo phần chính của ảnh hoặc giữ trọn ảnh trên nền màu, gắn logo (vị trí, cỡ, độ đậm, cách mép), cân chỉnh ánh sáng nhẹ, tăng độ nét, xuất JPEG/WebP/PNG
- `POST /api/v1/content/assets/:id/process-image` (`content.manage`): chỉ cho ảnh đã tải lên, không lưu trữ, không bị đánh dấu “Không được dùng”, tối đa 50 MB; logo cũng vậy. `GET .../media-jobs` (danh sách việc và các Worker xử lý được), `POST /content/media-jobs/:id/cancel`
- Việc `media.image` chỉ tạo được từ kho nội dung (tạo hoặc chạy lại ở màn hình Việc của Worker bị từ chối `JOB_KIND_INTERNAL`)
- Worker chỉ tải được đúng ảnh và logo của việc mình đang chạy (`GET /agent/jobs/:id/files/:assetId`) và gửi kết quả (`POST /agent/jobs/:id/outputs?preset=`). Máy chủ nhận dạng lại tệp, chỉ nhận ảnh; gửi lại cùng cỡ trả về thành phẩm đã tạo
- Mỗi cỡ ảnh thành một thành phẩm loại Hình ảnh (bản nháp) có phiên bản 1 ghi nguồn gốc (ảnh gốc, logo), việc Worker và máy làm; duyệt như mọi thành phẩm
- MARIS Worker 0.18: dùng thư viện `sharp`, tự báo nhận việc xử lý ảnh khi thư viện chạy được; xoay ảnh theo EXIF, bỏ thông tin vị trí và metadata, từ chối SVG; giới hạn 100 megapixel
- Web: Kho nội dung gốc, chọn một ảnh, phần “Xử lý ảnh” (cỡ ảnh, logo, chỉnh ảnh, định dạng, thư mục, máy xử lý, danh sách việc và liên kết tới thành phẩm). Phiên bản ghi “do Media Worker xử lý”
- Giới hạn: chưa tách nền, thay nền, dịch chữ trên ảnh (cần AI hình ảnh); chưa xử lý hàng loạt nhiều ảnh một lần

## Sprint 17 – AI viết nội dung (Giai đoạn 6, đã merge)

- Migration `0017`: quyền `content.generate` (chủ, quản trị, quản lý); bảng `content.generations` (RLS); cột `content.items.variant_of` và `ai.tasks.content_item_id`
- AI viết phiên bản mới cho một thành phẩm (M13, đặc tả Phần 13): `POST /api/v1/content/items/:id/generate` với thông tin sản phẩm, văn bản tham khảo, yêu cầu thêm, giọng văn và ngân sách (mặc định 0,2 USD, tối đa 2 USD)
- Chỉ dùng thông tin sản phẩm đã xác minh: chọn thông tin chưa xác minh bị từ chối (`CONTENT_FACTS_UNVERIFIED`). Văn bản tham khảo “không được dùng” bị từ chối; tệp (PDF, video) chưa đọc được
- Mỗi lần viết là một việc AI đã duyệt sẵn bởi người yêu cầu, chạy qua AI Router (dự phòng khi AI chính lỗi), ngân sách, Dừng khẩn cấp và audit như mọi việc AI. Mỗi thành phẩm chỉ một lần viết cùng lúc; hủy được giữa chừng
- Hướng dẫn theo nền tảng: bài Facebook, chú thích Instagram, kịch bản TikTok/Reels, tiêu đề và mô tả YouTube, quảng cáo Google (tiêu đề 30, mô tả 90 ký tự), blog SEO, mô tả sản phẩm Shopify, email; quảng cáo Meta khi loại là Nội dung quảng cáo
- Kiểm tra sau khi viết: con số không có trong thông tin sản phẩm hoặc yêu cầu, và lời quảng cáo cần căn cứ (“tốt nhất”, “số 1”, “cam kết”, “chính hãng”…) bị ghi thành cảnh báo. Bản AI có cảnh báo không duyệt được cho tới khi người sửa và lưu phiên bản mới
- Kết quả là phiên bản mới (bản nháp), ghi việc AI, nguồn gốc, chi phí; luôn cần người duyệt
- Bản ngôn ngữ, thị trường hoặc nền tảng khác: `POST /api/v1/content/items/:id/variants` tạo thành phẩm mới liên kết với bản gốc, AI bản địa hóa (tiếng Việt ↔ tiếng Anh) hoặc chuyển thể từ chữ hiện tại và cùng thông tin sản phẩm
- Web: ở Kho thành phẩm, phần “AI viết phiên bản mới”, “Các lần AI viết” (tiến độ, chi phí, cảnh báo, Hủy) và “Bản ngôn ngữ hoặc nền tảng khác”
- Giới hạn: AI chưa đọc PDF hay video làm tài liệu; kiểm tra số liệu dựa trên so khớp chữ số, nên có thể báo nhầm (người sửa là xong); chưa tự tạo hàng loạt nhiều bản một lần

## Sprint 16 – Kho nội dung gốc và Kho thành phẩm (Giai đoạn 6, đã merge)

- Migration `0016`: schema `content` với `folders`, `assets` (nội dung gốc), `items` (thành phẩm), `item_versions` (RLS). Quyền `content.read` (mọi vai trò), `content.manage` (chủ, quản trị, quản lý), `content.approve` (chủ, quản trị)
- Kho nội dung gốc (M09, đặc tả Phần 11): video, ảnh, âm thanh, tài liệu tải lên; văn bản, tham khảo, thông tin sản phẩm (tên, SKU, giá, thông số) nhập tay. Mỗi mục ghi nguồn, quyền sử dụng (của doanh nghiệp, có giấy phép, được cho phép, chưa rõ, không được dùng), chủ sở hữu, hạn quyền, tag, thư mục
- Không ghi đè bản gốc: chỉ sửa được mô tả, thư mục, tag và quyền; trigger trong database chặn mọi thay đổi tệp, nội dung, thông tin sản phẩm. Lưu trữ thay vì xóa
- Tải tệp lớn: truyền thẳng xuống đĩa (mặc định tối đa 2 GB, `CONTENT_MAX_MB`), băm SHA-256 khi ghi, nhận dạng loại từ nội dung tệp. Trùng nội dung (cùng SHA-256) bị từ chối và chỉ ra bản đã có
- Xác minh thông tin sản phẩm (người có `content.approve`), để AI ở Sprint 17 chỉ dùng thông tin đã xác minh
- Kho thành phẩm (M10): loại, ngôn ngữ, thị trường, nền tảng. Mỗi lần sửa là phiên bản mới (văn bản hoặc tệp), phiên bản cũ giữ nguyên (chỉ cho INSERT). Mỗi phiên bản ghi nội dung gốc đã dùng, Skill (kèm phiên bản Skill), lượt Workflow, việc AI, người tạo
- Quy trình: Bản nháp → Chờ duyệt → Đã duyệt → Đã xuất bản (kèm đường dẫn), hoặc Bị từ chối, Lưu trữ. Không duyệt được khi một nguồn chưa rõ quyền, không được dùng hay hết hạn quyền. Sửa sau khi duyệt thì trở về bản nháp. Đã xuất bản thì khóa
- Tìm kiếm theo tên, mô tả, tag; lọc theo loại, quyền, thư mục, trạng thái, nền tảng; tra ngược thành phẩm nào dùng một nội dung gốc
- Tải về luôn kèm `Content-Security-Policy: sandbox` và `nosniff`; chỉ ảnh, video, âm thanh được xem ngay trong trang
- Web: `/content` (Kho nội dung gốc), `/content/items` (Kho thành phẩm)
- Giám sát: hàng đợi sự kiện `maris-events` (lưu cho dịch vụ sau, chưa có nơi nhận) không còn bị tính là ùn
- Giới hạn: chưa có AI viết nội dung (Sprint 17), chưa xử lý ảnh/video (Sprint 18–19), chưa nhập từ Connector tự động; lưu trữ trên đĩa máy chủ (S3/MinIO sau)

## Sprint 15 – Sandbox chạy mã và giám sát hệ thống (Giai đoạn 5, đã merge)

- Migration `0015`: quyền `infra.code` (“chạy mã”), chỉ cấp sẵn cho owner và administrator
- Loại việc `code.run`: chạy Python 3.12 hoặc Node.js 22. Mã tối đa 50.000 ký tự, stdin tối đa 10.000, thời gian tối đa 600 giây (mặc định 120)
- Ba lớp chặn: người giao phải có `infra.code` (cả khi Giao lại); máy chủ luôn ép việc về loại máy Code Runner và chỉ giao `code.run` cho thiết bị loại `code_runner`, dù Worker khác tự báo làm được; Worker chỉ nhận chạy mã khi chủ máy chạy `pnpm worker run --allow-code` và Docker đang chạy
- Sandbox: mỗi lần chạy một container Docker mới, xóa ngay sau khi xong: `--network none`, hệ thống file chỉ đọc (chỉ `/tmp` 64 MB trong RAM), RAM 256 MB không swap, 1 CPU, 64 tiến trình, bỏ mọi capability, `no-new-privileges`, người dùng 65534. Mã và stdin đi qua stdin, không nằm trên dòng lệnh. Quá giờ hay bị hủy thì `docker kill`
- Kết quả: mã thoát, thời gian, stdout và stderr (mỗi thứ tối đa 32 KB). Quá giờ là lỗi `CODE_TIMEOUT` nhưng vẫn giữ phần đã in ra. Audit ghi ngôn ngữ, số ký tự và SHA-256 của mã
- Giám sát hệ thống `GET /api/v1/system/monitor` (`infra.read`): máy chủ API (thời gian chạy, bộ nhớ), PostgreSQL (độ trễ, dung lượng, số kết nối), Redis (độ trễ, bộ nhớ), 5 hàng đợi BullMQ, sự kiện outbox tồn, hoạt động 24 giờ (gọi AI và tỉ lệ lỗi, việc AI, Workflow, Connector, việc Worker lỗi), thiết bị, 15 lỗi gần nhất. Máy chủ tự xếp từng mục Ổn định / Cần chú ý / Có lỗi. Mỗi phép đo có giới hạn thời gian nên Redis chết không làm treo trang
- Web: trang `/system` (M37 “Giám sát hệ thống”, tự làm mới mỗi 15 giây); trang Việc của Worker có ô chạy mã (chọn ngôn ngữ, mã mẫu, stdin, giới hạn thời gian) và hiển thị stdout/stderr
- Worker 0.15.0: `run --allow-code`, tự tải ảnh `python:3.12-alpine`, `node:22-alpine` lúc khởi động
- Giới hạn: chưa cài thư viện ngoài (pip/npm) trong sandbox, chưa nối Plugin hay bước Workflow với sandbox (Code Runner đầy đủ và AI Studio thuộc Giai đoạn 10); giám sát chưa gửi cảnh báo ra ngoài (email, Telegram)

## Sprint 14 – Giao việc cho Worker (Giai đoạn 5, đã merge)

- Migration `0014`: `infra.worker_jobs`, `infra.worker_job_logs` (RLS); thiết bị có thêm `max_jobs` (số việc chạy cùng lúc) và `capabilities` (loại việc Worker báo làm được)
- Loại việc cố định, cài sẵn trong chương trình Worker, không có loại nào chạy lệnh shell hay mã từ máy chủ: Kiểm tra máy (`diagnostics`), AI cục bộ qua Ollama trên chính máy đó (`ollama.generate`, địa chỉ cố định 127.0.0.1:11434), Việc thử (`test.wait`). Ô nhập được kiểm tra ở cả máy chủ và Worker
- Phân việc: Worker hỏi việc mỗi 5 giây (`POST /agent/jobs/claim`). Chỉ nhận khi thiết bị đang hoạt động, chưa đủ `max_jobs`, không có cảnh báo RAM hay ổ đĩa, có GPU mát nếu việc cần GPU, đủ RAM trống, đúng loại việc, đúng máy hoặc loại máy nếu có chỉ định. Ưu tiên cao trước, rồi việc cũ trước. `FOR UPDATE SKIP LOCKED` nên hai Worker không nhận trùng
- Thuê việc 60 giây, gia hạn mỗi lần báo tiến độ (10 giây một lần). Hết hạn thì việc về hàng đợi cho Worker khác (máy vừa mất việc chỉ nhận lại sau 60 giây), tối đa `max_attempts` lần rồi báo lỗi `WORKER_LOST`. Quá `timeout_sec` thì lỗi `JOB_TIMEOUT` và Worker được bảo dừng. Thu hồi hay xóa thiết bị thì việc đang chạy về hàng đợi ngay. Việc dọn này chạy mỗi khi Worker hỏi việc hoặc có người mở danh sách, không cần tiến trình nền
- Hủy (việc chờ dừng ngay, việc đang chạy dừng ở lần báo kế tiếp), Chuyển sang máy khác, Giao lại. Việc lỗi ghi sự kiện cảnh báo của thiết bị. Kết quả tối đa 64 KB. Thao tác của người dùng ghi audit
- Worker 0.14.0: `pnpm worker run` nhận việc (tự nhận ra Ollama), `pnpm worker run --monitor-only` chỉ báo cáo tài nguyên. Ctrl+C trả việc đang chạy về hàng đợi
- Trang `/infra/jobs` (mục M32 “Việc của Worker”): giao việc, tiến độ, máy đang chạy, số lần thử, nhật ký, kết quả (câu trả lời AI hiển thị như văn bản). Trang Hạ tầng thêm cột Việc (đang chạy/tối đa) và chỉnh số việc chạy cùng lúc
- Giới hạn: chưa chạy mã hay lệnh tùy ý (chờ sandbox Sprint 15); chưa nối Workflow với Worker; chưa có “khởi động lại dịch vụ được phép”

## Sprint 13 – Thiết bị và Worker (Giai đoạn 5, đã merge)

- Migration `0013`: schema `infra` với `devices`, `device_metrics`, `device_events` (RLS theo tenant); quyền `infra.read`, `infra.manage` cho owner và administrator
- Loại thiết bị theo đặc tả Phần 26: VPS điều hành trung tâm, máy quản trị, máy nhân viên, GPU Worker, Media Worker, AI Local Worker, Code Runner
- Ghép nối: người quản trị tạo thiết bị và nhận chuỗi ghép nối `maris1.…`, dùng một lần, hết hạn sau 30 phút. Worker đổi chuỗi lấy khóa thiết bị. Chỉ lưu SHA-256 của chuỗi và khóa, so bằng `timingSafeEqual`. Bộ cài không chứa tài khoản quản trị
- Worker (`apps/worker`, lệnh `pnpm worker pair|run|status`): chỉ kết nối ra máy chủ, không mở cổng, không nhận lệnh. Báo CPU, RAM, ổ đĩa, GPU NVIDIA (qua `nvidia-smi` nếu có), nhiệt độ CPU (Linux) mỗi 15 giây. Từ chối `http://` tới máy chủ ngoài mạng nội bộ. Khóa lưu ở `~/.maris-worker/config.json` (chỉ người dùng hiện tại đọc được)
- API Worker không cần phiên đăng nhập: `POST /agent/pair` (10 lần/phút mỗi IP), `POST /agent/heartbeat` với `X-Maris-Device` (240 lần/phút mỗi IP). Câu trả lời chỉ có trạng thái thiết bị
- Trực tuyến khi có nhịp báo trong 45 giây. Cảnh báo: ổ đĩa ≥ 90%, RAM ≥ 95%, GPU ≥ 85°C, CPU ≥ 90°C, mất kết nối. Nhật ký sự kiện: ghép nối, cảnh báo mới, kết nối lại, tạm dừng, thu hồi. Chỉ số giữ 24 giờ
- Tạm dừng / chạy lại (thiết bị tạm dừng vẫn báo nhưng sẽ không nhận việc ở Sprint 14), chuỗi ghép nối mới (khóa cũ hết hiệu lực khi dùng), thu hồi khóa (Worker tự dừng), đổi tên, xóa. Mọi thao tác ghi audit
- Trang `/infra` (mục M31): tình trạng máy chủ MARIS, danh sách thiết bị với CPU/RAM/ổ đĩa/GPU, biểu đồ 60 phút, sự kiện, cảnh báo
- Giới hạn: chưa phân việc cho Worker (Sprint 14), chưa có sandbox chạy mã (Sprint 15); GPU chỉ đọc được NVIDIA; chưa có bộ cài Worker đóng gói sẵn (chạy từ thư mục mã nguồn)

## Sprint 12 – Trung tâm Plugin và Extension SDK (Giai đoạn 4, đã merge)

- Migration `0012`: schema `ext` với `plugins`, `plugin_versions`, `plugin_components`, `trusted_publishers` (RLS theo tenant)
- Plugin (định dạng `maris.plugin/v1`) là một gói Skill, Connector và Workflow với một bản khai đủ các mục đặc tả Phần 23: mã, tên, phiên bản, mô tả, tác giả, quyền, phụ thuộc (khoảng phiên bản `*`, `1.2.3`, `>=1.2.3`, `^1.2.3`), tương thích MARIS, ngân sách tối đa mỗi lần chạy, thời gian tối đa, checksum, chữ ký Ed25519 và bộ bài kiểm tra. Ô nhập và kết quả là của từng thành phần
- Quyền của Plugin: `ai.generate_text`, `connector.read`, `connector.write`, `webhook.receive`, `workflow.run`. Plugin phải xin đúng và đủ quyền các thành phần cần; không có quyền chạy mã hay đọc cơ sở dữ liệu
- Cài (`ai.manage`): kiểm tra định dạng, checksum, chữ ký, giới hạn ngân sách và thời gian, chạy bài kiểm tra (không tốn tiền, không gọi ra ngoài), không đè lên Skill/Connector/Workflow không thuộc Plugin. Mọi thành phần vào ở trạng thái tắt
- Kích hoạt (`ai.approve`): kiểm tra lại toàn vẹn, chữ ký theo danh sách khóa tin cậy hiện tại, tương thích, phụ thuộc (đã cài, đúng phiên bản, đang bật), thành phần còn đủ, Secret Vault đủ khóa cho Connector, bài kiểm tra. Plugin chưa có chữ ký tin cậy chỉ bật được khi người duyệt đánh dấu chấp nhận (ghi audit)
- Tạm dừng, Thu hồi (tắt hẳn, chỉ còn gỡ được), Gỡ (xóa cả thành phần; bị chặn khi Plugin khác phụ thuộc), Cập nhật (cài đè bản mới, thành phần bị bỏ trong bản mới bị xóa), Quay về phiên bản cũ, Xuất tệp
- Nhà phát hành tin cậy: thêm khóa công khai Ed25519 (hiện vân tay để so), thôi tin cậy thì các Plugin đang bật do khóa đó ký bị tạm dừng
- Extension SDK `packages/sdk` (`@maris/sdk`): `definePlugin`, `signPlugin`, `verifyPluginSignature`, `checkPlugin`, `generatePublisherKeys` và lệnh `pnpm ext keygen|pack|sign|verify|check`. Hướng dẫn ở `docs/EXTENSION_SDK.md`
- Trang `/plugins` (mục M34): Plugin mẫu “Chăm sóc đánh giá khách hàng”, cài từ tệp, chi tiết quyền, thành phần, kết quả kiểm tra, phiên bản; quản lý nhà phát hành tin cậy
- Giới hạn: Plugin chưa chứa được Agent hay mã chạy (chờ sandbox Giai đoạn 5); chưa có kho Plugin chung và tự cập nhật; bài kiểm tra chỉ chạy thử, không gọi dịch vụ thật

