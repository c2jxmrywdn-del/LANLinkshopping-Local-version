import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useUserStore } from './user'

describe('user store hasPerm（API-08 阶段 1）', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('admin:all 作为通配符，放行新增细粒度权限码', () => {
    const store = useUserStore()
    store.user = { identity: { permissions: ['admin:all'] } }
    for (const code of ['ops:read', 'finance:approve', 'settlement:manage',
      'support:manage', 'merchant:sensitive:read']) {
      expect(store.hasPerm(code)).toBe(true)
    }
  })

  it('buyer 无对应权限时拒绝', () => {
    const store = useUserStore()
    store.user = { identity: { permissions: ['cart:manage', 'order:view'] } }
    expect(store.hasPerm('ops:read')).toBe(false)
    expect(store.hasPerm('finance:approve')).toBe(false)
  })
})
