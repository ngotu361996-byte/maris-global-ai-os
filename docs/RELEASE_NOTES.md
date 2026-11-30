# Release Notes

## MARIS 1.0.0 (ứng viên, chưa phát hành)

Bản phát hành đầu tiên của MARIS Enterprise 10.0: Giai đoạn 0–13 của đặc tả, Sprint 1–51. Mọi phần (máy chủ, web, Worker, Desktop,
SDK) cùng số 1.0.0. Ngày phát hành được ghi khi chủ hệ thống nghiệm thu bản DEMO và phê duyệt rõ ràng; cách phát hành ở
[RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md). Chi tiết từng sprint ở [PROJECT_STATUS.md](../PROJECT_STATUS.md), báo cáo từng giai đoạn ở
[docs/phases](phases).

### Nền tảng (Giai đoạn 1–2)

- Monorepo, PostgreSQL với Row-Level Security theo tenant, API chạy bằng role không vượt RLS.
- Đăng nhập, MFA TOTP, phiên an toàn, vai trò và quyền, mời thành viên, nhiều doanh nghiệp trên một bản cài.
- Secret Vault mã hóa AES-256-GCM; nhật ký kiểm toán chỉ thêm, có chuỗi mã băm; outbox sự kiện.

### AI Central Command (Giai đoạn 3)

- AI Gateway nhiều nhà cung cấp (OpenAI, Claude, Gemini, Ollama, tương thích OpenAI) với AI dự phòng, ngắt mạch, Cost Governor.
- Chat AI, Hội đồng AI, 34 AI Agent, bộ nhớ dự án, tệp đính kèm, giọng nói.
- Giao việc có phê duyệt, Dừng khẩn cấp, AI Tổng điều hành lập kế hoạch nhiều bước.

### Hệ sinh thái mở (Giai đoạn 4)

- Skill, Workflow Studio, Connector Hub (chống SSRF, Connector mới luôn chưa kích hoạt), Trung tâm Plugin và Extension SDK.

### Hạ tầng (Giai đoạn 5)

- Thiết bị và Worker (ghép nối, nhịp tim, tài nguyên, GPU), giao việc cho Worker, sandbox chạy mã, giám sát hệ thống.

### Content Factory (Giai đoạn 6)

- Kho nội dung gốc và thành phẩm có phiên bản, AI viết nội dung, xử lý ảnh và video trên Media Worker, giọng đọc AI, kiểm định chính sách.

### Meta và đa nền tảng (Giai đoạn 7–8)

- Meta: kết nối, API Governor, đăng Page và Instagram, hộp thư bình luận và tin nhắn, CRM và Lead Ads, trung tâm quảng cáo.
- Google và YouTube, TikTok, Shopify và POSCake, Website (GA4, Search Console), Google Ads, TikTok Ads, lịch xuất bản chung.

### Business Intelligence (Giai đoạn 9)

- Doanh thu từ đơn thật, chi phí và lợi nhuận, hiệu suất kinh doanh, bảng điều khiển chính, báo cáo tài chính và đối chiếu quảng cáo.

### AI Development Studio (Giai đoạn 10)

- Kho mã và Git Manager, AI lập trình trong nhánh riêng, Test Center và Error Center trong sandbox, tự nâng cấp có phê duyệt,
  Approval Center, Release Manager.

### Đóng gói (Giai đoạn 11)

- License Engine, Release Server có ký số, gói cài máy chủ Docker (`maris.sh`), bộ cài Windows cho Worker, GPU Worker, Code Runner,
  MARIS Desktop Pro.

### Bảo mật và kiểm thử (Giai đoạn 12)

- Quét bảo mật mọi route và mọi bảng, kiểm thử tải 10, 100, 1.000 tenant, sao lưu có khôi phục thử và Disaster Recovery,
  hồi quy 32 tình huống Phần 40, hợp đồng API.

### DEMO (Giai đoạn 13)

- Build DEMO và bản xem trước (ảnh chụp từng trang trước khi duyệt nâng cấp).
- Bản cài DEMO có dữ liệu mẫu, trang Nghiệm thu 40 trung tâm, trang Nhật ký kiểm toán.
- Bộ tài liệu bàn giao Phần 42 ([HANDOVER.md](HANDOVER.md)).

### Phát hành (Giai đoạn 14)

- Một số phiên bản cho mọi phần (`pnpm version:check`, `pnpm version:set`), CI kiểm mỗi lần.
- Gói máy chủ dựng lại được (`deploy/package.sh`: cùng commit cho ra cùng tệp, kèm SHA-256).
- Quy trình `Release` theo tag `v<phiên bản>`: gói máy chủ, bộ cài Worker, GPU Worker, Code Runner, Desktop, `SHA256SUMS`, bản nháp
  GitHub Release. Ký và đưa lên Release Server do chủ hệ thống làm sau phê duyệt.

### Nâng cấp từ bản phát triển

```
git pull
pnpm install
pnpm build
pnpm db:migrate
```

Máy chủ Docker: `maris.sh update` (tự sao lưu, chạy migration, lỗi thì quay về).

### Giới hạn đã biết

Xem [ROADMAP.md](ROADMAP.md#giới-hạn-hiện-tại). Những điểm cần biết trước khi dùng thật:

- Bộ cài Windows (Desktop, Worker) chưa ký số: Windows SmartScreen cảnh báo khi cài.
- Một máy chủ, một tiến trình API; sao lưu chụp toàn bộ (chưa có point-in-time).
- Chưa có kiểm thử xâm nhập của bên thứ ba.
- Chức năng của một nền tảng (Meta, Google, TikTok) chỉ chạy khi ứng dụng được nền tảng cấp quyền và xét duyệt.
