/**
 * 能力开关守卫（纯函数，便于单测）：
 *  - 路由无 meta.capability → 放行；
 *  - 能力目录未加载 → 触发静默加载并放行（fail-open，不阻塞导航）；
 *  - 已加载且模块禁用 → 重定向 home；未知能力码 → 放行。
 */
export function capabilityRedirect(to, store) {
  const code = to && to.meta && to.meta.capability
  if (!code || !store) return null
  if (!store.loaded) {
    try { store.ensureLoaded() } catch { /* fail-open */ }
    return null
  }
  try {
    return store.moduleEnabled(code) ? null : { name: 'home' }
  } catch {
    return null
  }
}


/**
 * 冷启动整页直达的补偿重定向：
 * 首次导航时能力目录尚未 loaded → 守卫 fail-open 放行；load 完成后调用本函数，
 * 若“当前已渲染路由”带已知禁用 capability，则 replace 到 home（仅一次，不阻塞首屏）。
 * 未 loaded/degraded/无 capability/未知码 → 不跳（保持 fail-open）。
 * @returns {boolean} 是否触发了重定向
 */
export function redirectCurrentRouteIfDisabled(router, store) {
  const current = router && router.currentRoute && router.currentRoute.value
  const code = current && current.meta && current.meta.capability
  if (!code || !store || !store.loaded || store.degraded) return false
  let enabled = true
  try {
    enabled = store.moduleEnabled(code)
  } catch {
    return false
  }
  if (enabled) return false
  try {
    router.replace({ name: 'home' })
  } catch {
    return false
  }
  return true
}
