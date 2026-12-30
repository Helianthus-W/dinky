# Dinky PORTAL Kubernetes 模板

前端现为 Qiankun 子应用，静态入口 `/dinky/`，业务路由 `/realtime/*` 由基座处理，API 继续使用 `/dinky-api/`。新接入以[乾坤部署与验收手册](../../../docs/deployment/dinky-qiankun-frontend-integration.md)为准，旧 iframe 手册仅作历史记录。

直接部署到已有 Nginx 目录的环境请使用[目录部署手册及专用配置](../../../docs/deployment/dinky-nginx-directory-deployment.md)，无需套用此同 Pod 网关模板。

- [Kubernetes 部署方案](../../../docs/deployment/dinky-portal-kubernetes-deployment.md)
- [Qiankun 基座前端接入手册](../../../docs/deployment/dinky-qiankun-frontend-integration.md)

模板使用单副本、Recreate 更新、同 Pod 前端网关及后端、ClusterIP、外置 PostgreSQL、PVC。占位域名、镜像、数据库和 Portal 地址必须替换。

`kubectl kustomize deploy/kubernetes/portal` 仅渲染资源。Secret 及 Ingress 示例没有纳入默认资源，需按手册单独准备；不要直接把示例 Secret 当作真实凭证部署。

这里不创建 Flink 集群、数据库、基座服务或广域 RBAC，不替换现有 Helm Chart。正式集群部署、镜像运行及真实登录态尚需按手册验收。
