# Sơ đồ hệ thống

Các sơ đồ dưới đây viết bằng Mermaid (GitHub hiển thị thành hình). Chi tiết từng phần ở [ARCHITECTURE.md](ARCHITECTURE.md).

## Thành phần

```mermaid
flowchart LR
  subgraph Người dùng
    B[Trình duyệt]
    D[MARIS Desktop Pro<br/>Windows]
  end
  subgraph Máy chủ MARIS
    C[Caddy<br/>HTTPS]
    W[Web<br/>Next.js]
    A[API<br/>NestJS /api/v1]
    M[Migrate<br/>chạy khi cài, cập nhật]
    P[(PostgreSQL 16<br/>RLS theo tenant)]
    R[(Redis<br/>hàng đợi, giới hạn tốc độ)]
    F[(Ổ đĩa tệp<br/>FILE_STORAGE_DIR)]
  end
  subgraph Máy Worker
    GW[GPU, Media,<br/>AI cục bộ Worker]
    CR[Code Runner<br/>Docker sandbox]
  end
  subgraph Dịch vụ ngoài
    AI[AI Provider<br/>OpenAI, Claude, Gemini, Ollama]
    META[Meta Graph API]
    GG[Google, YouTube,<br/>GA4, Search Console, Ads]
    TT[TikTok, TikTok Ads]
    SH[Shopify, POSCake]
    GH[Kho Git]
    RS[Release Server<br/>của chủ hệ thống]
  end
  B --> C --> W
  C --> A
  D --> A
  W --> A
  A --> P
  A --> R
  A --> F
  M --> P
  GW -- nhận việc, gửi kết quả --> A
  CR -- nhận việc kiểm thử --> A
  A --> AI
  A --> META
  A --> GG
  A --> TT
  A --> SH
  A --> GH
  A -- kiểm tra, tải cập nhật --> RS
```

## Một request có tenant

```mermaid
sequenceDiagram
  participant U as Người dùng
  participant G as AuthGuard
  participant T as TenantGuard
  participant S as Service
  participant DB as PostgreSQL (maris_app)
  U->>G: Authorization: Bearer, X-Tenant-Id
  G->>G: kiểm phiên (băm), CSRF khi dùng cookie
  G->>T: người dùng
  T->>DB: thành viên của tenant? quyền của vai trò
  T->>T: bỏ quyền của mô-đun bản quyền không gồm
  T->>S: @RequirePermission đạt
  S->>DB: withContext: SET maris_ctx.tenant_id, user_id
  Note over DB: RLS chỉ cho thấy dòng của tenant
  S->>DB: ghi nghiệp vụ + AuditService.append (cùng transaction)
  S-->>U: kết quả
```

## Việc chạy trên Worker

```mermaid
sequenceDiagram
  participant A as API
  participant Q as Hàng đợi (worker_jobs)
  participant W as Worker (khóa thiết bị)
  A->>Q: tạo việc (loại, đầu vào, máy chỉ định)
  W->>A: POST agent/jobs/claim (khả năng của máy)
  A-->>W: việc hợp với khả năng
  W->>W: chạy (FFmpeg, Ollama, Docker sandbox)
  W->>A: tiến độ, nhật ký, ảnh DEMO
  W->>A: kết quả hoặc lỗi
  Note over A,W: mất tín hiệu thì việc quay lại hàng đợi cho máy khác
```

## Nâng cấp và phát hành

```mermaid
flowchart LR
  T[Việc AI lập trình<br/>trong nhánh riêng] --> K[Kiểm thử trong sandbox<br/>Code Runner]
  K --> DM[Build DEMO,<br/>ảnh chụp từng trang]
  DM --> AP[Approval Center<br/>duyệt theo cấp]
  AP --> RM[Release Manager<br/>quét secret, ký Ed25519]
  RM --> RS[Release Server<br/>kênh stable, beta, demo]
  RS --> CL[Bản cài khách hàng<br/>kiểm chữ ký, SHA-256]
  CL --> UP[maris.sh update<br/>sao lưu trước, tự quay về khi lỗi]
```
