/**
 * 场景服务（/scenario）分区锚点：统一导航、滚动高亮与落点偏移的共享约定。
 * 偏移量由 TechSubnav 实测「顶栏 + sticky 导航」高度写入
 * document.documentElement 的 --ll-scenario-anchor-offset（含 16px 呼吸留白），
 * 组件内滚动、scroll-margin-top 与 router scrollBehavior 共用同一来源。
 */
export const SCENARIO_SECTION_ANCHORS = Object.freeze([
  { id: 'scenario-top', zh: '场景总览', en: 'Overview' },
  { id: 'line-upgrade', zh: '产线升级', en: 'Line upgrade' },
  { id: 'lu-diag', zh: '生产管理诊断', en: 'Production diagnosis' },
  { id: 'suppliers', zh: '服务商目录', en: 'Provider directory' },
  { id: 'tech-patent', zh: '技术专利服务', en: 'Tech patent service' }
])

export const SCENARIO_SECTION_IDS = Object.freeze(
  SCENARIO_SECTION_ANCHORS.filter((item) => item.id !== 'scenario-top').map((item) => item.id)
)

export const SCENARIO_DEEP_LINK_IDS = Object.freeze([
  ...SCENARIO_SECTION_ANCHORS.map((item) => item.id),
  'tech-solution'
])

let jumpLockUntil = 0

/** 点击导航触发平滑滚动期间上锁，避免 watch(route.hash) / router scrollBehavior 再次滚动造成抖动 */
export function lockScenarioJump(ms = 900) {
  jumpLockUntil = Date.now() + ms
}

export function isScenarioJumpLocked() {
  return Date.now() < jumpLockUntil
}

/** 是否应关闭平滑/进场动效：尊重 prefers-reduced-motion 与性能分档 */
export function prefersReducedMotion() {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true
    const tier = typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-perf-tier')
      : ''
    return tier === 'suspended' || tier === 'reduced'
  } catch (e) {
    return false
  }
}

/** 读取统一锚点偏移（CSS 变量缺失时按断点回落：桌面 188 / ≤991 250） */
export function readScenarioAnchorOffset() {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--ll-scenario-anchor-offset')
    const value = parseFloat(raw)
    if (Number.isFinite(value) && value > 0) return value
  } catch (e) {
    /* 无样式环境回落断点值 */
  }
  return typeof window !== 'undefined' && window.innerWidth <= 991 ? 250 : 188
}

/** 滚动到指定锚点：目标顶部落在 sticky 导航下方（偏移含 16px 呼吸），返回是否找到元素 */
export function scrollToScenarioAnchor(id, { smooth = true } = {}) {
  const el = document.getElementById(id)
  if (!el) return false
  const offset = readScenarioAnchorOffset()
  const top = Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - offset))
  window.scrollTo({ top, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' })
  return true
}

/** 同步地址栏 hash（场景总览不写 hash），保留 query */
export function syncScenarioHash(router, route, id) {
  const hash = id && id !== 'scenario-top' ? `#${id}` : ''
  if (route.hash === hash) return
  router.replace({ path: route.path, query: route.query, hash })
}
