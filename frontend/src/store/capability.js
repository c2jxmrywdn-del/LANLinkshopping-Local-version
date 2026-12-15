/**
 * 前端能力开关 Store（Phase B B9）。
 *
 * 契约：GET /api/platform/capabilities → { apiVersion, modules:[{code,enabled,version,description}], industries }
 * 纪律：
 *  - fail-open：未加载/请求失败/degraded 时 moduleEnabled 一律 true，绝不因能力目录故障阻断业务；
 *  - 缓存只用于加速展示，fresh 响应到达前不据此做禁用判定（loaded=false 时仍 fail-open）；
 *  - 前端开关不是权限：后端 RBAC / 模块内校验仍是最终裁决。
 */
import { defineStore } from 'pinia'
import { platformApi } from '../api'
import { CAPABILITY_ROUTE_MAP } from '../router/capabilityMap'

export const CAPABILITY_CACHE_KEY = 'll_platform_capabilities_v1'

// 后端只返回 enabled=true 的模块；因此“已登记能力码在响应中缺失”= 被禁用。
// 未知 code 仍 fail-open（前端尚未登记的新模块不误伤）。
const KNOWN_CAPABILITY_CODES = new Set(Object.keys(CAPABILITY_ROUTE_MAP))

function readCache() {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(CAPABILITY_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || !parsed.snapshot || !parsed.snapshot.apiVersion) return null
    return parsed
  } catch {
    return null
  }
}

function writeCache(snapshot) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(CAPABILITY_CACHE_KEY, JSON.stringify({ snapshot, savedAt: Date.now() }))
  } catch { /* 隐私模式/配额满：缓存失败不影响功能 */ }
}

export const useCapabilityStore = defineStore('capability', {
  state: () => {
    const cached = readCache()
    return {
      snapshot: cached ? cached.snapshot : null,
      cached: !!cached,
      loaded: false,
      loading: false,
      degraded: false
    }
  },
  getters: {
    /** 能力码是否启用；未加载/降级/未知码一律 true（fail-open） */
    moduleEnabled: (state) => (code) => {
      if (!state.loaded || state.degraded || !state.snapshot || !Array.isArray(state.snapshot.modules)) return true
      const module = state.snapshot.modules.find((m) => m && m.code === code)
      if (module) return module.enabled !== false
      // 真实契约：响应只含启用模块。已知能力码缺失 => 禁用；未知码 => fail-open
      return !KNOWN_CAPABILITY_CODES.has(code)
    }
  },
  actions: {
    /** 从 localStorage 缓存水合（重复调用幂等；不改变 loaded，避免用旧缓存做禁用判定） */
    hydrate() {
      if (this.snapshot) return
      const cached = readCache()
      if (cached) {
        this.snapshot = cached.snapshot
        this.cached = true
      }
    },
    /** 拉取能力目录；失败进入 degraded 并保持全开。force=true 供运营刷新/测试 */
    async load(force = false) {
      if (this.loading) return
      if (this.loaded && !force) return
      this.loading = true
      try {
        const snapshot = await platformApi.capabilities()
        if (snapshot && snapshot.apiVersion) {
          this.snapshot = snapshot
          this.loaded = true
          this.degraded = false
          this.cached = true
          writeCache(snapshot)
        } else {
          this.degraded = true
        }
      } catch (e) {
        // fail-open：保留已有缓存用于展示，但不作为禁用依据；loaded 保持 false
        this.degraded = true
      } finally {
        this.loading = false
      }
    },
    /** 启动/首次导航触发的静默加载（不阻塞导航） */
    ensureLoaded() {
      if (this.loaded || this.loading) return
      this.load().catch(() => { /* load 内部已降级 */ })
    }
  }
})
