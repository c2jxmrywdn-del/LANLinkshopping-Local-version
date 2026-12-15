import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useUserStore } from '../../store/user'
import routerSource from '../../router/index.js?raw'
import layoutSource from '../../layouts/AdminLayout.vue?raw'
import rolesPage from './AdminRoles.vue?raw'
import paymentDetailPage from './PaymentDetail.vue?raw'
import adminEntry from './AdminEntry.vue?raw'
import marketingPage from './AdminMarketingEmail.vue?raw'
import apiSource from '../../api/index.js?raw'

describe('运营角色接入（API-08 阶段 2）', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('isPlatformOperator/adminLanding 覆盖五类运营身份', () => {
    const store = useUserStore()
    const cases = {
      admin: 'admin-dash', support: 'admin-communications', finance: 'admin-payments',
      auditor: 'admin-audit', techops: 'admin-tech-service'
    }
    for (const [role, landing] of Object.entries(cases)) {
      store.user = { roleCode: role, identity: { permissions: [] } }
      expect(store.isPlatformOperator).toBe(true)
      expect(store.adminLanding).toBe(landing)
    }
    store.user = { roleCode: 'buyer', identity: { permissions: [] } }
    expect(store.isPlatformOperator).toBe(false)
  })

  it('admin 路由带 perms 且新增 admin-roles 仅 admin:all', () => {
    expect(routerSource).toContain("name:'admin-roles'")
    expect(routerSource).toContain("name:'admin-communications'")
    expect(routerSource).toMatch(/name:'admin-communications'[\s\S]{0,200}perms:\['support:manage'\]/)
    expect(routerSource).toMatch(/name:'admin-payments'[\s\S]{0,200}perms:\['finance:approve'\]/)
    expect(routerSource).toMatch(/name:'admin-audit'[\s\S]{0,200}perms:\['ops:read'\]/)
    expect(routerSource).toMatch(/name:'admin-tech-service'[\s\S]{0,200}perms:\['techservice:manage'\]/)
    expect(routerSource).toContain('isPlatformOperator')
    expect(routerSource).toContain('adminLandingFor')
  })

  it('AdminLayout 菜单按权限过滤并含角色与人员入口', () => {
    for (const token of ['canOps', 'canSupport', 'canFinance', 'canSettlement', 'canExitRead', 'canTech', 'canAll']) {
      expect(layoutSource).toContain(token)
    }
    expect(layoutSource).toContain('key="admin-roles"')
    expect(layoutSource).toContain("user.user?.roleName || user.identityName")
    expect(layoutSource).not.toContain('运营管理组')
  })

  it('角色页与 API 契约', () => {
    expect(rolesPage).toContain('adminApi.roles')
    expect(rolesPage).toContain('adminApi.users')
    expect(rolesPage).toContain('adminApi.assignRole')
    expect(rolesPage).toContain('Modal.confirm')
    const api = String(apiSource)
    expect(api).toContain("roles: () => request.get('/admin/roles')")
    expect(api).toContain("assignRole: (userId, roleCode) => request.post(`/admin/users/${userId}/role`")
  })

  it('财务支付详情用财务权限读取 RMA，不走买家归属接口', () => {
    expect(paymentDetailPage).toContain('refundReviewApi.rmaDetail')
    expect(paymentDetailPage).not.toContain('rmaApi.getDetail')
    expect(String(apiSource)).toContain("rmaDetail: (rmaNo) => request.get(`/admin/refund/review/rma/${rmaNo}`)")
  })

  it('/admin 根入口按运营身份落地，不再静态 redirect 到 dashboard', () => {
    expect(routerSource).toContain("name:'admin-home',component:()=>import('../views/admin/AdminEntry.vue')")
    expect(routerSource).not.toMatch(/name:'admin-home',redirect/)
    expect(adminEntry).toContain('router.replace')
    expect(adminEntry).toContain('user.adminLanding')
  })

  it('营销邮件页：support:manage 路由、客服菜单与安全发送约束', () => {
    expect(routerSource).toContain("name:'admin-marketing-email'")
    expect(routerSource).toMatch(/name:'admin-marketing-email'[\s\S]{0,240}perms:\['support:manage'\]/)
    expect(layoutSource).toContain('key="admin-marketing-email"')
    expect(marketingPage).toContain('adminApi.marketingEmailConfig')
    expect(marketingPage).toContain('adminApi.marketingEmailSend')
    expect(marketingPage).toContain('Modal.confirm')
    expect(marketingPage).toContain('consentConfirmed')
    expect(marketingPage).toContain('skippedNoConsent')
    expect(marketingPage).toContain('maxRecipients')
    expect(marketingPage).toContain('!config.configured')
  })
})
