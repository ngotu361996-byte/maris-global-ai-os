-- Gỡ B2B Sprint B2 (migration 0052). CHỈ chạy khi chủ hệ thống đã duyệt và ĐÃ SAO LƯU database.
-- Không phải migration: migrate không chạy tệp này. Chạy tay bằng tài khoản quản trị database:
--   psql "$DATABASE_ADMIN_URL" -f packages/db/rollback/0052_b2b_partner_self_service_down.sql
-- Trước khi chạy: đặt B2B_ENABLED=false và quay API về bản build Sprint B1.
-- Mất: giấy tờ đối tác đã gửi (bản ghi; tệp trên đĩa trong FILE_STORAGE_DIR còn nguyên, xóa tay nếu cần),
-- lời mời, hạng đại lý và hạng của từng đối tác. Người đã nhận lời mời vẫn thuộc doanh nghiệp.
BEGIN;
-- Trả view công ty về dạng Sprint B1 (bỏ cột tier_name) trước khi bỏ bảng hạng.
DROP VIEW IF EXISTS b2b_portal.company;
CREATE VIEW b2b_portal.company WITH (security_barrier = true) AS
SELECT c.id, c.legal_name, c.trade_name, c.country, c.tax_id, c.entity_type, c.website, c.phone, c.email,
       c.address, c.status, c.status_note, c.created_at, c.decided_at
FROM b2b.companies c
WHERE c.id = maris_ctx.partner_company_id() AND c.tenant_id = maris_ctx.tenant_id();
GRANT SELECT ON b2b_portal.company TO maris_partner;

DROP VIEW IF EXISTS b2b_portal.documents;
DROP VIEW IF EXISTS b2b_portal.invites;
DROP FUNCTION IF EXISTS b2b.invite_by_token(bytea);
ALTER TABLE b2b.verifications DROP COLUMN IF EXISTS document_id;
ALTER TABLE b2b.companies DROP COLUMN IF EXISTS tier_id;
DROP TABLE IF EXISTS b2b.documents;
DROP TABLE IF EXISTS b2b.company_invites;
DROP TABLE IF EXISTS b2b.tiers;
DELETE FROM public.schema_migrations WHERE name = '0052_b2b_partner_self_service.sql';
COMMIT;
