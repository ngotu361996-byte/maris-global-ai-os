-- Gỡ B2B Sprint B1 (migration 0051). CHỈ chạy khi chủ hệ thống đã duyệt và ĐÃ SAO LƯU database.
-- Không phải migration: migrate không chạy tệp này. Chạy tay bằng tài khoản quản trị database:
--   psql "$DATABASE_ADMIN_URL" -f packages/db/rollback/0051_b2b_partners_down.sql
-- Trước khi chạy: đặt B2B_ENABLED=false và quay API về bản build trước Sprint B1.
-- Tài khoản đăng nhập của người đối tác (identity.users) được giữ lại; chỉ dữ liệu B2B bị xóa.
BEGIN;
DROP SCHEMA IF EXISTS b2b_portal CASCADE;
DROP SCHEMA IF EXISTS b2b CASCADE;
DROP FUNCTION IF EXISTS maris_ctx.partner_company_id();
DELETE FROM identity.role_permissions WHERE permission_key IN ('b2b.read', 'b2b.manage', 'b2b.approve');
DELETE FROM identity.permissions WHERE key IN ('b2b.read', 'b2b.manage', 'b2b.approve');
DELETE FROM public.schema_migrations WHERE name = '0051_b2b_partners.sql';
COMMIT;
-- Role maris_partner dùng chung cho cả cụm PostgreSQL; gỡ riêng nếu không còn database nào cần:
--   REVOKE maris_partner FROM maris_app; DROP ROLE maris_partner;
