/**
 * Amplitude 门面单测：覆盖 ① 空 key 降级（整库不加载、事件 no-op）
 * ② 有 key + 授权门控组合 ③ 授权撤回 setOptOut / 恢复 ④ 事件发射与页面上下文
 * ⑤ 登录/登出用户识别 ⑥ 事件属性不携带 PII
 * ⑦ Phase B：SDK 动态加载、未就绪队列（顺序/上限/授权前不入队）、pendingUserId、失败降级
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const sdkCalls = { init: [], track: [], setUserId: [], reset: [], setOptOut: [] }
let initShouldThrow = false

vi.mock('@amplitude/unified', () => ({
  initAll: vi.fn((...args) => {
    if (initShouldThrow) throw new Error('sdk init boom')
    sdkCalls.init.push(args)
  }),
  track: vi.fn((...args) => { sdkCalls.track.push(args) }),
  setUserId: vi.fn((...args) => { sdkCalls.setUserId.push(args) }),
  reset: vi.fn(() => { sdkCalls.reset.push(1) }),
  setOptOut: vi.fn((...args) => { sdkCalls.setOptOut.push(args) })
}))

// import.meta.env 在 vitest 下可写；jsdom 已由 vitest.config.js 提供 window/localStorage
vi.mock('./cookieConsent', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, hasCookieConsent: vi.fn(() => mockConsent.analytics) }
})

let mockConsent = { analytics: false }

// Node ≥25 的实验性 webstorage 在无 --localstorage-file 时 localStorage 不可写（setItem/removeItem/clear
// 缺失，见本仓 vitest 运行警告），analytics.js 均在调用时取值，这里替换为可写的内存实现（同 vipPrompt.test.js）
const makeStorage = () => {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: (k) => { m.delete(k) },
    clear: () => m.clear()
  }
}
globalThis.localStorage = makeStorage()
globalThis.sessionStorage = makeStorage()

async function freshModule() {
  vi.resetModules()
  // freshModule 模拟全新页面加载：注销上一个模块实例注册的授权监听器并清掉单例状态
  // （直接 delete 键会泄漏监听器——新模块将看不到旧 handler 而无法 removeEventListener）
  const prev = window.__lanlinkAnalyticsConsentHandler
  if (prev) window.removeEventListener('ll-cookie-consent-changed', prev)
  delete window.__lanlinkAnalyticsState
  delete window.__lanlinkAnalyticsConsentHandler
  sdkCalls.init.length = 0
  sdkCalls.track.length = 0
  sdkCalls.setUserId.length = 0
  sdkCalls.reset.length = 0
  sdkCalls.setOptOut.length = 0
  initShouldThrow = false
  return await import('./analytics.js')
}

beforeEach(() => {
  mockConsent = { analytics: false }
  import.meta.env.VITE_AMPLITUDE_API_KEY = ''
  initShouldThrow = false
  globalThis.localStorage.clear()
  globalThis.sessionStorage.clear()
})

// 等待 initAnalytics 的 idle 调度落地（jsdom 无 requestIdleCallback → setTimeout 1ms）
const flushIdle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe('analytics 双门控降级', () => {
  it('空 key：initAnalytics 不初始化 SDK，trackEvent/setUserId/reset 全部 no-op', async () => {
    const a = await freshModule()
    expect(a.initAnalytics()).toBe(false)
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.init).toHaveLength(0)
    a.trackEvent('page_view', {})
    a.setAnalyticsUser(42)
    a.resetAnalyticsUser()
    expect(sdkCalls.track).toHaveLength(0)
    expect(sdkCalls.setUserId).toHaveLength(0)
    expect(sdkCalls.reset).toHaveLength(0)
  })

  it('有 key 但未授权 analytics：不加载 SDK，事件 no-op 且不入队', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = false
    const a = await freshModule()
    expect(a.initAnalytics()).toBe(false)
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.init).toHaveLength(0)
    a.trackEvent('login', {})
    // 稍后授权：授权前的行为不应被补发
    mockConsent.analytics = true
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.track).toHaveLength(0)
  })

  it('有 key 且已授权：空闲调度加载后 initAll 携带 CSP 关闭项与会话回放降采样', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    expect(a.initAnalytics()).toBe(true)
    // 加载是异步的：idle 未触发前 SDK 尚未初始化
    expect(sdkCalls.init).toHaveLength(0)
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.init).toHaveLength(1)
    const [key, opts] = sdkCalls.init[0]
    expect(key).toBe('test-key')
    expect(typeof opts.analytics.autocapture).toBe('object')
    expect(opts.analytics.autocapture.frustrationInteractions).toBe(true)
    expect(Array.isArray(opts.analytics.autocapture.elementInteractions.maskTextRegex)).toBe(true)
    expect(opts.analytics.autocapture.elementInteractions.maskTextRegex.length).toBeGreaterThanOrEqual(4)
    expect(opts.analytics.customEnrichment).toBe(false)
    expect(opts.sessionReplay.sampleRate).toBeLessThan(1)
    // Phase B 隐私修复：会话回放必须显式带隐私配置（实际 API 等级 light/medium/conservative，
    // conservative 为最严：全部 input + 全部文本），且不能被 sampleRate 覆盖/丢弃
    const privacy = opts.sessionReplay.privacyConfig
    expect(privacy).toBeTruthy()
    expect(['medium', 'conservative']).toContain(privacy.defaultMaskLevel)
    expect(privacy.defaultMaskLevel).toBe('conservative')
    expect(privacy.maskSelector).toEqual(expect.arrayContaining(['input', 'textarea']))
    expect(privacy.maskAttributes).toEqual(expect.arrayContaining(['placeholder', 'value']))
    expect(Array.isArray(privacy.maskSelector)).toBe(true)
    expect(typeof opts.sessionReplay.sampleRate).toBe('number')
    await flushIdle()
    expect(sdkCalls.init).toHaveLength(1)
  })

  it('重复 initAnalytics/ensureAnalyticsSdk 幂等：SDK initAll 只执行一次', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    expect(a.initAnalytics()).toBe(true)
    expect(a.initAnalytics()).toBe(true)
    await Promise.all([a.ensureAnalyticsSdk(), a.ensureAnalyticsSdk()])
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.init).toHaveLength(1)
  })
})

describe('授权变更', () => {
  it('撤回授权：setOptOut(true)，事件停止发射且清空待发队列', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.initAnalytics()
    await a.ensureAnalyticsSdk()
    a.onConsentChanged({ categories: { analytics: false } })
    expect(sdkCalls.setOptOut).toContainEqual([true])
    a.trackEvent('page_view', {})
    expect(sdkCalls.track).toHaveLength(0)
  })

  it('未初始化时撤回：不触发任何 SDK 调用', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    const a = await freshModule()
    a.onConsentChanged({ categories: { analytics: false } })
    expect(sdkCalls.setOptOut).toHaveLength(0)
    expect(sdkCalls.init).toHaveLength(0)
  })

  it('撤回后重新同意：初始化并以 setOptOut(false) 恢复采集', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = false
    const a = await freshModule()
    a.onConsentChanged({ categories: { analytics: false } })
    mockConsent.analytics = true
    a.onConsentChanged({ categories: { analytics: true } })
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.init).toHaveLength(1)
    expect(sdkCalls.setOptOut).toContainEqual([false])
    a.trackEvent('page_view', {})
    expect(sdkCalls.track).toHaveLength(1)
  })

  it('ll-cookie-consent-changed 事件驱动：同意即初始化，撤回即停采', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    const a = await freshModule()
    // 真实顺序：cookieConsent 先写存储再广播；门面回调里会向 hasCookieConsent 复核
    mockConsent.analytics = true
    window.dispatchEvent(new CustomEvent('ll-cookie-consent-changed', { detail: { categories: { analytics: true } } }))
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.init).toHaveLength(1)
    mockConsent.analytics = false
    window.dispatchEvent(new CustomEvent('ll-cookie-consent-changed', { detail: { categories: { analytics: false } } }))
    expect(sdkCalls.setOptOut).toContainEqual([true])
  })
})

describe('事件发射', () => {
  it('trackEvent 自动附页面路径上下文，事件属性透传', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.initAnalytics()
    await a.ensureAnalyticsSdk()
    a.trackEvent('product_view', { prod_id: 123, mer_id: 9 })
    expect(sdkCalls.track).toHaveLength(1)
    const [name, props] = sdkCalls.track[0]
    expect(name).toBe('product_view')
    expect(props.prod_id).toBe(123)
    expect(props.mer_id).toBe(9)
    expect(typeof props.page_path).toBe('string')
  })

  it('props 与默认 page_path 合并时调用方属性优先', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.initAnalytics()
    await a.ensureAnalyticsSdk()
    a.trackEvent('page_view', { page_path: '/custom' })
    expect(sdkCalls.track[0][1].page_path).toBe('/custom')
  })
})

describe('Phase B：SDK 延迟加载与事件队列', () => {
  it('未就绪时已授权事件入队，init 后按原顺序 flush，page_path 入队时固化', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    // 不调用 initAnalytics：模拟首屏 page_view 早于 SDK 就绪
    a.trackEvent('page_view', {})
    a.trackEvent('product_view', { prod_id: 7 })
    expect(sdkCalls.track).toHaveLength(0)
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.track).toHaveLength(2)
    expect(sdkCalls.track[0][0]).toBe('page_view')
    expect(sdkCalls.track[1][0]).toBe('product_view')
    expect(sdkCalls.track[1][1].prod_id).toBe(7)
    expect(typeof sdkCalls.track[0][1].page_path).toBe('string')
  })

  it('队列上限 100：溢出丢最旧，保留最后 100 条', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    for (let i = 0; i < 105; i++) a.trackEvent(`ev${i}`, { i })
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.track).toHaveLength(100)
    expect(sdkCalls.track[0][0]).toBe('ev5')
    expect(sdkCalls.track[99][0]).toBe('ev104')
  })

  it('setAnalyticsUser 在 SDK 未就绪时缓存 pendingUserId，init 后补写', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.setAnalyticsUser(1001)
    expect(sdkCalls.setUserId).toHaveLength(0)
    await a.ensureAnalyticsSdk()
    expect(sdkCalls.setUserId).toHaveLength(1)
    expect(sdkCalls.setUserId[0][0]).toBe('1001')
  })

  it('SDK 初始化失败进入 degraded：清空队列、只 warn 一次、后续事件静默', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const a = await freshModule()
      initShouldThrow = true
      a.trackEvent('page_view', {})
      expect(a.initAnalytics()).toBe(true)
      await a.ensureAnalyticsSdk()
      expect(sdkCalls.init).toHaveLength(0)
      expect(sdkCalls.track).toHaveLength(0) // 队列被清空，不补发
      await a.ensureAnalyticsSdk()
      a.trackEvent('add_to_cart', {})
      expect(sdkCalls.track).toHaveLength(0)
      const degradedWarns = warnSpy.mock.calls.filter((c) => String(c[0]).includes('[analytics]'))
      expect(degradedWarns).toHaveLength(1)

      // 用户再次授权可重试一次（网络恢复场景），成功后恢复采集
      initShouldThrow = false
      a.onConsentChanged({ categories: { analytics: true } })
      await a.ensureAnalyticsSdk()
      expect(sdkCalls.init).toHaveLength(1)
      a.trackEvent('login', {})
      expect(sdkCalls.track).toHaveLength(1)
      // 仍然只 warn 过一次
      expect(warnSpy.mock.calls.filter((c) => String(c[0]).includes('[analytics]'))).toHaveLength(1)
    } finally {
      warnSpy.mockRestore()
    }
  })
})

describe('用户识别', () => {
  it('setAnalyticsUser 传字符串化 userId；空值不调用', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.initAnalytics()
    await a.ensureAnalyticsSdk()
    a.setAnalyticsUser(1001)
    expect(sdkCalls.setUserId[0][0]).toBe('1001')
    a.setAnalyticsUser(null)
    a.setAnalyticsUser('')
    expect(sdkCalls.setUserId).toHaveLength(1)
  })

  it('未初始化时 setAnalyticsUser/resetAnalyticsUser 均不触碰 SDK', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    const a = await freshModule()
    a.setAnalyticsUser(1001)
    a.resetAnalyticsUser()
    expect(sdkCalls.setUserId).toHaveLength(0)
    expect(sdkCalls.reset).toHaveLength(0)
  })

  it('resetAnalyticsUser 已初始化时调用 SDK reset', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.initAnalytics()
    await a.ensureAnalyticsSdk()
    a.resetAnalyticsUser()
    expect(sdkCalls.reset).toHaveLength(1)
  })
})

describe('PII 纪律', () => {
  it('事件属性仅由调用方传入的键构成，门面不注入用户信息', async () => {
    import.meta.env.VITE_AMPLITUDE_API_KEY = 'test-key'
    mockConsent.analytics = true
    const a = await freshModule()
    a.initAnalytics()
    await a.ensureAnalyticsSdk()
    a.setAnalyticsUser(77)
    a.trackEvent('add_to_cart', { prodId: 5, quantity: 2 })
    const props = sdkCalls.track[0][1]
    const forbidden = ['phone', 'nickname', 'password', 'email']
    for (const k of forbidden) expect(props).not.toHaveProperty(k)
    expect(Object.keys(props).sort()).toEqual(['page_path', 'prodId', 'quantity'].sort())
  })
})
