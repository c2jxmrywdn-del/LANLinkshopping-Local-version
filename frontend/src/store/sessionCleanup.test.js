import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../api', () => ({
  membershipApi: { my: vi.fn() },
  subscriptionApi: { my: vi.fn() },
  cartApi: { list: vi.fn() },
  userApi: { getSettings: vi.fn(), getProfile: vi.fn(), putProfile: vi.fn() },
  authApi: { login: vi.fn(), login2fa: vi.fn(), logout: vi.fn(), me: vi.fn() },
  chatApi: { unread: vi.fn(), merchant: { unread: vi.fn() } }
}))
vi.mock('../utils/idb', () => ({ getCache: vi.fn(), setCache: vi.fn(), idbDel: vi.fn() }))
vi.mock('../utils/secureStore', () => ({
  secureSet: vi.fn(),
  secureGet: vi.fn(),
  secureDel: vi.fn(),
  secureClearKey: vi.fn()
}))
vi.mock('../i18n', () => ({ setLocale: vi.fn(), locale: { value: 'zh-CN' } }))

import { useUserStore } from './user'
import { useMembershipStore } from './membership'
import { useCartStore } from './cart'
import { useSettingsStore } from './settings'
import { useProfileStore } from './profile'
import { cleanupSession, resetSessionStores } from '../utils/sessionCleanup'
import { idbDel } from '../utils/idb'
import { secureDel, secureClearKey } from '../utils/secureStore'

function seedAccountA() {
  useUserStore().user = { userId: 101 }
  const membership = useMembershipStore()
  membership.level = { discountRate: 0.8 }
  membership.rule = { vipEarnMultiplier: 2 }
  membership.sub = { status: 'active' }
  membership.checked = true
  const cart = useCartStore()
  cart.items = [{ cartId: 1, quantity: 3, checked: 1, subtotal: 30 }]
  const settings = useSettingsStore()
  settings.settings = { appearance: { theme: 'dark', language: 'en-US' } }
  settings.loaded = true
  const profile = useProfileStore()
  profile.profile = { realName: 'A', nickname: 'a' }
  profile.loaded = true
  return { membership, cart, settings, profile }
}

describe('sessionCleanup（P1-01/P1-02 跨账号统一清理）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    document.documentElement.removeAttribute('data-theme')
    // 确定性存储桩（同 i18n.test.js），用于校验 ll_locale 清理
    const mem = {}
    globalThis.localStorage = {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v) },
      removeItem: (k) => { delete mem[k] }
    }
  })

  it('注销/401 清理：会员口径、购物车、设置缓存、资料缓存/草稿/AES key 全部复位', async () => {
    const stores = seedAccountA()

    await cleanupSession(101)

    expect(stores.membership.level).toBeNull()
    expect(stores.membership.rule).toBeNull()
    expect(stores.membership.sub).toBeNull()
    expect(stores.membership.checked).toBe(false)
    expect(stores.membership.hasDiscount).toBe(false)
    expect(stores.cart.items).toEqual([])
    expect(stores.cart.count).toBe(0)
    expect(stores.settings.settings).toBeNull()
    expect(stores.settings.loaded).toBe(false)
    expect(stores.profile.profile).toBeNull()
    expect(stores.profile.loaded).toBe(false)

    expect(idbDel).toHaveBeenCalledWith('settings')
    expect(secureDel).toHaveBeenCalledWith('ll_draft_profile:101')
    expect(secureClearKey).toHaveBeenCalledWith('101')
    expect(idbDel).toHaveBeenCalledWith('profile:101')
  })

  it('换号登录前只复位内存，不删除任何账号的持久化数据', () => {
    seedAccountA()

    resetSessionStores()

    expect(useMembershipStore().checked).toBe(false)
    expect(useCartStore().items).toEqual([])
    expect(useSettingsStore().settings).toBeNull()
    expect(useProfileStore().profile).toBeNull()
    expect(secureDel).not.toHaveBeenCalled()
    expect(secureClearKey).not.toHaveBeenCalled()
  })

  it('清理后 B 的会话从零开始：无 A 的等级/折扣/订阅/购物车数量', async () => {
    seedAccountA()
    localStorage.setItem('ll_locale', 'en-US')
    await cleanupSession(101)

    // 模拟 B 登录：只写入身份，不写任何业务缓存
    useUserStore().user = { userId: 202 }
    const membership = useMembershipStore()
    const cart = useCartStore()

    expect(membership.checked).toBe(false)
    expect(membership.discountRate).toBe(1)
    expect(membership.hasActiveSub).toBe(false)
    expect(cart.count).toBe(0)
    // A 的本机语言偏好不能继续覆盖 B（settings.clear 已恢复默认语言）
    expect(localStorage.getItem('ll_locale')).not.toBe('en-US')
  })
})
