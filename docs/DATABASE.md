<!-- Tệp sinh tự động bởi apps/api/test/sprint50.e2e-spec.ts. Không sửa tay: chạy UPDATE_DOCS=1 để cập nhật. -->

# Database Schema

Nguồn chuẩn là các file migration trong `packages/db/migrations` (không sửa file đã chạy, thay đổi bằng file mới); kiểu Drizzle ở
`packages/db/src/schema.ts`. Bảng có `tenant_id` dùng Row-Level Security theo `maris_ctx.tenant_id()`; API chạy bằng role `maris_app`
không vượt được RLS.

Có 114 bảng trong 20 schema, sau 41 migration.

## ads

| Bảng | RLS | Cột |
| --- | --- | --- |
| `accounts` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, platform text NOT NULL, external_id text NOT NULL, name text NOT NULL, currency text, time_zone text, platform_status text, google_connection_id uuid, login_customer_id text, tiktok_auth_id uuid, enabled boolean NOT NULL, synced_at timestamp with time zone, sync_error text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, removed_at timestamp with time zone |
| `campaign_daily` | bật, ép buộc | campaign_id uuid NOT NULL, tenant_id uuid NOT NULL, account_id uuid NOT NULL, day date NOT NULL, spend numeric NOT NULL, impressions bigint NOT NULL, clicks bigint NOT NULL, conversions numeric NOT NULL, conversion_value numeric NOT NULL |
| `campaigns` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, account_id uuid NOT NULL, external_id text NOT NULL, name text NOT NULL, status text NOT NULL, channel text, daily_budget numeric, present boolean NOT NULL, synced_at timestamp with time zone NOT NULL |
| `settings` | bật, ép buộc | tenant_id uuid NOT NULL, google_dev_token_secret text, tiktok_app_id text, tiktok_secret_name text, updated_by uuid NOT NULL, updated_at timestamp with time zone NOT NULL |
| `tiktok_auths` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, token_sealed text, advertiser_ids ARRAY NOT NULL, status text NOT NULL, error text, connected_by uuid NOT NULL, connected_at timestamp with time zone NOT NULL |

## ai

| Bảng | RLS | Cột |
| --- | --- | --- |
| `agent_versions` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, agent_id uuid NOT NULL, version integer NOT NULL, config jsonb NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
| `agents` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, name text NOT NULL, role text NOT NULL, system_prompt text NOT NULL, eval_criteria text, provider_id uuid, model text, status text NOT NULL, template_key text, version integer NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone, access_level text NOT NULL |
| `budgets` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, provider_id uuid, monthly_usd numeric NOT NULL, alerted_month text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL |
| `controls` | bật, ép buộc | tenant_id uuid NOT NULL, emergency_stop boolean NOT NULL, reason text, changed_by uuid NOT NULL, changed_at timestamp with time zone NOT NULL |
| `conversations` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, user_id uuid NOT NULL, title text NOT NULL, provider_id uuid, model text, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone, agent_id uuid, project_id uuid, mode text NOT NULL |
| `council_turns` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, council_id uuid NOT NULL, stage text NOT NULL, member_index integer NOT NULL, provider_id uuid, model text, status text NOT NULL, content text NOT NULL, error_code text, cost_usd numeric, latency_ms integer, created_at timestamp with time zone NOT NULL |
| `councils` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, created_by uuid NOT NULL, question text NOT NULL, members jsonb NOT NULL, critique boolean NOT NULL, max_cost_usd numeric NOT NULL, project_id uuid, status text NOT NULL, stage text, synthesis text, cost_usd numeric NOT NULL, error_code text, started_at timestamp with time zone, finished_at timestamp with time zone, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL |
| `files` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, uploaded_by uuid NOT NULL, name text NOT NULL, mime text NOT NULL, kind text NOT NULL, size_bytes bigint NOT NULL, sha256 text NOT NULL, storage_key text NOT NULL, conversation_id uuid, message_id uuid, created_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `memories` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, project_id uuid NOT NULL, title text NOT NULL, content text NOT NULL, pinned boolean NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `messages` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, user_id uuid NOT NULL, conversation_id uuid NOT NULL, role text NOT NULL, content text NOT NULL, status text NOT NULL, provider_id uuid, model text, input_tokens integer, output_tokens integer, cost_usd numeric, latency_ms integer, error_code text, created_at timestamp with time zone NOT NULL |
| `models` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, provider_id uuid NOT NULL, model text NOT NULL, capabilities ARRAY NOT NULL, context_window integer, input_cost_per_mtok numeric, output_cost_per_mtok numeric, enabled boolean NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL |
| `plans` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, created_by uuid NOT NULL, goal text NOT NULL, project_id uuid, budget_usd numeric NOT NULL, status text NOT NULL, summary text, steps jsonb NOT NULL, report_status text, report text, cost_usd numeric NOT NULL, error_code text, accepted_by uuid, accepted_at timestamp with time zone, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL |
| `projects` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, description text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `provider_calls` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, message_id uuid, provider_id uuid NOT NULL, model text NOT NULL, outcome text NOT NULL, error_code text, input_tokens integer, output_tokens integer, cost_usd numeric, latency_ms integer, created_at timestamp with time zone NOT NULL, task_id uuid, council_id uuid, plan_id uuid, content_item_id uuid, meta_thread_id uuid, dev_task_id uuid |
| `providers` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, kind text NOT NULL, base_url text, secret_ref text, default_model text NOT NULL, priority integer NOT NULL, enabled boolean NOT NULL, timeout_ms integer NOT NULL, input_cost_per_mtok numeric, output_cost_per_mtok numeric, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `skills` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, name text NOT NULL, version text NOT NULL, description text NOT NULL, author text NOT NULL, source text NOT NULL, manifest jsonb NOT NULL, instructions text NOT NULL, success_criteria text NOT NULL, required_level text NOT NULL, budget_usd numeric NOT NULL, timeout_sec integer NOT NULL, checksum text NOT NULL, status text NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `tasks` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, created_by uuid NOT NULL, title text NOT NULL, goal text NOT NULL, scope text NOT NULL, success_criteria text NOT NULL, permissions ARRAY NOT NULL, budget_usd numeric NOT NULL, agent_id uuid, project_id uuid, conversation_id uuid, status text NOT NULL, progress text, approved_by uuid, approved_at timestamp with time zone, decision_note text, result text, cost_usd numeric NOT NULL, attempts integer NOT NULL, error_code text, started_at timestamp with time zone, finished_at timestamp with time zone, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, plan_id uuid, step_index integer, required_level text NOT NULL, skill_id uuid, skill_version text, skill_prompt text, timeout_sec integer, workflow_run_id uuid, workflow_node_id text, content_item_id uuid |

## commerce

| Bảng | RLS | Cột |
| --- | --- | --- |
| `changes` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, store_id uuid NOT NULL, variant_id uuid NOT NULL, kind text NOT NULL, location_id uuid, old_value numeric NOT NULL, new_value numeric NOT NULL, outcome text NOT NULL, error text, requested_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
| `locations` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, store_id uuid NOT NULL, external_id text NOT NULL, name text NOT NULL, active boolean NOT NULL |
| `orders` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, store_id uuid NOT NULL, external_id text NOT NULL, number text NOT NULL, state text NOT NULL, raw_status text NOT NULL, total numeric NOT NULL, currency text NOT NULL, customer_name text, phone text, email text, contact_id uuid, items jsonb NOT NULL, placed_at timestamp with time zone NOT NULL, updated_ext timestamp with time zone NOT NULL, synced_at timestamp with time zone NOT NULL, subtotal numeric, discount numeric, shipping numeric, tax numeric, refunded numeric, financial_status text, cancelled_at timestamp with time zone, source text, country text, region text, seller text |
| `products` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, store_id uuid NOT NULL, external_id text NOT NULL, title text NOT NULL, status text NOT NULL, product_type text, vendor text, present boolean NOT NULL, synced_at timestamp with time zone NOT NULL |
| `stock` | bật, ép buộc | tenant_id uuid NOT NULL, variant_id uuid NOT NULL, location_id uuid NOT NULL, available integer NOT NULL |
| `stores` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, platform text NOT NULL, external_id text NOT NULL, name text NOT NULL, client_id text, secret_name text NOT NULL, currency text NOT NULL, scopes ARRAY NOT NULL, status text NOT NULL, check_error text, enabled boolean NOT NULL, orders_cursor timestamp with time zone, synced_at timestamp with time zone, sync_error text, connected_by uuid NOT NULL, connected_at timestamp with time zone NOT NULL, removed_at timestamp with time zone |
| `variants` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, store_id uuid NOT NULL, product_id uuid NOT NULL, external_id text NOT NULL, title text NOT NULL, sku text, sku_norm text, barcode text, price numeric NOT NULL, compare_at numeric, inventory_item_id text, available integer, present boolean NOT NULL, synced_at timestamp with time zone NOT NULL |

## content

| Bảng | RLS | Cột |
| --- | --- | --- |
| `assets` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, folder_id uuid, title text NOT NULL, kind text NOT NULL, description text, body text, product jsonb, file_name text, mime text, size_bytes bigint, storage_key text, content_sha256 text NOT NULL, source text NOT NULL, source_ref text, rights_status text NOT NULL, rights_holder text, rights_note text, rights_expires_at timestamp with time zone, verified_by uuid, verified_at timestamp with time zone, tags ARRAY NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, archived_at timestamp with time zone |
| `folders` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, library text NOT NULL, name text NOT NULL, parent_id uuid, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `generations` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, item_id uuid NOT NULL, task_id uuid NOT NULL, mode text NOT NULL, from_item_id uuid, from_version integer, product_asset_ids ARRAY NOT NULL, source_asset_ids ARRAY NOT NULL, brief text, tone text, allowed_text text NOT NULL, status text NOT NULL, version integer, warnings ARRAY NOT NULL, error_code text, error_message text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, finished_at timestamp with time zone |
| `item_versions` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, item_id uuid NOT NULL, version integer NOT NULL, body text, file_name text, mime text, size_bytes bigint, sha256 text, storage_key text, source_asset_ids ARRAY NOT NULL, skill_id uuid, skill_version text, workflow_run_id uuid, ai_task_id uuid, note text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, worker_job_id uuid, media_width integer, media_height integer, duration_ms integer |
| `items` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, folder_id uuid, title text NOT NULL, kind text NOT NULL, language text NOT NULL, market text, platform text, status text NOT NULL, current_version integer NOT NULL, tags ARRAY NOT NULL, review_note text, submitted_by uuid, submitted_at timestamp with time zone, reviewed_by uuid, reviewed_at timestamp with time zone, published_url text, published_at timestamp with time zone, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, variant_of uuid |
| `media_outputs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, job_id uuid NOT NULL, preset text NOT NULL, item_id uuid NOT NULL, created_at timestamp with time zone NOT NULL |

## crm

| Bảng | RLS | Cột |
| --- | --- | --- |
| `activities` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, contact_id uuid NOT NULL, kind text NOT NULL, body text NOT NULL, data jsonb NOT NULL, actor_id uuid, created_at timestamp with time zone NOT NULL |
| `contacts` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, phone text, phone_norm text, email text, email_norm text, stage text NOT NULL, source text NOT NULL, owner_id uuid, tags ARRAY NOT NULL, note text NOT NULL, value_vnd bigint, lost_reason text, last_activity_at timestamp with time zone NOT NULL, created_by uuid, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, archived_at timestamp with time zone |

## demo

| Bảng | RLS | Cột |
| --- | --- | --- |
| `acceptance` | bật, ép buộc | tenant_id uuid NOT NULL, center text NOT NULL, status text NOT NULL, note text NOT NULL, decided_by uuid NOT NULL, decided_at timestamp with time zone NOT NULL |

## dev

| Bảng | RLS | Cột |
| --- | --- | --- |
| `releases` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, repo_id uuid NOT NULL, upgrade_id uuid NOT NULL, version text NOT NULL, branch text NOT NULL, commit text NOT NULL, previous_commit text NOT NULL, notes text NOT NULL, manifest jsonb NOT NULL, signature text NOT NULL, key_id uuid NOT NULL, pushed boolean NOT NULL, status text NOT NULL, rollback_commit text, rolled_back_by uuid, rolled_back_at timestamp with time zone, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
| `repositories` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, remote_url text, secret_name text, default_branch text NOT NULL, status text NOT NULL, error text, fetched_at timestamp with time zone, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, removed_at timestamp with time zone, test_profile jsonb |
| `signing_keys` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, algorithm text NOT NULL, public_key text NOT NULL, fingerprint text NOT NULL, private_sealed text NOT NULL, created_at timestamp with time zone NOT NULL |
| `task_steps` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, task_id uuid NOT NULL, seq integer NOT NULL, role text NOT NULL, provider_id uuid, model text, action text NOT NULL, path text, thought text, raw text, observation text, ok boolean NOT NULL, cost_usd numeric, created_at timestamp with time zone NOT NULL |
| `tasks` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, workspace_id uuid NOT NULL, instruction text NOT NULL, mode text NOT NULL, coder jsonb NOT NULL, reviewer jsonb, failover boolean NOT NULL, continue_from uuid, status text NOT NULL, stage text NOT NULL, summary text, review jsonb, rounds integer NOT NULL, steps_taken integer NOT NULL, max_steps integer NOT NULL, max_cost_usd numeric NOT NULL, cost_usd numeric NOT NULL, error_code text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, started_at timestamp with time zone, finished_at timestamp with time zone, updated_at timestamp with time zone NOT NULL, can_test boolean NOT NULL |
| `test_previews` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, run_id uuid NOT NULL, idx integer NOT NULL, size_bytes integer NOT NULL, sha256 text NOT NULL, storage_key text NOT NULL, created_at timestamp with time zone NOT NULL |
| `test_runs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, workspace_id uuid NOT NULL, task_id uuid, head_commit text NOT NULL, tree_sha text NOT NULL, profile jsonb NOT NULL, worker_job_id uuid, status text NOT NULL, steps jsonb NOT NULL, errors jsonb NOT NULL, error_count integer NOT NULL, note text, duration_ms integer, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, finished_at timestamp with time zone, updated_at timestamp with time zone NOT NULL, demo jsonb |
| `upgrades` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, repo_id uuid NOT NULL, workspace_id uuid NOT NULL, title text NOT NULL, description text NOT NULL, level integer NOT NULL, computed_level integer NOT NULL, status text NOT NULL, base_branch text NOT NULL, base_commit text NOT NULL, head_commit text NOT NULL, tree_sha text NOT NULL, files jsonb NOT NULL, checks jsonb NOT NULL, test_run_id uuid, cost_usd numeric NOT NULL, created_by uuid NOT NULL, decided_by uuid, decided_at timestamp with time zone, decision_note text, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL |
| `workspaces` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, repo_id uuid NOT NULL, title text NOT NULL, branch text NOT NULL, base_branch text NOT NULL, base_commit text NOT NULL, status text NOT NULL, pushed_commit text, pushed_at timestamp with time zone, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, closed_at timestamp with time zone |

## ext

| Bảng | RLS | Cột |
| --- | --- | --- |
| `plugin_components` | bật, ép buộc | tenant_id uuid NOT NULL, plugin_id uuid NOT NULL, kind text NOT NULL, key text NOT NULL, component_id uuid NOT NULL |
| `plugin_versions` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, plugin_id uuid NOT NULL, version text NOT NULL, manifest jsonb NOT NULL, checksum text NOT NULL, signature_status text NOT NULL, installed_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
| `plugins` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, name text NOT NULL, version text NOT NULL, description text NOT NULL, author text NOT NULL, status text NOT NULL, manifest jsonb NOT NULL, checksum text NOT NULL, signature_status text NOT NULL, signer_key_id text, installed_by uuid NOT NULL, activated_by uuid, activated_at timestamp with time zone, revoked_reason text, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `trusted_publishers` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key_id text NOT NULL, name text NOT NULL, public_key text NOT NULL, added_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, revoked_at timestamp with time zone |

## finance

| Bảng | RLS | Cột |
| --- | --- | --- |
| `closes` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, day_from date NOT NULL, day_to date NOT NULL, totals jsonb NOT NULL, formula_versions jsonb NOT NULL, note text, confirmed_by uuid NOT NULL, confirmed_at timestamp with time zone NOT NULL, reopened_by uuid, reopened_at timestamp with time zone, reopen_reason text |
| `expenses` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, category text NOT NULL, description text NOT NULL, amount numeric NOT NULL, currency text NOT NULL, day_from date NOT NULL, day_to date NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, deleted_by uuid, deleted_at timestamp with time zone |
| `formulas` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, version integer NOT NULL, expression text NOT NULL, note text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
| `not_duplicates` | bật, ép buộc | tenant_id uuid NOT NULL, order_id uuid NOT NULL, other_id uuid NOT NULL, decided_by uuid NOT NULL, decided_at timestamp with time zone NOT NULL |
| `store_settings` | bật, ép buộc | store_id uuid NOT NULL, tenant_id uuid NOT NULL, counted boolean NOT NULL, updated_by uuid NOT NULL, updated_at timestamp with time zone NOT NULL, fee_percent numeric NOT NULL, fee_per_order numeric NOT NULL, shipping_cost_per_order numeric NOT NULL |
| `unit_costs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, sku_norm text NOT NULL, sku text NOT NULL, cost numeric NOT NULL, currency text NOT NULL, effective_from date NOT NULL, set_by uuid NOT NULL, set_at timestamp with time zone NOT NULL |

## google

| Bảng | RLS | Cột |
| --- | --- | --- |
| `apps` | bật, ép buộc | tenant_id uuid NOT NULL, client_id text NOT NULL, client_secret_name text NOT NULL, youtube_quota integer NOT NULL, youtube_audited boolean NOT NULL, updated_by uuid NOT NULL, updated_at timestamp with time zone NOT NULL |
| `channels` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, connection_id uuid NOT NULL, channel_id text NOT NULL, title text NOT NULL, custom_url text, thumbnail_url text, subscribers bigint, videos bigint, views bigint, long_uploads text, enabled boolean NOT NULL, synced_at timestamp with time zone NOT NULL, removed_at timestamp with time zone |
| `connections` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, google_sub text NOT NULL, email text NOT NULL, name text NOT NULL, refresh_token_sealed text, scopes ARRAY NOT NULL, status text NOT NULL, check_error text, connected_by uuid NOT NULL, connected_at timestamp with time zone NOT NULL, synced_at timestamp with time zone, removed_at timestamp with time zone |
| `youtube_uploads` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, item_id uuid NOT NULL, version integer NOT NULL, channel_id uuid NOT NULL, format text NOT NULL, title text NOT NULL, description text NOT NULL, tags ARRAY NOT NULL, category_id text NOT NULL, privacy text NOT NULL, publish_at timestamp with time zone, made_for_kids boolean NOT NULL, synthetic_media boolean NOT NULL, thumbnail_item_id uuid, thumbnail_version integer, status text NOT NULL, attempts integer NOT NULL, next_attempt_at timestamp with time zone NOT NULL, locked_until timestamp with time zone, stage jsonb NOT NULL, video_id text, youtube_privacy text, warnings ARRAY NOT NULL, error_code text, error_message text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, published_at timestamp with time zone |

## identity

| Bảng | RLS | Cột |
| --- | --- | --- |
| `invitations` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, email text NOT NULL, role_id uuid NOT NULL, token_hash bytea NOT NULL, invited_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, expires_at timestamp with time zone NOT NULL, accepted_at timestamp with time zone, accepted_by uuid, revoked_at timestamp with time zone |
| `permissions` | không | key text NOT NULL, description text NOT NULL |
| `role_permissions` | bật, ép buộc | tenant_id uuid NOT NULL, role_id uuid NOT NULL, permission_key text NOT NULL |
| `roles` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, name text NOT NULL, builtin boolean NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, version integer NOT NULL |
| `sessions` | không | id uuid NOT NULL, user_id uuid NOT NULL, token_hash bytea NOT NULL, ip text, user_agent text, created_at timestamp with time zone NOT NULL, expires_at timestamp with time zone NOT NULL, revoked_at timestamp with time zone |
| `tenant_members` | bật, ép buộc | tenant_id uuid NOT NULL, user_id uuid NOT NULL, role_id uuid NOT NULL, created_at timestamp with time zone NOT NULL, created_by uuid |
| `tenants` | bật, ép buộc | id uuid NOT NULL, name text NOT NULL, slug text NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, created_by uuid, deleted_at timestamp with time zone, version integer NOT NULL, is_demo boolean NOT NULL |
| `users` | không | id uuid NOT NULL, email text NOT NULL, display_name text NOT NULL, password_hash text NOT NULL, mfa_enabled boolean NOT NULL, mfa_totp_secret_enc text, failed_login_count integer NOT NULL, locked_until timestamp with time zone, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone, version integer NOT NULL |

## infra

| Bảng | RLS | Cột |
| --- | --- | --- |
| `device_events` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, device_id uuid NOT NULL, level text NOT NULL, kind text NOT NULL, message text NOT NULL, created_at timestamp with time zone NOT NULL |
| `device_metrics` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, device_id uuid NOT NULL, cpu_pct real, ram_used_mb integer, ram_total_mb integer, disk_used_gb real, disk_total_gb real, gpus jsonb NOT NULL, cpu_temp_c real, recorded_at timestamp with time zone NOT NULL |
| `devices` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, kind text NOT NULL, status text NOT NULL, pairing_hash text, pairing_expires_at timestamp with time zone, token_hash text, info jsonb NOT NULL, last_seen_at timestamp with time zone, last_ip text, paired_at timestamp with time zone, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone, max_jobs integer NOT NULL, capabilities ARRAY NOT NULL |
| `worker_job_logs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, job_id uuid NOT NULL, device_id uuid, level text NOT NULL, message text NOT NULL, created_at timestamp with time zone NOT NULL |
| `worker_jobs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, kind text NOT NULL, title text NOT NULL, input jsonb NOT NULL, status text NOT NULL, priority integer NOT NULL, target_device_id uuid, target_kinds ARRAY NOT NULL, need_gpu boolean NOT NULL, min_free_ram_mb integer NOT NULL, timeout_sec integer NOT NULL, max_attempts integer NOT NULL, attempts integer NOT NULL, device_id uuid, excluded_device_ids ARRAY NOT NULL, lease_expires_at timestamp with time zone, cancel_requested boolean NOT NULL, progress integer NOT NULL, progress_note text, result jsonb, error_code text, error_message text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, started_at timestamp with time zone, finished_at timestamp with time zone, updated_at timestamp with time zone NOT NULL |

## integration

| Bảng | RLS | Cột |
| --- | --- | --- |
| `api_calls` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, provider text NOT NULL, api_group text NOT NULL, method text NOT NULL, path text NOT NULL, asset_id uuid, outcome text NOT NULL, http_status integer, error_code text, error_message text, duration_ms integer, usage jsonb, called_by uuid, created_at timestamp with time zone NOT NULL, units integer NOT NULL, google_channel_id uuid, tiktok_account_id uuid, commerce_store_id uuid |
| `connector_calls` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, connector_id uuid NOT NULL, capability text NOT NULL, risk text NOT NULL, status text NOT NULL, request text NOT NULL, http_status integer, duration_ms integer, output text, error_code text, error_message text, workflow_run_id uuid, called_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, finished_at timestamp with time zone |
| `connectors` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, name text NOT NULL, description text NOT NULL, kind text NOT NULL, source text NOT NULL, status text NOT NULL, base_url text, auth jsonb NOT NULL, headers jsonb NOT NULL, timeout_sec integer NOT NULL, capabilities jsonb NOT NULL, webhook jsonb, webhook_token_hash text, checksum text NOT NULL, activated_by uuid, activated_at timestamp with time zone, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `webhook_events` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, connector_id uuid NOT NULL, status text NOT NULL, detail text NOT NULL, body_excerpt text NOT NULL, workflow_run_id uuid, received_at timestamp with time zone NOT NULL |

## license

| Bảng | RLS | Cột |
| --- | --- | --- |
| `activations` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, license_id uuid NOT NULL, payload jsonb NOT NULL, signature text NOT NULL, key_fingerprint text NOT NULL, text text NOT NULL, status text NOT NULL, revoked_at timestamp with time zone, revoke_reason text, checked_at timestamp with time zone, check_ok boolean, check_message text, activated_by uuid NOT NULL, activated_at timestamp with time zone NOT NULL, removed_at timestamp with time zone |
| `issued` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, customer text NOT NULL, plan text NOT NULL, payload jsonb NOT NULL, signature text NOT NULL, key_id uuid NOT NULL, note text NOT NULL, status text NOT NULL, revoked_at timestamp with time zone, revoked_by uuid, revoke_reason text, last_check_at timestamp with time zone, last_usage jsonb, installations jsonb NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
| `issuer_keys` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, algorithm text NOT NULL, public_key text NOT NULL, fingerprint text NOT NULL, private_sealed text NOT NULL, created_at timestamp with time zone NOT NULL |

## meta

| Bảng | RLS | Cột |
| --- | --- | --- |
| `ad_changes` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, object_id uuid NOT NULL, kind text NOT NULL, from_value text, to_value text NOT NULL, reason text NOT NULL, status text NOT NULL, needs_approval boolean NOT NULL, requested_by uuid, decided_by uuid, decision_note text, error text, created_at timestamp with time zone NOT NULL, decided_at timestamp with time zone, applied_at timestamp with time zone |
| `ad_insights` | bật, ép buộc | tenant_id uuid NOT NULL, asset_id uuid NOT NULL, object_id uuid NOT NULL, day date NOT NULL, spend numeric NOT NULL, impressions bigint NOT NULL, reach bigint NOT NULL, clicks bigint NOT NULL, link_clicks bigint NOT NULL, purchases bigint NOT NULL, purchase_value numeric NOT NULL, leads bigint NOT NULL, messages bigint NOT NULL, synced_at timestamp with time zone NOT NULL |
| `ad_objects` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, asset_id uuid NOT NULL, level text NOT NULL, external_id text NOT NULL, campaign_id uuid, adset_id uuid, name text NOT NULL, status text NOT NULL, effective_status text NOT NULL, objective text, daily_budget bigint, lifetime_budget bigint, present boolean NOT NULL, synced_at timestamp with time zone NOT NULL, created_at timestamp with time zone NOT NULL |
| `apps` | bật, ép buộc | tenant_id uuid NOT NULL, app_id text NOT NULL, app_secret_name text NOT NULL, graph_version text NOT NULL, budgets jsonb NOT NULL, updated_by uuid NOT NULL, updated_at timestamp with time zone NOT NULL, webhook_verify_token text, webhook_last_at timestamp with time zone |
| `assets` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, connection_id uuid NOT NULL, kind text NOT NULL, external_id text NOT NULL, name text NOT NULL, username text, category text, page_id uuid, currency text, timezone text, account_status integer, tasks ARRAY NOT NULL, token_sealed text, enabled boolean NOT NULL, synced_at timestamp with time zone NOT NULL, removed_at timestamp with time zone, inbox_synced_at timestamp with time zone, leads_synced_at timestamp with time zone, ads_synced_at timestamp with time zone, ads_structure_at timestamp with time zone, ads_daily_cap bigint, ads_error text |
| `connections` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, fb_user_id text NOT NULL, fb_name text NOT NULL, token_sealed text, token_expires_at timestamp with time zone, scopes ARRAY NOT NULL, declined ARRAY NOT NULL, status text NOT NULL, check_error text, connected_by uuid NOT NULL, connected_at timestamp with time zone NOT NULL, checked_at timestamp with time zone, synced_at timestamp with time zone, removed_at timestamp with time zone |
| `lead_forms` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, asset_id uuid NOT NULL, external_id text NOT NULL, name text NOT NULL, status text NOT NULL, enabled boolean NOT NULL, last_lead_at timestamp with time zone, synced_at timestamp with time zone, created_at timestamp with time zone NOT NULL |
| `leads` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, form_id uuid NOT NULL, asset_id uuid NOT NULL, external_id text NOT NULL, fields jsonb NOT NULL, ad_id text, ad_name text, campaign_id text, campaign_name text, is_organic boolean NOT NULL, platform text, lead_at timestamp with time zone NOT NULL, received_via text NOT NULL, contact_id uuid, created_at timestamp with time zone NOT NULL |
| `messages` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, thread_id uuid NOT NULL, direction text NOT NULL, external_id text, client_key uuid, author_name text, body text NOT NULL, attachments jsonb NOT NULL, status text NOT NULL, sent_at timestamp with time zone NOT NULL, sent_by uuid, ai_assisted boolean NOT NULL, local_day date, error_code text, error_message text, created_at timestamp with time zone NOT NULL |
| `posts` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, item_id uuid NOT NULL, version integer NOT NULL, asset_id uuid NOT NULL, format text NOT NULL, caption text, link text, scheduled_at timestamp with time zone NOT NULL, local_day date NOT NULL, status text NOT NULL, attempts integer NOT NULL, next_attempt_at timestamp with time zone NOT NULL, locked_until timestamp with time zone, stage jsonb NOT NULL, external_id text, permalink text, error_code text, error_message text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, published_at timestamp with time zone |
| `threads` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, asset_id uuid NOT NULL, channel text NOT NULL, thread_key text NOT NULL, customer_id text NOT NULL, customer_name text, post_id text, status text NOT NULL, assigned_to uuid, unread integer NOT NULL, snippet text NOT NULL, last_message_at timestamp with time zone NOT NULL, last_inbound_at timestamp with time zone, ai_suggestion text, ai_handoff boolean NOT NULL, ai_reason text, ai_at timestamp with time zone, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, contact_id uuid |
| `webhook_events` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, event_key text NOT NULL, object text NOT NULL, field text NOT NULL, outcome text NOT NULL, detail text NOT NULL, received_at timestamp with time zone NOT NULL |

## security

| Bảng | RLS | Cột |
| --- | --- | --- |
| `audit_logs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, seq bigint NOT NULL, actor_user_id uuid, action text NOT NULL, target_type text, target_id text, metadata jsonb NOT NULL, ip text, created_at timestamp with time zone NOT NULL, prev_hash text NOT NULL, hash text NOT NULL |
| `secrets` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, ciphertext text NOT NULL, key_version integer NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |

## tiktok

| Bảng | RLS | Cột |
| --- | --- | --- |
| `accounts` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, open_id text NOT NULL, display_name text NOT NULL, username text, avatar_url text, refresh_token_sealed text, refresh_expires_at timestamp with time zone, scopes ARRAY NOT NULL, status text NOT NULL, check_error text, enabled boolean NOT NULL, followers bigint, following bigint, likes bigint, video_count bigint, creator jsonb, connected_by uuid NOT NULL, connected_at timestamp with time zone NOT NULL, synced_at timestamp with time zone, removed_at timestamp with time zone |
| `apps` | bật, ép buộc | tenant_id uuid NOT NULL, client_key text NOT NULL, client_secret_name text NOT NULL, audited boolean NOT NULL, updated_by uuid NOT NULL, updated_at timestamp with time zone NOT NULL |
| `posts` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, item_id uuid NOT NULL, version integer NOT NULL, account_id uuid NOT NULL, mode text NOT NULL, title text NOT NULL, privacy text, allow_comment boolean NOT NULL, allow_duet boolean NOT NULL, allow_stitch boolean NOT NULL, brand_organic boolean NOT NULL, branded_content boolean NOT NULL, aigc boolean NOT NULL, cover_ms integer NOT NULL, scheduled_at timestamp with time zone NOT NULL, status text NOT NULL, attempts integer NOT NULL, next_attempt_at timestamp with time zone NOT NULL, locked_until timestamp with time zone, stage jsonb NOT NULL, publish_id text, post_id text, warnings ARRAY NOT NULL, error_code text, error_message text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, published_at timestamp with time zone |
| `videos` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, account_id uuid NOT NULL, video_id text NOT NULL, title text NOT NULL, cover_url text, share_url text, posted_at timestamp with time zone, duration_sec integer, views bigint, likes bigint, comments bigint, shares bigint, synced_at timestamp with time zone NOT NULL |

## updates

| Bảng | RLS | Cột |
| --- | --- | --- |
| `client` | bật, ép buộc | tenant_id uuid NOT NULL, channel text NOT NULL, auto_download boolean NOT NULL, feed jsonb, feed_signature text, checked_at timestamp with time zone, check_ok boolean, check_message text, updated_at timestamp with time zone NOT NULL |
| `downloads` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, package_id uuid NOT NULL, manifest jsonb NOT NULL, signature text NOT NULL, storage_key text, status text NOT NULL, error text, rollback boolean NOT NULL, previous_version text, downloaded_by uuid, downloaded_at timestamp with time zone NOT NULL, ready_at timestamp with time zone, ready_by uuid, installed_at timestamp with time zone |
| `installations` | bật, ép buộc | tenant_id uuid NOT NULL, installation_id uuid NOT NULL, license_id uuid NOT NULL, channel text NOT NULL, versions jsonb NOT NULL, offered jsonb NOT NULL, first_seen timestamp with time zone NOT NULL, last_seen timestamp with time zone NOT NULL |
| `packages` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, component text NOT NULL, name text NOT NULL, version text NOT NULL, channel text NOT NULL, status text NOT NULL, changelog text NOT NULL, compatibility jsonb NOT NULL, migration_plan text NOT NULL, rollback_plan text NOT NULL, test_report text NOT NULL, sbom jsonb NOT NULL, file_name text, file_size bigint, file_sha256 text, storage_key text, release_id uuid, manifest jsonb, signature text, key_fingerprint text, rollout_percent integer NOT NULL, canary jsonb NOT NULL, paused boolean NOT NULL, withdrawn_at timestamp with time zone, withdrawn_by uuid, withdraw_reason text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, published_at timestamp with time zone, published_by uuid |

## web

| Bảng | RLS | Cột |
| --- | --- | --- |
| `check_issues` | bật, ép buộc | id uuid NOT NULL, check_id uuid NOT NULL, tenant_id uuid NOT NULL, severity text NOT NULL, kind text NOT NULL, url text NOT NULL, detail text NOT NULL |
| `checks` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, site_id uuid NOT NULL, status text NOT NULL, pages integer NOT NULL, links integer NOT NULL, errors integer NOT NULL, warnings integer NOT NULL, avg_ms integer, max_ms integer, error text, requested_by uuid NOT NULL, started_at timestamp with time zone NOT NULL, finished_at timestamp with time zone |
| `ga4_daily` | bật, ép buộc | site_id uuid NOT NULL, tenant_id uuid NOT NULL, day date NOT NULL, sessions integer NOT NULL, users integer NOT NULL, new_users integer NOT NULL, views integer NOT NULL, key_events numeric NOT NULL, engagement_rate numeric NOT NULL |
| `gsc_daily` | bật, ép buộc | site_id uuid NOT NULL, tenant_id uuid NOT NULL, day date NOT NULL, clicks integer NOT NULL, impressions integer NOT NULL, ctr numeric NOT NULL, position numeric NOT NULL |
| `sites` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, name text NOT NULL, url text NOT NULL, ga4_property text, ga4_name text, ga4_connection_id uuid, gsc_site text, gsc_connection_id uuid, gsc_sitemaps jsonb NOT NULL, currency text, enabled boolean NOT NULL, synced_at timestamp with time zone, sync_error text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, removed_at timestamp with time zone |
| `tops` | bật, ép buộc | site_id uuid NOT NULL, tenant_id uuid NOT NULL, kind text NOT NULL, key text NOT NULL, rank integer NOT NULL, a numeric NOT NULL, b numeric NOT NULL, c numeric NOT NULL, d numeric NOT NULL |

## work

| Bảng | RLS | Cột |
| --- | --- | --- |
| `outbox_events` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, type text NOT NULL, payload jsonb NOT NULL, created_at timestamp with time zone NOT NULL, published_at timestamp with time zone, attempts integer NOT NULL |
| `workflow_definitions` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, key text NOT NULL, name text NOT NULL, description text NOT NULL, source text NOT NULL, status text NOT NULL, version integer NOT NULL, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, deleted_at timestamp with time zone |
| `workflow_run_steps` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, run_id uuid NOT NULL, seq integer NOT NULL, node_id text NOT NULL, node_type text NOT NULL, label text NOT NULL, status text NOT NULL, input text, output text, task_id uuid, cost_usd numeric NOT NULL, started_at timestamp with time zone NOT NULL, finished_at timestamp with time zone |
| `workflow_runs` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, workflow_id uuid NOT NULL, version integer NOT NULL, status text NOT NULL, input jsonb NOT NULL, outputs jsonb NOT NULL, current_node text, wait jsonb, checkpoint jsonb, steps_taken integer NOT NULL, budget_usd numeric NOT NULL, cost_usd numeric NOT NULL, error_code text, error_message text, started_by uuid NOT NULL, created_at timestamp with time zone NOT NULL, updated_at timestamp with time zone NOT NULL, finished_at timestamp with time zone |
| `workflow_versions` | bật, ép buộc | id uuid NOT NULL, tenant_id uuid NOT NULL, workflow_id uuid NOT NULL, version integer NOT NULL, graph jsonb NOT NULL, checksum text NOT NULL, note text, created_by uuid NOT NULL, created_at timestamp with time zone NOT NULL |
