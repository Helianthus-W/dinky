// Local-only smoke fixture: real production host/child bundles, synthetic API data.
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const { createRequire } = require("node:module");
const root = path.resolve(__dirname, "../..");
const webRequire = createRequire(path.join(root, "dinky-web/package.json"));
const express = webRequire("express");
const app = express();
const hostRoot =
  process.env.DINKY_SMOKE_HOST ||
  "D:/workspaces/code/dataops/dataops-frontend/dlite-front-main";
const hostDist = path.join(hostRoot, "main");
const top = {
  code: "dinky-realtime",
  name: "流平台",
  router: "/realtime",
  pageRefType: 3,
  childrenNav: true,
  projectFlag: false,
  subSystemCode: "dlite-realtime",
};
const user = {
  id: 27,
  type: 0,
  name: "smoke-user",
  username: "smoke-user",
  comment: "本地联调用户",
  superAdminFlag: true,
  userType: 3,
  currentTenant: 7,
};
const tenant = { id: 7, tenantCode: "smoke-tenant" };
const tenants = [tenant, { id: 8, tenantCode: 'smoke-tenant-2' }];
const task = {
  id: 1,
  taskId: 1,
  name: "本地编辑验证",
  statement: "SELECT 1;",
  dialect: "FlinkSQL",
  type: "local",
  step: 1,
  enabled: true,
  firstLevelOwner: 27,
  secondLevelOwners: [],
  envId: -1,
  databaseId: 0,
  alertGroupId: -1,
  versionId: 1,
  parallelism: 1,
  fragment: false,
  batchModel: false,
  configJson: { udfRefer: [], customConfig: [] },
  savePointStrategy: 0,
  note: "",
};
const envelope = (data) => ({ code: "000000", data, msg: "" });
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.get("/static/main/service:env?.json", (req, res) =>
  res.json(
    envelope({
      portal: "/mock-portal",
      base: "/mock-base",
      dataSource: "/mock-datasource",
      helpUrl: "/portal",
    }),
  ),
);
app.all("/mock-portal/*", (req, res) => {
  const p = req.path;
  let data = {};
  if (p.endsWith("/oauth/token/getUser")) data = user;
  else if (p.endsWith("/multiMenu/view/top")) data = [top];
  else if (p.endsWith("/multiMenu/view/allRoute")) data = [];
  else if (p.endsWith("/portal/products"))
    data = { products: [{ code: 'dlite-realtime', name: '流平台', moduleList: [{ code: 'dinky-realtime', name: '流平台', product_code: 'dlite-realtime', url: '/realtime' }] }], moduleList: [] };
  else if (p.endsWith("/portal/favorites")) data = { userFavorites: [] };
  else if (p.endsWith("/portal/index"))
    data = { center: { urls: [{ id: 1, code: 'dinky-realtime', name: '流平台', url: '/realtime', remark: 'SQL 配置的流平台入口', fileName: '/static/common/img/dlite-realtime-0.svg' }] }, right: { urls: [] } };
  else if (p.endsWith("/appearance/queryAppearanceByType"))
    data = {
      otherConfigJson: '{"usernameFlag":0,"systemTimeFlag":0}',
      fileUrl: "",
    };
  else if (p.endsWith("/project/list"))
    data = [{ id: 11, code: "smoke", cnName: "本地项目" }];
  else if (p.endsWith("/getHelpMsgList")) data = [];
  else if (p.endsWith("/multiMenu/view/children")) data = [];
  res.json(envelope(data));
});
app.all("/mock-base/*", (req, res) =>
  res.json(
    envelope(
      req.path.endsWith("/project/list")
        ? [{ id: 11, code: "smoke", cnName: "本地项目" }]
        : {},
    ),
  ),
);
app.all("/mock-datasource/*", (req, res) =>
  res.json(envelope([{ controlStatus: false }])),
);
app.all("/dinky-api/*", (req, res) => {
  const p = req.path.slice("/dinky-api".length);
  let data = [];
  if (p === "/api/auth/mode")
    data = {
      type: "PORTAL",
      globalWebSocketEnabled: false,
      sqlGatewayEnabled: false,
    };
  else if (p === "/api/portal/bootstrap")
    data = {
      account: user.name,
      userId: user.id,
      state: "TENANT_SELECTION_REQUIRED",
      csrfToken: "smoke-csrf",
      tenantList: tenants,
    };
  else if (p === "/api/current")
    data = {
      user,
      roleList: [],
      tenantList: tenants,
      currentTenant: tenants.find(t => String(t.id) === req.headers['x-dinky-tenant-id']) || tenant,
      menuList: [],
    };
  else if (p === "/api/user/getUserListByTenantId")
    data = { users: [], userIds: [] };
  else if (p === "/api/jobInstance/refreshJobInfoDetail")
    data = {
      id: 1,
      instance: {
        id: 1,
        name: "本地深链接验证作业",
        jid: "smoke-job",
        taskId: 1,
        status: "FINISHED",
        step: 1,
      },
      history: {
        type: "Local",
        configJson: { configJson: {}, savePointStrategy: 0 },
      },
      clusterInstance: {
        alias: "本地测试集群",
        jobManagerHost: "127.0.0.1:8081",
      },
      jobDataDto: {},
      task: {},
      jobHistory: {},
    };
  else if (p === "/api/task") data = task;
  else if (p === '/api/sysConfig/getAll') data = { approval: [], metrics: [], dolphin: [], resource: [], task: [] };
  else if (p.includes("getStatusCount"))
    data = { running: 0, failed: 0, unknown: 0, finished: 0 };
  const result = { success: true, code: 0, msg: "", data, total: 0 };
  if (p === "/api/catalogue/getCatalogueTreeData")
    result.data = [
      {
        id: 1,
        key: 1,
        name: task.name,
        taskId: 1,
        isLeaf: true,
        parentId: 0,
        type: "FlinkSQL",
        children: [],
        task,
      },
    ];
  res.json(result);
});
app.get("/__smoke", (req, res) =>
  res.json({ fixture: true, hostDist, mock: "synthetic APIs only" }),
);
app.use(
  "/dinky",
  express.static(path.join(root, "dinky-web/dist"), { fallthrough: false }),
);
app.use(express.static(hostDist));
app.get(["/portal", "/realtime", "/realtime/*"], (req, res) =>
  res.sendFile(path.join(hostDist, "index.html")),
);
app.use((err, req, res, next) =>
  res.status(err.status || 500).send(String(err.message)),
);
const server = http.createServer(app);
server.listen(18731, "127.0.0.1", () =>
  console.log(
    "Qiankun smoke fixture: http://127.0.0.1:18731/portal (synthetic APIs)",
  ),
);
