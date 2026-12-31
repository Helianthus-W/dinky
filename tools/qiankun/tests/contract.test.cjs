const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const root = path.resolve(__dirname, "../../..");
const webRequire = createRequire(path.join(root, "dinky-web/package.json"));
const ts = webRequire("typescript");
const { matches, findApp, findMenu } = require("../host/src/microRouting.cjs");

function load(file, imports = {}, globals = {}) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  const exports = {};
  vm.runInNewContext(
    code,
    {
      exports,
      require: (name) => {
        if (!(name in imports)) throw new Error(`Unexpected import ${name}`);
        return imports[name];
      },
      AbortController,
      URL,
      Set,
      console,
      ...globals,
    },
    { filename: file },
  );
  return exports;
}
function storage() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) || null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

test("data source conversion keeps empty values empty and uses string IDs for selections", () => {
  const { dataSourceSelectValue } = load(
    "dinky-web/src/pages/DataStudio/CenterTabContent/RunToolbar/dataSourceSelectValue.ts",
  );
  for (const value of [null, undefined, "", "null", "undefined", 0, -1, NaN])
    assert.equal(dataSourceSelectValue(value), undefined);
  assert.equal(dataSourceSelectValue(7), "7");
  assert.equal(dataSourceSelectValue("7"), "7");
});

test("submission failures preserve useful messages and explain MySQL parser errors", () => {
  const { submissionFailure } = load(
    "dinky-web/src/pages/DataStudio/CenterTabContent/SqlTask/submissionFailure.ts",
  );
  assert.match(
    submissionFailure(
      {
        msg: "com.alibaba.druid.sql.parser.ParserException: token )",
      },
      "MySQL",
      "show databases();",
    ),
    /SHOW DATABASES;/,
  );
  assert.equal(
    submissionFailure(new Error("请先选择有效的数据源")),
    "请先选择有效的数据源",
  );
  assert.equal(submissionFailure({ msg: "连接数据库失败" }), "连接数据库失败");
  assert.doesNotMatch(
    submissionFailure({ msg: "ParserException" }, "FlinkSQL", "select bad"),
    /SHOW DATABASES/,
  );
});

test("table detail failures remain errors instead of being rendered as empty metadata or SQL", async () => {
  let result = {
    code: 5,
    success: false,
    msg: "Variable binary string length must be between 1 and 2147483647",
    data: "server stack trace",
  };
  const { loadTableDetail, tableDetailError } = load(
    "dinky-web/src/pages/RegCenter/DataSource/components/DataSourceDetail/RightTagsRouter/request.ts",
    {
      "@/services/api": { getData: async () => result },
    },
  );
  await assert.rejects(
    loadTableDetail("/metadata", { id: 1 }),
    /Variable binary string length/,
  );
  result = {
    code: 0,
    success: true,
    data: { flinkSqlCreate: "CREATE TABLE payloads (payload BYTES);" },
  };
  assert.equal(
    (await loadTableDetail("/sql", { id: 1 })).flinkSqlCreate,
    result.data.flinkSqlCreate,
  );
  result = { code: 0, success: true, data: null };
  await assert.rejects(
    loadTableDetail("/metadata", { id: 1 }),
    /表信息加载失败/,
  );
  assert.equal(tableDetailError(new Error("字段加载失败")), "字段加载失败");
  assert.equal(
    tableDetailError({ info: { msg: "数据源连接失败" } }),
    "数据源连接失败",
  );
});

test("folder draft survives parent refreshes and initializes fresh values on reopening", () => {
  const initialized = { current: false };
  let effects = [],
    fields = {},
    resets = 0;
  const form = {
    resetFields() {
      resets++;
      fields = {};
    },
    setFieldsValue(values) {
      fields = { ...fields, ...values };
    },
  };
  const react = {
    createElement() {
      return null;
    },
    useMemo(callback) {
      return callback();
    },
    useRef() {
      return initialized;
    },
    useEffect(callback) {
      effects.push(callback);
    },
  };
  const FolderModal = load(
    "dinky-web/src/pages/DataStudio/Toolbar/Project/FolderModal/index.tsx",
    {
      react: { default: react, ...react },
      antd: { Form: { useForm: () => [form] } },
      "@ant-design/pro-components": { ModalForm() {} },
      "@/pages/DataStudio/Toolbar/Project/FolderModal/FolderForm": {
        default() {},
      },
    },
  ).default;
  const render = (modalVisible, values) => {
    FolderModal({ modalVisible, values });
    const pending = effects;
    effects = [];
    pending.forEach((effect) => effect());
  };
  render(false, {});
  assert.equal(resets, 0);
  render(true, {});
  fields.name = "正在输入的目录";
  for (let tick = 0; tick < 5; tick++) render(true, {});
  assert.equal(fields.name, "正在输入的目录");
  assert.equal(resets, 1);
  render(false, {});
  render(true, { id: 8, name: "另一个目录" });
  assert.equal(fields.name, "另一个目录");
  assert.equal(fields.id, 8);
  assert.equal(resets, 2);
});

test("JVM footer accepts PORTAL and LOCAL payloads without throwing on unavailable metrics", () => {
  const { readJvmMemory } = load(
    "dinky-web/src/pages/DataStudio/FooterContainer/jvmMemory.ts",
  );
  const heap = { heapUsed: 1048576, heapMax: 4194304, max: 8388608 };
  const portal = readJvmMemory(heap);
  const local = readJvmMemory({ "none-params": heap });
  assert.equal(portal.text, "1/4M");
  assert.equal(portal.freePercent, 75);
  assert.equal(local.text, portal.text);
  assert.equal(readJvmMemory({ heapUsed: 1048576, max: 4194304 }).text, "1/4M");
  for (const payload of [
    undefined,
    null,
    {},
    { "none-params": null },
    { heapUsed: 1 },
    { heapUsed: 0, heapMax: 0 },
    { heapUsed: -1, max: 1 },
    { heapUsed: Infinity, max: 1 },
    { heapUsed: "1", max: 4 },
    { heapUsed: 5, max: 4 },
  ]) {
    assert.equal(readJvmMemory(payload), undefined);
  }
});
function runtime() {
  const window = {
    location: {
      origin: "https://portal.test",
      pathname: "/realtime/devops/job-detail",
      assign() {},
    },
  };
  const micro = load(
    "dinky-web/src/utils/microApp.ts",
    {},
    { window, document: { body: {}, getElementById() {} } },
  );
  return { micro, window };
}

test("Portal terminal uses same-origin cookie transport and ends connections on tenant changes", () => {
  const { micro, window } = runtime();
  const portal = load(
    "dinky-web/src/utils/portal.ts",
    { "./microApp": micro },
    { window, sessionStorage: storage() },
  );
  portal.setPortalTenant(11);
  let closed = 0;
  const off = portal.onPortalSessionEnd(() => closed++);
  portal.setPortalTenant(11);
  assert.equal(closed, 0);
  const url = new URL(portal.portalSqlTerminalUrl(7, 80, 24));
  assert.equal(url.origin, "wss://portal.test");
  assert.equal(url.pathname, "/dinky-api/api/ws/portal/sql-gateway");
  assert.deepEqual([...url.searchParams.keys()].sort(), [
    "clusterId",
    "cols",
    "rows",
    "tenantId",
  ]);
  assert.equal(url.searchParams.get("tenantId"), "11");
  portal.setPortalTenant(12);
  assert.equal(closed, 1);
  portal.resetPortal();
  assert.equal(closed, 2);
  off();
  portal.setPortalTenant(11);
  assert.equal(closed, 2);
});

test("job detail links preserve instance IDs in hosted and standalone routing", () => {
  const { micro, window } = runtime();
  window.location.pathname = "/dinky/";
  assert.equal(
    micro.appRouteUrl("/devops/job-detail?id=42"),
    "/dinky/#/devops/job-detail?id=42",
  );
  micro.mountMicroApp({ contractVersion: 1, base: "/realtime" });
  assert.equal(
    micro.appRouteUrl("/devops/job-detail?id=42"),
    "/realtime/devops/job-detail?id=42",
  );
  micro.unmountMicroApp();
});

test("deep links use the longest app boundary and retain query at the caller", () => {
  const apps = [
    { name: "ds", activeRule: "/dolphinscheduler", productCode: "p1" },
    { name: "dinky", activeRule: "/realtime", productCode: "p2" },
  ];
  assert.equal(findApp(apps, "/realtime/devops/job-detail").productCode, "p2");
  assert.equal(
    findApp(apps, "/dolphinscheduler/projects/1/workflows/2").productCode,
    "p1",
  );
  assert.equal(findApp(apps, "/realtime-other"), undefined);
  assert.equal(matches("/realtime", "/realtime"), true);
});

test("detail route selects its authorized parent list and opens ancestors", () => {
  const menus = [
    {
      code: "ops",
      router: "/realtime/devops",
      children: [{ code: "list", router: "/realtime/devops/joblist" }],
    },
  ];
  assert.equal(
    findMenu(menus, "/realtime/devops/job-detail").item.code,
    "list",
  );
  assert.equal(findMenu([], "/realtime/devops/job-detail"), undefined);
});

test("mount configuration is validated; context replays; unmount cancels work and subscriptions", () => {
  const { micro } = runtime();
  assert.throws(() =>
    micro.mountMicroApp({ contractVersion: 2, base: "/realtime" }),
  );
  assert.throws(() =>
    micro.mountMicroApp({
      contractVersion: 1,
      base: "/realtime",
      apiBase: "https://other.test/api",
    }),
  );
  let unsubscribed = false;
  micro.mountMicroApp({
    contractVersion: 1,
    base: "/realtime",
    onGlobalStateChange(fn) {
      fn({ language: "zh_CN" });
    },
    offGlobalStateChange() {
      unsubscribed = true;
    },
  });
  let language;
  micro.onHostContext((state) => {
    language = state.language;
  });
  assert.equal(language, "zh_CN");
  const signal = micro.mountSignal();
  let disposed = false;
  micro.onMicroDispose(() => {
    disposed = true;
  });
  micro.unmountMicroApp();
  assert.equal(signal.aborted, true);
  assert.equal(disposed && unsubscribed, true);
  assert.equal(micro.isMicroApp(), false);
});

test("Portal bootstraps through explicit API base and sends no iframe messages", async () => {
  const { micro, window } = runtime();
  micro.mountMicroApp({ contractVersion: 1, base: "/realtime" });
  const urls = [];
  const portal = load(
    "dinky-web/src/utils/portal.ts",
    { "./microApp": micro },
    {
      window,
      sessionStorage: storage(),
      fetch: async (url) => {
        urls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: url.endsWith("/mode")
              ? { type: "PORTAL" }
              : {
                  account: "alice",
                  csrfToken: "csrf",
                  tenantList: [{ id: 7, tenantCode: "t7" }],
                },
          }),
        };
      },
    },
  );
  await portal.initializePortal();
  assert.deepEqual(urls, [
    "/dinky-api/api/auth/mode",
    "/dinky-api/api/portal/bootstrap",
  ]);
  assert.equal(portal.portalTenant(), "7");
  assert.equal(portal.apiUrl("api/task"), "/dinky-api/api/task");
  assert.equal(portal.apiUrl("/static/other"), "/static/other");
});

test("host displays Portal-granted routes only; failures never synthesize native menus", async () => {
  let result = {
    code: "000000",
    data: [
      {
        code: "dinky-menu-5",
        router: "/realtime/datastudio",
        pageRefType: 3,
        functionType: 2,
        visible: 1,
      },
      {
        code: "button",
        router: "/realtime/edit",
        pageRefType: 3,
        functionType: 3,
      },
      {
        code: "hidden",
        router: "/realtime/hidden",
        pageRefType: 3,
        visible: 0,
      },
      { code: "external", router: "//external.test", pageRefType: 3 },
      ...[
        "devops/job-detail",
        "registration/datasource/detail",
        "dashboard/dashboard-layout",
      ].map((route) => ({
        code: route,
        router: `/realtime/${route}`,
        pageRefType: 3,
        functionType: 2,
        visible: 1,
      })),
    ],
  };
  const service = load("tools/qiankun/host/src/service/realtime.js", {
    "@util/Request": {
      request: async (method, url, params) => {
        assert.equal(params.parentCode, "dinky-realtime");
        assert.equal(params.systemCode, "dlite-realtime");
        return result;
      },
    },
    "../manage/DataManage": {
      GlobalData: { service: { portal: "/dlite-portal" } },
    },
  });
  const menus = await service.getRealtimeMenus();
  assert.equal(menus.length, 1);
  assert.equal(menus[0].router, "/realtime/datastudio");
  result = { code: "000000", data: [] };
  assert.equal((await service.getRealtimeMenus()).length, 0);
  result = { code: "403", data: [] };
  await assert.rejects(service.getRealtimeMenus());
});

test("DevOps is a direct authorized overview entry and detail routes still select it", async () => {
  const list = {
    code: "dinky-menu-18",
    name: "任务列表",
    router: "/realtime/devops/joblist",
    pageRefType: 3,
    functionType: 2,
    visible: 1,
  };
  const detail = {
    code: "dinky-menu-17",
    name: "任务详情",
    router: "/realtime/devops/job-detail",
    pageRefType: 3,
    functionType: 2,
    visible: 1,
  };
  const group = {
    code: "dinky-menu-2",
    name: "运维中心",
    router: "/realtime/devops/joblist",
    pageRefType: 3,
    functionType: 2,
    visible: 1,
    children: [list, detail],
  };
  let data = [group];
  const service = load("tools/qiankun/host/src/service/realtime.js", {
    "@util/Request": { request: async () => ({ code: "000000", data }) },
    "../manage/DataManage": { GlobalData: { service: { portal: "/portal" } } },
  });
  const menus = await service.getRealtimeMenus();
  assert.equal(menus.length, 1);
  assert.equal(menus[0].name, "运维中心");
  assert.equal(menus[0].router, list.router);
  assert.equal(menus[0].children.length, 0);
  assert.equal(menus[0].childrenNav, 0);
  assert.equal(
    findMenu(menus, "/realtime/devops/joblist").item.code,
    group.code,
  );
  assert.equal(
    findMenu(menus, "/realtime/devops/job-detail").item.code,
    group.code,
  );
  assert.equal(group.children.length, 2);
  assert.equal(group.children[1].code, detail.code);
  data = [{ ...group, router: "/realtime/devops" }];
  assert.equal((await service.getRealtimeMenus())[0].router, list.router);
  data = [{ ...group, children: [detail] }];
  assert.equal((await service.getRealtimeMenus()).length, 0);
  data = [{ ...group, children: [{ ...list, visible: 0 }] }];
  assert.equal((await service.getRealtimeMenus()).length, 0);
});

test("Portal entry requires granted top menu; backend errors do not synthesize access", async () => {
  let response = { code: "000000", data: [] };
  const service = load("tools/qiankun/host/src/service/realtime.js", {
    "@util/Request": { request: async () => response },
    "../manage/DataManage": { GlobalData: { service: { portal: "/portal" } } },
  });
  assert.equal(await service.getRealtimeAccess(), false);
  response = {
    code: "000000",
    data: [{ code: "dinky-realtime", pageRefType: 3 }],
  };
  assert.equal(await service.getRealtimeAccess(), true);
  response.code = "403";
  assert.equal(await service.getRealtimeAccess(), false);
});

test("generated Portal definitions cover the same catalog and keep buttons visible to authorization", () => {
  const catalog = JSON.parse(
    fs.readFileSync(
      path.join(
        root,
        "dinky-admin/src/main/resources/portal-menu-catalog.json",
      ),
      "utf8",
    ),
  );
  const sql = fs.readFileSync(
    path.join(root, "tools/qiankun/dinky-portal-menus.mysql.sql"),
    "utf8",
  );
  const ids = new Set(catalog.map((menu) => menu.id));
  assert.equal(ids.size, catalog.length);
  for (const menu of catalog) {
    assert.ok(menu.parentId < 0 || ids.has(menu.parentId));
    assert.ok(!/^\/(auth\/(token|role|menu)|account)(\/|$)/.test(menu.path));
    assert.ok(sql.includes(`WHERE code='dinky-menu-${menu.id}'`));
    if (menu.type === "F") {
      const definition = sql
        .split(/\r?\n/)
        .find(
          (line) =>
            line.startsWith(`UPDATE t_function_dict SET `) &&
            line.endsWith(`WHERE code='dinky-menu-${menu.id}';`),
        );
      assert.ok(definition.includes("function_type=3"));
      assert.ok(definition.includes("visible=1"));
    }
  }
  assert.ok(!sql.includes("INSERT INTO dinky_user_role"));
  assert.ok(!sql.includes("INSERT INTO t_function_type_rel"));
  const terminal = catalog.find((menu) => menu.perms === "datastudio:terminal");
  assert.equal(terminal.type, "F");
  const incremental = fs.readFileSync(
    path.join(root, "tools/qiankun/dinky-portal-terminal.mysql.sql"),
    "utf8",
  );
  assert.ok(incremental.includes(`WHERE code='dinky-menu-${terminal.id}'`));
  assert.ok(!incremental.includes("INSERT INTO t_function_type_rel"));
});

test("child dirty guard rejects cancelled navigation and releases before accepted retry", async () => {
  const bridge = load("tools/qiankun/host/src/realtimeBridge.js");
  let allow = false,
    blocker,
    removed = 0,
    retried = 0;
  bridge.attachRealtimeHost({ canLeave: () => allow, dirty() {} });
  const props = bridge.realtimeProps();
  props.onHistoryInit({
    block(fn) {
      blocker = fn;
      return () => {
        removed++;
      };
    },
  });
  props.onDirtyChange(true);
  await blocker({
    retry() {
      retried++;
    },
  });
  assert.equal(retried, 0);
  allow = true;
  await blocker({
    retry() {
      assert.ok(removed > 0);
      retried++;
    },
  });
  assert.equal(retried, 1);
});

test("host readiness gates reentry until its container has been rendered", () => {
  let events = 0;
  const bridge = load(
    "tools/qiankun/host/src/realtimeBridge.js",
    {},
    {
      window: {
        history: { state: null },
        dispatchEvent() {
          events++;
        },
      },
      PopStateEvent: class {
        constructor(type) {
          this.type = type;
        }
      },
    },
  );
  assert.equal(bridge.isRealtimeHostReady(), false);
  bridge.setRealtimeHostReady(true);
  bridge.setRealtimeHostReady(true);
  assert.equal(events, 1);
  bridge.setRealtimeHostReady(false);
  assert.equal(bridge.isRealtimeHostReady(), false);
  assert.equal(events, 2);
});

test("compiled stylesheet scoping contains global selectors and preserves keyframes", async () => {
  const directory = fs
    .readdirSync(path.join(root, "dinky-web/node_modules/.pnpm"))
    .find((name) => name.startsWith("postcss@8."));
  const postcss = require(
    path.join(
      root,
      "dinky-web/node_modules/.pnpm",
      directory,
      "node_modules/postcss",
    ),
  );
  const scope = require("../../../dinky-web/config/scopeStyles.cjs");
  const result = await postcss([scope()]).process(
    "html,body{height:100%}.header,canvas{color:red}body .dialog{padding:0}@keyframes fade{0%{opacity:0}100%{opacity:1}}",
    { from: undefined },
  );
  result.root.walkRules((rule) => {
    if (rule.parent.type === "atrule" && rule.parent.name === "keyframes") {
      assert.ok(["0%", "100%"].includes(rule.selector));
    } else {
      assert.ok(
        rule.selectors.every((selector) => selector.startsWith("#dinky-root")),
      );
    }
  });
});

test("cards and Logo entries require SQL configured content as well as menu permission", async () => {
  let allowed = true;
  const service = load("tools/qiankun/host/src/service/realtime.js", {
    "@util/Request": {
      request: async () => ({
        code: "000000",
        data: allowed ? [{ code: "dinky-realtime", pageRefType: 3 }] : [],
      }),
    },
    "../manage/DataManage": { GlobalData: { service: { portal: "/portal" } } },
  });
  assert.equal(
    (await service.realtimeCards({ center: { urls: [] } })).center.urls.length,
    0,
  );
  assert.equal(
    (await service.realtimeProducts({ data: { products: [] } })).data.products
      .length,
    0,
  );
  const configured = {
    center: {
      urls: [
        { code: "dinky-realtime", name: "SQL 配置名称", url: "/realtime" },
        { code: "other" },
      ],
    },
  };
  const cards = await service.realtimeCards(configured);
  assert.equal(cards.center.urls[0].__microEntry, true);
  assert.equal(cards.center.urls[0].name, "SQL 配置名称");
  allowed = false;
  assert.equal((await service.realtimeCards(configured)).center.urls.length, 1);
  assert.equal(
    (
      await service.realtimeProducts({
        data: {
          products: [
            {
              code: "dlite-realtime",
              moduleList: [{ code: "dinky-realtime" }],
            },
          ],
        },
      })
    ).data.products.length,
    0,
  );
});
