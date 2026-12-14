# Kiến trúc

Modular Monolith: một ứng dụng NestJS (`apps/api`) chứa mọi module, ranh giới rõ theo thư mục;
một ứng dụng Next.js (`apps/web`) cho Web, Mobile Responsive và Desktop (Tauri bọc cùng mã, Giai đoạn 11).

## Luồng một request có tenant

1. `AuthGuard`: `Authorization: Bearer <token>` → băm SHA-256 → tra `identity.sessions` còn hạn.
2. `TenantGuard`: đọc `X-Tenant-Id`, kiểm tra người dùng là thành viên tenant đó, nạp quyền của vai trò, kiểm tra `@RequirePermission`.
3. Service gọi `DbService.withContext({ userId, tenantId })`: mở transaction, `set_config('app.tenant_id', …, true)` (tương đương SET LOCAL), mọi truy vấn chịu RLS.
4. Thay đổi dữ liệu ghi `security.audit_logs` trong cùng transaction.

## Sự kiện (outbox)

Thay đổi nghiệp vụ ghi một dòng vào `work.outbox_events` trong cùng transaction. `OutboxService` (mỗi giây) chuyển các dòng chưa gửi
sang hàng đợi BullMQ `maris-events` với `jobId` = id sự kiện, rồi đánh dấu đã gửi. Sự kiện có thể đến hơn một lần, nên consumer phải idempotent.
Tên sự kiện: `<module>.<đối tượng>.<quá khứ>`, ví dụ `identity.member.added`, `security.secret.created`.

## AI Gateway (Giai đoạn 3)

`apps/api/src/ai`: mỗi loại nhà cung cấp là một adapter (`adapters.ts`) đổi lịch sử chat chung sang API riêng và đọc stream SSE về
dạng chữ + token. `AiRouterService` thử lần lượt các provider đang bật theo `priority` (provider được chọn cho hội thoại đứng đầu):
lỗi tạm thời (429, 5xx, mạng, timeout) thử lại một lần với backoff rồi chuyển provider; 401/403 chuyển provider ngay; 400 dừng
(không dùng provider khác để né từ chối). Khi đã có chữ gửi tới người dùng thì không chuyển nữa, để không trả lời hai lần.
Circuit breaker lưu trên Redis nên mọi instance API cùng thấy. Key chỉ được giải mã ngay trước lượt gọi và không rời máy chủ.

Gửi tin nhắn: transaction 1 ghi tin người dùng + chỗ trống cho câu trả lời + audit; stream không giữ transaction;
transaction 2 ghi câu trả lời, mọi lượt gọi provider và sự kiện `ai.message.completed`.

System prompt được ghép theo thứ tự cố định (`systemPrompt()` trong `chat.service.ts`): quy tắc an toàn của MARIS → Agent
(vai trò, prompt, tiêu chí) → chế độ chat → bộ nhớ dự án trong thẻ `<project_memory>` → câu nhắc rằng quy tắc đầu luôn ưu tiên.
Prompt của Agent và bộ nhớ là dữ liệu của tenant nên không thể bỏ quy tắc an toàn. Agent và dự án dùng chung trong tenant;
mỗi lần sửa Agent tăng `version` và lưu ảnh chụp cấu hình vào `ai.agent_versions` (chỉ INSERT).

Structured Task (`tasks.service.ts`): duyệt xong thì đưa `{tenantId, taskId, userId người duyệt}` vào BullMQ `maris-tasks`; worker
chạy với ngữ cảnh tenant của người duyệt (RLS vẫn áp dụng), nhận việc bằng cập nhật có điều kiện `queued → running`. Tạm dừng,
hủy và Dừng khẩn cấp đặt cờ Redis (`ai:task:abort:<id>`, `ai:estop:<tenant>`), `ControlService.watch` kiểm tra mỗi 0,5 giây và
ngắt lời gọi AI. Bảng `ai.controls` là nguồn sự thật cho Dừng khẩn cấp; cờ Redis chỉ đặt sau khi transaction đã commit.
Cost Governor đọc chi phí tháng từ `ai.provider_calls` trước mỗi lượt chat và mỗi lần chạy việc.

Model Registry (`models.service.ts`, `applyRegistry`): sau khi xếp thứ tự provider, mỗi ứng viên chưa bị ghim model sẽ đổi sang
model đang bật có khả năng mà chế độ chat cần (`MODE_CAPABILITY`), model tắt bị bỏ, giá của model gắn vào ứng viên và router
dùng giá đó thay giá provider. Thứ tự: `orderCandidates` → `applyRegistry` → `CostGovernor.filter`.

Hội đồng AI (`council.service.ts`): hàng đợi `maris-council`. Mỗi bước (trả lời, phản biện, tổng hợp) lấy lại ứng viên của từng
thành viên (provider còn bật, registry, ngân sách), gọi router song song với một ứng viên mỗi thành viên (bước tổng hợp dùng các
thành viên làm dự phòng), ghi `ai.council_turns` và `ai.provider_calls` (`council_id`). Chi phí cộng dồn bằng SQL vì các lượt
chạy song song. Câu trả lời của AI khác được đưa vào trong thẻ `<answer>`/`<critique>` (đã lọc thẻ) như dữ liệu, không như lệnh.

Tệp (`files.service.ts`, `apps/api/src/files`): `POST /ai/files` nhận thân request thô (`application/octet-stream`, tên trong
`X-File-Name`), đọc tới giới hạn rồi `detectType` đoán loại từ nội dung. Byte ghi vào `LocalFileStorage` (ghi tệp tạm rồi đổi
tên; khóa chỉ được là `<uuid>/<uuid>`), hàng `ai.files` và audit ghi trong một transaction; transaction lỗi thì xóa byte. Khi gửi
tin, `FilesService.attach` (trong transaction 1) kiểm tra tệp thuộc người gửi, gắn tệp vào tin nhắn và tạo phần thêm cho lượt
người dùng: văn bản trong `<attached_file>`, ảnh thành `ChatTurn.images` mà mỗi adapter đổi sang dạng ảnh của nhà cung cấp. Tin
nhắn lưu trong DB chỉ giữ chữ người dùng gõ.

AI Tổng điều hành (`plans.service.ts`): hàng đợi `maris-plans` với hai loại việc. `plan`: gửi mục tiêu (trong `<goal>`) và danh
sách Agent đang bật kèm mức quyền (trong `<agents>`), yêu cầu trả JSON; `parsePlan` kiểm tra bằng Zod, đối chiếu Agent thật và
mức quyền (`levelAtLeast`), thu ngân sách cho vừa tổng. Không có gì chạy từ kế hoạch: `accept` tạo các công việc `pending` qua
`TasksService.insert` trong một transaction (cập nhật có điều kiện `proposed → accepted` chống tạo trùng). `report`: khi mọi việc đã
kết thúc, gửi kết quả từng việc trong `<task_result>`. Mức quyền Agent chỉ đổi qua `PATCH /ai/agents/:id` (`ai.manage`) và được
kiểm tra lại khi công việc chạy.

Skill (`skills.service.ts`, Giai đoạn 4): bản ghi khai báo trong `ai.skills`, không có mã chạy. `run` kiểm tra ô nhập
(`checkInputs`), dựng lời nhắc với từng giá trị bọc trong `<skill_input>` (`skillPrompt`) rồi tạo công việc `pending` qua
`TasksService.insert`, kèm `skill_id`, `skill_version`, lời nhắc và `timeout_sec`; khi chạy, bộ đếm giờ hủy lệnh gọi AI và ghi
`TASK_TIMEOUT`. Checksum là SHA-256 của `canonicalJson` (khóa sắp xếp) phần thân manifest không gồm `checksum`; `import`
kiểm tra Zod, quyền (`ai.generate_text`), phụ thuộc rỗng và checksum, rồi lưu Skill ở trạng thái `paused`.

Workflow (`apps/api/src/workflows`, Giai đoạn 4): định nghĩa ở `work.workflow_definitions`, các bước ở `work.workflow_versions`
(mỗi lần lưu một bản, lần chạy giữ phiên bản lúc bắt đầu). `WorkflowRunsService.advance` chạy trên hàng đợi `maris-workflows`,
khóa dòng lần chạy (`FOR UPDATE`) rồi đi qua các bước cho tới khi phải chờ: bước AI/Skill tạo công việc đã duyệt sẵn
(`TasksService.insert` với `approvedBy` = người bắt đầu) và chờ; `TasksService.onFinished` báo khi công việc kết thúc để chạy tiếp.
Bước Duyệt đặt trạng thái `waiting_approval`; bước Chờ dùng job trễ của BullMQ. `steps_taken` so với `maxSteps` chặn vòng lặp,
`budget_usd` chặn chi phí. Điểm lưu ghi `{nodeId, outputs}` để `restore` chạy tiếp mà không làm lại các bước trước.
`simulate` (chạy thử) là hàm thuần, không ghi gì.

Connector (`apps/api/src/connectors`, Giai đoạn 4): khai báo ở `integration.connectors` (địa chỉ, `auth` trỏ tên secret, danh sách
thao tác). `buildRequest` là hàm thuần dựng yêu cầu từ thao tác và ô nhập; `connectorRequest` gửi bằng `node:http(s)` với `lookup`
riêng từ chối địa chỉ nội bộ lúc kết nối, không theo redirect, có hạn giờ và giới hạn dung lượng. Mỗi lần gọi có một dòng
`connector_calls` (`pending` → `ok`/`failed`): `prepare` ghi dòng trong transaction, `execute` gọi ra ngoài **sau** khi transaction
đóng rồi ghi kết quả và audit. Bước Connector của Workflow chờ với `wait = {kind:'connector', callId}`; khi gọi xong, run được
xếp lại hàng đợi. Webhook vào (`workflows/webhook-intake.ts`) không có phiên đăng nhập: mã `X-Maris-Token` so khớp SHA-256
bằng `timingSafeEqual`, rồi `WorkflowRunsService.start` chạy dưới tên người đã kích hoạt Connector.

Plugin (`apps/api/src/plugins`, Giai đoạn 4): một tệp `maris.plugin/v1` gói Skill, Connector và Workflow. `PluginsService.installIn`
chạy trong **một** transaction: kiểm tra checksum và chữ ký bằng `@maris/sdk`, chạy bài kiểm tra (`plugin-tests.ts`, hàm thuần dùng
`checkInputs`, `buildRequest`, `simulate`), rồi gọi `importIn` của từng service (cùng kiểm tra như khi nhập tệp lẻ) và ghi
`ext.plugin_components`. Kích hoạt gọi `setStatusIn`/`activateIn` của từng thành phần. Plugin không có mã chạy, nên không cần
sandbox; Plugin chạy mã sẽ đợi Giai đoạn 5. `packages/sdk` dùng chung cho API và người làm Plugin (lệnh `pnpm ext`).

Thiết bị và Worker (`apps/api/src/devices`, `apps/worker`, Giai đoạn 5): Worker luôn gọi ra máy chủ (đặc tả Phần 26), không có
kết nối vào máy người dùng. `DeviceAgentController` (`/agent/pair`, `/agent/heartbeat`) không có phiên đăng nhập; tenant lấy từ
chuỗi ghép nối hoặc khóa thiết bị rồi chạy trong `db.withContext({tenantId})`, như Webhook vào. Chuỗi ghép nối và khóa chỉ lưu
SHA-256. Mỗi nhịp báo ghi một dòng `infra.device_metrics`, sinh sự kiện khi có cảnh báo mới hoặc khi kết nối lại, và xóa chỉ số
cũ hơn 24 giờ. Trạng thái trực tuyến tính lúc đọc từ `last_seen_at`, không cần tiến trình nền.

Việc của Worker (`devices/worker-jobs.service.ts`, Sprint 14): Worker kéo việc (`claim`), không có kết nối đẩy vào máy. Mỗi
việc là một loại cố định trong `WORKER_JOB_KINDS`; Worker thực hiện bằng mã của chính nó (`apps/worker/src/jobs.ts`). Nhận việc
dùng `SELECT … FOR UPDATE SKIP LOCKED` và ghi hạn thuê (`lease_expires_at`); báo tiến độ gia hạn. `sweep()` trả việc hết hạn thuê
về hàng đợi hoặc báo lỗi, và dừng việc quá giờ; hàm chạy trong transaction của lần hỏi việc hay lần đọc danh sách kế tiếp.

Sandbox chạy mã (Sprint 15): `code.run` là loại việc duy nhất chạy mã người dùng. Máy chủ kiểm tra quyền `infra.code`, ép
`target_kinds = ['code_runner']` và lọc `code.run` khỏi khả năng của thiết bị không phải Code Runner (lúc nhận nhịp báo và lúc
nhận việc). Worker (`apps/worker/src/sandbox.ts`) gọi `docker run` bằng `spawn` không qua shell, với container không mạng, chỉ
đọc, giới hạn RAM/CPU/tiến trình, không capability, người dùng không đặc quyền. Một chương trình khởi động cố định đọc
`<số byte>\n<mã>` từ stdin rồi chạy mã, phần stdin còn lại để cho chương trình.

Giám sát (`devices/system-monitor.service.ts`, Sprint 15): chỉ đọc, không ghi audit. Phần của cả bản cài (tiến trình API,
PostgreSQL, Redis, hàng đợi BullMQ) đọc qua kết nối chung; phần của tenant (hoạt động, outbox, việc Worker, thiết bị, lỗi gần
đây) đọc trong `withContext` nên RLS áp dụng. `buildChecks()` là hàm thuần biến số liệu thành các mục kiểm tra.

## Kho nội dung (Giai đoạn 6)

`apps/api/src/content` (Sprint 16, đặc tả Phần 11). Tệp gốc và tệp của phiên bản thành phẩm nằm ở
`FILE_STORAGE_DIR/content/<tenant>/<uuid>`, ghi bằng `LocalFileStorage.putStream`: truyền thẳng xuống tệp tạm, băm
SHA-256, giữ 64 KB đầu để nhận dạng loại, rồi mới đổi tên khi bản ghi đã vào database. Kiểm tra trùng dùng
`pg_advisory_xact_lock` theo tenant và SHA-256. `content.assets_keep_original` (trigger) chặn mọi thay đổi bản gốc;
`content.item_versions` chỉ được INSERT. Duyệt kiểm tra quyền sử dụng của mọi nguồn trong phiên bản hiện tại.

AI viết nội dung (Sprint 17, đặc tả Phần 13): `ContentAiService` dựng lời nhắc từ thông tin sản phẩm đã xác minh và
tạo một việc AI (`TasksService.insert` với `content`, duyệt sẵn bởi người yêu cầu), nên dùng chung AI Router, ngân sách,
Dừng khẩn cấp và ghi chi phí. Khi việc xong, `TasksService.onFinished` gọi `ContentAiService.finish`: lưu chữ thành
phiên bản mới (`ai_task_id`) và chạy `factWarnings` so với `content.generations.allowed_text` (thông tin sản phẩm, yêu
cầu, tiêu đề). Cảnh báo của phiên bản hiện tại chặn duyệt. Việc AI viết nội dung không chạy lại được; tạm dừng hay Dừng
khẩn cấp sẽ kết thúc lượt viết.

Xử lý ảnh (Sprint 18): `ContentMediaService` kiểm tra ảnh và logo (loại, quyền, cỡ) rồi tạo việc Worker `media.image`
qua `WorkerJobsService.createIn(..., { internal: true })` trong cùng transaction với audit. Worker (`apps/worker/src/image.ts`,
thư viện sharp) chỉ tải được ảnh và logo ghi trong việc, khi chính máy đó đang chạy việc (`runningJob`), và gửi từng ảnh
kết quả lên `agent/jobs/:id/outputs`. Máy chủ nhận dạng lại tệp, khóa việc (`lockRunningIn`), tạo thành phẩm và phiên bản
có `worker_job_id`, ghi `content.media_outputs` (duy nhất theo việc và cỡ ảnh) và audit, với người tạo việc là người thực
hiện.

Xử lý video (Sprint 19) đi cùng đường đó với việc `media.video`: Worker (`apps/worker/src/video.ts`) gọi FFmpeg/ffprobe
của máy, tải tệp ra thư mục tạm theo luồng, dựng lệnh FFmpeg bằng hàm thuần `videoArgs` (không ghép chuỗi lệnh shell) và
gửi từng video cùng ảnh bìa (`preset=cover`). Giọng đọc lồng vào là một thành phẩm âm thanh; việc ghi `voiceVersion` lúc
giao để Worker chỉ tải đúng phiên bản đó (`agent/jobs/:id/items/:itemId`).

Giọng đọc AI (Sprint 19): `ContentVoiceService` gọi `/audio/speech` của AI Provider loại OpenAI (kiểm tra địa chỉ bằng
`url-guard`, khóa đọc từ Secret Vault, Cost Governor lọc theo ngân sách), ghi `ai.provider_calls` có `content_item_id`,
rồi lưu tệp thành thành phẩm âm thanh chuyển thể từ mục văn bản, cùng audit trong một transaction.

Kiểm định (Sprint 20): `qaReport` trong `content-qa.ts` là hàm thuần, chạy trên phiên bản hiện tại mỗi lần đọc chi tiết,
gửi duyệt và duyệt; không có bảng kết quả nên đổi quy tắc là có hiệu lực ngay. Cỡ và thời lượng tệp do `mediaInfo`
(`files/media-info.ts`) đọc từ 64 KB đầu mà `putStream` đã giữ, lưu vào cột của `item_versions`. Lỗi kiểm định nằm
trong `approvalBlockers` và chặn `submit`; audit ghi `qa: {status, codes}`.



## Trung tâm Meta và API Governor (Giai đoạn 7)

`apps/api/src/meta` (Sprint 21, đặc tả Phần 14–15). `MetaService` giữ Meta App của tenant (`meta.apps`), kết nối Facebook
(`meta.connections`, một kết nối chưa gỡ mỗi tenant) và tài sản (`meta.assets`). Token được niêm phong bằng
`SecretVaultService.sealFor` với dữ liệu gắn kèm `<tenant>:<meta-user|meta-page>:<id dòng>`. Trạng thái OAuth nằm trong
Redis (`meta:oauth:<sha256>`, 10 phút, lấy ra một lần bằng GETDEL).

Mọi lượt gọi Graph API đi qua `MetaGraphService.call`: đọc thông tin xác thực trong một transaction ngắn, rồi kiểm tra lệnh
dừng của Meta (`meta:block:<tenant>:<all|nhóm>`), ngắt mạch (`meta:cb:*`) và ngân sách 24 giờ đếm từ `integration.api_calls`
theo luật thuần trong `governor.ts`. Lượt đọc có `cacheSec` dùng cache Redis và gộp lượt trùng trong tiến trình. Sau mỗi lượt,
header hạn mức được lưu (`meta:usage:<tenant>`, coi là cũ sau 1 giờ), lượt gọi được ghi (chỉ đường dẫn), và lỗi được phân
loại theo mã Graph. Token đi trong header `Authorization`, kèm `appsecret_proof`. `META_GRAPH_URL` và `META_DIALOG_URL`
chỉ đổi khi kiểm thử.

Xuất bản (Sprint 22): `MetaPublishService` xếp bài vào `meta.posts` trong transaction có khóa tư vấn theo tenant (giữ hạn mức
ngày), rồi một vòng lặp 30 giây trong tiến trình API nhận bài đến giờ bằng `withSystem('meta_publisher')` và
`FOR UPDATE SKIP LOCKED`, sau đó chạy từng bài dưới ngữ cảnh tenant của người đã xếp lịch. Mỗi bước gửi Meta lưu kết quả vào
cột `stage`, nên lần chạy lại tiếp từ bước dở. Lệnh ghi không bao giờ thử lại mù: lỗi mạng giữa lúc ghi, hoặc bài còn ở
`publishing` khi khóa hết hạn, chuyển sang `failed` với mã `META_POST_UNKNOWN` để người kiểm tra. Tệp đi bằng multipart
(`graph`, `graph-video`) hoặc gửi nguyên tệp lên `rupload` (`META_GRAPH_VIDEO_URL`, `META_UPLOAD_URL`).
`META_PUBLISHER_ENABLED=false` tắt vòng lặp (kiểm thử gọi `runOnce`).

Hộp thư (Sprint 23): `MetaInboxService`. Webhook công khai `meta/webhook/:tenantId` không có phiên đăng nhập; Nest giữ
`rawBody` để kiểm `X-Hub-Signature-256` bằng App Secret. `inbox-events.ts` chuyển webhook và kết quả đọc
(`conversations`, `feed`, `media`) về cùng một dạng `Inbound`; `ingest` ghi tin theo mã Meta duy nhất (`ON CONFLICT DO
NOTHING`), nên webhook, đọc dự phòng và echo không tạo bản trùng. Vòng đọc dự phòng dùng `withSystem('meta_inbox')` chỉ để
liệt kê kết nối đang hoạt động, rồi đọc dưới ngữ cảnh tenant. Trả lời theo ba bước: ghi `sending` trong transaction có khóa
tư vấn (giữ 400/ngày), gọi Meta, rồi ghi `sent`, `failed` hoặc `unknown`. Gợi ý AI gọi `AiRouterService` trực tiếp, đồng bộ,
qua Cost Governor và Dừng khẩn cấp, ghi `ai.provider_calls.meta_thread_id`.

CRM và Lead Ads (Sprint 24): schema `crm` (`contacts`, `activities` chỉ INSERT) và `meta.lead_forms`, `meta.leads`.
`MetaLeadsService` (module Meta) nhận lead theo hai đường: webhook `leadgen` (chỉ có mã lead; `MetaInboxService.receive`
chuyển cho `fromWebhook`, đọc câu trả lời bằng `GET /{leadgen_id}`, nhóm `lookup`) và vòng đọc dự phòng
(`withSystem('meta_leads')`, mỗi phút một Page, `leadgen_forms` rồi `/{form}/leads` lọc `time_created` mới hơn lần trước,
theo trang tối đa 10 × 50, nhóm `sync` ưu tiên nền; khi webhook đang chạy thì đọc thưa gấp 4). Lead ghi một lần theo mã Meta,
rồi `contacts-core.ts` ghép với khách hàng cùng số điện thoại (chuẩn hóa `+84` → `0`) hoặc email, giữ bằng khóa tư vấn theo
tenant và chỉ mục duy nhất từng phần (bỏ qua khách đã lưu trữ). `CrmService` (module CRM, import module Meta) cho danh sách,
sửa, giai đoạn, phụ trách, ghi chú và gắn hội thoại `meta.threads.contact_id`. Audit chỉ ghi mã và tên trường, không ghi tên,
số điện thoại hay email của khách.

Quảng cáo và chi tiêu (Sprint 25): `meta.ad_objects` (chiến dịch, nhóm quảng cáo, quảng cáo), `meta.ad_insights` (số liệu
theo ngày của từng chiến dịch, ngày theo múi giờ tài khoản, khóa chính `(object_id, day)`), `meta.ad_changes` (mọi thay đổi gửi
Meta, chỉ mục duy nhất một thay đổi đang mở mỗi loại mỗi mục). `MetaAdsService` đọc dưới ngữ cảnh tenant sau khi
`withSystem('meta_ads')` liệt kê kết nối: mỗi phút một tài khoản quảng cáo tới hạn (`META_ADS_POLL_MIN`, mặc định 30),
cấu trúc (`/campaigns`, `/adsets`, `/ads`) mỗi 3 giờ hoặc khi gặp chiến dịch mới, `/insights?level=campaign&time_increment=1`
lần đầu 30 ngày rồi 3 ngày gần nhất; tất cả nhóm `ads_insights`, token người dùng. Quy tắc thuần (đơn vị tiền theo offset
tiền tệ của Meta, đọc `actions` không cộng trùng, CTR/CPC/CPM/CPA/ROAS, cảnh báo, cần duyệt hay không) nằm ở `ads-analysis.ts`.
Thay đổi: ghi `meta.ad_changes` + audit trong một transaction; không cần duyệt thì giành `pending → applying` rồi
`POST /{id}` nhóm `ads_manage` (tạm dừng ưu tiên `essential`), rồi ghi `applied`/`failed` + audit. Vượt `meta.assets.ads_daily_cap`
thì chờ người có `ads.approve`.

## Trung tâm Google và YouTube (Giai đoạn 8)

`apps/api/src/google` (Sprint 26, đặc tả Phần 16–17). `GoogleService` giữ OAuth client của tenant (`google.apps`), các
tài khoản Google (`google.connections`, nhiều tài khoản mỗi tenant, duy nhất theo `google_sub`) và kênh YouTube
(`google.channels`). Đăng nhập dùng `state` một lần trong Redis (`google:oauth:<sha256>`, GETDEL) kèm PKCE; quyền đã cấp
lấy từ `scope` Google trả về, chức năng tính từ đó. Refresh token niêm phong bằng `sealFor('google-refresh', …)`.

Mọi lượt gọi Google đi qua `GoogleApiService.call`: lấy mã truy cập từ bộ nhớ hoặc đổi refresh token (`/token`), kiểm tra
lệnh dừng (`google:block:<tenant>:youtube`) và hạn mức YouTube tính bằng tổng `integration.api_calls.units` từ nửa đêm
giờ Thái Bình Dương (luật thuần trong `quota.ts`, dùng lại ngưỡng của `meta/governor.ts`), rồi ghi lượt gọi (chỉ đường
dẫn). 401 thì lấy mã mới một lần; `invalid_grant` đánh dấu kết nối `invalid`. `GOOGLE_ACCOUNTS_URL`, `GOOGLE_OAUTH_URL`,
`GOOGLE_API_URL` chỉ đổi khi kiểm thử.

Tải lên YouTube: `YoutubePublishService` xếp lượt vào `google.youtube_uploads` trong transaction có khóa tư vấn theo tenant
(giữ hạn mức ngày), vòng lặp 30 giây nhận lượt đến hạn bằng `withSystem('youtube_uploader')` và `FOR UPDATE SKIP LOCKED`,
rồi chạy dưới ngữ cảnh tenant của người yêu cầu. Resumable upload: `POST …/videos?uploadType=resumable` mở phiên (địa chỉ
phiên phải cùng origin với `GOOGLE_API_URL`, niêm phong vào `stage`), `PUT` gửi tệp; lần chạy lại hỏi `Content-Range:
bytes */<size>` (308 + `Range` = số byte đã nhận) và gửi tiếp, nên không có trạng thái “không rõ”. Hẹn giờ dùng
`status.publishAt` của YouTube. Quy tắc tiêu đề, mô tả, thẻ, Shorts, cảnh báo nằm ở `youtube-rules.ts`.
`YOUTUBE_UPLOADER_ENABLED=false` tắt vòng lặp (kiểm thử gọi `runOnce`).

## Trung tâm TikTok (Giai đoạn 8)

`apps/api/src/tiktok` (Sprint 27, đặc tả Phần 17). `TiktokService` giữ ứng dụng TikTok của tenant (`tiktok.apps`), các
tài khoản (`tiktok.accounts`, duy nhất theo `open_id`), thông tin người đăng (`creator`, từ `creator_info/query`) và video
của tài khoản (`tiktok.videos`). Đăng nhập dùng `state` một lần trong Redis (`tiktok:oauth:<sha256>`, GETDEL) kèm PKCE
dạng hex (Login Kit cho Desktop, nên `http://localhost` được nhận). Refresh token niêm phong bằng
`sealFor('tiktok-refresh', …)`; TikTok có thể trả refresh token mới khi làm mới và MARIS thay ngay.

Mọi lượt gọi TikTok đi qua `TiktokApiService.call`: TikTok trả `{data, error: {code}}` với `code = ok` khi thành công,
luật đọc lỗi nằm ở `rules.ts`. Lệnh dừng theo tài khoản ở `tiktok:block:<tenant>:<account>`. Địa chỉ tải lên đã ký sẵn,
không gửi token, chỉ nhận host `*.tiktokapis.com` (hoặc host API khi kiểm thử). `TIKTOK_AUTH_URL`, `TIKTOK_API_URL` chỉ đổi
khi kiểm thử.

Đăng bài: `TiktokPublishService` xếp bài vào `tiktok.posts` (khóa tư vấn theo tenant, kiểm tra 15 bài mỗi tài khoản trong
24 giờ), vòng lặp 30 giây nhận bài đến hạn bằng `withSystem('tiktok_publisher')` và `FOR UPDATE SKIP LOCKED`. Mỗi bài:
`creator_info` (Direct Post), `video/init` hoặc `inbox/video/init` với `FILE_UPLOAD`, `PUT` từng phần với `Content-Range`
(số phần đã gửi lưu trong `stage.next` sau mỗi phần), rồi `status/fetch` mỗi 30 giây tới `PUBLISH_COMPLETE` hoặc
`SEND_TO_USER_INBOX`. `TIKTOK_PUBLISHER_ENABLED=false` tắt vòng lặp (kiểm thử gọi `runOnce`).

## Thương mại: Shopify và POSCake (Giai đoạn 8)

`apps/api/src/commerce` (Sprint 28). `CommerceService` giữ cửa hàng (`commerce.stores`, duy nhất theo nền tảng và
`external_id` khi chưa gỡ), kho, sản phẩm, SKU, tồn theo kho, đơn và lịch sử sửa (`commerce.changes`, chỉ SELECT/INSERT).
Mọi lượt gọi đi qua `CommerceApiService`: Shopify lấy mã bằng client credentials (`/admin/oauth/access_token`, giữ trong bộ
nhớ tới gần hết hạn, 401 thì lấy mã mới một lần), gọi Admin GraphQL theo `SHOPIFY_API_VERSION`; lỗi `THROTTLED` chờ theo
`throttleStatus` và thử lại tối đa 3 lần, HTTP 429 dừng cửa hàng ở `commerce:block:<tenant>:<store>`. POSCake gửi `api_key`
qua tham số truy vấn (nhật ký bỏ key), 401/403 đánh dấu cửa hàng `invalid`. Luật đọc lỗi, tiền và trạng thái đơn ở `rules.ts`.

`CommerceSyncService` chạy mỗi `COMMERCE_SYNC_MIN` phút bằng `withSystem('commerce_sync')`, mỗi cửa hàng một lượt đọc
cùng lúc. Đơn đọc theo `orders_cursor` (Shopify: `updated_at` mới nhất; POSCake: thời điểm bắt đầu đọc). Người mua ghép CRM
qua `crm/contacts-core` (`lockContacts`, `matchOrCreate`). Ghi giá: đọc lại giá thật, lệch thì ghi `conflict` và trả 409 `COMMERCE_CONFLICT`.
Ghi tồn: `inventorySetQuantities` với `changeFromQuantity` và `@idempotent(key: <id dòng changes>)`;
`CHANGE_FROM_QUANTITY_STALE` là xung đột. Dòng lịch sử, cập nhật cục bộ và audit nằm trong một transaction.
`SHOPIFY_ORIGIN`, `POSCAKE_API_URL` chỉ đổi khi kiểm thử.

## Website, GA4 và Search Console (Giai đoạn 8)

`apps/api/src/web` (Sprint 29). `WebService` giữ website (`web.sites`, duy nhất theo `url` khi chưa gỡ) và liên kết GA4
(`properties/N`) và Search Console (`sc-domain:` hoặc tiền tố URL), mỗi liên kết gắn với một `google.connections` có scope
chỉ đọc tương ứng; trước khi lưu, MARIS kiểm tra tài khoản đó thấy thuộc tính trong `accountSummaries` hoặc `sites`.
Mọi lượt gọi Google đi qua `GoogleApiService` (host `analytics_data`, `analytics_admin`, `search_console`), ghi
`integration.api_calls` với nhóm `analytics` hoặc `search_console`; 403 `PERMISSION_DENIED` là lỗi quyền, không thử lại.

`WebSyncService` chạy mỗi `WEB_SYNC_HOURS` giờ: liệt kê website bằng `withSystem('web_sync')` (chính sách RLS của
`web.sites` cho phép đọc khi `app.system = 'web_sync'`), rồi đọc từng website trong tenant của nó. Số liệu theo ngày
được upsert theo `(site_id, day)`, danh sách top được thay mới trong cùng transaction. Đổi thuộc tính thì xóa số liệu cũ của nguồn đó.

`WebCheckService` chạy kiểm tra ở nền sau khi ghi dòng `checks` (`running`) và audit; tự theo chuyển hướng (tối đa 5),
mỗi bước phân giải DNS và chặn địa chỉ riêng (`isPrivate` của `ai/url-guard`), timeout 10 giây, đọc tối đa 2 MB HTML.
Luật đọc trang, sitemap và lỗi SEO ở `rules.ts`. Lần kiểm tra bị ngắt do khởi động lại được đóng ở lần chạy sau.

## Google Ads, TikTok Ads và lịch xuất bản (Giai đoạn 8)

`apps/api/src/ads` (Sprint 30). `AdsMultiService` giữ cài đặt (`ads.settings`, chỉ tên secret), lần đăng nhập TikTok for
Business (`ads.tiktok_auths`, mã niêm phong bằng `sealFor('tiktok-ads', ...)`) và tài khoản (`ads.accounts`, duy nhất theo
nền tảng và mã khi chưa gỡ; Google gắn với một `google.connections` có scope `adwords` và có thể có `login_customer_id`).
Google Ads đi qua `GoogleApiService` (host `google_ads`, `POST /v26/customers/{id}/googleAds:search` theo trang); lỗi
`GoogleAdsFailure` được đọc từ `error.details`, chỉ lỗi `OAUTH_TOKEN_*` là lỗi token. TikTok Ads đi qua
`TiktokAdsApiService` (`business-api.tiktok.com/open_api/v1.3`, header `Access-Token`, `code` khác 0 là lỗi).

`AdsSyncService` chạy mỗi `ADS_SYNC_MIN` phút: liệt kê tài khoản bằng `withSystem('ads_sync')` (chỉ `ads.accounts` cho đọc
khi `app.system = 'ads_sync'`), rồi đọc từng tài khoản trong tenant của nó: chiến dịch upsert theo `(account_id, external_id)`,
chiến dịch không còn thì `present = false`, số liệu 30 ngày upsert theo `(campaign_id, day)` theo ngày của múi giờ tài khoản.
Báo cáo đa nền tảng gộp `ads.campaign_daily` với `meta.ad_insights` cấp chiến dịch, gom theo nền tảng và loại tiền;
luật tính và cảnh báo ở `rules.ts`.

`CalendarService` (`GET /calendar?from&to`, tối đa 62 ngày) đọc `meta.posts`, `google.youtube_uploads`, `tiktok.posts`
trong khoảng ngày của `META_TIMEZONE`, bỏ bài đã hủy; nền tảng nào người xem thiếu quyền đọc thì nằm trong `hidden`.

## Doanh thu: MARIS Business Intelligence (Giai đoạn 9)

`apps/api/src/finance` (Sprint 31). Doanh thu tính từ `commerce.orders`; Sprint 31 thêm vào đơn các số tiền cửa hàng gửi
(`subtotal` là tiền hàng trước giảm giá, `discount`, `shipping`, `tax`, `refunded`, `financial_status`, `cancelled_at`).
Đơn đọc trước đó có các cột này NULL: `varsOf` ước tính từ sản phẩm và tổng đơn và đánh dấu đơn là ước tính.
`FinanceService` không lưu bảng tổng hợp: mỗi báo cáo đọc đơn của khoảng ngày (thêm một ngày mỗi đầu để bắt đơn trùng
qua mép kỳ) theo `META_TIMEZONE`, rồi tính trong bộ nhớ:

- Công thức (`finance.formulas`, chỉ INSERT, phiên bản mới nhất là đang dùng, không có dòng thì dùng công thức có sẵn,
  phiên bản 0): `parseFormula` chỉ nhận số, sáu biến của đơn, `+ - * /` và ngoặc, không bao giờ chạy mã. Công thức
  tính cho từng đơn rồi cộng, làm tròn đến xu.
- Đơn trùng (`findDuplicates`): cùng liên hệ CRM, cùng loại tiền, tổng lệch không quá 1%, đặt cách nhau không quá 24 giờ,
  ở hai cửa hàng khác nhau; giữ đơn ở cửa hàng kết nối trước. Người dùng nói “là hai đơn” thì lưu cặp vào
  `finance.not_duplicates`. Cửa hàng không tính (`finance.store_settings.counted = false`) bị bỏ hẳn.
- Mức dữ liệu (`dataStatusOf`): đã xác nhận khi ngày nằm trong kỳ đang hiệu lực của `finance.closes`; chưa đối soát khi
  đơn đã thanh toán, hoàn tất hoặc hoàn trả; còn lại (và đơn thiếu số tiền) là ước tính. Kỳ xác nhận lưu tổng từng loại tiền
  và phiên bản công thức; mỗi lần đọc, kỳ đang hiệu lực được tính lại để báo khi số liệu đã khác lúc xác nhận. Kỳ không
  chồng nhau (khóa tư vấn theo tenant), mở lại thì giữ dòng và lý do.

Lợi nhuận (`ProfitService`, Sprint 32) dùng lại `FinanceService.compute` (cùng đơn được tính, cùng đơn trùng, cùng mức dữ
liệu) rồi cộng theo loại tiền và ngày: giá vốn (`costBook` + `cogsOf`: giá vốn mới nhất của `finance.unit_costs` có
`effective_from` không sau ngày đặt, nhân số lượng và phần giữ lại sau hoàn tiền), phí nền tảng và vận chuyển theo cửa hàng
(`finance.store_settings`), chi phí quảng cáo (`meta.ad_insights` của đối tượng cấp chiến dịch và `ads.campaign_daily`),
chi phí vận hành (`expensePerDay`: `finance.expenses` chưa xóa chia đều cho số ngày). Công thức `gross_profit`, `profit`
tính trên tổng của kỳ (và của từng ngày), không trên từng đơn. Lợi nhuận thực dùng cùng công thức với tổng của đơn chưa
đối soát và đã xác nhận.

Hiệu suất (`PerformanceService`, Sprint 33) dùng lại `FinanceService.compute` và sổ giá vốn, phí, chi phí quảng cáo của
`ProfitService` (`costBookOf`, `adSpend`). Mỗi đơn được tính góp vào bốn bảng: sản phẩm (tiền và phí chia theo giá trị dòng
hàng, `splitByLines`), kênh (cửa hàng + `commerce.orders.source`), thị trường (`country`, `region`), nhân viên (chủ sở hữu
liên hệ CRM `crm.contacts.owner_id`, nếu không có thì `commerce.orders.seller`). Đơn hủy của cửa hàng được tính chỉ đếm số
đơn hủy. Bảng điều khiển chính (`apps/api/src/dashboard`, `GET /dashboard`) đếm trực tiếp trong `withContext` (mỗi truy vấn
lọc thêm `tenant_id`), tiền tháng này lấy từ `ProfitService.profit`; mỗi ô có quyền riêng (`NEEDS`).

Báo cáo (`ReportService`, Sprint 34) không có bảng riêng. Báo cáo kết quả kinh doanh gọi `ProfitService.profit` cho cả kỳ,
cho từng tháng lịch của kỳ (`monthsOf`, cắt theo kỳ) và cho kỳ trước cùng số ngày (`previousPeriod`); tỷ lệ đã xác nhận lấy
từ `FinanceService.revenue`. Đối chiếu quảng cáo lấy đơn được tính từ `FinanceService.compute` và số nền tảng báo:
`meta.ad_insights.purchases`, `purchase_value` (chỉ đối tượng cấp chiến dịch), `ads.campaign_daily.conversions`,
`conversion_value` (TikTok Ads không gửi giá trị nên không tính giá trị), theo ngày và loại tiền; nhận xét bằng lời do
`reconcileFindings` viết theo quy tắc. Tải CSV (`GET /finance/export`) dựng tệp bằng `toCsv` (BOM UTF-8, CRLF, chữ bắt đầu
bằng `= + - @` thêm dấu nháy đơn để bảng tính không chạy như công thức), mỗi lần tải ghi audit `finance.exported`.
CORS cho web đọc `Content-Disposition` để lấy tên tệp.

- PostgreSQL 16, mỗi module một schema. Hiện có `identity`, `security`, `work`, `ai`, `integration`, `ext`, `infra`, `content`, `meta`, `crm`, `google`, `tiktok`, `commerce`, `web`, `ads`, `finance`, `maris_ctx` (hàm ngữ cảnh).
- Khóa chính UUIDv7 sinh ở ứng dụng.
- File SQL trong `packages/db/migrations` là nguồn chuẩn; `schema.ts` (Drizzle) phản chiếu để truy vấn có kiểu.

## AI Development Studio (Giai đoạn 10)

`apps/api/src/dev` (Sprint 35). `Git` (`git.ts`) chạy Git bằng `execFile`, không qua shell, với môi trường tối thiểu: cấu hình
người dùng và hệ thống thay bằng tệp rỗng (`GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`), cấu hình của MARIS truyền qua
`GIT_CONFIG_COUNT/KEY/VALUE` (hook trỏ vào thư mục rỗng, `core.symlinks=false`, `credential.helper` rỗng, `protocol.allow=never`
trừ https, không theo chuyển hướng, không gpg). Token đi bằng `http.extraHeader` trong môi trường của đúng lệnh đó và được xóa
khỏi mọi thông báo lỗi (`scrub`). Địa chỉ kho được kiểm tra trước khi tải (không tài khoản trong URL, phân giải tên miền và từ chối
địa chỉ nội bộ, như Connector).

Bố cục đĩa: `<DEV_WORKSPACE_DIR>/<tenant>/<repo>/repo` là bản clone không checkout; `.../ws/<workspace>` là worktree của nhánh
`maris/...` tạo từ commit gốc ghi trong `dev.workspaces.base_commit`. Các lệnh Git của một kho chạy lần lượt (`serial`, khóa trong
tiến trình) vì worktree dùng chung chỉ mục và ref của kho. Đường dẫn do người (sau này AI) đưa vào qua `cleanPath` (không `..`, không
`.git`, không đường dẫn tuyệt đối) rồi `realpath` của phần đã có phải nằm trong worktree. Lưu file so SHA-256 với bản lúc mở để không
ghi đè thay đổi xen giữa. Diff dùng `git add --intent-to-add` để thấy file mới mà không commit gì. Tải kho chạy nền sau khi trả lời
(trạng thái `cloning` → `ready`/`failed`).

Universal Coding Engine (`coding.service.ts`, `coding-rules.ts`, Sprint 36): hàng đợi BullMQ `maris-dev-tasks`; worker nhận việc
bằng cập nhật có điều kiện `queued → running`. Adapter của AI Gateway chỉ trả chữ, nên engine dùng giao thức JSON riêng: mỗi lượt AI
trả đúng một hành động (`tree`, `read`, `search`, `write`, `edit`, `delete`, `finish`), Zod kiểm tra, rồi engine gọi `DevService`
(cùng `cleanPath`/`realpath`, cùng khóa `serial`) với `AiActor {taskId}`. Mỗi lượt ghi một dòng `dev.task_steps` (câu trả lời đã cắt
nội dung file, kết quả) và cộng chi phí trong cùng transaction có `FOR UPDATE` trên việc; việc không còn `running` thì dừng. Hội thoại
dựng lại từ nhật ký mỗi lượt (`coderMessages`: 10 kết quả gần nhất đầy đủ, cũ hơn rút gọn), nên đổi AI giữa chừng không mất ngữ cảnh;
việc “làm tiếp” (`continue_from`) nhận danh sách bước của việc trước. Tài liệu dự án, nội dung file, nhận xét của AI kiểm tra nằm trong
thẻ (`project_doc`, `review`, `diff`…) và được nói rõ là dữ liệu. Ghi đè file đã có cần băm SHA-256 từ lần đọc trong cùng lượt chạy.
AI kiểm tra (chế độ `dual`) không có thao tác nào, chỉ trả `{verdict, notes}`; ứng viên trùng AI lập trình bị loại kể cả khi dự phòng.
Khóa nhánh: chỉ mục duy nhất `dev_tasks_one_active` và `DevService.assertIdle` chặn thay đổi của người khi có việc `queued/running`.
Chi phí ghi `ai.provider_calls.dev_task_id`; `CostGovernorService.filter/afterSpend` và `ControlService.watch` (cờ hủy + Dừng khẩn cấp)
như Hội đồng AI.

Test Center (`tests.service.ts`, `test-rules.ts`, Sprint 37): bản chụp nhánh làm việc là một tree Git ghi qua chỉ mục tạm
(`GIT_INDEX_FILE=<root>/.maris/index-<uuid>`: `read-tree HEAD`, `add --all`, `write-tree`), nên có thay đổi chưa commit, bỏ file bị
ignore, và không đụng chỉ mục của worktree. Lần chạy (`dev.test_runs`) tạo việc Worker `dev.test` (loại nội bộ, là loại chạy mã:
`target_kinds = {code_runner}`, cần `infra.code`); Worker tải `GET /agent/jobs/:id/workspace` (`git archive --format=tar.gz` của
tree, chỉ khi thiết bị đang chạy đúng việc đó). Trạng thái lần chạy đồng bộ từ việc Worker mỗi khi đọc (`sync`); kết thúc thì đọc lỗi
(`parseErrors`) và ghi audit `dev.test_finished`. Phía Worker (`apps/worker/src/devtest.ts`): ổ đĩa Docker `/work` và HOME riêng
cho lần chạy (container giải nén chạy root với `CHOWN/DAC_OVERRIDE/FOWNER` rồi giao file cho `65534`), mạng `--internal` cho
postgres/redis, mỗi bước một `docker run` (`--read-only`, `--cap-drop ALL`, `no-new-privileges`, `--user 65534`, giới hạn bộ nhớ, CPU,
tiến trình, mạng `none` hoặc mạng nội bộ; chỉ bước cài đặt có thể ra Internet qua `bridge`). Phần in ra bỏ mã màu, giữ phần cuối,
chia ngân sách 48 KB (bước lỗi đầu tiên được nhiều nhất) để vừa giới hạn kết quả 64 KB. Thao tác `test` của AI gọi `TestsService.start`
rồi `wait` (cập nhật stage để việc không bị coi là mất), kết quả là `testSummary`.

Build DEMO và bản xem trước (Sprint 48, Phần 30 bước 14–15): cấu hình kiểm thử có `demo` (lệnh chạy, cổng, tối đa 8 trang, thời gian chờ).
Khi mọi bước đạt, `runDemo` (`devtest.ts`) tạo mạng `--internal` nếu chưa có, chạy ứng dụng bằng `demoAppArgs` (cùng sandbox như bước,
`-d`, bí danh `app`, `PORT`), rồi container trình duyệt `demoShotArgs` (ảnh Playwright ghim phiên bản, `--user 65534`, `--read-only`,
`--cap-drop ALL`, chỉ mạng nội bộ) chạy `DEMO_SHOT_SCRIPT`: chờ trang đầu trả lời, ghi mã HTTP từng trang, chụp bằng `headless_shell`
vào ổ đĩa riêng, `docker cp` ra rồi gửi `POST /agent/jobs/:id/previews/:index` (chỉ thiết bị đang chạy đúng việc, PNG, ≤ 5 MB, trang có
trong cấu hình, gửi lại giữ ảnh đầu). Ảnh nằm ở `FILE_STORAGE_DIR/dev-previews/<tenant>/<id>`, dòng `dev.test_previews` (RLS);
kết quả từng trang ở `dev.test_runs.demo`. Bước `demo` lỗi làm lần chạy `failed` (`runStatus`), mỗi trang hỏng là một lỗi trong Error
Center (`demoErrors`), và bản nâng cấp có thêm kiểm tra `demo`; Approval Center hiện ảnh qua `GET /dev/test-runs/:id/previews/:index`
(`dev.read`, `Content-Security-Policy: sandbox`, `nosniff`).

Bản DEMO và nghiệm thu (Sprint 49): `identity.tenants.is_demo` đánh dấu doanh nghiệp dữ liệu mẫu (`POST /auth/tenants` với `demo: true`,
`MembershipSummary.isDemo`, dải DEMO trong `Shell`). `apps/api/src/demo/seed.ts` nạp dữ liệu mẫu chỉ qua HTTP API (`seed-cli.ts`, lệnh
`pnpm demo:seed`, `maris.sh demo-seed` chạy trong container `api`), nên mọi dòng đi qua Zod, quyền, RLS và audit như thao tác của người.
`MARIS_CENTERS` (`contracts/demo.ts`) là 40 trung tâm của Phần 05 với màn hình, gợi ý thử và `needs`; `AcceptanceService.readiness` đọc
từng điều kiện từ bảng kết nối của tenant (provider bật, kết nối `active`, thiết bị `active` đúng loại, kho `ready`) trong `withContext`.
Kết quả nghiệm thu ở `demo.acceptance` (khóa `tenant_id, center`, RLS), ghi đè khi quyết định lại, mỗi lần một dòng audit có kết quả trước đó.

Tự nâng cấp và phát hành (`releases.service.ts`, `release-rules.ts`, Sprint 38): `DevService.freeze` chốt commit đầu của nhánh
(phải sạch, không có việc AI đang chạy) cùng tree và `git diff base..head`; `classifyPath` xếp cấp từng file theo bảng quy tắc
(quy tắc đầu khớp thắng, cơ chế phê duyệt luôn cấp 3), `scanSecrets` đọc dòng `+` của diff. Kiểm thử chỉ tính lần chạy có
`tree_sha` trùng tree đã chốt (`TestsService.latestOnTree`, đồng bộ với việc Worker). `releaseBlockers` là nơi duy nhất quyết định
có phát hành được không. Phát hành trong `serial(repo)`: đọc lại nhánh từ kho xa, `git merge-tree --write-tree` (mã 1 là xung đột)
rồi `commit-tree -p <nhánh> -p <commit đã chốt>`, thẻ có chú thích, `push --atomic` không ép nhánh và thẻ, rồi `update-ref` (kho
chỉ có trong MARIS dùng so sánh-và-đổi). Hoàn tác: `merge-tree --merge-base=<merge> <nhánh> <merge>^1` ra tree đảo ngược. Bản kê
JSON chuẩn hóa (`canonical`, khóa sắp xếp) được ký Ed25519 bằng khóa của tenant (`dev.signing_keys`, khóa riêng niêm phong bằng
`SecretVaultService.sealFor('dev.signing_key', …)`, quyền DB chỉ SELECT/INSERT). Quyền `dev.approve` tách khỏi `dev.write`; AI
lập trình chạy với `AiActor` và chỉ có các thao tác của `parseAction`, không có thao tác nào gọi `ReleasesService`.

## License Engine (Giai đoạn 11)

- Bên cấp là bản cài của chủ hệ thống (không có `MARIS_LICENSE_PUBLIC_KEYS`). Mỗi tenant bên cấp có một khóa Ed25519 (`license.issuer_keys`), khóa riêng niêm phong bằng Secret Vault. Bản quyền ký trên JSON chuẩn hóa (khóa sắp xếp), mã hóa thành `MARIS-LICENSE-1.` + base64url.
- Bản cài được cấp tin các khóa trong `MARIS_LICENSE_PUBLIC_KEYS` (base64 SPKI, cách nhau bằng dấu phẩy hoặc khoảng trắng; khóa không phải Ed25519 bị bỏ). Mã bản cài là tenant id.
- `LicenseService.effective(tenantId)` (nhớ đệm 15 giây) cho giới hạn và module đang áp dụng. `TenantGuard` bỏ quyền của module không được cấp; `tenant.rolePermissions` giữ quyền gốc của vai trò cho kiểm tra leo thang quyền. Các tiền tố `tenant`, `members`, `roles`, `audit`, `secrets`, `license` luôn mở.
- Giới hạn kiểm ở nơi tạo dữ liệu: `assertUsers` (mời, nhận lời mời), `assertDevices`, `assertAi` (Cost Governor), `assertStorage` (tải tệp AI, tài sản nội dung).
- Kiểm tra trực tuyến: bản cài gọi `checkUrl` của bản quyền (hết giờ 10 giây, không theo chuyển hướng), bên cấp trả `maris-license-check/1` đã ký; câu trả lời không đúng chữ ký bị bỏ qua.

## Release Server và cập nhật (Giai đoạn 11)

- Bản cài của chủ hệ thống (không có khóa tin cậy) là Release Server. `UpdatesService` tạo gói (từ bản phát hành: `DevService.archive` + `packageFiles` cho SBOM; hoặc tệp tải lên vào `FILE_STORAGE_DIR/updates`), ký bản kê `maris-update/1` bằng `LicenseService.signAsIssuer` (khóa cấp bản quyền), và trả danh sách `maris-update-feed/1` đã ký cho bản cài hỏi.
- Bản cài khách lấy địa chỉ Release Server từ `checkUrl` của bản quyền (`/license/check` → `/updates/feed`), chỉ giữ danh sách và bản kê có chữ ký của khóa trong `MARIS_LICENSE_PUBLIC_KEYS`, và đọc lại chữ ký mỗi lần hiển thị (danh sách sửa trong database bị bỏ qua).
- Chọn gói (`update-rules.ts`): theo kênh (beta nhận cả stable), tương thích, canary rồi `sha256(installationId:packageId) % 100 < rolloutPercent`; phiên bản đang chạy bị rút thì mời bản thấp hơn gần nhất (rollback).
- Tải gói stream thẳng vào kho, tính SHA-256 khi ghi; không khớp bản kê thì bỏ tệp. “Chuẩn bị cài” băm lại tệp và kiểm việc đang chạy (`ai.tasks`, `work.workflow_runs`, `infra.worker_jobs`, `dev.tasks` ở trạng thái running).

## Gói cài máy chủ (Giai đoạn 11)

- Gói máy chủ là mã nguồn một phiên bản (`git archive` của bản phát hành). `deploy/maris.sh` dựng image từ đó (`deploy/Dockerfile`, tag theo phiên bản) và chạy `deploy/compose.yaml` của chính phiên bản đó: `releases/<phiên bản>/`, `.env` và `backups/` nằm trong thư mục cài; volume Docker (`pgdata`, `redisdata`, `appdata`, `caddydata`) giữ nguyên qua các phiên bản.
- Một địa chỉ cho cả hệ thống: Caddy chuyển `/api/*` tới API, phần còn lại tới Web; web dựng với `NEXT_PUBLIC_API_URL=/api/v1` (đổi thành địa chỉ đầy đủ trong trình duyệt). API đặt `TRUST_PROXY=1`, `WEB_ORIGIN` và `PUBLIC_API_URL` là địa chỉ công khai.
- Cập nhật: `maris.sh update` đọc bản ghi `updates.downloads` ở trạng thái `ready` (bản kê đã kiểm chữ ký), sao tệp ra từ volume, so SHA-256, kiểm việc đang chạy như “Chuẩn bị cài”, sao lưu (`pg_dump -Fc`, tar `/data`, `.env`) rồi đổi `MARIS_VERSION`. Dịch vụ `migrate` phải xong trước khi API chạy; API không lên được thì dựng lại bản cũ và khôi phục bản sao lưu.

## MARIS Desktop Pro (Giai đoạn 11)

- `apps/desktop` là workspace Cargo: `core` (logic thuần: địa chỉ máy chủ, `GET /about`, ghim khóa bên cấp, ghép nối, nhịp tim, kiểm chữ ký và tải cập nhật) và `src-tauri` (cửa sổ, menu, lệnh cho giao diện `ui/`, kho khóa của hệ điều hành qua `keyring`). Lời gọi mạng là reqwest blocking, chạy ngoài runtime async (`spawn_blocking`, luồng nền).
- Desktop là một thiết bị (`infra.devices`, ghép nối bằng `/agent/pair`, capabilities rỗng) nên dùng lại thu hồi, nhịp tim và trang Hạ tầng. Khóa thiết bị lưu theo máy chủ trong Credential Manager; bị thu hồi (401) thì xóa khóa.
- Ghim khóa: `settings.json` trong thư mục cấu hình ứng dụng giữ địa chỉ và khóa bên cấp từ `/about` (`LicenseService.trustedKeys`). Lần kết nối sau, danh sách mới phải chứa ít nhất một khóa đã ghim.
- Cập nhật: `DesktopUpdatesService.offer` chọn bản `updates.downloads` ở trạng thái `ready`/`installed`, thành phần `desktop`, chữ ký hợp lệ, phiên bản cao nhất lớn hơn bản đang chạy, và trả bản kê đúng văn bản đã ký (`canonical`). Desktop kiểm chữ ký trên chính văn bản đó rồi mới đọc phiên bản, tên tệp, SHA-256.
- Web dùng địa chỉ tương đối khi chạy sau Caddy; khi chạy riêng, `next.config.ts` chuyển `/api/v1/*` tới `NEXT_PUBLIC_API_URL` để Desktop chỉ cần một địa chỉ.

## Bộ cài Windows của Worker (Giai đoạn 11)

- `installers/windows/worker.nsi` (NSIS, một script, `VARIANT` = worker, gpu, code_runner) gói `node/node.exe`, `app/` (Worker `dist` + `node_modules` cài bằng `npm --os=win32 --cpu=x64`, `@maris/contracts` chép từ `dist`) và `maris-worker.cmd`. Cài vào `%LOCALAPPDATA%\Programs`, khóa HKCU; ghép nối gọi chính `cli.js pair` nên khóa thiết bị vẫn ở `~/.maris-worker` như khi chạy từ mã nguồn.

## Media AI: sửa ảnh bằng AI (Sprint 52)

- Kế hoạch chỉnh sửa (`content.edit_plans`, RLS theo tenant): một ảnh của kho nội dung gốc, danh sách bước là skill cố định
  (`editStepsSchema` trong `contracts/src/worker-jobs.ts`: `img.remove_bg`, `img.upscale`, `img.background`, `img.resize_platform`;
  mỗi skill một lần, đổi cỡ phải là bước cuối), định dạng ra. Công thức có sẵn ở `EDIT_RECIPE_INFO` (`contracts/src/media-ai.ts`).
- Luồng: tạo kế hoạch (`content.manage`, ảnh phải dùng được như xử lý ảnh) → việc `media.ai.image` với `preview: true` (ảnh thu về
  cạnh dài 512 px, không phóng to) → Worker gửi `POST agent/jobs/:id/edit-result?stage=preview`, lưu ở
  `FILE_STORAGE_DIR/edit-previews`, kế hoạch sang `ready` → duyệt (`content.approve`) tạo việc đầy đủ → `stage=final` thành mục ảnh
  bản nháp (nguồn là ảnh gốc, ghi việc Worker), kế hoạch `done`. Từ chối cần lý do và dừng việc xem trước đang chờ. Việc lỗi thì
  làm lại xem trước, hoặc duyệt lại để chạy lại bản đầy đủ. Mỗi bước có audit `content.edit_plan.*` trong cùng transaction.
- `media.ai.image` là việc nội bộ (chỉ tạo từ kế hoạch), Worker chỉ tải được đúng ảnh gốc của việc đó, và chỉ máy báo khả năng
  `media.ai.image` (Docker chạy, có ảnh `maris/media-ai:<phiên bản>`, gói mô hình đã kiểm SHA-256) mới nhận.
- Đặt lên ảnh nền (Sprint 69): skill `img.scene` (sau `img.remove_bg`, không dùng cùng `img.background`) có `assetId` của ảnh nền
  trong kho. `EditPlansService.checkScene` kiểm ảnh nền khi tạo, khi làm lại xem trước và khi duyệt; `agentFile` cho Worker tải
  thêm đúng ảnh nền đó. Worker ghép bằng sharp (`placeOnScene` trong `edit.ts`), không có model mới. Tính năng Worker
  `media.ai.image.scene`: Worker cũ không được giao kế hoạch có bước này.
- Bố cục quảng cáo (Sprint 70): skill `img.layout` (bước cuối, chỉ nó được đứng sau `img.resize_platform`) vẽ tiêu đề, dòng phụ,
  giá, nút kêu gọi và logo theo mẫu (`layoutImage` trong `edit.ts`, sharp với chữ dựng bằng phông của máy; không model nào vẽ
  chữ). Logo là một ảnh của kho, kiểm và cấp cho Worker như ảnh nền (`editStepAssets`). Tính năng Worker `media.ai.image.layout`.
- Nhiều cỡ trong một lần (Sprint 71): `POST content/assets/:id/edit-plans/variants` lập 2–5 kế hoạch từ một bộ bước, mỗi cỡ nền
  tảng một kế hoạch (`editVariantSteps` chèn `img.resize_platform` trước `img.layout`), trong một transaction; mỗi kế hoạch vẫn
  xem trước và duyệt riêng. Không đổi Worker.
- AI sửa ảnh theo lời mô tả (Sprint 72): `POST content/assets/:id/ai-edit` chạy trên máy chủ API (`ContentImageEditService`),
  gọi `images/edits` của AI Provider loại OpenAI qua Emergency Stop, Cost Governor và kiểm tra URL như giọng đọc AI. Kết quả là
  thành phẩm ảnh nháp gắn thẻ `ai-image`; chi phí tính từ token nhà cung cấp báo, ghi vào `ai.provider_calls` và audit.
- AI dịch chữ trong ảnh (Sprint 73): `POST content/assets/:id/ai-translate` dùng chung lần gọi đó với lời gửi do hệ thống viết
  (`imageTranslatePrompt`); thành phẩm mang ngôn ngữ đích và thẻ `ai-translated`.
- AI xóa vật thừa (Sprint 74): `POST content/assets/:id/ai-erase` gửi thêm mặt nạ PNG do máy chủ tự viết (`mask-png.ts`): kín
  mọi nơi, trong suốt trong các hình chữ nhật người dùng khoanh, để AI chỉ vẽ lại ở đó. Thẻ `ai-erased`.
- AI chỉnh ánh sáng (Sprint 75): `POST content/assets/:id/ai-relight` dùng chung lần gọi đó, lời gửi do hệ thống viết từ kiểu
  ánh sáng và hướng sáng người dùng chọn (`imageRelightPrompt`), không nhận lời mô tả tự do. Thẻ `ai-relit`.
- AI vẽ nền mới (Sprint 79): `POST content/assets/:id/ai-background` dùng chung lần gọi đó với mặt nạ đảo ngược
  (`maskPng(..., 'outside')`: đóng trong khung ôm sản phẩm, mở bên ngoài) và lời gửi `imageBackgroundPrompt`. Thẻ `ai-background`.
- Giọng đọc tiếng Việt của Azure (Sprint 80): hai giọng `azure-*` trong `VOICES` được `ContentVoiceService` gửi tới Azure Speech
  (`AZURE_SPEECH_URL`, key trong Secret Vault tên `azure.speech_key`) dưới dạng SSML thay vì tới AI Provider OpenAI;
  không có dòng `ai.provider_calls`, chi phí chỉ nằm trong audit. Chỉ đọc tiếng Việt.
- Giọng ElevenLabs (Sprint 117): các giọng `eleven-*` trong `VOICES` (`VOICE_INFO.eleven` = mã giọng mặc định, và tên secret
  giữ mã giọng riêng của tenant cho bốn chỗ `eleven-nu`, `-nam`, `-nu-2`, `-nam-2`) được gửi tới ElevenLabs
  (`ELEVENLABS_URL`, `POST /v1/text-to-speech/{voice_id}`, header `xi-api-key`, model `ELEVENLABS.model`), key trong Secret Vault
  tên `elevenlabs.api_key`. Như Azure: không có dòng `ai.provider_calls`, chi phí ước lượng nằm trong audit. Đọc mọi ngôn ngữ.
- Phong cách đọc (Sprint 86): hai giọng MAI-Voice `azure-mai-*` có `styles` trong `VOICE_INFO`; `azureSsml` bọc lời đọc bằng
  `mstts:express-as` khi có phong cách (`azureStyleOf`), `voiceStyleProblem` từ chối phong cách không thuộc giọng đó
- Bản tự động (Sprint 89): `content.localizations.style` giữ phong cách đọc của lần chạy; `localizeSchema` kiểm tra phong cách
  theo giọng như khi lồng tiếng
- Tự xử lý video sau bản tự động (Sprint 90): chỉ ở Web. `LocalizeBox` báo `ended` khi lần chạy kết thúc lúc trang đang theo dõi;
  `VideoProcessor` chờ phụ đề và giọng đọc mới vào biểu mẫu rồi gọi `requestSubmit()`. Không có phần phía máy chủ
- Che chữ cũ trong video dựng (Sprint 91): `covers` trên từng đoạn của `media.assemble`, tính năng Worker `media.assemble.covers`;
  `assembleArgs` gọi `coverFilters` cho từng đoạn (nhãn có tiền tố `p<i>`) trước khi đưa về khung chung
- Chữ trên vùng che của video dựng (Sprint 92): vị trí `cover` của `texts`, tính năng Worker `media.assemble.text_on_cover`;
  `assembleSpots` cho biết từng đoạn chiếu lúc nào và vùng che của nó rơi vào đâu, `assembleTexts` in chữ vào đó
- AI viết chú thích khi đăng (Sprint 100): `ContentCaptionService`, `POST content/items/:id/caption-draft` dùng tên, ghi chú,
  tên tệp nguồn, phụ đề tiếng Việt và sản phẩm đã xác minh; chỉ trả bản nháp, cảnh báo số liệu bằng `factWarnings`.
  Sprint 101: `platform` (meta, tiktok, youtube) chọn `captionRules`; YouTube trả tiêu đề, mô tả, thẻ qua `parseYoutubeDraft`
- Che chữ cũ (Sprint 102): cách `erase` dùng `delogo` của FFmpeg (vùng nới 0,6 bề cao); Worker đo độ lẫn nền `surroundBusy`, `foundCovers` chọn xóa chữ khi nền trơn (≤ `COVER_ERASE_BUSY_MAX`), dải màu khi nền nhiều chi tiết; tính năng Worker `media.cover_erase`
- Ảnh mở đầu, ảnh kết (Sprint 103): `intro`/`outro` của `media.assemble`; Worker thêm phần ảnh đứng yên (`withStills`, `-loop 1`) trước và sau các đoạn; tính năng `media.assemble.stills`. Máy chủ chọn việc cho Worker theo tính năng bằng SQL trong `worker-jobs.service.ts`, nhớ thêm điều kiện ở đó cho mỗi tính năng mới
- Xóa chữ theo dòng (Sprint 104): `run.py text_pieces` trả `pieces` (khung chữ theo từng quãng khung hình) cho mỗi vùng; Worker đổi ra giây (`textPieceSeconds`); `coverFilters` xóa từng mảnh với `enable`; `jobInputFor` bỏ `pieces` cho Worker thiếu `media.cover_pieces`
- Cảnh sạch (Sprint 105): `textSpans`, `sceneTextLevel`, `cleanSceneRuns` trong contracts; `search.spans` của find-text; ScenePicker tự đọc kết quả tìm chữ để gắn nhãn cảnh; `content-scenes.service` đưa mức chữ cũ vào lời nhờ AI đề xuất bản dựng
- Tích nhiều cảnh (Sprint 106): `sceneRuns`, `easyScenes` trong contracts; ScenePicker có chế độ tích (`onSelect`) dùng trong Dựng video, chế độ chọn dãy (`onPick`) giữ cho Xử lý video; AssemblePanel giữ danh sách video nguồn `sceneAssets` và đoạn đã tích theo từng video; "Chia cảnh các video đã tích" gọi `POST /content/assets/:id/analyze` cho từng video chưa có cảnh (không thêm đường dẫn), rồi đổi `reload` của ScenePicker để đọc lại
- Thư mục video (Sprint 107): trang Kho nội dung truyền `folderId` và `fresh` (video vừa tải) cho AssemblePanel; tải lên xong thì gọi `analyze` cho từng video; AssemblePanel lọc danh sách video theo thư mục và tích sẵn
- Lời đọc theo đoạn (Sprint 109): `scriptSlots`, `assemblyScriptPrompt`, `parseAssemblyScript`, `assemblyVoiceSchema` trong contracts; `ContentScenesService.script` (`POST /content/assemble/script`) lấy kết quả chia cảnh và mô tả cảnh của từng video, gọi AI qua router như đề xuất bản dựng; `ContentVoiceService.assemblyVoice` (`POST /content/assemble/voice`) dùng chung `read` (đọc từng dòng, `layDub`, lưu mục âm thanh) với lồng tiếng theo phụ đề; Web `AssembleScript.tsx` ở bước 6 của AssemblePanel
- AI dựng video (Sprint 110): `storyboardPrompt`, `parseStoryboard`, `storyboardCuts`, `storyboardVoiceSchema` trong contracts; `ContentScenesService.storyboard` (`POST /content/assemble/storyboard`) gom cảnh và mô tả cảnh của nhiều video rồi gọi AI; `ContentVoiceService.storyboardVoice` (`POST /content/assemble/storyboard/voice`, đã gỡ ở Sprint 113: thay bằng `storyboard/read` rồi `storyboard/scenes` của Sprint 112); `assembleClipSchema.caption` in lời lên đoạn (Worker `media.assemble.captions`, đi qua `assembleCues` như phụ đề); Web `StoryboardBox.tsx` đầu AssemblePanel
- Tìm chữ cũ (Sprint 101): Worker xem 2 khung mỗi giây (`textFrameCount`, 24 đến 120 khung); có mô hình đọc chữ thì chữ thấy ở 2 khung là đủ
- AI xem lại vùng che (Sprint 98): trình duyệt tạo ảnh khoanh từng vùng (`coverSheet`), `POST content/assets/:id/review-covers`
  hỏi AI có xem ảnh vùng nào là chữ chèn đè cần che, vùng nào là chữ của cảnh quay; web bỏ dấu vùng không cần che
- Phụ đề gọn trong dải che và AI đọc chữ cũ (Sprint 97): `fitToBand` thu nhỏ chữ cho nằm trọn trong dải (không nới dải),
  `wrapRows`/`rowsCost` ngắt dòng theo câu; `run.py` đọc từng vùng bằng PP-OCRv4 (`TextReader`, `read_areas`), bỏ vùng không có chữ, trả `text`/`sure`; API trả `texts`
- Che chữ cũ theo giờ (Sprint 96): `find_text` trả khung đầu/cuối của từng vùng, `textAreaSeconds` đổi ra giây,
  vùng che có `fromSec`/`toSec`, `coverFilters` dùng `enable`; tính năng Worker `media.cover_times`
- Chữ trên dải che của video dựng (Sprint 95): `assembleSpots` chọn dải rộng nhất, `fitToBand` chia dòng và giữ cỡ chữ đọc được;
  web cho bỏ từng dải mà tìm chữ trả về (`keptCovers`)
- Màu chữ của video dựng (Sprint 94): `textColor`, `textOutline` của việc `media.assemble`, tính năng Worker
  `media.assemble.text_color` (chỉ cần khi có in chữ và màu khác mặc định); màu dải che do web đổi trên các vùng che trước khi gửi
- Phụ đề của các đoạn trong video dựng (Sprint 93): `subtitleId` trên từng đoạn, tính năng Worker `media.assemble.subtitles`;
  `assembleCues` dời lời của từng đoạn về thời điểm của nó trong video dựng; `agentCues` chỉ trả phụ đề mà việc nêu tên
- Nhạc nền trong Xử lý video (Sprint 87): `musicAssetId`, `musicVolume`, `duckMusic` của việc `media.video`; tính năng Worker
  `media.video.music`. `videoArgs` lồng nhạc sau khi đã cắt khoảng lặng, cho nhạc nhỏ lại theo giọng đọc lồng vào
- Độ to của nhạc (Sprint 88): `musicSound` trong Worker đưa nhạc về −16 LUFS (`MUSIC_LEVEL`) rồi mới nhân âm lượng, cho cả
  `media.video` và `media.assemble`
- AI so với ảnh gốc (Sprint 76, `qa.visual`): `POST content/items/:id/visual-check` (`ContentVisualCheckService`) gửi ảnh nguồn
  và ảnh thành phẩm cho AI qua bộ định tuyến, đọc câu trả lời bằng `parseVisualCheck` rồi lưu vào `content.visual_checks`
  theo phiên bản cùng audit. Khác biệt chỉ là cảnh báo `VISUAL_*` trong Kiểm định tự động (`withVisualFindings`), không chặn duyệt.
  Model: ưu tiên model có khả năng `vision` trong Model Registry (`applyRegistry`), không có thì dùng model mặc định.
  Với video (Sprint 78): API không có FFmpeg, nên trình duyệt lấy 6 khung hình thành một bảng JPEG (`lib/video-frames.ts`) và
  gửi tới `POST content/items/:id/visual-check-video?times=…`; `checkVideo` gửi ảnh nguồn và bảng đó cho AI, lưu cùng bảng
  `content.visual_checks`; audit ghi `framesFrom: "browser"` và mã băm của bảng vì máy chủ không tự kiểm được các khung.
- AI làm video từ ảnh (Sprint 77, `vid.image_to_video`): `ContentVideoGenService` gửi ảnh và lời mô tả tới Kling
  (`KLING_API_URL`, API key trong Secret Vault tên `kling.api_key`), lưu một dòng `content.video_generations`, rồi mỗi lần
  `POST content/ai-videos/:id/refresh` hỏi Kling một lần; khi xong, video được tải về (địa chỉ được kiểm tra chống SSRF) và
  thành thành phẩm video nháp có nguồn là ảnh gốc. Qua Dừng khẩn cấp; tiền trả thẳng cho Kling nên không qua Cost Governor.
  Sprint 81: `endAssetId` (chỉ `kling-4.0`) gửi thêm một ảnh của kho làm `last_frame`; dòng chạy giữ `end_asset_id` và thành phẩm truy về cả hai ảnh
- AI Đạo diễn sáng tạo (Sprint 82): `ContentCreativeService.brief` gửi yêu cầu của người dùng, tên và mô tả các ảnh, video dùng được của kho
  và danh mục công cụ `CREATIVE_TOOLS` tới bộ định tuyến AI; câu trả lời được lọc (`parseCreativePlan`) và tính giá. Chỉ là đề xuất:
  không tạo việc. Từ Sprint 84 kế hoạch có bước được lưu ở `content.creative_plans` (`list`, `markStep`, `remove`); đánh dấu bước
  đã làm chỉ đổi cờ `done` và ghi audit, không chạy gì
- Worker: `apps/worker/src/edit.ts` chạy từng bước (AI trong container, còn lại bằng sharp); `media-ai.ts` dựng ảnh, tải gói mô
  hình (`MODEL_PACK_INFO`: URL, SHA-256, kích thước, giấy phép) và chạy container `--network none --read-only --cap-drop ALL
  --user 65534` với gói gắn chỉ đọc, ảnh vào stdin, PNG ra stdout. `media-ai/run.py` chỉ có `remove_bg`, `upscale`, `transcribe` (Sprint 53), `selftest`.
- CI job `media-ai` dựng ảnh, chạy `selftest`, tải gói mô hình thật và chạy cả hai thao tác trên một ảnh mẫu.

## Phụ đề (Sprint 53)

- `content.subtitles` (RLS theo tenant): phụ đề của một video hoặc âm thanh trong kho nội dung gốc, các dòng (`cues`: bắt đầu,
  kết thúc, chữ) trong một cột jsonb, `revision` để hai người sửa cùng lúc không ghi đè nhau (409 `SUBTITLE_CHANGED`). Nguồn:
  `speech` (việc Worker `media.transcribe`), `import` (SRT/WebVTT, `parseSubtitleFile`), `translation` (`from_id` trỏ bản gốc).
- Nhận dạng: việc nội bộ `media.transcribe` chỉ đọc được đúng tệp của nó; Worker tách WAV 16 kHz bằng FFmpeg, chạy `transcribe
  <ngôn ngữ>` trong container Media AI với gói `speech` (dòng `progress <giây>` trên stderr thành tiến độ), gửi `POST
  agent/jobs/:id/transcript`. API cắt đoạn dài thành dòng tối đa 84 ký tự (`segmentsToCues`), không có lời nói thì phụ đề lỗi.
- Dịch: một AI task (`ai.tasks.subtitle_id`) qua cost governor, Emergency Stop và AI Provider như mọi việc AI; lời nhắc là các dòng
  `[n] chữ`, câu trả lời phải đủ mọi dòng, thời điểm giữ nguyên. Xong task thì `SubtitlesService.translated` đặt sẵn sàng hoặc lỗi.
- In lên video: `media.video` nhận `subtitleId` (phụ đề sẵn sàng của cùng video) và `subtitleStyle`; Worker tải dòng ở `GET
  agent/jobs/:id/subtitle`, dời theo đoạn cắt (`shiftCues`), ghi `subtitles.srt` vào thư mục việc và thêm bộ lọc `subtitles` của
  FFmpeg (chạy với cwd là thư mục đó, nên không có đường dẫn trong bộ lọc).
- Body JSON của API tối đa 1 MB (một phụ đề 3000 dòng).
- Che chữ cũ (Sprint 54): `media.video` nhận `covers` (tối đa 4 vùng, phần trăm của hình nguồn như đang hiển thị, `blur` hoặc
  `color`). `coverFilters` trong `apps/worker/src/video.ts` thêm các bước che vào đầu `filter_complex`, trước khi đổi cỡ, nên vùng
  che đi theo hình ở mọi tỉ lệ khung; logo và phụ đề mới nằm trên vùng đã che. Việc cũ không có `covers` vẫn chạy.
- Tính năng của Worker: schema dữ liệu việc ở Worker là `.strict()`, nên Worker cũ từ chối trường nó chưa biết. Vì vậy
  Worker gửi trong `capabilities` cả loại việc lẫn tính năng nó hiểu (`WORKER_FEATURES` trong `packages/contracts`). Khi giao
  việc (`WorkerJobsService.claim`), MARIS bỏ qua việc `media.video` dùng tính năng mà Worker không ghi, và `jobInputFor` bỏ
  các trường của tính năng đó khỏi dữ liệu giao đi. Thêm trường mới cho một loại việc thì thêm một tính năng, phép thử
  trong `jobFeatures` (và điều kiện SQL tương ứng trong `worker-jobs.service.ts`), và phần bỏ trường trong `jobInputFor`.
- Hai bản Worker chung một khóa thiết bị: `capabilities` của thiết bị là của lần báo cáo gần nhất, nên một bản Worker cũ chạy song
  song có thể xin được việc mà bản mới báo là làm được. Vì vậy mỗi lần xin việc Worker gửi lại `capabilities` của chính nó, và
  `claimCapabilities` lấy phần chung của danh sách đó với danh sách của thiết bị (không kèm danh sách: Worker cũ, không tính năng).
- Chia cảnh (Sprint 58): việc `media.analyze` cũng không có bảng riêng. Worker tìm chỗ chuyển cảnh bằng FFmpeg (`sceneArgs`,
  `scenesFromCuts`), gửi một bảng ảnh các cảnh làm kết quả `scenes` (một mục ảnh nháp, `content.media_outputs`) và trả danh sách
  cảnh trong `result`; API kiểm tra lại bằng `scenesResultSchema` trước khi đưa cho màn hình.
- AI mô tả cảnh (Sprint 59): `ContentScenesService.describe` chạy trên máy chủ, không qua Worker. Nó đọc bảng ảnh của lần chia
  cảnh mới nhất, gọi AI Router với ảnh đó (`ChatTurn.images`) sau Dừng khẩn cấp và Cost Governor, kiểm tra câu trả lời bằng
  `parseSceneNotes` (AI không được tin: phải đúng số cảnh) rồi lưu vào `content.scene_notes` theo việc Worker cùng audit.
- Làm bản theo ngôn ngữ (Sprint 60): `ContentLocalizeService` nối nhận dạng lời nói, AI dịch và lồng tiếng thành một lần chạy
  (`content.localizations`). Nó không làm bước nào, chỉ gọi dịch vụ sẵn có rồi chờ `SubtitlesService.onSettled`; chuyển bước
  bằng UPDATE có điều kiện theo trạng thái (`move`) để hai nơi gọi không chạy trùng. `GET .../localize` cũng thử chuyển bước,
  nên một lần báo bị lỡ (máy chủ khởi động lại) được bù khi có người xem.
- Dựng video từ nhiều đoạn (Sprint 61): việc `media.assemble` không có bảng riêng; đầu vào của việc là danh sách đoạn
  (`clips`), nhạc (`musicAssetId`) và khung hình. `ContentAssembleService` kiểm tra từng video và tệp nhạc (`usableFile`) rồi
  xếp việc; `ContentMediaService.agentFile` chỉ cho Worker tải các tệp có trong đầu vào đó, và `agentAssembled` lưu video gửi về
  một lần thành mục nháp có nguồn là tất cả các tệp đã dùng (`content.media_outputs`, preset `assembled`). Worker đưa mọi đoạn
  về cùng khung và 30 hình/giây rồi nối bằng bộ lọc `concat` của FFmpeg (`assembleArgs`), nên các đoạn khác cỡ, khác tốc độ
  hình hay không có tiếng vẫn nối được.
- Chuyển cảnh và chữ (Sprint 62): `transition` và `texts` là hai trường mới của `media.assemble`, mỗi trường có một tính năng
  Worker (`media.assemble.transition`, `media.assemble.texts`) theo đúng cách của `media.video`: `jobFeatures` tính việc cần gì,
  `WorkerJobsService.claim` không giao việc cho Worker thiếu tính năng, `jobInputFor` bỏ trường khỏi đầu vào trao cho Worker cũ.
  Worker nối bằng `xfade`/`acrossfade` khi mờ dần, và in chữ từ một tệp ASS do `assembleTexts` viết ra.
- Giọng đọc trong video dựng (Sprint 63): `voiceItemId` của `media.assemble` đi cùng đường với giọng đọc của `media.video`
  (`ContentMediaService.voice` kiểm tra và chốt phiên bản, `agentVoice` trao tệp cho Worker của việc, `voiceSources` đưa nguồn của
  giọng đọc vào video). Tính năng Worker `media.assemble.voice`; nhạc lùi theo giọng đọc bằng `sidechaincompress`.
- Giờ bắt đầu giọng đọc và chọn đoạn theo cảnh (Sprint 64): `voiceStartSec` của `media.assemble` cần tính năng Worker
  `media.assemble.voice_start` (bộ lọc `adelay`). Chọn đoạn theo cảnh chỉ ở web: `AssemblePanel` dùng lại `ScenePicker` và kết
  quả `media.analyze` đã có, không thêm đường dẫn API.
- Chống rung và chỉnh màu (Sprint 65): `stabilize` và `color` của `media.video`, tính năng Worker `media.video.stabilize` (chỉ
  khi FFmpeg có vid.stab; `canStabilize`) và `media.video.color`. Chống rung chạy hai lượt (`stabilizeDetectArgs` rồi
  `videoArgs`), tệp đo nằm trong thư mục làm việc của FFmpeg.
- Nhiều biến thể của video dựng (Sprint 66): `POST /content/assemble/variants` chỉ ở API, không có loại việc mới. Hàm
  `assemblyVariants` (contracts) mở một yêu cầu thành từ 2 đến 8 bản dựng; `ContentAssembleService.variants` xếp hàng tất cả
  trong một transaction bằng cùng `queue` của `assemble`.
- AI đề xuất bản dựng (Sprint 67): `POST /content/assets/:id/analyze/draft` chỉ ở API. `ContentScenesService.draft` đọc các
  cảnh của việc `media.analyze` mới nhất và mô tả trong `content.scene_notes`, gọi AI bằng chữ qua bộ định tuyến, rồi
  `parseAssemblyDraft` (contracts) lọc câu trả lời thành các đoạn và chữ cho biểu mẫu dựng. Không việc nào được xếp hàng.
- Khung hình bám theo chủ thể (Sprint 68): `reframe` của `media.video`, tính năng Worker `media.video.reframe`. Worker xem
  đoạn video ở dạng khung xám nhỏ (`scanReframe`), tính đường đi của khung cắt cho từng khung đầu ra (`reframePath`) và đưa
  vào bộ lọc `crop` bằng một biểu thức theo thời gian (`reframeExpr`). Chỉ FFmpeg, không có model.
- Tìm chữ in sẵn (Sprint 55): việc `media.find_text` không có bảng riêng, kết quả nằm trong `result` của việc Worker và được
  `ContentMediaService.textSearches` đọc lại qua `textAreasResultSchema` (Worker không được tin). Worker gửi khung hình thô RGB
  (`textFrameArgs`, cỡ là bội của 32) vào stdin của `run.py find_text W H`; container cộng bản đồ chữ của từng khung thành tỉ
  lệ số khung có chữ ở mỗi chỗ, giữ chỗ đạt ngưỡng, nối các ô gần nhau (`text_areas`, numpy thuần, không cần OpenCV) và trả tối
  đa 4 vùng. Mô hình là một tệp trong wheel `rapidocr.whl` của gói `text`, đọc bằng `zipfile`.
- Phụ đề đè lên vùng che: `coverMidPct` (`apps/worker/src/video.ts`) đổi tâm của vùng che lớn nhất từ hình nguồn sang hình
  kết quả của từng preset, rồi `subtitleFilter` đặt `MarginV` của libass (khung 288 đơn vị) theo đó.

## Kiểm thử bảo mật (Giai đoạn 12)

- `apps/api/test/sprint44.e2e-spec.ts` đọc bảng route từ metadata của Nest (`ModulesContainer`, `PATH_METADATA`, `GUARDS_METADATA`, `maris:permission`) và bảng, chính sách từ `pg_catalog`, nên route và bảng mới tự vào bộ quét. Route công khai và ngữ cảnh hệ thống của RLS là danh sách được xem xét trong test. Chi tiết: `docs/SECURITY.md`.
- `isPrivate` (`apps/api/src/ai/url-guard.ts`) đọc IPv6 thành 8 nhóm và kiểm IPv4 nằm bên trong; mọi kiểm tra SSRF (AI Provider, Connector, website, kho Git, giọng đọc) dùng chung hàm này.
- Kiểm thử tải: `packages/loadtest` (CLI, chỉ chạy với database `*loadtest*` và API cục bộ trừ khi được phép). Một tiến trình API khoảng 300 thao tác/giây trên 4 CPU. Chạy nhiều tiến trình API cần chuyển các vòng `setInterval` trong API (outbox, Meta, TikTok, YouTube, website, cửa hàng, quảng cáo) sang một vai trò nền riêng. Chi tiết: `docs/LOAD_TEST.md`.
- Phục hồi: `maris.sh` ghi `update-in-progress` (bản cũ, bản mới, bản sao lưu, tiến trình) trước khi đổi phiên bản và xóa khi xong hoặc đã quay về; còn tệp mà tiến trình đã chết là lần cập nhật bị ngắt (`recover`). Bản sao lưu được khôi phục thử vào database `maris_verify_<pid>` cạnh database thật. `deploy/test-recovery.sh` là bài kiểm thử phục hồi. Chi tiết: `docs/RECOVERY.md`.
- Hồi quy: `apps/api/test/routes.ts` là bảng route dùng chung cho test bảo mật và hợp đồng API (thêm cách mỗi route đọc body: có `ZodPipe` hay không). `part40.ts` nối 32 tình huống của Phần 40 với test; `api-contract.json` ghim route và quyền.
- Tạo tenant: `AuthService.createTenant` đếm tenant người đó đã tạo dưới ngữ cảnh chỉ có người dùng (RLS: tenant mình là thành viên), rồi tạo tenant, vai trò có sẵn, Owner và audit trong ngữ cảnh của tenant mới.
- `TRUST_PROXY`: số là số bước proxy được tin, `true`/`false`, còn lại là danh sách địa chỉ (Express `trust proxy`).

## Quyết định

Xem `docs/adr/`.

## B2B Engine (GĐ07.4.9, Sprint B1–B2)

`apps/api/src/b2b`. Thiết kế đầy đủ ở `docs/b2b/`. Hai đường vào tách biệt:

- Nhân viên: `B2bController` (`/b2b`), `AuthGuard` + `TenantGuard` + quyền `b2b.*`, `DbService.withContext`, RLS theo tenant như mọi module.
- Người của doanh nghiệp đối tác: không phải thành viên tenant. `PartnerGuard` đọc `X-Partner-Company-Id`, tìm thành viên qua view
  `b2b_portal.my_companies`, rồi `DbService.withPartner` mở transaction với `SET LOCAL ROLE maris_partner`. Role này chỉ có
  `SELECT` trên các view của schema `b2b_portal`; mỗi view lọc theo `maris_ctx.partner_company_id()` (hoặc người đang đăng nhập).
  `maris_app` được `SET ROLE maris_partner` nhưng không thừa hưởng quyền của nó (`WITH INHERIT FALSE`).
- Đăng ký công khai: `b2b.portal_tenant(key)` (`SECURITY DEFINER`) tìm tenant theo đường dẫn đang mở, rồi ghi người dùng, doanh
  nghiệp, chi nhánh đầu, chủ doanh nghiệp, audit và sự kiện `partner.company.registered` trong một transaction.
- Cờ `B2B_ENABLED` (mặc định tắt): service và `PartnerGuard` trả 404 `B2B_DISABLED`.
- Việc người đối tác tự làm (Sprint B2, `PartnerSelfService`): gửi giấy tờ, mời, hủy lời mời, gỡ người. Ghi chạy dưới `maris_app`
  trong tenant của doanh nghiệp mà `PartnerGuard` đã xác minh, luôn lấy doanh nghiệp từ ngữ cảnh chứ không từ thân yêu cầu.
  Giấy tờ lưu như `ai.files` (`LocalFileStorage`, khóa `tenant/uuid`) và được tính vào dung lượng bản quyền. Nhận lời mời dùng
  `b2b.invite_by_token(hash)` (`SECURITY DEFINER`), giống lời mời thành viên.
- Hạng đại lý: `TiersService` (`/b2b/tiers`), đổi hạng một đối tác qua `POST /b2b/companies/:id/tier` với `b2b.approve`.
