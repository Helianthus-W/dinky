// Route metadata identifies an app; only returned authorized menus select a product.
function matches(path, prefix) {
  return (
    typeof prefix === "string" &&
    (path === prefix || path.startsWith(prefix.replace(/\/$/, "") + "/"))
  );
}
function findApp(apps, path) {
  return (apps || [])
    .filter((a) => matches(path, a.activeRuleStr || a.activeRule))
    .sort(
      (a, b) =>
        (b.activeRuleStr || b.activeRule).length -
        (a.activeRuleStr || a.activeRule).length,
    )[0];
}
function findMenu(menus, path, parents = []) {
  let best;
  for (const menu of menus || []) {
    const child = findMenu(menu.children, path, parents.concat(menu.code));
    if (child)
      best =
        !best || child.item.router.length > best.item.router.length
          ? child
          : best;
    const route = (menu.router || "").split(/[?#]/)[0];
    if (
      route &&
      matches(path, route) &&
      (!best || route.length > best.item.router.length)
    )
      best = { item: menu, parents };
  }
  // Detail pages may be siblings of their list route (job-detail vs joblist).
  if (!best) {
    for (const menu of menus || []) {
      const child = findMenu(menu.children, path, parents.concat(menu.code));
      if (child) return child;
      const route = (menu.router || "").split(/[?#]/)[0];
      const parent = route.slice(0, route.lastIndexOf("/"));
      if (parent && parent !== "/realtime" && matches(path, parent))
        return { item: menu, parents };
    }
  }
  return best;
}
module.exports = { matches, findApp, findMenu };
