/**
 * Phase B antd 双档：路由 UI 分级表（2b 重划）。
 *
 * 分级依据：scripts/antd-usage-scan.mjs 的静态 import 闭包（defineAsyncComponent/import() 不计入）。
 *   - shell-only：静态闭包只用壳层组件（Home 的重型区块已折叠下延迟加载）；
 *   - heavy：静态闭包实际使用 Table/Form/Select/Input/DatePicker/Upload 等重型组件，
 *     进入前由 router.beforeEach 确保 plugins/antdHeavy 注册完成。
 * 原则：只把“实际使用重型组件”的路由标 heavy，公开买家首屏尽量 shell-only；
 * 新增路由必须在扫描中显式归类（未归类 → antd:scan 失败）。
 */
export const SHELL_ONLY_ROUTE_NAMES = Object.freeze([
  'home',  'merchant-center-not-found',  'activity-detail',  'activity-participation',
  'membership-benefits',  'legal-doc',  'tech-work-order-success',  'admin-home',
  'suppliers',  'not-found',
])

export const HEAVY_ROUTE_NAMES = Object.freeze([
  'mall',  'product',  'cart',  'checkout',
  'orders',  'order-detail',  'rfq',  'wallet',
  'credit-term',  'credit-term-apply',  'credit-term-adjust',  'credit-term-bills',
  'credit-term-bill-detail',  'wallet-transactions',  'wallet-transaction-detail',  'wallet-recharge',
  'wallet-recharge-result',  'merchant-center',  'merchant-center-products',  'merchant-center-marketing',
  'merchant-center-marketing-image',  'merchant-center-live',  'merchant-center-pricing',  'merchant-center-product-import',
  'merchant-center-product-edit',  'merchant-center-orders',  'merchant-center-rfq',  'merchant-center-order-detail',
  'merchant-center-logistics',  'merchant-center-promotion',  'merchant-center-traffic',  'merchant-center-finance',
  'merchant-center-exit',  'merchant-center-chat',  'merchant-center-store',  'chat-session',
  'activity',  'activity-my',  'activity-rules',  'coupon-center',
  'task-center',  'campaign-venue',  'live-square',  'live-room',
  'membership',  'membership-orders',  'membership-levels',  'membership-points',
  'membership-point-detail',  'design-studio',  'price-monitor',  'about',  'merchant',
  'privacy-cookies',  'me',  'account-messages',  'account-addresses',
  'account-login-log',  'account-settings',  'tech',  'tech-exchange',
  'tech-experts',  'tech-demands',  'tech-work-orders',  'tech-work-order-detail',
  'tech-achievements',  'tech-appraisal',  'tech-hosting',  'tech-workspace',
  'tech-contracts',  'tech-org-tasks',  'tech-pilot',  'tech-open-license',
  'tech-policies',  'line-upgrade',  'login',  'register',  'admin-dash',
  'admin-metrics',  'admin-merchants',  'admin-merchant-detail',  'admin-products',
  'admin-campaigns',  'admin-price-monitor',  'admin-multimodal-rag',  'admin-live',
  'admin-payments',  'admin-credit-terms',  'admin-payment-detail',  'admin-ai-models',
  'admin-tech-service',  'admin-join-us',  'admin-line-upgrade',  'admin-suppliers',  'admin-audit',  'admin-risk',
  'admin-logistics',  'admin-tracking-exceptions',  'admin-communications',  'admin-communications-inbox',
  'admin-communication-conversation',  'admin-communication-message-detail',  'admin-communications-learning',  'admin-communications-learning-detail',
  'admin-communications-learning-review',  'admin-communications-ai-config',  'admin-support-learning',  'admin-support-tickets',
  'admin-knowledge',  'admin-marketing-email',  'admin-settlement',  'admin-withdrawals',  'admin-merchant-exit',
  'admin-merchant-invite',  'admin-roles',
])

/** 无 name 的父级布局路由：自身使用重型组件，必须整段 heavy（否则 shell-only 子路由如 merchant-center-not-found 会漏装） */
export const HEAVY_LAYOUT_PATHS = Object.freeze(new Set(['/admin', 'merchant/center']))

const HEAVY_SET = new Set(HEAVY_ROUTE_NAMES)

/** 递归给命中的路由补 meta.ui='heavy'（保持原 meta 字段不变）。 */
export function applyUiTiers(routes) {
  if (!Array.isArray(routes)) return
  for (const route of routes) {
    if (!route) continue
    if (route.name && HEAVY_SET.has(route.name)) {
      route.meta = { ...(route.meta || {}), ui: 'heavy' }
    } else if (!route.name && route.children && HEAVY_LAYOUT_PATHS.has(route.path)) {
      // MerchantCenterLayout/AdminLayout 自身使用 Skeleton/Alert 等重型组件；
      // 即使子路由是 shell-only（如 merchant-center-not-found），父布局也必须 heavy。
      route.meta = { ...(route.meta || {}), ui: 'heavy' }
    }
    if (route.children) applyUiTiers(route.children)
  }
}

export function isHeavyRouteName(name) {
  return HEAVY_SET.has(name)
}
