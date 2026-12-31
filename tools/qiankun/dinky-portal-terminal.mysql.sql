-- Run in Portal AUTH database. Defines the terminal operation; preserves existing grants.
START TRANSACTION;
INSERT INTO t_function_dict (code,name,comment,function_type,parent_code,top_code,all_parent_code,page_ref_type,url,router,icon,children_nav,project_flag,visible,`module`,`read`,user_type,control_flag,db_type,auth_flag,audit_flag,sub_system_code,sort_no,del,create_user,create_time)
SELECT 'dinky-menu-10001', 'Flink SQL 终端', 'datastudio:terminal', 3, 'dinky-menu-5', 'dinky-realtime', '/dinky-realtime/dinky-menu-5/', 3, '', '', '', 0, 0, 1, 0, 1, '0', 0, 0, 0, 0, 'dlite-realtime', 18, 0, 'integration', NOW() FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM t_function_dict WHERE code='dinky-menu-10001');
UPDATE t_function_dict SET name='Flink SQL 终端', comment='datastudio:terminal', function_type=3, parent_code='dinky-menu-5', top_code='dinky-realtime', all_parent_code='/dinky-realtime/dinky-menu-5/', page_ref_type=3, url='', router='', icon='', children_nav=0, project_flag=0, visible=1, `module`=0, `read`=1, user_type='0', control_flag=0, db_type=0, auth_flag=0, audit_flag=0, sub_system_code='dlite-realtime', sort_no=18, del=0,update_user='integration',update_time=NOW() WHERE code='dinky-menu-10001';
SELECT code,name,parent_code,function_type FROM t_function_dict WHERE code='dinky-menu-10001';
-- Review, then COMMIT; or ROLLBACK.
-- COMMIT;
