/**
 * Amplitude 漏斗分析门面（外部转化漏斗）
 * 职责边界：站内风控/经营遥测走 api/index.js 的 trafficApi.trackPage（自带 analytics
 * 授权门控与会话），两者事件互不转发
 *
 * 降级纪律：
 * - 双门控：VITE_AMPLITUDE_API_KEY 存在 且 Cookie 授权 analytics=true 才加载并 initAll；
 *   任一不满足时 SDK 不加载（无网络请求、无事件队列），track/identify 全部 no-op
 * - 按需加载：@amplitude/unified（含 session-replay，实测约 131KB gzip）不再进入 entry，
 *   授权后由 requestIdleCallback 空闲加载；加载完成前已授权的漏斗事件进内存队列
 *   （上限 100，溢出丢最旧），init 后按原顺序 flush，首屏 page_view 不丢
 * - 授权变更由 cookieConsent 广播的 ll-cookie-consent-changed 事件驱动：
 *   撤回 → 清空队列 + setOptOut(true) 立即停采；重新同意 → 加载（如尚未）并恢复采集
 * - 加载/初始化失败进入 degraded：清空队列、只 warn 一次，埋点整体静默，不影响业务
 * - 用户识别只传数字 userId（服务端 toView 字段），任何事件属性不携带手机号/昵称等 PII
 */
import { hasCookieConsent } from './cookieConsent'

const MAX_QUEUE = 100

// 状态挂 window 单例：Vite HMR/模块重载不会重建 state，也不会叠加授权监听器
// （沿用原 main.js __lanlinkAmplitudeInitialized 的单例守卫思路）
const win = typeof window !== 'undefined' ? window : undefined
const state = Object.assign({
  initialized: false,
  optOut: false,
  loading: false,
  degraded: false,
  scheduled: false,
  queue: [],
  pendingUserId: null,
  warned: false
}, (win && win.__lanlinkAnalyticsState) || {})
if (win) win.__lanlinkAnalyticsState = state

// SDK 模块句柄只存在于当前模块实例；state 跨 HMR 保留，sdk 引用则重新绑定
let sdk = null
let sdkPromise = null

function apiKey() {
  const k = import.meta.env.VITE_AMPLITUDE_API_KEY
  return (typeof k === 'string' && k.trim()) || ''
}

/** 双门控：有 key 且用户已授权 analytics */
function analyticsAllowed() {
  return Boolean(apiKey()) && hasCookieConsent('analytics')
}

function scheduleIdle(fn) {
  if (win && typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(fn, { timeout: 2500 })
  } else {
    // 老浏览器/测试环境无 requestIdleCallback：退化为下一拍宏任务
    setTimeout(fn, 1)
  }
}

function warnOnce(e) {
  if (state.warned) return
  state.warned = true
  console.warn('[analytics] Amplitude unavailable; tracking disabled:', e)
}

function markDegraded(e) {
  state.loading = false
  state.degraded = true
  state.queue.length = 0
  warnOnce(e)
}

/** init 完成后按入队顺序补发；失败单条不阻塞其余事件 */
function flushQueue() {
  if (!sdk || !state.initialized || state.optOut) {
    state.queue.length = 0
    return
  }
  const pending = state.queue.splice(0)
  for (const ev of pending) {
    try { sdk.track(ev.name, ev.props) } catch (e) { /* 埋点永不影响业务流程 */ }
  }
}

/**
 * 加载并初始化 SDK（幂等，可并发调用）
 * 返回 Promise<boolean>：true 表示已可用；false 表示门控未过/加载失败
 */
export function ensureAnalyticsSdk() {
  // HMR/模块重载：state 已标记初始化但当前实例没有 SDK 句柄，只需重新绑定模块
  if (state.initialized) {
    if (sdk) return Promise.resolve(true)
    if (!sdkPromise) {
      sdkPromise = import('@amplitude/unified')
        .then((m) => { sdk = m; flushQueue(); return true })
        .catch((e) => { markDegraded(e); return false })
    }
    return sdkPromise
  }
  if (state.degraded) return Promise.resolve(false)
  if (sdkPromise) return sdkPromise
  if (!analyticsAllowed()) return Promise.resolve(false)

  state.loading = true
  sdkPromise = import('@amplitude/unified')
    .then((m) => {
      sdk = m
      try {
        sdk.initAll(apiKey(), {
          analytics: {
            // Phase B P2.8：autocapture:true 会同时启用 element/frustration 交互；
            // 改为对象并显式保留两者，同时在 elementInteractions 配置 SDK 支持的 maskTextRegex
            // （@amplitude/unified@1.1.41 的 maskTextRegex 属于 ElementInteractionsOptions，不是 privacyConfig）。
            // 手机号/身份证/银行卡/邮箱在 autocapture 文本属性中按正则掩码；会话回放仍走 conservative 全遮罩。
            autocapture: {
              elementInteractions: {
                maskTextRegex: [
                  /(?:\+?86[- ]?)?1[3-9]\d{9}/,
                  /\d{17}[\dXx]/,
                  /\d{16,19}/,
                  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
                ]
              },
              frustrationInteractions: true
            },
            // CSP 合规：关闭自定义 enrichment，避免远程配置下发函数字符串、
            // SDK 用 new Function 求值而被 script-src 拦截（显式 false 可阻止远程配置重新开启）
            customEnrichment: false
          },
          // 会话回放含全页面内容，100% 采样对存储与隐私都是过度采集，降至 10%
          sessionReplay: {
            sampleRate: 0.1,
            // Phase B 隐私修复（P1）：B2B 场景含手机号/地址/订单与聊天内容。
            // 按 @amplitude/unified@1.1.41 实际 API（@amplitude/session-replay-dom-privacy）：
            //   light=仅敏感 input；medium=全部 input（文本不遮罩）；conservative=全部 input + 全部文本（最严）。
            // 这里取最严 conservative，并显式声明输入框/可编辑区/客服会话/地址区域遮罩与属性遮罩，
            // 确保即使未来默认等级被 SDK 调整也不会退化为可读文本。隐私配置与 sampleRate 同对象提交。
            privacyConfig: {
              defaultMaskLevel: 'conservative',
              maskSelector: [
                'input',
                'textarea',
                'select',
                '[contenteditable="true"]',
                '.support-messages',
                '.support-compose',
                '[class*="address"]'
              ],
              maskAttributes: ['placeholder', 'title', 'aria-label', 'alt', 'value']
            }
          }
        })
      } catch (e) {
        markDegraded(e)
        return false
      }
      state.initialized = true
      state.loading = false
      if (state.optOut) {
        try { sdk.setOptOut(true) } catch (e) { /* SDK 异常不外溢 */ }
      }
      if (state.pendingUserId != null) {
        try { sdk.setUserId(String(state.pendingUserId)) } catch (e) { /* 身份识别失败不影响登录 */ }
      }
      flushQueue()
      return true
    })
    .catch((e) => {
      markDegraded(e)
      return false
    })
  return sdkPromise
}

/** 空闲调度一次加载（避免与首屏渲染争主线程） */
function scheduleSdkLoad() {
  if (state.initialized || state.degraded || sdkPromise || state.scheduled) return
  if (!analyticsAllowed()) return
  state.scheduled = true
  scheduleIdle(() => {
    state.scheduled = false
    ensureAnalyticsSdk()
  })
}

/**
 * 启动入口：仅做门控判定，SDK 空闲加载，绝不阻塞首屏
 * 返回值保持原契约：true=门控通过且已安排加载；false=未配置/未授权
 */
export function initAnalytics() {
  if (state.initialized) return true
  if (!analyticsAllowed()) return false
  scheduleSdkLoad()
  return true
}

/** 授权变更入口：cookieConsent 的 ll-cookie-consent-changed 事件与测试直接调用 */
export function onConsentChanged(detail) {
  const granted = !!(detail && detail.categories && detail.categories.analytics)
  if (granted) {
    state.optOut = false
    // 上次因网络抖动加载失败时，用户再次授权可重试一次（warn 仍只打一次）
    if (state.degraded) {
      state.degraded = false
      sdkPromise = null
    }
    if (state.initialized && sdk) {
      try { sdk.setOptOut(false) } catch (e) { /* SDK 异常不外溢 */ }
    }
    ensureAnalyticsSdk().then((ok) => {
      if (ok && sdk) {
        try { sdk.setOptOut(false) } catch (e) { /* SDK 异常不外溢 */ }
      }
    })
  } else {
    state.optOut = true
    state.queue.length = 0
    if (state.initialized && sdk) {
      try { sdk.setOptOut(true) } catch (e) { /* SDK 异常不外溢 */ }
    }
  }
}

if (win) {
  // 替换式注册：模块重载（Vite HMR）时移除旧 handler 再挂新 handler，
  // 任何时刻只有一个活跃监听器，避免旧闭包持有过期 state 造成双写
  if (win.__lanlinkAnalyticsConsentHandler) {
    win.removeEventListener('ll-cookie-consent-changed', win.__lanlinkAnalyticsConsentHandler)
  }
  win.__lanlinkAnalyticsConsentHandler = (e) => onConsentChanged(e && e.detail)
  win.addEventListener('ll-cookie-consent-changed', win.__lanlinkAnalyticsConsentHandler)
}

/**
 * 漏斗事件唯一出口
 * - 已初始化且未 optOut：直接上报（自动附页面路径上下文）
 * - 未就绪但已授权：入队（page_path 在入队时固化，flush 时不会串页），上限 100 丢最旧
 * - 未授权/降级/已 optOut：no-op（不缓存任何用户行为）
 */
export function trackEvent(name, props = {}) {
  if (state.optOut || state.degraded) return
  const payload = { page_path: (win && win.location && win.location.pathname) || '', ...props }
  if (state.initialized && sdk) {
    try { sdk.track(name, payload) } catch (e) { /* 埋点永不影响业务流程 */ }
    return
  }
  // HMR 场景：state 已初始化但本模块实例尚未绑定 SDK，重新绑定后再 flush
  if (state.initialized && !sdk) ensureAnalyticsSdk()
  if (!analyticsAllowed()) return
  state.queue.push({ name, props: payload })
  if (state.queue.length > MAX_QUEUE) state.queue.splice(0, state.queue.length - MAX_QUEUE)
}

/** 登录态识别：SDK 未就绪时先缓存，init 后补写；未授权时缓存也不会外发 */
export function setAnalyticsUser(userId) {
  if (userId == null || userId === '') return
  const id = String(userId)
  state.pendingUserId = id
  if (!state.initialized || !sdk || state.optOut) return
  try { sdk.setUserId(id) } catch (e) { /* 身份识别失败不影响登录 */ }
}

/** 登出重置：清空 SDK 侧 userId/deviceId 绑定，防止登出后事件继续归因到原账号 */
export function resetAnalyticsUser() {
  state.pendingUserId = null
  if (!state.initialized || !sdk) return
  try { sdk.reset() } catch (e) { /* 重置失败不影响登出 */ }
}
