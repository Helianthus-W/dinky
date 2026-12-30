-- MySQL configuration DML, not a schema migration. NOT executed automatically.
-- Current unified-authorization release: after section B, import dinky-portal-menus.mysql.sql
-- into the same AUTH database, then grant menus/buttons through Portal role management.
-- Back up matching records first. Execute section A in the Portal platform DB
-- containing t_hot_setting/t_hot_url/t_product_module; section B in dlite_auth
-- (or the actual auth schema). Do not assume these are the same database.
-- SHOW COLUMNS FROM each table and compare with this source-derived script first.

-- ================= A. Portal cards and Logo product menu =================
-- Select the actual Portal platform database in the SQL client before this section.
SELECT DATABASE() AS target_database;
SELECT id, name, type, del FROM t_hot_setting WHERE type = 0 AND del = 0;
-- Auto-select only when exactly one active center section exists.
-- If NULL, replace the assignment with the reviewed ID from the preceding query.
SET @dinky_center_id := (SELECT IF(COUNT(*) = 1, MIN(id), NULL)
                          FROM t_hot_setting WHERE type = 0 AND del = 0);

START TRANSACTION;
INSERT INTO t_hot_url
  (setting_id, code, name, url, file_name, remark, sort, display, allowed, del, create_user, create_time)
SELECT @dinky_center_id, 'dinky-realtime', '流平台', '/realtime',
       '/static/common/img/dlite-realtime-0.svg', '实时 SQL 开发、作业发布与运行运维',
       90, 0, 0, 0, 'integration', NOW()
FROM DUAL WHERE @dinky_center_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM t_hot_url WHERE code = 'dinky-realtime');

UPDATE t_hot_url SET setting_id = @dinky_center_id, name = '流平台', url = '/realtime',
  file_name = '/static/common/img/dlite-realtime-0.svg', remark = '实时 SQL 开发、作业发布与运行运维',
  display = 0, del = 0, update_user = 'integration', update_time = NOW()
WHERE code = 'dinky-realtime' AND @dinky_center_id IS NOT NULL;

-- Logo 全部产品：level=1 分类、level=2 模块按 fenlei 关联。
INSERT INTO t_product_module
  (fenlei, product_code, code, name, url, remark, sort, display, allowed, level, del, create_user, create_time)
SELECT 'dinky-realtime', 'dlite-realtime', 'dlite-realtime', '流平台', '/realtime',
       '实时计算平台', 90, 0, 0, 1, 0, 'integration', NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM t_product_module WHERE code = 'dlite-realtime');

INSERT INTO t_product_module
  (fenlei, product_code, code, name, url, remark, sort, display, allowed, level, del, create_user, create_time)
SELECT 'dinky-realtime', 'dlite-realtime', 'dinky-realtime', '流平台', '/realtime',
       '实时 SQL 开发、作业发布与运行运维', 1, 0, 0, 2, 0, 'integration', NOW()
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM t_product_module WHERE code = 'dinky-realtime');

UPDATE t_product_module SET fenlei = 'dinky-realtime', product_code = 'dlite-realtime',
  name = '流平台', url = '/realtime', level = CASE code WHEN 'dlite-realtime' THEN 1 ELSE 2 END,
  del = 0, update_user = 'integration', update_time = NOW()
WHERE code IN ('dlite-realtime', 'dinky-realtime');

SELECT @dinky_center_id AS center_id_must_not_be_null;
SELECT id, setting_id, code, name, url, display, del FROM t_hot_url WHERE code = 'dinky-realtime';
SELECT id, fenlei, product_code, code, name, url, level, del
FROM t_product_module WHERE code IN ('dlite-realtime', 'dinky-realtime');
-- Review results in the SAME connection, then run COMMIT; otherwise ROLLBACK.
-- COMMIT;

-- ================= B. Auth menu (separate reviewed transaction) =================
-- First COMMIT/ROLLBACK section A, then select dlite_auth (or actual auth DB).
-- No USE here: review the database explicitly, especially when schemas differ.
-- SELECT DATABASE();
-- START TRANSACTION;
-- INSERT INTO t_function_dict
--   (code, name, comment, function_type, parent_code, top_code, all_parent_code,
--    page_ref_type, url, router, icon, children_nav, project_flag, visible, `module`, `read`,
--    user_type, control_flag, db_type, auth_flag, audit_flag, sub_system_code,
--    sort_no, del, create_user, create_time)
-- SELECT 'dinky-realtime', '流平台', 'Dinky 实时计算', 1, '0', 'dinky-realtime', '/',
--        3, '/realtime', '/realtime', '', 1, 0, 1, 0, 1,
--        '0', 0, 0, 0, 0, 'dlite-realtime', 990, 0, 'integration', NOW()
-- FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM t_function_dict WHERE code = 'dinky-realtime');
-- UPDATE t_function_dict SET name = '流平台', comment = 'Dinky 实时计算',
--   function_type = 1, parent_code = '0', top_code = 'dinky-realtime', all_parent_code = '/',
--   page_ref_type = 3, url = '/realtime', router = '/realtime', children_nav = 1,
--   project_flag = 0, visible = 1, del = 0, sub_system_code = 'dlite-realtime',
--   update_user = 'integration', update_time = NOW()
-- WHERE code = 'dinky-realtime';
-- SELECT id, code, name, router, page_ref_type, sub_system_code, project_flag
-- FROM t_function_dict WHERE code = 'dinky-realtime';
-- COMMIT;

-- Assign the new top menu to the intended roles/users using existing Portal
-- permission management. This script NEVER grants every user access and NEVER
-- deletes the old iframe menu or other products. Dinky internal menus are
-- defined by the separate generated dinky-portal-menus.mysql.sql for unified Portal authorization.
