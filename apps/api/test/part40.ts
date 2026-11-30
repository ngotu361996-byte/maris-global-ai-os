/**
 * The 32 required scenarios of spec Part 40 and the tests that prove each one. The regression test
 * (sprint47.e2e-spec.ts) fails when a scenario has no test, or a test named here no longer exists,
 * so a scenario cannot silently lose its coverage. `ci` names a job of .github/workflows/ci.yml for
 * what only a real machine can show (Windows installers, Docker install, update, recovery).
 */
export interface Proof {
  /** A spec under apps/api/test (or a path from the repository root) and the exact title of a test in it. */
  file?: string;
  test?: string;
  /** A CI job, and the script or step it runs. */
  ci?: string;
  step?: string;
}

export const SCENARIOS: { n: number; name: string; proofs: Proof[] }[] = [
  { n: 1, name: 'Đăng ký Tenant mới', proofs: [
    { file: 'core.e2e-spec.ts', test: 'bootstraps the first owner and tenant exactly once' },
    { file: 'sprint47.e2e-spec.ts', test: 'lets a signed-in person start a new tenant and become its Owner' },
  ] },
  { n: 2, name: 'Cách ly dữ liệu giữa Tenant', proofs: [
    { file: 'core.e2e-spec.ts', test: 'isolates tenants: a foreign tenant id is refused and RLS hides its rows' },
    { file: 'sprint44.e2e-spec.ts', test: 'refuses another tenant on every tenant route, whatever the user holds' },
    { file: 'sprint44.e2e-spec.ts', test: 'shows another tenant, or no tenant, none of the rows of any tenant table' },
    { file: 'sprint47.e2e-spec.ts', test: 'keeps the new tenant apart from the first one' },
    { ci: 'load-test', step: 'packages/loadtest' },
  ] },
  { n: 3, name: 'Kết nối AI', proofs: [{ file: 'ai.e2e-spec.ts', test: 'lists models and tests a provider through its own API' }] },
  { n: 4, name: 'AI chính gặp lỗi', proofs: [
    { file: 'ai.e2e-spec.ts', test: 'fails over to the next provider when the primary errors, after retrying' },
    { file: 'ai.e2e-spec.ts', test: 'times out a silent provider and moves on' },
  ] },
  { n: 5, name: 'AI dự phòng tiếp quản', proofs: [
    { file: 'ai.e2e-spec.ts', test: 'opens the circuit after repeated failures and skips that provider' },
    { file: 'sprint5.e2e-spec.ts', test: 'skips a provider over its budget and fails over to the next' },
    { file: 'sprint36.e2e-spec.ts', test: 'carries on unfinished work with another AI, keeping the context' },
  ] },
  { n: 6, name: 'Giao việc bằng Chat', proofs: [{ file: 'sprint47.e2e-spec.ts', test: 'turns a chat reply into a task that runs after approval and stays linked to the chat' }] },
  { n: 7, name: 'Tạo Workflow', proofs: [
    { file: 'sprint10.e2e-spec.ts', test: 'checks the steps and their references, and lets only ai.manage create' },
    { file: 'sprint10.e2e-spec.ts', test: 'runs skills as approved tasks, waits for the approval step, then completes' },
  ] },
  { n: 8, name: 'Tạo Skill', proofs: [{ file: 'sprint9.e2e-spec.ts', test: 'lets only ai.manage create skills, and checks placeholders and field names' }] },
  { n: 9, name: 'Cài Plugin', proofs: [
    { file: 'sprint12.e2e-spec.ts', test: 'installs the sample with every part off, and activates unsigned only when told to' },
    { file: 'sprint12.e2e-spec.ts', test: 'checks signatures against trusted publisher keys' },
  ] },
  { n: 10, name: 'Sản xuất video', proofs: [{ file: 'sprint19.e2e-spec.ts', test: 'saves each video and the cover once, as new items traced to the video, logo and voice' }] },
  { n: 11, name: 'Xử lý hình ảnh', proofs: [{ file: 'sprint18.e2e-spec.ts', test: 'saves each output once as a new image item traced to the image, logo and job' }] },
  { n: 12, name: 'Tạo nội dung', proofs: [{ file: 'sprint17.e2e-spec.ts', test: 'writes the next version from verified facts as an approved AI task, with cost and lineage' }] },
  { n: 13, name: 'Kết nối nền tảng hợp lệ', proofs: [
    { file: 'sprint21.e2e-spec.ts', test: 'signs in, stores sealed tokens and syncs Pages, Instagram and ad accounts' },
    { file: 'sprint26.e2e-spec.ts', test: 'signs in through Google with PKCE and a one-time state, asking for YouTube only' },
    { file: 'sprint27.e2e-spec.ts', test: 'signs in through TikTok with a one-time state and a PKCE challenge in hex' },
    { file: 'sprint28.e2e-spec.ts', test: 'connects Shopify with the client credentials grant' },
  ] },
  { n: 14, name: 'API đạt ngưỡng hạn mức', proofs: [
    { file: 'sprint21.e2e-spec.ts', test: 'stops for as long as Meta asks when Meta limits the app, and records what it refused' },
    { file: 'sprint26.e2e-spec.ts', test: 'waits for the next quota day when Google says the quota is used up' },
    { file: 'sprint27.e2e-spec.ts', test: 'waits when TikTok limits calls, and refreshes a token that stopped working' },
    { file: 'sprint2.e2e-spec.ts', test: 'returns 429 with Retry-After once the login limit for one e-mail is exceeded' },
  ] },
  { n: 15, name: 'Tạm dừng API', proofs: [
    { file: 'sprint47.e2e-spec.ts', test: 'pauses an AI provider: work moves to the next one, and nothing goes to the paused one' },
    { file: 'sprint11.e2e-spec.ts', test: 'runs a connector step in a workflow, and fails it while the connector is off' },
    { file: 'sprint5.e2e-spec.ts', test: 'stops chat and tasks for the whole tenant until an approver turns AI back on' },
  ] },
  { n: 16, name: 'Khôi phục API', proofs: [
    { file: 'sprint47.e2e-spec.ts', test: 'turns the provider back on: it is primary again' },
    { file: 'sprint5.e2e-spec.ts', test: 'stops chat and tasks for the whole tenant until an approver turns AI back on' },
  ] },
  { n: 17, name: 'Không gửi trùng tin nhắn', proofs: [
    { file: 'sprint23.e2e-spec.ts', test: 'replies on Messenger as the Page, once per click, and ignores the echo' },
    { file: 'sprint23.e2e-spec.ts', test: 'takes only deliveries signed with the App Secret, each change once' },
    { file: 'sprint2.e2e-spec.ts', test: 'publishes events written with each change to BullMQ, once' },
  ] },
  { n: 18, name: 'Không đăng trùng nội dung', proofs: [
    { file: 'sprint22.e2e-spec.ts', test: 'posts a text to a Page with its own token, then marks the item published' },
    { file: 'sprint22.e2e-spec.ts', test: 'gives up after three Meta errors and marks posts stopped half-way as unknown' },
    { file: 'sprint27.e2e-spec.ts', test: 'keeps going after a cut connection, and starts over when TikTok gives a post up' },
  ] },
  { n: 19, name: 'Worker mất kết nối', proofs: [{ file: 'sprint13.e2e-spec.ts', test: 'records heartbeats, raises warnings once, and reports offline after missed beats' }] },
  { n: 20, name: 'Chuyển công việc sang Worker khác', proofs: [{ file: 'sprint14.e2e-spec.ts', test: 'moves a job to another worker when its worker goes quiet, and stops the old one' }] },
  { n: 21, name: 'AI lập trình trên Branch riêng', proofs: [
    { file: 'sprint35.e2e-spec.ts', test: 'edits files only inside a workspace on its own branch' },
    { file: 'sprint35.e2e-spec.ts', test: 'commits as the person and pushes the workspace branch, never the default one' },
    { file: 'sprint36.e2e-spec.ts', test: 'codes through file actions only inside the workspace and logs every step' },
  ] },
  { n: 22, name: 'Tạo bản DEMO', proofs: [
    { file: 'sprint48.e2e-spec.ts', test: 'shows the screenshots of each page with the change, and lets it be released' },
    { file: 'sprint48.e2e-spec.ts', test: 'holds a change whose DEMO has a broken page, and lists the page as an error' },
    { file: 'apps/worker/src/worker.test.ts', test: 'Build DEMO starts the built app and sends a screenshot of each page' },
    { file: 'sprint40.e2e-spec.ts', test: 'offers a licensed install what its channel and the rollout give it, signed' },
  ] },
  { n: 23, name: 'Kiểm tra chéo mã nguồn', proofs: [{ file: 'sprint36.e2e-spec.ts', test: 'lets a second AI check the change and send it back' }] },
  { n: 24, name: 'Phê duyệt Release', proofs: [
    { file: 'sprint38.e2e-spec.ts', test: 'holds a level 3 change for approval and tests on exactly that code, then rolls it back' },
    { file: 'sprint40.e2e-spec.ts', test: 'publishes only complete, signed packages from the system owner’s install' },
  ] },
  { n: 25, name: 'Build bộ cài Windows', proofs: [
    { ci: 'windows-installers', step: 'installers/windows/build.sh' },
    { ci: 'desktop-windows', step: 'apps/desktop/test-install.ps1' },
  ] },
  { n: 26, name: 'Cài đặt trên máy khác', proofs: [
    { ci: 'windows-installers-test', step: 'test-install.ps1' },
    { ci: 'server-package', step: 'maris.sh install' },
    { ci: 'server-package', step: 'deploy/test-recovery.sh' },
  ] },
  { n: 27, name: 'Cập nhật phần mềm', proofs: [
    { file: 'sprint40.e2e-spec.ts', test: 'keeps a download only when its signature and checksum match, and waits for running work' },
    { file: 'sprint43.e2e-spec.ts', test: 'offers a paired Desktop the newest Desktop an administrator made ready, signed' },
    { ci: 'server-package', step: 'deploy/test-recovery.sh' },
  ] },
  { n: 28, name: 'Mất kết nối khi cập nhật', proofs: [
    { file: 'sprint40.e2e-spec.ts', test: 'keeps a download only when its signature and checksum match, and waits for running work' },
    { ci: 'server-package', step: 'deploy/test-recovery.sh' },
  ] },
  { n: 29, name: 'Rollback', proofs: [
    { file: 'sprint40.e2e-spec.ts', test: 'rolls an install back when a version it runs is withdrawn' },
    { file: 'sprint12.e2e-spec.ts', test: 'keeps versions, rolls back, and checks dependencies before activation and removal' },
    { ci: 'server-package', step: 'deploy/test-recovery.sh' },
  ] },
  { n: 30, name: 'Khôi phục Backup', proofs: [{ ci: 'server-package', step: 'deploy/test-recovery.sh' }] },
  { n: 31, name: 'Không rò rỉ Secret', proofs: [
    { file: 'sprint44.e2e-spec.ts', test: 'is in no answer of any list or detail the owner can read' },
    { file: 'sprint44.e2e-spec.ts', test: 'is stored encrypted and is in no audit log or event' },
    { file: 'sprint38.e2e-spec.ts', test: 'stops a change that adds a secret, whatever its level' },
    { ci: 'build-test', step: 'gitleaks' },
  ] },
  { n: 32, name: 'Không tự ý Deploy Production', proofs: [
    { file: 'sprint38.e2e-spec.ts', test: 'gives the coding AI no way to approve or release' },
    { file: 'sprint40.e2e-spec.ts', test: 'keeps a download only when its signature and checksum match, and waits for running work' },
    { file: 'packages/loadtest/src/loadtest.test.ts', test: 'refuses a database or API that is not a test one' },
  ] },
];
