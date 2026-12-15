import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// P1-02：资料缓存/草稿/AES 密钥必须按 userId 命名空间隔离，A→B 换号不得互读
vi.mock('../utils/idb', () => ({ getCache: vi.fn(), setCache: vi.fn(), idbDel: vi.fn() }))
vi.mock('../utils/secureStore', () => ({
  secureSet: vi.fn(),
  secureGet: vi.fn(),
  secureDel: vi.fn(),
  secureClearKey: vi.fn()
}))
vi.mock('../utils/validators', () => ({ sanitizeBio: (v) => v }))
vi.mock('../api', () => ({ userApi: { getProfile: vi.fn(), putProfile: vi.fn() } }))

let currentUser = null
vi.mock('./user', () => ({
  useUserStore: () => ({ get user() { return currentUser } })
}))

import { useProfileStore } from './profile'
import { getCache, setCache, idbDel } from '../utils/idb'
import { secureSet, secureGet, secureDel, secureClearKey } from '../utils/secureStore'
import { userApi } from '../api'

describe('profile store（P1-02 按账号隔离）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    currentUser = { userId: 101 }
    getCache.mockResolvedValue(null)
    userApi.getProfile.mockResolvedValue({ realName: 'A', nickname: 'a' })
  })

  it('资料缓存按 userId 命名：A 只读 profile:101', async () => {
    const store = useProfileStore()
    await store.load()
    expect(getCache).toHaveBeenCalledWith('profile:101')
    expect(setCache).toHaveBeenCalledWith('profile:101', { realName: 'A', nickname: 'a' }, expect.any(Number))
  })

  it('草稿 key 与 AES 密钥作用域都带 uid', async () => {
    const store = useProfileStore()
    await store.saveDraft({ realName: 'A' })
    expect(secureSet).toHaveBeenCalledWith('ll_draft_profile:101', { realName: 'A' }, '101')

    secureGet.mockResolvedValue({ realName: 'A' })
    await store.loadDraft()
    expect(secureGet).toHaveBeenCalledWith('ll_draft_profile:101', '101')

    store.clearDraft()
    expect(secureDel).toHaveBeenCalledWith('ll_draft_profile:101')
  })

  it('A 注销清 A 的缓存/草稿/AES key；B 登录只读 B 的 key', async () => {
    const store = useProfileStore()
    await store.load()

    await store.clearForUser(101)
    expect(secureDel).toHaveBeenCalledWith('ll_draft_profile:101')
    expect(secureClearKey).toHaveBeenCalledWith('101')
    expect(idbDel).toHaveBeenCalledWith('profile:101')

    getCache.mockClear()
    currentUser = { userId: 202 }
    userApi.getProfile.mockResolvedValue({ realName: 'B', nickname: 'b' })
    await store.load()

    expect(getCache).toHaveBeenCalledWith('profile:202')
    expect(getCache).not.toHaveBeenCalledWith('profile:101')
    expect(store.profile).toEqual({ realName: 'B', nickname: 'b' })
  })

  it('未登录不读写任何缓存/草稿（避免匿名键串号）', async () => {
    currentUser = null
    const store = useProfileStore()
    await expect(store.saveDraft({ realName: 'x' })).resolves.toBe(false)
    await expect(store.loadDraft()).resolves.toBeNull()
    store.clearDraft()
    expect(secureSet).not.toHaveBeenCalled()
    expect(secureGet).not.toHaveBeenCalled()
    expect(secureDel).not.toHaveBeenCalled()
  })

  it('注销后迟到的保存响应不写回（不把 A 资料带进 B 会话）', async () => {
    const store = useProfileStore()
    await store.load()
    let resolvePut
    userApi.putProfile.mockImplementation(() => new Promise(r => { resolvePut = r }))
    const saving = store.save({ realName: 'A2', nickname: 'a2', gender: '', birthday: '', bio: '' })
    store.clear()
    resolvePut({ realName: 'A2', nickname: 'a2' })
    await expect(saving).resolves.toBeNull()
    expect(store.profile).toBeNull()
  })
})
