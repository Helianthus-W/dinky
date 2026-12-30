let current;
let serial = 0;
let childHistory;
let ready = false;
export const isRealtimeHostReady = () => ready;
export function setRealtimeHostReady(value) {
  if (ready === value) return;
  ready = value;
  window.dispatchEvent(
    new PopStateEvent("popstate", { state: window.history.state }),
  );
}
let releaseGuard;
let dirty = false;
function clearGuard() {
  if (releaseGuard) releaseGuard();
  releaseGuard = undefined;
}
export function navigateRealtime(path) {
  if (!childHistory) return false;
  childHistory.push(path.replace(/^\/realtime(?=\/|$)/, "") || "/");
  return true;
}
export function attachRealtimeHost(handlers) {
  current = handlers;
  return () => {
    if (current === handlers) current = undefined;
  };
}
export function realtimeProps() {
  const instance = ++serial;
  const call = (key, value) => {
    if (instance === serial)
      return current && current[key] && current[key](value);
  };
  return {
    contractVersion: 1,
    base: "/realtime",
    apiBase: "/dinky-api",
    assetBase: "/dinky/",
    onRouteChange: (path) => call("route", path),
    onDirtyChange: (value) => {
      dirty = value;
      clearGuard();
      if (dirty && childHistory && childHistory.block)
        releaseGuard = childHistory.block(async (transaction) => {
          if (await call("canLeave")) {
            dirty = false;
            clearGuard();
            transaction.retry();
          }
        });
      return call("dirty", value);
    },
    onAuthRequired: () => {
      clearGuard();
      dirty = false;
      return call("auth");
    },
    onLogoutRequest: () => {
      clearGuard();
      dirty = false;
      return call("logout");
    },
    onReady: () => call("ready"),
    canLeave: () => Promise.resolve(call("canLeave")),
    onHistoryInit: (history) => {
      clearGuard();
      childHistory = history;
    },
  };
}
