import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../api', () => ({
  authApi: { login: vi.fn(), login2fa: vi.fn(), logout: vi.fn(), me: vi.fn() },
  userApi: {},
  chatApi: {}
}))
vi.mock('../utils/analytics', () => ({ setAnalyticsUser: vi.fn(), resetAnalyticsUser: vi.fn() }))
vi.mock('../utils/sessionCleanup', () => ({
  resetSessionStores: vi.fn(),
  cleanupSession: vi.fn(() => Promise.resolve())
}))

import { useUserStore } from './user'
import { authApi } from '../api'
import { resetSessionStores, cleanupSession } from '../utils/sessionCleanup'

// Node 25 自带实验性 localStorage 会遮蔽 jsdom 实现，按 i18n.test.js 的先例注入确定性桩
function installStorage() {
  const mem = {}
  globalThis.localStorage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v) },
    removeItem: (k) => { delete mem[k] }
  }
}

describe('user store 会话切换（P1-01 统一清理）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    cleanupSession.mockResolvedValue(undefined)
    installStorage()
  })

  it('登录成功：先复位 A 的内存态，再写入 B', async () => {
    authApi.login.mockResolvedValue({ userId: 202, nickname: 'B' })
    const user = useUserStore()
    resetSessionStores.mockImplementation(() => {
      // 断言顺序：复位发生在 this.user = B 之前
      expect(user.user).toBeNull()
    })

    await user.login({ phone: '13900000000', password: 'x' })

    expect(resetSessionStores).toHaveBeenCalledTimes(1)
    expect(user.user.userId).toBe(202)
  })

  it('注销：清快照并调用 cleanupSession(uid)', async () => {
    authApi.logout.mockResolvedValue({})
    const user = useUserStore()
    user.user = { userId: 101, nickname: 'A' }
    localStorage.setItem('ll_user', JSON.stringify(user.user))

    await user.logout()

    expect(cleanupSession).toHaveBeenCalledWith(101)
    expect(user.user).toBeNull()
    expect(localStorage.getItem('ll_user')).toBeNull()
  })

  it('fetchMe：网络失败返回 false，不把"本会话不校准"钉死', async () => {
    authApi.me.mockRejectedValue({ response: { status: 503 } })
    const user = useUserStore()
    user.user = { userId: 101 }

    await expect(user.fetchMe()).resolves.toBe(false)
    expect(user.user.userId).toBe(101) // 非 401 的网络失败不清会话
  })

  it('fetchMe：401 返回 false 并清快照/内存态', async () => {
    authApi.me.mockRejectedValue({ response: { status: 401, data: { code: 401 } } })
    const user = useUserStore()
    user.user = { userId: 101 }
    localStorage.setItem('ll_user', JSON.stringify({ userId: 101 }))

    await expect(user.fetchMe()).resolves.toBe(false)
    expect(user.user).toBeNull()
    expect(localStorage.getItem('ll_user')).toBeNull()
  })

  it('fetchMe：成功返回 true', async () => {
    authApi.me.mockResolvedValue({ userId: 7, nickname: 'seven' })
    const user = useUserStore()
    await expect(user.fetchMe()).resolves.toBe(true)
    expect(user.user.userId).toBe(7)
  })
})
