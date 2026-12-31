import { request } from "@util/Request";
import { GlobalData } from "../manage/DataManage";

export const REALTIME_CODE = "dinky-realtime";
export const REALTIME_SYSTEM = "dlite-realtime";
export const REALTIME_TOP = {
  code: REALTIME_CODE,
  name: "流平台",
  router: "/realtime",
  pageRefType: 3,
  childrenNav: true,
  projectFlag: false,
  subSystemCode: REALTIME_SYSTEM,
};

export async function getRealtimeMenus() {
  const result = await request(
    "post",
    `${GlobalData.service.portal}/multiMenu/view/children`,
    {
      parentCode: REALTIME_CODE,
      systemCode: REALTIME_SYSTEM,
      controlFlag: 0,
      dbType: 0,
    },
  );
  if (!result || result.code !== "000000" || !Array.isArray(result.data))
    throw new Error("流平台菜单加载失败");
  const clean = (items) =>
    items.flatMap((item) => {
      // Only render authorized frontend routes under this application's namespace.
      const route = item.router || item.url || "";
      if (
        /^\/realtime\/(?:devops\/job-detail|registration\/datasource\/detail|dashboard\/dashboard-layout)(?:[/?#]|$)/.test(
          route,
        ) ||
        item.functionType === 3 ||
        item.visible === 0 ||
        item.pageRefType !== 3 ||
        !/^\/realtime(?:\/|$)/.test(route)
      )
        return [];
      const children = clean(item.children || []);
      // Native Dinky opens the job overview directly from DevOps. Its list and
      // detail nodes remain authorization definitions, not sidebar entries.
      if (item.code === "dinky-menu-2" || route === "/realtime/devops") {
        const list = children.find(
          (child) => child.router === "/realtime/devops/joblist",
        );
        if (!list) return [];
        return [
          {
            ...item,
            router: list.router,
            url: list.url || list.router,
            childrenNav: 0,
            children: [],
          },
        ];
      }
      return [{ ...item, children }];
    });
  return clean(result.data);
}

export function withoutLegacyDinky(items) {
  if (!Array.isArray(items)) return items;
  return items
    .filter((item) => {
      if (!item || item.pageRefType !== 2 || !item.url) return true;
      try {
        return !/^\/dinky(?:\/|$)/.test(
          new URL(item.url, window.location.origin).pathname,
        );
      } catch (_) {
        return true;
      }
    })
    .map((item) => ({
      ...item,
      ...(item.children ? { children: withoutLegacyDinky(item.children) } : {}),
    }));
}

// Never synthesize authorization from a URL, an admin label, or a successful Dinky login.
export async function getRealtimeAccess() {
  try {
    const response = await request(
      "post",
      `${GlobalData.service.portal}/multiMenu/view/top`,
      { systemCode: REALTIME_SYSTEM },
    );
    return !!(
      response &&
      response.code === "000000" &&
      Array.isArray(response.data) &&
      response.data.some((m) => m.code === REALTIME_CODE && m.pageRefType === 3)
    );
  } catch (_) {
    return false;
  }
}
// Entries are provided by Portal SQL configuration; no synthetic cards/products.
export async function realtimeCards(data) {
  if (!data) return data;
  const allowed = await getRealtimeAccess();
  return {
    ...data,
    center: {
      ...data.center,
      urls: ((data.center && data.center.urls) || [])
        .filter((item) => item.code !== REALTIME_CODE || allowed)
        .map((item) =>
          item.code === REALTIME_CODE
            ? { ...item, url: "/realtime", __microEntry: true }
            : item,
        ),
    },
  };
}
export async function realtimeProducts(response) {
  if (!response || !response.data) return response;
  const allowed = await getRealtimeAccess();
  const products = (response.data.products || [])
    .filter((p) => allowed || p.code !== REALTIME_SYSTEM)
    .map((product) => ({
      ...product,
      moduleList: (product.moduleList || [])
        .filter((m) => m.code !== REALTIME_CODE || allowed)
        .map((m) =>
          m.code === REALTIME_CODE
            ? { ...m, url: "/realtime", router: "/realtime", pageRefType: 3 }
            : m,
        ),
    }));
  return { ...response, data: { ...response.data, products } };
}
