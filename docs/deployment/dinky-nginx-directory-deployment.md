# Nginx 目录部署：Dinky Qiankun

本次已完成两端 `/dinky/` 版本生产构建、10 项接入契约测试及 Nginx 1.30.7 本地语法检查。未连接服务器执行配置测试/加载，未执行配置 SQL；本地语法通过不替代服务器上的路径、上游连通性与权限验证。

按当前服务器目录准备：

```text
/opt/datalite/nginx/html/web/
├── main/                  # 基座构建内容，含 index.html
└── dinky/                 # Dinky dist 的内容，含 index.html
    ├── index.html
    ├── umi.<hash>.js
    ├── umi.<hash>.css
    ├── editor.worker.js
    └── ...
```

Dinky 内容直接放入 `dinky/`，不要再套一层 `dist/`。物理目录、构建 publicPath 和基座 entry 已统一为 `/dinky/`；工作台地址仍为 `/realtime`，不是 `/dinky/#/`。

## Nginx 配置

使用[nginx-dinky.locations.conf](../../tools/qiankun/nginx-dinky.locations.conf)，内容放进**提供基座的现有 `server {}` 内**，也可在该 server 中 include 此文件的服务器绝对路径。它是 location 片段，不是整份 nginx.conf，也不能直接放在 http 级别。

需要核对两项：

1. 两处 `127.0.0.1:8888` 是后端示例，替换为 **Nginx 所在机器可访问的 Dinky 后端地址**。若当前 `/dinky-api/` 已正确转发，优先沿用该上游，只合并所需配置，不重复定义相同 location。
2. `/opt/datalite/nginx/html/web/main/index.html` 是截图目录推定的基座入口；若现有基座实际不在 main，调整两处 `/realtime` 规则的 root。现有 `/portal`、基座静态资源、其他产品配置继续保留。

| URL | 处理 |
| --- | --- |
| `/dinky/` | 读取 web/dinky/index.html，供 Qiankun 加载 |
| `/dinky/umi.*.js`、worker、CSS 等 | 读取对应静态文件；缺失返回 404，不返回 HTML |
| `/realtime`、`/realtime/devops/job-detail?id=123` | 返回基座 main/index.html，保留地址和 query |
| `/dinky-api/api/current` | 转发 Dinky 后端 `/api/current` |
| `/dinky-api/api/ws/portal/global` | 转发当前 PORTAL WebSocket，保留 Upgrade |

片段默认当前 Nginx 直接对应浏览器协议。如果 HTTPS 在更前置的网关终止，请使用现有受信任的外部协议变量替换 `$scheme`，以匹配后端 public-origin；不要凭空放开 Origin 校验。Cookie 及租户/CSRF 请求头默认透传。

配置后在服务器运行现有 Nginx 的语法检查命令，再平滑加载，例如在其安装目录执行 `./sbin/nginx -t`，通过后 `./sbin/nginx -s reload`；按实际安装路径调整。此交付未连接服务器执行 reload。

```bash
curl -I http://实际基座域名/dinky/
curl -I http://实际基座域名/realtime/devops/job-detail?id=123
curl -I http://实际基座域名/dinky/not-existing-file.js
curl -i http://实际基座域名/dinky-api/api/auth/mode
```

前两项应返回 200；不存在的 JS 必须 404；mode 应返回 JSON。再用真实登录态验证卡片、Logo 菜单、编辑器 worker、上传下载及 WS。仅复制 Dinky dist 不够，基座新构建也需发布到 main。

## 卡片和 Logo 入口的 SQL

你记得的 SQL 配置方式是对的：源码分别读取首页 `t_hot_setting/t_hot_url`、Logo 产品菜单 `t_product_module`，菜单授权读取 `t_function_dict/t_function_type_rel`。

配套脚本：[dinky-portal-entry.mysql.sql](../../tools/qiankun/dinky-portal-entry.mysql.sql)。按 Mapper 字段及现有海豚菜单 SQL 编写，尚未在真实数据库执行；执行前核对实际库名/字段并备份对应记录。

- A 段在包含门户配置表的平台库执行；首页中部区域仅有一条时自动确定 setting_id，多条时需要手工指定。查看结果后自行 COMMIT 或 ROLLBACK。
- B 段为注释模板，确认 A 段事务已结束、切换实际认证库后再选中执行，避免跨库误写。顶部菜单 `code=dinky-realtime`、`sub_system_code=dlite-realtime`、`page_ref_type=3`、`router=/realtime`。
- 最后通过现有权限管理给目标角色/用户授权；脚本不自动给所有用户授权，不删除旧 iframe 菜单。
- 前端现已调整为**只读取数据库返回的卡片/产品项**并结合菜单授权显示，不再自动补造缺失入口。未执行配置 SQL 时入口不会出现；Dinky 内部菜单仍来自其原生权限。

虽然新静态 URL 复用了 `/dinky/` 名称，实际运行已经是 Qiankun。退役对象是旧 iframe 菜单和桥接代码，不要把新 `/dinky/` 静态 location 一并删除。
