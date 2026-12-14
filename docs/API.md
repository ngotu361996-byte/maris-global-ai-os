<!-- Tệp sinh tự động bởi apps/api/test/sprint50.e2e-spec.ts. Không sửa tay: chạy UPDATE_DOCS=1 để cập nhật. -->

# Tài liệu API

Mọi đường dẫn bắt đầu bằng `/api/v1`. Đăng nhập bằng `POST /auth/login` để lấy token, gửi `Authorization: Bearer <token>` và
`X-Tenant-Id: <id doanh nghiệp>` ở mỗi yêu cầu. Route của thiết bị (`agent/...`) dùng header `X-Maris-Device` thay cho token.
Lỗi luôn có dạng `{ "error": { "code", "message", "details"? } }`; body sai trả 400 `VALIDATION_FAILED`.

Có 492 route. Cột **Quyền**: quyền cần có trong doanh nghiệp; `PUBLIC` là không cần đăng nhập, `đăng nhập` là chỉ cần phiên đăng nhập.
Cột **Body**: các trường của nội dung JSON (dấu `?` là không bắt buộc); kiểu chi tiết và giới hạn nằm trong schema Zod ở `packages/contracts/src`.

## about – Thông tin bản cài

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/about` | PUBLIC |  |

## ads – Quảng cáo Meta

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| PATCH | `/ads/accounts/:id` | ads.approve | `dailyCap`: number hoặc null |
| GET | `/ads/campaigns` | ads.read |  |
| GET | `/ads/campaigns/:id` | ads.read |  |
| GET | `/ads/changes` | ads.read |  |
| POST | `/ads/changes/:id/approve` | ads.approve | `note?`: string |
| POST | `/ads/changes/:id/reject` | ads.manage | `note?`: string |
| POST | `/ads/objects/:id/budget` | ads.manage | `dailyBudget`: number, `reason?`: string |
| POST | `/ads/objects/:id/status` | ads.manage | `status`: ACTIVE/PAUSED, `reason?`: string |
| GET | `/ads/summary` | ads.read |  |
| POST | `/ads/sync` | ads.manage |  |

## ads-multi – Quảng cáo đa nền tảng

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/ads-multi` | ads.read |  |
| DELETE | `/ads-multi/accounts/:id` | ads.manage |  |
| PATCH | `/ads-multi/accounts/:id` | ads.manage | `enabled`: boolean |
| POST | `/ads-multi/accounts/:id/sync` | ads.manage |  |
| POST | `/ads-multi/google/accounts` | ads.manage | `connectionId`: uuid, `customerId`: string, `loginCustomerId?`: string hoặc null |
| GET | `/ads-multi/google/customers` | ads.manage |  |
| GET | `/ads-multi/report` | ads.read |  |
| PATCH | `/ads-multi/settings` | ads.manage | `googleDevTokenSecret?`: string hoặc null, `tiktokAppId?`: string hoặc null, `tiktokSecretName?`: string hoặc null |
| POST | `/ads-multi/sync` | ads.manage |  |
| POST | `/ads-multi/tiktok/accounts` | ads.manage | `authId`: uuid, `advertiserId`: string |
| DELETE | `/ads-multi/tiktok/auths/:id` | ads.manage |  |
| GET | `/ads-multi/tiktok/auths/:id/advertisers` | ads.manage |  |
| POST | `/ads-multi/tiktok/oauth/callback` | ads.manage | `authCode`: string, `state`: string |
| POST | `/ads-multi/tiktok/oauth/start` | ads.manage |  |

## agent – Thiết bị và Worker (xác thực bằng khóa thiết bị)

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/agent/desktop/update` | thiết bị (`X-Maris-Device`) |  |
| GET | `/agent/desktop/update/:id/file` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/heartbeat` | thiết bị (`X-Maris-Device`) | `cpuPct`: number hoặc null, `ramUsedMb`: number hoặc null, `ramTotalMb`: number hoặc null, `diskUsedGb`: number hoặc null, `diskTotalGb`: number hoặc null, `gpus?`: object[], `cpuTempC?`: number hoặc null, `agentVersion?`: string, `capabilities?`: string[] |
| POST | `/agent/jobs/:id/edit-result` | thiết bị (`X-Maris-Device`) |  |
| GET | `/agent/jobs/:id/files/:assetId` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/jobs/:id/finish` | thiết bị (`X-Maris-Device`) | `status`: completed/failed/cancelled, `result?`: any, `errorCode?`: string, `errorMessage?`: string, `logs?`: object[] |
| GET | `/agent/jobs/:id/items/:itemId` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/jobs/:id/outputs` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/jobs/:id/previews/:index` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/jobs/:id/progress` | thiết bị (`X-Maris-Device`) | `progress?`: integer, `note?`: string, `logs?`: object[] |
| GET | `/agent/jobs/:id/subtitle` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/jobs/:id/transcript` | thiết bị (`X-Maris-Device`) | `language`: string, `languageProbability?`: number, `durationSec`: number, `segments`: object[] |
| GET | `/agent/jobs/:id/workspace` | thiết bị (`X-Maris-Device`) |  |
| POST | `/agent/jobs/claim` | thiết bị (`X-Maris-Device`) | `capabilities?`: string[] |
| POST | `/agent/pair` | thiết bị (`X-Maris-Device`) | `pairing`: string, `info`: object |

## ai – AI Gateway, Chat, Agent, Skill, Giao việc, Bộ nhớ

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/ai/activity` | ai.chat |  |
| GET | `/ai/agents` | ai.chat |  |
| POST | `/ai/agents` | ai.manage | `key`: string, `name`: string, `role`: string, `systemPrompt`: string, `evalCriteria?`: string hoặc null, `providerId?`: uuid hoặc null, `model?`: string hoặc null, `status?`: active/paused, `accessLevel?`: read/analyze/plan/prepare/execute/control/develop/deploy |
| DELETE | `/ai/agents/:id` | ai.manage |  |
| PATCH | `/ai/agents/:id` | ai.manage | `name?`: string, `role?`: string, `systemPrompt?`: string, `evalCriteria?`: string hoặc null, `providerId?`: uuid hoặc null, `model?`: string hoặc null, `status?`: active/paused, `accessLevel?`: read/analyze/plan/prepare/execute/control/develop/deploy |
| GET | `/ai/agents/:id/versions` | ai.chat |  |
| GET | `/ai/agents/templates` | ai.chat |  |
| POST | `/ai/agents/templates` | ai.manage | `keys?`: string[] |
| GET | `/ai/budgets` | ai.chat |  |
| PUT | `/ai/budgets` | ai.manage | `providerId`: uuid hoặc null, `monthlyUsd`: number |
| DELETE | `/ai/budgets/:id` | ai.manage |  |
| GET | `/ai/conversations` | ai.chat |  |
| POST | `/ai/conversations` | ai.chat | `title?`: string, `providerId?`: uuid hoặc null, `model?`: string hoặc null, `agentId?`: uuid hoặc null, `projectId?`: uuid hoặc null, `mode?`: chat/research/command/expert/coding/monitor/software |
| DELETE | `/ai/conversations/:id` | ai.chat |  |
| GET | `/ai/conversations/:id` | ai.chat |  |
| PATCH | `/ai/conversations/:id` | ai.chat | `title?`: string, `providerId?`: uuid hoặc null, `model?`: string hoặc null, `agentId?`: uuid hoặc null, `projectId?`: uuid hoặc null, `mode?`: chat/research/command/expert/coding/monitor/software |
| POST | `/ai/conversations/:id/messages` | ai.chat | `content`: string, `attachmentIds?`: uuid[], `providerId?`: uuid hoặc null, `model?`: string hoặc null |
| GET | `/ai/councils` | ai.chat |  |
| POST | `/ai/councils` | ai.chat | `question`: string, `members`: object[], `critique?`: boolean, `maxCostUsd`: number, `projectId?`: uuid hoặc null |
| GET | `/ai/councils/:id` | ai.chat |  |
| POST | `/ai/councils/:id/cancel` | ai.chat |  |
| DELETE | `/ai/emergency-stop` | ai.approve |  |
| GET | `/ai/emergency-stop` | ai.chat |  |
| POST | `/ai/emergency-stop` | ai.chat | `reason?`: string |
| GET | `/ai/files` | ai.chat |  |
| POST | `/ai/files` | ai.chat |  |
| DELETE | `/ai/files/:id` | ai.chat |  |
| GET | `/ai/files/:id/content` | ai.chat |  |
| DELETE | `/ai/memories/:id` | ai.memory |  |
| PATCH | `/ai/memories/:id` | ai.memory | `title?`: string, `content?`: string, `pinned?`: boolean |
| GET | `/ai/models` | ai.chat |  |
| POST | `/ai/models` | ai.manage | `providerId`: uuid, `model`: string, `capabilities`: chat/reasoning/coding/long_context/vision/fast/low_cost[], `contextWindow?`: integer hoặc null, `inputCostPerMtok?`: number hoặc null, `outputCostPerMtok?`: number hoặc null, `enabled?`: boolean |
| DELETE | `/ai/models/:id` | ai.manage |  |
| PATCH | `/ai/models/:id` | ai.manage | `capabilities?`: chat/reasoning/coding/long_context/vision/fast/low_cost[], `contextWindow?`: integer hoặc null, `inputCostPerMtok?`: number hoặc null, `outputCostPerMtok?`: number hoặc null, `enabled?`: boolean |
| GET | `/ai/plans` | ai.chat |  |
| POST | `/ai/plans` | ai.chat | `goal`: string, `budgetUsd`: number, `projectId?`: uuid hoặc null |
| GET | `/ai/plans/:id` | ai.chat |  |
| POST | `/ai/plans/:id/accept` | ai.chat |  |
| POST | `/ai/plans/:id/discard` | ai.chat |  |
| POST | `/ai/plans/:id/report` | ai.chat |  |
| GET | `/ai/projects` | ai.chat |  |
| POST | `/ai/projects` | ai.memory | `name`: string, `description?`: string hoặc null |
| DELETE | `/ai/projects/:id` | ai.memory |  |
| PATCH | `/ai/projects/:id` | ai.memory | `name?`: string, `description?`: string hoặc null |
| GET | `/ai/projects/:id/memories` | ai.chat |  |
| POST | `/ai/projects/:id/memories` | ai.memory | `title`: string, `content`: string, `pinned?`: boolean |
| GET | `/ai/providers` | ai.chat |  |
| POST | `/ai/providers` | ai.manage | `kind`: openai/anthropic/gemini/ollama/openai_compatible, `name`: string, `baseUrl?`: string hoặc null, `secretRef?`: string hoặc null, `defaultModel`: string, `enabled?`: boolean, `timeoutMs?`: integer, `inputCostPerMtok?`: number hoặc null, `outputCostPerMtok?`: number hoặc null |
| DELETE | `/ai/providers/:id` | ai.manage |  |
| PATCH | `/ai/providers/:id` | ai.manage | `name?`: string, `baseUrl?`: string hoặc null, `secretRef?`: string hoặc null, `defaultModel?`: string, `enabled?`: boolean, `timeoutMs?`: integer, `inputCostPerMtok?`: number hoặc null, `outputCostPerMtok?`: number hoặc null |
| GET | `/ai/providers/:id/models` | ai.manage |  |
| POST | `/ai/providers/:id/test` | ai.manage |  |
| PUT | `/ai/providers/order` | ai.manage | `order`: uuid[] |
| GET | `/ai/skills` | ai.chat |  |
| POST | `/ai/skills` | ai.manage | `key`: string, `name`: string, `description`: string, `inputs`: object[], `instructions`: string, `successCriteria`: string, `requiredLevel`: read/analyze/plan/prepare, `budgetUsd`: number, `timeoutSec`: integer, `author?`: string |
| DELETE | `/ai/skills/:id` | ai.manage |  |
| PATCH | `/ai/skills/:id` | ai.manage | `name?`: string, `description?`: string, `inputs?`: object[], `instructions?`: string, `successCriteria?`: string, `requiredLevel?`: read/analyze/plan/prepare, `budgetUsd?`: number, `timeoutSec?`: integer, `status?`: active/paused |
| GET | `/ai/skills/:id/export` | ai.chat |  |
| POST | `/ai/skills/:id/run` | ai.chat | `inputs`: object, `agentId?`: uuid hoặc null, `projectId?`: uuid hoặc null |
| POST | `/ai/skills/import` | ai.manage | `manifest`: any, `replace?`: boolean |
| GET | `/ai/skills/templates` | ai.chat |  |
| POST | `/ai/skills/templates` | ai.manage |  |
| GET | `/ai/tasks` | ai.chat |  |
| POST | `/ai/tasks` | ai.chat | `title`: string, `goal`: string, `scope`: string, `successCriteria`: string, `budgetUsd`: number, `agentId?`: uuid hoặc null, `projectId?`: uuid hoặc null, `conversationId?`: uuid hoặc null, `requiredLevel?`: read/analyze/plan/prepare |
| GET | `/ai/tasks/:id` | ai.chat |  |
| POST | `/ai/tasks/:id/approve` | ai.approve | `note?`: string |
| POST | `/ai/tasks/:id/cancel` | ai.chat |  |
| POST | `/ai/tasks/:id/pause` | ai.chat |  |
| POST | `/ai/tasks/:id/reject` | ai.approve | `note?`: string |
| POST | `/ai/tasks/:id/resume` | ai.approve |  |
| GET | `/ai/usage` | ai.manage |  |

## audit-logs – Nhật ký kiểm toán

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/audit-logs` | audit.read |  |
| GET | `/audit-logs/verify` | audit.read |  |

## auth – Đăng nhập, MFA, doanh nghiệp

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| POST | `/auth/bootstrap` | PUBLIC | `email`: string, `password`: string, `displayName`: string, `tenantName`: string |
| POST | `/auth/login` | PUBLIC | `email`: string, `password`: string, `totp?`: string |
| POST | `/auth/logout` | đăng nhập |  |
| GET | `/auth/me` | đăng nhập |  |
| POST | `/auth/mfa/totp/setup` | đăng nhập |  |
| POST | `/auth/mfa/totp/verify` | đăng nhập | `code`: string |
| POST | `/auth/tenants` | đăng nhập | `name`: string, `demo?`: boolean |

## b2b

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/b2b/companies` | b2b.read |  |
| GET | `/b2b/companies/:id` | b2b.read |  |
| POST | `/b2b/companies/:id/decision` | b2b.approve | `action`: approve/reject/suspend/reinstate, `version`: integer, `note?`: string |
| GET | `/b2b/companies/:id/documents/:documentId` | b2b.read |  |
| POST | `/b2b/companies/:id/locations` | b2b.manage | `name`: string, `country`: string, `region?`: string, `address?`: string, `isDefault?`: boolean |
| POST | `/b2b/companies/:id/review` | b2b.manage | `version`: integer |
| POST | `/b2b/companies/:id/tier` | b2b.approve | `tierId`: uuid hoặc null, `version`: integer, `note?`: string |
| POST | `/b2b/companies/:id/verifications` | b2b.manage | `kind`: business_license/tax_id/address/bank/reference, `result`: passed/failed, `note?`: string, `documentId?`: uuid |
| GET | `/b2b/portal` | b2b.read |  |
| PUT | `/b2b/portal` | b2b.manage | `registrationOpen`: boolean |
| POST | `/b2b/portal/rotate-key` | b2b.manage | `registrationOpen`: boolean |
| GET | `/b2b/tiers` | b2b.read |  |
| POST | `/b2b/tiers` | b2b.manage | `key`: string, `name`: string, `rank`: integer, `description?`: string, `rules?`: object |
| PATCH | `/b2b/tiers/:id` | b2b.manage | `name?`: string, `rank?`: integer, `description?`: string, `rules?`: object, `archived?`: boolean |
| POST | `/b2b/tiers/defaults` | b2b.manage |  |

## calendar

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/calendar` | content.read |  |

## commerce – Shopify, POSCake

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/commerce` | commerce.read |  |
| GET | `/commerce/calls` | commerce.read |  |
| GET | `/commerce/changes` | commerce.read |  |
| GET | `/commerce/orders` | commerce.read |  |
| GET | `/commerce/report` | commerce.read |  |
| GET | `/commerce/skus` | commerce.read |  |
| DELETE | `/commerce/stores/:id` | commerce.manage |  |
| PATCH | `/commerce/stores/:id` | commerce.manage | `enabled`: boolean |
| POST | `/commerce/stores/:id/sync` | commerce.manage |  |
| POST | `/commerce/stores/poscake` | commerce.manage | `shopId`: string, `apiKeySecretName?`: string |
| POST | `/commerce/stores/shopify` | commerce.manage | `shop`: string, `clientId`: string, `clientSecretName?`: string |
| POST | `/commerce/sync` | commerce.manage |  |
| GET | `/commerce/variants` | commerce.read |  |
| PUT | `/commerce/variants/:id/price` | commerce.write | `price`: number, `expected`: number |
| PUT | `/commerce/variants/:id/stock` | commerce.write | `locationId`: uuid, `quantity`: integer, `expected`: integer |

## connectors – Connector Hub

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/connectors` | ai.chat |  |
| POST | `/connectors` | ai.manage | `key`: string, `kind`: http/webhook, `name`: string, `description?`: string, `baseUrl?`: string hoặc null, `auth?`: any, `headers?`: object, `timeoutSec?`: integer, `capabilities?`: object[], `webhook?`: object hoặc null |
| DELETE | `/connectors/:id` | ai.manage |  |
| GET | `/connectors/:id` | ai.manage |  |
| PATCH | `/connectors/:id` | ai.manage | `name?`: string, `description?`: string, `baseUrl?`: string hoặc null, `auth?`: any, `headers?`: object, `timeoutSec?`: integer, `capabilities?`: object[], `webhook?`: object hoặc null |
| POST | `/connectors/:id/activate` | ai.approve |  |
| POST | `/connectors/:id/call` | ai.manage | `capability`: string, `inputs?`: object |
| GET | `/connectors/:id/calls` | ai.manage |  |
| GET | `/connectors/:id/events` | ai.manage |  |
| GET | `/connectors/:id/export` | ai.manage |  |
| POST | `/connectors/:id/pause` | ai.manage |  |
| POST | `/connectors/:id/token` | ai.manage |  |
| POST | `/connectors/import` | ai.manage | `manifest`: any, `replace?`: boolean |
| GET | `/connectors/templates` | ai.manage |  |
| POST | `/connectors/templates` | ai.manage |  |

## content – Kho nội dung, sản xuất nội dung

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| POST | `/content/ai-videos/:id/refresh` | content.generate |  |
| GET | `/content/assemble` | content.read |  |
| POST | `/content/assemble` | content.manage | `clips`: object[], `preset?`: feed_square/feed_portrait/story/landscape/original, `fit?`: cover/contain, `background?`: string, `transition?`: none/fade, `intro?`: object hoặc null, `outro?`: object hoặc null, `texts?`: object[], `clipVolume?`: number, `musicAssetId?`: uuid hoặc null, `musicVolume?`: number, `voiceItemId?`: uuid hoặc null, `voiceVolume?`: number, `voiceStartSec?`: number, `duckMusic?`: boolean, `textColor?`: string, `textOutline?`: string, `captionAt?`: fixed/band, `logoAssetId?`: uuid hoặc null, `logo?`: object, `quality?`: standard/high, `title?`: string hoặc null, `folderId?`: uuid hoặc null, `targetDeviceId?`: uuid hoặc null |
| POST | `/content/assemble/:id/cancel` | content.manage |  |
| POST | `/content/assemble/script` | content.generate | `parts`: object[], `introSec?`: number, `fade?`: boolean, `goal?`: string, `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es |
| POST | `/content/assemble/storyboard` | content.generate | `assetIds`: uuid[], `goal?`: string, `targetSec?`: integer, `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es |
| POST | `/content/assemble/storyboard/read` | content.generate | `lines`: string[], `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es, `voice?`: "auto" hoặc nova/coral/shimmer/onyx/ash/echo/azure-hoaimy/azure-namminh/azure-mai-grant/azure-mai-harper/eleven-nu/eleven-nam/eleven-nu-2/eleven-nam-2/eleven-en-jessica/eleven-en-liam/eleven-en-sarah/eleven-en-brian/eleven-en-charlie/eleven-en-laura, `style?`: string hoặc null, `title?`: string hoặc null |
| POST | `/content/assemble/storyboard/scenes` | content.generate | `assetIds`: uuid[], `lines`: object[], `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es |
| POST | `/content/assemble/storyboard/script` | content.generate | `assetIds`: uuid[], `goal?`: string, `targetSec?`: integer, `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es |
| POST | `/content/assemble/variants` | content.manage | `clips`: object[], `preset?`: feed_square/feed_portrait/story/landscape/original, `fit?`: cover/contain, `background?`: string, `transition?`: none/fade, `intro?`: object hoặc null, `outro?`: object hoặc null, `texts?`: object[], `clipVolume?`: number, `musicAssetId?`: uuid hoặc null, `musicVolume?`: number, `voiceItemId?`: uuid hoặc null, `voiceVolume?`: number, `voiceStartSec?`: number, `duckMusic?`: boolean, `textColor?`: string, `textOutline?`: string, `captionAt?`: fixed/band, `logoAssetId?`: uuid hoặc null, `logo?`: object, `quality?`: standard/high, `title?`: string hoặc null, `folderId?`: uuid hoặc null, `targetDeviceId?`: uuid hoặc null, `variants`: object |
| POST | `/content/assemble/voice` | content.generate | `lines`: object[], `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es, `voice?`: "auto" hoặc nova/coral/shimmer/onyx/ash/echo/azure-hoaimy/azure-namminh/azure-mai-grant/azure-mai-harper/eleven-nu/eleven-nam/eleven-nu-2/eleven-nam-2/eleven-en-jessica/eleven-en-liam/eleven-en-sarah/eleven-en-brian/eleven-en-charlie/eleven-en-laura, `style?`: string hoặc null, `title?`: string hoặc null, `sourceAssetIds?`: uuid[] |
| GET | `/content/assets` | content.read |  |
| POST | `/content/assets` | content.manage | `title`: string, `kind`: text/product/reference, `description?`: string hoặc null, `body?`: string hoặc null, `product?`: object hoặc null, `folderId?`: uuid hoặc null, `source?`: manual/connector/url, `sourceRef?`: string hoặc null, `tags?`: string[], `rightsStatus?`: owned/licensed/permission/unknown/restricted, `rightsHolder?`: string hoặc null, `rightsNote?`: string hoặc null, `rightsExpiresAt?`: string hoặc null |
| GET | `/content/assets/:id` | content.read |  |
| PATCH | `/content/assets/:id` | content.manage | `title?`: string, `description?`: string hoặc null, `folderId?`: uuid hoặc null, `tags?`: string[], `sourceRef?`: string hoặc null, `rightsStatus?`: owned/licensed/permission/unknown/restricted, `rightsHolder?`: string hoặc null, `rightsNote?`: string hoặc null, `rightsExpiresAt?`: string hoặc null |
| POST | `/content/assets/:id/ai-background` | content.generate | `keep`: object, `scene`: string, `model?`: gpt-image-2.6-flare/gpt-image-2.6-sunburst, `quality?`: low/medium/high, `title?`: string hoặc null, `folderId?`: uuid hoặc null |
| POST | `/content/assets/:id/ai-edit` | content.generate | `prompt`: string, `model?`: gpt-image-2.6-flare/gpt-image-2.6-sunburst, `quality?`: low/medium/high, `size?`: auto/1024x1024/1024x1536/1536x1024, `title?`: string hoặc null, `folderId?`: uuid hoặc null |
| POST | `/content/assets/:id/ai-erase` | content.generate | `regions`: object[], `what?`: string, `model?`: gpt-image-2.6-flare/gpt-image-2.6-sunburst, `quality?`: low/medium/high, `title?`: string hoặc null, `folderId?`: uuid hoặc null |
| POST | `/content/assets/:id/ai-relight` | content.generate | `light?`: match_scene/studio_soft/daylight/warm_sunset/dramatic, `from?`: auto/left/right/top/front/back, `model?`: gpt-image-2.6-flare/gpt-image-2.6-sunburst, `quality?`: low/medium/high, `size?`: auto/1024x1024/1024x1536/1536x1024, `title?`: string hoặc null, `folderId?`: uuid hoặc null |
| POST | `/content/assets/:id/ai-translate` | content.generate | `language`: vi/en/zh/th/id/ms/ko/ja/fr/de/es, `keep?`: string, `model?`: gpt-image-2.6-flare/gpt-image-2.6-sunburst, `quality?`: low/medium/high, `size?`: auto/1024x1024/1024x1536/1536x1024, `title?`: string hoặc null, `folderId?`: uuid hoặc null |
| GET | `/content/assets/:id/ai-video` | content.read |  |
| POST | `/content/assets/:id/ai-video` | content.generate | `prompt`: string, `model?`: kling-4.0-flash/kling-4.0, `resolution?`: 720p/1080p, `durationSec?`: integer, `title?`: string hoặc null, `folderId?`: uuid hoặc null, `endAssetId?`: uuid hoặc null |
| GET | `/content/assets/:id/analyze` | content.read |  |
| POST | `/content/assets/:id/analyze` | content.manage | `targetDeviceId?`: uuid hoặc null |
| POST | `/content/assets/:id/analyze/describe` | content.generate |  |
| POST | `/content/assets/:id/analyze/draft` | content.generate | `goal?`: string, `maxSec?`: number |
| POST | `/content/assets/:id/archive` | content.manage |  |
| GET | `/content/assets/:id/edit-plans` | content.read |  |
| POST | `/content/assets/:id/edit-plans` | content.manage | `recipe?`: marketplace_standard/transparent_png, `steps?`: any[], `title?`: string, `format?`: jpeg/webp/png, `folderId?`: uuid hoặc null, `targetDeviceId?`: uuid hoặc null |
| POST | `/content/assets/:id/edit-plans/variants` | content.manage | `steps`: any[], `presets`: feed_square/feed_portrait/story/landscape/thumbnail[], `fit?`: cover/contain, `background?`: string, `title?`: string, `format?`: jpeg/webp/png, `folderId?`: uuid hoặc null, `targetDeviceId?`: uuid hoặc null |
| GET | `/content/assets/:id/file` | content.read |  |
| GET | `/content/assets/:id/find-text` | content.read |  |
| POST | `/content/assets/:id/find-text` | content.manage | `targetDeviceId?`: uuid hoặc null |
| GET | `/content/assets/:id/localize` | content.read |  |
| POST | `/content/assets/:id/localize` | content.generate | `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es, `dub?`: boolean, `voice?`: auto/nova/coral/shimmer/onyx/ash/echo/azure-hoaimy/azure-namminh/azure-mai-grant/azure-mai-harper/eleven-nu/eleven-nam/eleven-nu-2/eleven-nam-2/eleven-en-jessica/eleven-en-liam/eleven-en-sarah/eleven-en-brian/eleven-en-charlie/eleven-en-laura, `style?`: string hoặc null, `budgetUsd?`: number, `targetDeviceId?`: uuid hoặc null |
| GET | `/content/assets/:id/media-jobs` | content.read |  |
| POST | `/content/assets/:id/process-image` | content.manage | `logoAssetId?`: uuid hoặc null, `folderId?`: uuid hoặc null, `presets`: feed_square/feed_portrait/story/landscape/thumbnail/original[], `fit?`: cover/contain, `background?`: string, `logo?`: object, `autoLevel?`: boolean, `sharpen?`: boolean, `format?`: jpeg/webp/png, `quality?`: integer, `targetDeviceId?`: uuid hoặc null |
| POST | `/content/assets/:id/process-video` | content.manage | `logoAssetId?`: uuid hoặc null, `voiceItemId?`: uuid hoặc null, `voiceMix?`: mix/replace, `originalVolume?`: number, `folderId?`: uuid hoặc null, `presets`: feed_square/feed_portrait/story/landscape/original[], `fit?`: cover/contain, `background?`: string, `logo?`: object, `startSec?`: number, `endSec?`: number hoặc null, `denoise?`: boolean, `sharpen?`: boolean, `quality?`: standard/high, `coverAtSec?`: number hoặc null, `subtitleId?`: uuid hoặc null, `subtitleStyle?`: object, `covers?`: object[], `cutSilence?`: boolean, `stabilize?`: boolean, `color?`: none/vivid/warm/cool/bright/mono, `reframe?`: boolean, `musicAssetId?`: uuid hoặc null, `musicVolume?`: number, `duckMusic?`: boolean, `targetDeviceId?`: uuid hoặc null |
| POST | `/content/assets/:id/restore` | content.manage |  |
| POST | `/content/assets/:id/review-covers` | content.generate |  |
| GET | `/content/assets/:id/subtitles` | content.read |  |
| POST | `/content/assets/:id/subtitles` | content.manage |  |
| POST | `/content/assets/:id/verify` | content.approve |  |
| POST | `/content/assets/upload` | content.manage |  |
| POST | `/content/creative-brief` | content.generate | `request`: string, `folderId?`: uuid hoặc null |
| GET | `/content/creative-plans` | content.read |  |
| DELETE | `/content/creative-plans/:id` | content.generate |  |
| PATCH | `/content/creative-plans/:id` | content.generate | `step`: integer, `done`: boolean |
| GET | `/content/edit-plans/:id` | content.read |  |
| POST | `/content/edit-plans/:id/approve` | content.approve | `note?`: string |
| GET | `/content/edit-plans/:id/preview` | content.read |  |
| POST | `/content/edit-plans/:id/preview` | content.manage |  |
| POST | `/content/edit-plans/:id/reject` | content.approve | `note?`: string |
| GET | `/content/folders` | content.read |  |
| POST | `/content/folders` | content.manage | `library`: source/output, `name`: string, `parentId?`: uuid hoặc null |
| DELETE | `/content/folders/:id` | content.manage |  |
| PATCH | `/content/folders/:id` | content.manage | `name`: string |
| POST | `/content/generations/:id/cancel` | content.generate |  |
| GET | `/content/items` | content.read |  |
| POST | `/content/items` | content.manage | `title`: string, `kind`: video/image/text/ad/audio/other, `language?`: string, `market?`: string hoặc null, `platform?`: facebook/instagram/tiktok/youtube/google/website/shopify/email/other hoặc null, `folderId?`: uuid hoặc null, `tags?`: string[], `body?`: string hoặc null, `sourceAssetIds?`: uuid[], `skillId?`: uuid hoặc null, `workflowRunId?`: uuid hoặc null, `aiTaskId?`: uuid hoặc null, `note?`: string hoặc null |
| GET | `/content/items/:id` | content.read |  |
| PATCH | `/content/items/:id` | content.manage | `title?`: string, `market?`: string hoặc null, `platform?`: facebook/instagram/tiktok/youtube/google/website/shopify/email/other hoặc null, `folderId?`: uuid hoặc null, `tags?`: string[] |
| POST | `/content/items/:id/approve` | content.approve | `note?`: string hoặc null |
| POST | `/content/items/:id/archive` | content.manage |  |
| POST | `/content/items/:id/caption-draft` | content.generate | `productAssetIds?`: uuid[], `hint?`: string, `platform?`: meta/tiktok/youtube |
| POST | `/content/items/:id/generate` | content.generate | `productAssetIds?`: uuid[], `sourceAssetIds?`: uuid[], `brief?`: string hoặc null, `tone?`: string hoặc null, `budgetUsd?`: number, `agentId?`: uuid hoặc null |
| POST | `/content/items/:id/publish` | content.approve | `url?`: string hoặc null |
| POST | `/content/items/:id/reject` | content.approve | `note?`: string hoặc null |
| POST | `/content/items/:id/submit` | content.manage |  |
| POST | `/content/items/:id/variants` | content.generate | `language`: string, `market?`: string hoặc null, `platform?`: facebook/instagram/tiktok/youtube/google/website/shopify/email/other hoặc null, `title?`: string hoặc null, `brief?`: string hoặc null, `tone?`: string hoặc null, `budgetUsd?`: number, `agentId?`: uuid hoặc null |
| POST | `/content/items/:id/versions` | content.manage | `body`: string, `sourceAssetIds?`: uuid[], `skillId?`: uuid hoặc null, `workflowRunId?`: uuid hoặc null, `aiTaskId?`: uuid hoặc null, `note?`: string hoặc null |
| GET | `/content/items/:id/versions/:version/file` | content.read |  |
| POST | `/content/items/:id/versions/upload` | content.manage |  |
| POST | `/content/items/:id/visual-check` | content.generate |  |
| POST | `/content/items/:id/visual-check-video` | content.generate |  |
| POST | `/content/items/:id/voiceover` | content.generate | `voice?`: "auto" hoặc nova/coral/shimmer/onyx/ash/echo/azure-hoaimy/azure-namminh/azure-mai-grant/azure-mai-harper/eleven-nu/eleven-nam/eleven-nu-2/eleven-nam-2/eleven-en-jessica/eleven-en-liam/eleven-en-sarah/eleven-en-brian/eleven-en-charlie/eleven-en-laura, `speed?`: number, `style?`: string hoặc null, `title?`: string hoặc null |
| POST | `/content/media-jobs/:id/cancel` | content.manage |  |
| DELETE | `/content/subtitles/:id` | content.manage |  |
| GET | `/content/subtitles/:id` | content.read |  |
| PATCH | `/content/subtitles/:id` | content.manage | `title?`: string, `language?`: vi/en/zh/th/id/ms/ko/ja/fr/de/es, `cues?`: object[], `revision`: integer |
| GET | `/content/subtitles/:id/file` | content.read |  |
| POST | `/content/subtitles/:id/retry` | content.manage |  |
| POST | `/content/subtitles/:id/translate` | content.generate | `language`: vi/en/zh/th/id/ms/ko/ja/fr/de/es, `budgetUsd?`: number, `agentId?`: uuid hoặc null |
| POST | `/content/subtitles/:id/voiceover` | content.generate | `voice?`: "auto" hoặc nova/coral/shimmer/onyx/ash/echo/azure-hoaimy/azure-namminh/azure-mai-grant/azure-mai-harper/eleven-nu/eleven-nam/eleven-nu-2/eleven-nam-2/eleven-en-jessica/eleven-en-liam/eleven-en-sarah/eleven-en-brian/eleven-en-charlie/eleven-en-laura, `style?`: string hoặc null, `title?`: string hoặc null |

## crm – CRM

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/crm/contacts` | crm.read |  |
| POST | `/crm/contacts` | crm.manage | `name`: string, `phone?`: string, `email?`: "" hoặc string, `stage?`: new/contacted/qualified/won/lost, `ownerId?`: uuid hoặc null, `tags?`: string[], `note?`: string, `valueVnd?`: integer hoặc null |
| GET | `/crm/contacts/:id` | crm.read |  |
| PATCH | `/crm/contacts/:id` | crm.manage | `name?`: string, `phone?`: string, `email?`: "" hoặc string, `stage?`: new/contacted/qualified/won/lost, `lostReason?`: string, `ownerId?`: uuid hoặc null, `tags?`: string[], `note?`: string, `valueVnd?`: integer hoặc null, `archived?`: true |
| POST | `/crm/contacts/:id/notes` | crm.manage | `body`: string |
| GET | `/crm/lead-forms` | crm.read |  |
| PATCH | `/crm/lead-forms/:id` | meta.manage | `enabled`: boolean |
| GET | `/crm/leads` | crm.read |  |
| POST | `/crm/leads/sync` | meta.manage |  |
| GET | `/crm/summary` | crm.read |  |
| POST | `/crm/threads/:threadId/contact` | crm.manage | `contactId?`: uuid |

## dashboard – Bảng điều khiển

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/dashboard` | tenant.read |  |

## demo – Bản DEMO và nghiệm thu

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/demo/acceptance` | tenant.read |  |
| PUT | `/demo/acceptance/:center` | acceptance.manage | `status`: pass/fail/skip, `note?`: string |

## dev – AI Development Studio

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/dev/ai` | dev.read |  |
| GET | `/dev/errors` | dev.read |  |
| GET | `/dev/releases` | dev.read |  |
| POST | `/dev/releases/:id/rollback` | dev.approve | `note?`: string |
| GET | `/dev/repos` | dev.read |  |
| POST | `/dev/repos` | dev.manage | `name`: string, `remoteUrl?`: string, `secretName?`: string, `defaultBranch?`: string |
| DELETE | `/dev/repos/:id` | dev.manage |  |
| GET | `/dev/repos/:id` | dev.read |  |
| POST | `/dev/repos/:id/fetch` | dev.manage |  |
| GET | `/dev/repos/:id/test-profile` | dev.read |  |
| PUT | `/dev/repos/:id/test-profile` | dev.manage | `profile`: object hoặc null |
| POST | `/dev/repos/:id/workspaces` | dev.write | `title`: string, `base?`: string |
| GET | `/dev/signing-key` | dev.read |  |
| GET | `/dev/tasks/:id` | dev.read |  |
| POST | `/dev/tasks/:id/cancel` | dev.write |  |
| GET | `/dev/test-runs/:id` | dev.read |  |
| POST | `/dev/test-runs/:id/cancel` | dev.write |  |
| GET | `/dev/test-runs/:id/previews/:index` | dev.read |  |
| GET | `/dev/upgrades` | dev.read |  |
| GET | `/dev/upgrades/:id` | dev.read |  |
| POST | `/dev/upgrades/:id/decision` | dev.approve | `decision`: approve/reject, `note?`: string |
| POST | `/dev/upgrades/:id/recheck` | dev.write |  |
| POST | `/dev/upgrades/:id/release` | dev.approve | `version?`: string |
| POST | `/dev/upgrades/:id/withdraw` | dev.write |  |
| GET | `/dev/workspaces/:id` | dev.read |  |
| POST | `/dev/workspaces/:id/commit` | dev.write | `message`: string |
| GET | `/dev/workspaces/:id/diff` | dev.read |  |
| POST | `/dev/workspaces/:id/discard` | dev.write |  |
| DELETE | `/dev/workspaces/:id/file` | dev.write |  |
| GET | `/dev/workspaces/:id/file` | dev.read |  |
| PUT | `/dev/workspaces/:id/file` | dev.write | `path`: string, `content`: string, `baseHash`: string hoặc null |
| POST | `/dev/workspaces/:id/push` | dev.manage |  |
| GET | `/dev/workspaces/:id/search` | dev.read |  |
| GET | `/dev/workspaces/:id/tasks` | dev.read |  |
| POST | `/dev/workspaces/:id/tasks` | dev.write | `instruction`: string, `mode?`: single/dual, `coder`: object, `reviewer?`: object, `failover?`: boolean, `maxSteps?`: integer, `maxCostUsd?`: number, `continueFrom?`: uuid |
| GET | `/dev/workspaces/:id/test-runs` | dev.read |  |
| POST | `/dev/workspaces/:id/test-runs` | dev.write |  |
| GET | `/dev/workspaces/:id/tree` | dev.read |  |
| GET | `/dev/workspaces/:id/upgrades` | dev.read |  |
| POST | `/dev/workspaces/:id/upgrades` | dev.write | `title`: string, `description?`: string, `level?`: 1 hoặc 2 hoặc 3 |

## devices – Thiết bị

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/devices` | infra.read |  |
| POST | `/devices` | infra.manage | `name`: string, `kind`: server/admin_pc/staff_pc/gpu_worker/media_worker/local_ai_worker/code_runner |
| DELETE | `/devices/:id` | infra.manage |  |
| GET | `/devices/:id` | infra.read |  |
| PATCH | `/devices/:id` | infra.manage | `name?`: string, `maxJobs?`: integer |
| GET | `/devices/:id/events` | infra.read |  |
| GET | `/devices/:id/metrics` | infra.read |  |
| POST | `/devices/:id/pairing` | infra.manage |  |
| POST | `/devices/:id/pause` | infra.manage |  |
| POST | `/devices/:id/resume` | infra.manage |  |
| POST | `/devices/:id/revoke` | infra.manage |  |
| GET | `/devices/server` | infra.read |  |

## finance – Tài chính

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| POST | `/finance/closes` | finance.manage | `from`: string, `to`: string, `note?`: string |
| POST | `/finance/closes/:id/reopen` | finance.manage | `reason`: string |
| GET | `/finance/costs` | finance.read |  |
| PUT | `/finance/costs` | finance.manage | `items`: object[] |
| DELETE | `/finance/costs/:id` | finance.manage |  |
| POST | `/finance/duplicates` | finance.manage | `orderId`: uuid, `otherId`: uuid, `duplicate`: boolean |
| GET | `/finance/expenses` | finance.read |  |
| POST | `/finance/expenses` | finance.manage | `category`: rent/salary/utilities/software/logistics/marketing/other, `description`: string, `amount`: number, `currency`: string, `from`: string, `to`: string |
| DELETE | `/finance/expenses/:id` | finance.manage |  |
| GET | `/finance/export` | finance.read |  |
| POST | `/finance/formulas` | finance.manage | `key`: gross_revenue/net_revenue/gross_profit/profit, `expression`: string, `note?`: string |
| GET | `/finance/orders` | finance.read |  |
| GET | `/finance/performance` | finance.read |  |
| GET | `/finance/profit` | finance.read |  |
| GET | `/finance/reconciliation` | finance.read |  |
| GET | `/finance/revenue` | finance.read |  |
| GET | `/finance/settings` | finance.read |  |
| PATCH | `/finance/sources/:storeId` | finance.manage | `counted?`: boolean, `feePercent?`: number, `feePerOrder?`: number, `shippingCostPerOrder?`: number |
| GET | `/finance/statement` | finance.read |  |

## google – Google, YouTube

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/google` | google.read |  |
| PUT | `/google/app` | google.manage | `clientId`: string, `clientSecretName`: string, `youtubeQuota?`: integer, `youtubeAudited?`: boolean |
| GET | `/google/calls` | google.read |  |
| PATCH | `/google/channels/:id` | google.manage | `enabled`: boolean |
| DELETE | `/google/connections/:id` | google.manage |  |
| POST | `/google/oauth/callback` | google.manage | `code`: string, `state`: string |
| POST | `/google/oauth/start` | google.manage | `services`: youtube/analytics/search_console/google_ads[] |
| POST | `/google/sync` | google.manage |  |
| GET | `/google/youtube/uploads` | google.read |  |
| POST | `/google/youtube/uploads` | google.publish | `itemId`: uuid, `channelIds`: uuid[], `format?`: video/short, `title`: string, `description?`: string, `tags?`: string[], `categoryId?`: 1/2/10/15/17/19/20/22/23/24/25/26/27/28, `privacy?`: public/unlisted/private, `madeForKids`: boolean, `syntheticMedia?`: boolean, `thumbnailItemId?`: uuid hoặc null, `at?`: string hoặc null |
| POST | `/google/youtube/uploads/:id/cancel` | google.publish |  |
| POST | `/google/youtube/uploads/:id/retry` | google.publish |  |

## health – Tình trạng

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/health` | PUBLIC |  |

## hooks – Webhook nhận vào

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| POST | `/hooks/:tenantId/:connectorId` | mã webhook | nội dung gốc (kiểm chữ ký) |

## invitations – Lời mời

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| POST | `/invitations/accept` | PUBLIC | `token`: string, `password?`: string, `displayName?`: string |

## license – Bản quyền

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| DELETE | `/license` | license.manage |  |
| GET | `/license` | tenant.read |  |
| POST | `/license/activate` | license.manage | `license`: string |
| POST | `/license/check` | PUBLIC | `licenseId`: uuid, `issuer`: uuid, `installationId`: uuid, `usage`: object, `version?`: string |
| GET | `/license/issued` | license.issue |  |
| POST | `/license/issued` | license.issue | `customer`: string, `plan`: string, `startsAt?`: string, `expiresAt`: string hoặc null, `installationId?`: uuid hoặc null, `limits`: object, `modules`: ai/infra/content/meta/inbox/crm/ads/google/tiktok/commerce/web/finance/dev[], `online?`: boolean, `note?`: string |
| POST | `/license/issued/:id/revoke` | license.issue | `reason`: string |
| GET | `/license/issuer` | license.issue |  |
| POST | `/license/refresh` | license.manage |  |

## meta – Meta (Facebook, Instagram)

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/meta` | meta.read |  |
| PUT | `/meta/app` | meta.manage | `appId`: string, `appSecretName`: string, `graphVersion?`: string, `budgets?`: object |
| PATCH | `/meta/assets/:id` | meta.manage | `enabled`: boolean |
| GET | `/meta/calls` | meta.read |  |
| POST | `/meta/check` | meta.read |  |
| DELETE | `/meta/connection` | meta.manage |  |
| GET | `/meta/inbox/summary` | inbox.read |  |
| POST | `/meta/inbox/sync` | meta.manage |  |
| GET | `/meta/inbox/threads` | inbox.read |  |
| GET | `/meta/inbox/threads/:id` | inbox.read |  |
| PATCH | `/meta/inbox/threads/:id` | inbox.reply | `status?`: open/done, `assignedTo?`: uuid hoặc null |
| POST | `/meta/inbox/threads/:id/reply` | inbox.reply | `text`: string, `clientKey`: uuid, `aiAssisted?`: boolean |
| POST | `/meta/inbox/threads/:id/suggest` | inbox.reply |  |
| POST | `/meta/inbox/webhook/subscribe` | meta.manage |  |
| POST | `/meta/oauth/callback` | meta.manage | `code`: string, `state`: string |
| POST | `/meta/oauth/start` | meta.manage |  |
| GET | `/meta/posts` | meta.read |  |
| POST | `/meta/posts` | meta.publish | `itemId`: uuid, `assetIds`: uuid[], `videoAs?`: video/reel, `caption?`: string hoặc null, `link?`: string hoặc null, `at?`: string hoặc null |
| POST | `/meta/posts/:id/cancel` | meta.publish |  |
| POST | `/meta/posts/:id/retry` | meta.publish |  |
| POST | `/meta/sync` | meta.manage |  |
| GET | `/meta/webhook/:tenantId` | PUBLIC |  |
| POST | `/meta/webhook/:tenantId` | PUBLIC | nội dung gốc (kiểm chữ ký) |

## partner

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/partner/company` | đăng nhập |  |
| POST | `/partner/documents` | đăng nhập |  |
| POST | `/partner/invites` | đăng nhập | `email`: string, `role`: buyer/finance/marketing/viewer |
| POST | `/partner/invites/:id/revoke` | đăng nhập |  |
| POST | `/partner/invites/accept` | PUBLIC | `token`: string, `displayName?`: string, `password?`: string |
| POST | `/partner/invites/preview` | PUBLIC | `token`: string |
| POST | `/partner/members/:userId/remove` | đăng nhập |  |
| GET | `/partner/memberships` | đăng nhập |  |
| POST | `/partner/register` | PUBLIC | `portalKey`: string, `company`: object, `firstLocation`: object, `owner`: object |

## permissions

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/permissions` | roles.read |  |

## plugins – Plugin

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/plugins` | ai.manage |  |
| POST | `/plugins` | ai.manage | `manifest`: any, `replace?`: boolean |
| DELETE | `/plugins/:id` | ai.manage |  |
| GET | `/plugins/:id` | ai.manage |  |
| POST | `/plugins/:id/activate` | ai.approve | `allowUnsigned?`: boolean |
| GET | `/plugins/:id/export` | ai.manage |  |
| POST | `/plugins/:id/pause` | ai.manage |  |
| POST | `/plugins/:id/revoke` | ai.manage | `reason`: string |
| GET | `/plugins/:id/versions` | ai.manage |  |
| POST | `/plugins/:id/versions/:versionId/restore` | ai.manage |  |
| GET | `/plugins/publishers` | ai.manage |  |
| POST | `/plugins/publishers` | ai.approve | `keyId`: string, `name`: string, `publicKey`: string |
| DELETE | `/plugins/publishers/:id` | ai.approve |  |
| GET | `/plugins/samples` | ai.manage |  |

## roles – Vai trò

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/roles` | roles.read |  |
| PUT | `/roles/:id/permissions` | roles.manage | `permissions`: string[] |

## secrets – Secret Vault

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/secrets` | secrets.read |  |
| POST | `/secrets` | secrets.manage | `name`: string, `value`: string |
| DELETE | `/secrets/:id` | secrets.manage |  |

## system – Giám sát hệ thống

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/system/monitor` | infra.read |  |

## tenants – Doanh nghiệp (tenant)

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/tenants/current` | tenant.read |  |
| GET | `/tenants/current/invitations` | members.read |  |
| POST | `/tenants/current/invitations` | members.manage | `email`: string, `roleId`: uuid |
| DELETE | `/tenants/current/invitations/:id` | members.manage |  |
| GET | `/tenants/current/members` | members.read |  |
| DELETE | `/tenants/current/members/:userId` | members.manage |  |
| PATCH | `/tenants/current/members/:userId` | members.manage | `roleId`: uuid |

## tiktok – TikTok

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/tiktok` | tiktok.read |  |
| DELETE | `/tiktok/accounts/:id` | tiktok.manage |  |
| PATCH | `/tiktok/accounts/:id` | tiktok.manage | `enabled`: boolean |
| POST | `/tiktok/accounts/:id/creator` | tiktok.publish |  |
| PUT | `/tiktok/app` | tiktok.manage | `clientKey`: string, `clientSecretName`: string, `audited?`: boolean |
| GET | `/tiktok/calls` | tiktok.read |  |
| POST | `/tiktok/oauth/callback` | tiktok.manage | `code`: string, `state`: string |
| POST | `/tiktok/oauth/start` | tiktok.manage | `services`: publish/draft/insights[] |
| GET | `/tiktok/posts` | tiktok.read |  |
| POST | `/tiktok/posts` | tiktok.publish | `itemId`: uuid, `accountIds`: uuid[], `mode`: direct/draft, `title?`: string, `privacy?`: PUBLIC_TO_EVERYONE/MUTUAL_FOLLOW_FRIENDS/FOLLOWER_OF_CREATOR/SELF_ONLY hoặc null, `allowComment?`: boolean, `allowDuet?`: boolean, `allowStitch?`: boolean, `brandOrganic?`: boolean, `brandedContent?`: boolean, `aigc?`: boolean, `coverMs?`: integer, `at?`: string hoặc null, `consent`: true |
| POST | `/tiktok/posts/:id/cancel` | tiktok.publish |  |
| POST | `/tiktok/posts/:id/retry` | tiktok.publish |  |
| GET | `/tiktok/report` | tiktok.read |  |
| POST | `/tiktok/sync` | tiktok.manage |  |
| GET | `/tiktok/videos` | tiktok.read |  |

## updates – Cập nhật phần mềm

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/updates` | updates.read |  |
| POST | `/updates/check` | updates.manage |  |
| GET | `/updates/download/:packageId` | PUBLIC |  |
| GET | `/updates/downloads/:id/file` | updates.manage |  |
| POST | `/updates/downloads/:id/installed` | updates.manage |  |
| POST | `/updates/downloads/:id/ready` | updates.manage |  |
| POST | `/updates/feed` | PUBLIC | `licenseId`: uuid, `issuer`: uuid, `installationId`: uuid, `channel`: stable/beta/demo, `installed?`: object |
| GET | `/updates/installations` | updates.publish |  |
| POST | `/updates/offers/:packageId/download` | updates.manage |  |
| GET | `/updates/packages` | updates.publish |  |
| POST | `/updates/packages` | updates.publish | `component`: server/desktop/worker/code_runner/plugin/skill, `name?`: string, `version?`: string, `channel`: stable/beta/demo, `changelog?`: string, `compatibility?`: object, `migrationPlan?`: string, `rollbackPlan?`: string, `testReport?`: string, `sbom?`: object[], `fromReleaseId?`: uuid |
| DELETE | `/updates/packages/:id` | updates.publish |  |
| GET | `/updates/packages/:id` | updates.publish |  |
| POST | `/updates/packages/:id/file` | updates.publish |  |
| POST | `/updates/packages/:id/publish` | updates.publish | `rolloutPercent`: integer, `canary?`: uuid[], `paused?`: boolean |
| POST | `/updates/packages/:id/rollout` | updates.publish | `rolloutPercent`: integer, `canary?`: uuid[], `paused?`: boolean |
| POST | `/updates/packages/:id/withdraw` | updates.publish | `reason`: string |
| PUT | `/updates/settings` | updates.manage | `channel`: stable/beta/demo, `autoDownload`: boolean |

## web – Website và SEO

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/web` | web.read |  |
| GET | `/web/checks/:id` | web.read |  |
| GET | `/web/google/ga4` | web.manage |  |
| GET | `/web/google/gsc` | web.manage |  |
| GET | `/web/report` | web.read |  |
| POST | `/web/sites` | web.manage | `name`: string, `url`: string |
| DELETE | `/web/sites/:id` | web.manage |  |
| PATCH | `/web/sites/:id` | web.manage | `name?`: string, `enabled?`: boolean, `ga4?`: object hoặc null, `gsc?`: object hoặc null |
| GET | `/web/sites/:id/checks` | web.read |  |
| POST | `/web/sites/:id/checks` | web.manage |  |
| POST | `/web/sites/:id/sync` | web.manage |  |
| POST | `/web/sync` | web.manage |  |

## worker-jobs – Việc của Worker

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/worker-jobs` | infra.read |  |
| POST | `/worker-jobs` | infra.manage | `kind`: diagnostics/ollama.generate/test.wait/code.run/media.image/media.video/dev.test/media.ai.image/media.transcribe/media.find_text/media.analyze/media.assemble, `title?`: string, `input?`: object, `priority?`: integer, `targetDeviceId?`: uuid hoặc null, `targetKinds?`: server/admin_pc/staff_pc/gpu_worker/media_worker/local_ai_worker/code_runner[], `needGpu?`: boolean, `minFreeRamMb?`: integer, `timeoutSec?`: integer, `maxAttempts?`: integer |
| GET | `/worker-jobs/:id` | infra.read |  |
| POST | `/worker-jobs/:id/cancel` | infra.manage |  |
| POST | `/worker-jobs/:id/reassign` | infra.manage |  |
| POST | `/worker-jobs/:id/retry` | infra.manage |  |

## workflows – Workflow

| Phương thức | Đường dẫn | Quyền | Body |
| --- | --- | --- | --- |
| GET | `/workflows` | ai.chat |  |
| POST | `/workflows` | ai.manage | `key`: string, `name`: string, `description?`: string, `graph`: object |
| DELETE | `/workflows/:id` | ai.manage |  |
| GET | `/workflows/:id` | ai.chat |  |
| PATCH | `/workflows/:id` | ai.manage | `name?`: string, `description?`: string, `status?`: active/paused, `graph?`: object, `note?`: string |
| POST | `/workflows/:id/copy` | ai.manage | `key`: string, `name`: string |
| GET | `/workflows/:id/export` | ai.chat |  |
| GET | `/workflows/:id/runs` | ai.chat |  |
| POST | `/workflows/:id/runs` | ai.approve | `inputs`: object, `budgetUsd`: number |
| POST | `/workflows/:id/test` | ai.chat | `inputs`: object |
| GET | `/workflows/:id/versions` | ai.chat |  |
| POST | `/workflows/:id/versions/:version/restore` | ai.manage |  |
| POST | `/workflows/import` | ai.manage | `manifest`: any, `replace?`: boolean |
| GET | `/workflows/runs/:runId` | ai.chat |  |
| POST | `/workflows/runs/:runId/approve` | ai.approve | `note?`: string |
| POST | `/workflows/runs/:runId/cancel` | ai.chat |  |
| POST | `/workflows/runs/:runId/pause` | ai.chat |  |
| POST | `/workflows/runs/:runId/reject` | ai.approve | `note?`: string |
| POST | `/workflows/runs/:runId/restore` | ai.approve |  |
| POST | `/workflows/runs/:runId/resume` | ai.approve |  |
| GET | `/workflows/templates` | ai.chat |  |
| POST | `/workflows/templates` | ai.manage |  |
