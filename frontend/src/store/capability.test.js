import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useCapabilityStore, CAPABILITY_CACHE_KEY } from './capability'
import { capabilityRedirect, redirectCurrentRouteIfDisabled } from '../router/capabilityGuard'
import { applyRouteCapabilities } from '../router/capabilityMap'

const mocks = vi.hoisted(() => ({ capabilities: vi.fn() }))
vi.mock('../api', () => ({ platformApi: { capabilities: mocks.capabilities } }))

const makeStorage = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: (k) => map.delete(k),
    clear: () => map.clear()
  }
}

const snapshotWith = (modules) => ({ apiVersion: 'v1', modules, industries: [] })

beforeEach(() => {
  globalThis.localStorage = makeStorage()
  setActivePinia(createPinia())
  mocks.capabilities.mockReset()
})

describe('capability store（fail-open）', () => {
  it('未加载时未知/任意能力码均返回 true', () => {
    const store = useCapabilityStore()
    expect(store.loaded).toBe(false)
    expect(store.moduleEnabled('live')).toBe(true)
    expect(store.moduleEnabled('not-exist')).toBe(true)
  })

  it('真实契约：响应只含启用模块，已知码缺失=禁用；未知码仍 true', async () => {
    // 后端 PlatformCapabilityRegistry 只输出 enabled=true 的模块（live 被禁用时不会出现在数组里）
    mocks.capabilities.mockResolvedValue(snapshotWith([
      { code: 'rfq', enabled: true, version: 'v1' },
      { code: 'techservice', enabled: true, version: 'v1' }
    ]))
    const store = useCapabilityStore()
    await store.load()
    expect(store.loaded).toBe(true)
    expect(store.moduleEnabled('rfq')).toBe(true)
    expect(store.moduleEnabled('live')).toBe(false) // 已登记能力码缺失 => 禁用
    expect(store.moduleEnabled('settlement')).toBe(false)
    expect(store.moduleEnabled('unknown')).toBe(true) // 未知码 fail-open
  })

  it('兼容显式 enabled:false（未来后端输出 disabled 模块时同样判定禁用）', async () => {
    mocks.capabilities.mockResolvedValue(snapshotWith([
      { code: 'live', enabled: false, version: 'v1' },
      { code: 'rfq', enabled: true, version: 'v1' }
    ]))
    const store = useCapabilityStore()
    await store.load()
    expect(store.moduleEnabled('live')).toBe(false)
  })

  it('禁用模块路由 redirect home；未加载不阻塞；未知码放行', async () => {
    mocks.capabilities.mockResolvedValue(snapshotWith([{ code: 'rfq', enabled: true, version: 'v1' }]))
    const store = useCapabilityStore()
    // 未加载：触发 ensureLoaded 但不阻塞/不重定向
    expect(capabilityRedirect({ meta: { capability: 'live' } }, store)).toBeNull()
    await store.load()
    expect(capabilityRedirect({ meta: { capability: 'live' } }, store)).toEqual({ name: 'home' })
    expect(capabilityRedirect({ meta: { capability: 'unknown' } }, store)).toBeNull()
    expect(capabilityRedirect({ meta: {} }, store)).toBeNull()
  })

  it('localStorage 缓存可水合（cached=true），但 fresh 前仍 fail-open', () => {
    localStorage.setItem(CAPABILITY_CACHE_KEY, JSON.stringify({
      snapshot: snapshotWith([{ code: 'rfq', enabled: true, version: 'v1' }]),
      savedAt: Date.now()
    }))
    const store = useCapabilityStore()
    expect(store.cached).toBe(true)
    expect(store.snapshot.apiVersion).toBe('v1')
    expect(store.loaded).toBe(false)
    expect(store.moduleEnabled('live')).toBe(true)
  })

  it('接口 500/异常进入 degraded，全开且不写出 loaded', async () => {
    mocks.capabilities.mockRejectedValue(new Error('500'))
    const store = useCapabilityStore()
    await store.load()
    expect(store.degraded).toBe(true)
    expect(store.loaded).toBe(false)
    expect(store.moduleEnabled('live')).toBe(true)
    expect(store.moduleEnabled('settlement')).toBe(true)
  })

  it('成功加载写入缓存；ensureLoaded 幂等触发', async () => {
    mocks.capabilities.mockResolvedValue(snapshotWith([{ code: 'membership', enabled: true, version: 'v1' }]))
    const store = useCapabilityStore()
    store.ensureLoaded()
    store.ensureLoaded()
    await new Promise((r) => setTimeout(r, 0))
    expect(mocks.capabilities).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(CAPABILITY_CACHE_KEY)).snapshot.apiVersion).toBe('v1')
  })
})

describe('capability 路由映射', () => {
  it('写入 meta.capability 且不覆盖既有 meta；子路由递归', () => {
    const routes = [
      { name: 'live-square', meta: { seo: { title: 'x' } } },
      { name: 'home' },
      { path: '/x', children: [{ name: 'admin-settlement', meta: { admin: true } }] }
    ]
    applyRouteCapabilities(routes)
    expect(routes[0].meta.capability).toBe('live')
    expect(routes[0].meta.seo.title).toBe('x')
    expect(routes[1].meta).toBeUndefined()
    expect(routes[2].children[0].meta.capability).toBe('settlement')
    expect(routes[2].children[0].meta.admin).toBe(true)
  })
})


describe('冷启动整页直达补偿（load 后 currentRoute replace）', () => {
  function makeRouter(meta) {
    const router = {
      currentRoute: { value: { meta } },
      replaced: [],
      replace(target) {
        this.replaced.push(target)
        this.currentRoute.value = { meta: {} } // 模拟渲染后的 home（无 capability）
      }
    }
    return router
  }

  it('已加载 + 当前路由禁用 → replace home；再次调用不再跳（无循环）', async () => {
    mocks.capabilities.mockResolvedValue(snapshotWith([{ code: 'rfq', enabled: true, version: 'v1' }]))
    const store = useCapabilityStore()
    await store.load()
    const router = makeRouter({ capability: 'live' })

    expect(redirectCurrentRouteIfDisabled(router, store)).toBe(true)
    expect(router.replaced).toEqual([{ name: 'home' }])
    // home 无 capability，再次调用返回 false，不会循环
    expect(redirectCurrentRouteIfDisabled(router, store)).toBe(false)
    expect(router.replaced).toHaveLength(1)
  })

  it('无 capability（如 /mall）不跳', async () => {
    mocks.capabilities.mockResolvedValue(snapshotWith([{ code: 'rfq', enabled: true, version: 'v1' }]))
    const store = useCapabilityStore()
    await store.load()
    const router = makeRouter({})
    expect(redirectCurrentRouteIfDisabled(router, store)).toBe(false)
    expect(router.replaced).toHaveLength(0)
  })

  it('未加载 / 500 degraded / 未知码 均不跳（fail-open）', async () => {
    const store = useCapabilityStore()
    const router = makeRouter({ capability: 'live' })
    // 未加载
    expect(redirectCurrentRouteIfDisabled(router, store)).toBe(false)
    // 500 degraded
    mocks.capabilities.mockRejectedValue(new Error('500'))
    await store.load()
    expect(store.degraded).toBe(true)
    expect(redirectCurrentRouteIfDisabled(router, store)).toBe(false)
    // 未知码：loaded 且未禁用（未知 fail-open）
    mocks.capabilities.mockResolvedValue(snapshotWith([{ code: 'rfq', enabled: true, version: 'v1' }]))
    const store2 = useCapabilityStore()
    await store2.load()
    const routerUnknown = makeRouter({ capability: 'not-registered' })
    expect(redirectCurrentRouteIfDisabled(routerUnknown, store2)).toBe(false)
    expect(router.replaced).toHaveLength(0)
    expect(routerUnknown.replaced).toHaveLength(0)
  })
})
