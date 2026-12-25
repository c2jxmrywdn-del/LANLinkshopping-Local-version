/**
 * 路由能力开关映射（Phase B B9）。
 *
 * 只覆盖 6 个已登记模块：live / techservice / credit-term / rfq / membership / settlement。
 * 通过后置 `applyRouteCapabilities(routes)` 写入 meta.capability（不改动路由对象其它字段），
 * 守卫读取 meta.capability；前端开关仅做入口收敛，后端权限仍兜底。
 */
export const CAPABILITY_ROUTE_MAP = Object.freeze({
  live: Object.freeze(['live-square', 'live-room', 'merchant-center-live']),
  techservice: Object.freeze([
    'scenario', 'tech-exchange', 'tech-experts', 'tech-demands', 'tech-work-order-success',
    'tech-work-orders', 'tech-work-order-detail', 'tech-achievements', 'tech-appraisal',
    'tech-hosting', 'tech-workspace', 'tech-contracts', 'tech-org-tasks', 'tech-pilot',
    'tech-open-license', 'tech-policies', 'factory-twin'
  ]),
  'credit-term': Object.freeze([
    'credit-term', 'credit-term-apply', 'credit-term-adjust', 'credit-term-bills', 'credit-term-bill-detail'
  ]),
  rfq: Object.freeze(['rfq', 'merchant-center-rfq']),
  membership: Object.freeze([
    'membership', 'membership-orders', 'membership-levels', 'membership-points',
    'membership-point-detail', 'membership-benefits'
  ]),
  settlement: Object.freeze(['admin-settlement'])
})

const CODE_BY_ROUTE = new Map()
for (const [code, names] of Object.entries(CAPABILITY_ROUTE_MAP)) {
  for (const name of names) CODE_BY_ROUTE.set(name, code)
}

export function capabilityForRouteName(name) {
  return CODE_BY_ROUTE.get(name) || null
}

/** 递归写入 meta.capability（与 applyUiTiers 同样只补字段，不重建路由） */
export function applyRouteCapabilities(routes) {
  if (!Array.isArray(routes)) return
  for (const route of routes) {
    if (!route) continue
    const code = route.name ? CODE_BY_ROUTE.get(route.name) : null
    if (code) route.meta = { ...(route.meta || {}), capability: code }
    if (route.children) applyRouteCapabilities(route.children)
  }
}
