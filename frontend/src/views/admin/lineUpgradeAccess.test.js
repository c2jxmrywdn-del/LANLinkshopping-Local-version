import { describe, it, expect } from 'vitest'
import routerSource from '../../router/index.js?raw'
import tiersSource from '../../router/uiTiers.js?raw'
import adminLayoutSource from '../../layouts/AdminLayout.vue?raw'
import mainLayoutSource from '../../layouts/MainLayout.vue?raw'
import homeNavSource from '../../components/home/HomeNavPanel.vue?raw'
import homeTechSource from '../../components/techservice/HomeTechSolution.vue?raw'
import techServiceSource from '../techservice/TechService.vue?raw'
import workOrderFormSource from '../../components/techservice/WorkOrderForm.vue?raw'
import workOrdersSource from '../techservice/WorkOrders.vue?raw'
import adminLineUpgradeSource from './AdminLineUpgrade.vue?raw'
import apiSource from '../../api/index.js?raw'

describe('产线升级服务拆分与派单', () => {
  it('公开路由/后台路由与 tier 已登记', () => {
    expect(routerSource).toContain("name:'line-upgrade'")
    expect(routerSource).toContain("name:'admin-line-upgrade'")
    expect(routerSource).toMatch(/name:'line-upgrade'[\s\S]{0,260}meta:\{seo:/)
    expect(routerSource).toMatch(/name:'admin-line-upgrade'[\s\S]{0,220}perms:\['techservice:manage'\]/)
    expect(tiersSource).toContain("'line-upgrade'")
    expect(tiersSource).toContain("'admin-line-upgrade'")
  })

  it('主导航/首页导航/后台菜单拆分为两组', () => {
    expect(mainLayoutSource).toContain('key="tech"')
    expect(mainLayoutSource).toContain('key="line-upgrade"')
    expect(mainLayoutSource).toContain('技术专利服务')
    expect(mainLayoutSource).toContain('产线升级服务')
    expect(homeNavSource).toContain("path: '/line-upgrade'")
    expect(adminLayoutSource).toContain('key="admin-tech-service-group"')
    expect(adminLayoutSource).toContain('key="admin-line-upgrade-group"')
    expect(adminLayoutSource).toContain('key="admin-line-upgrade"')
    expect(adminLayoutSource).toContain("'admin-line-upgrade': '产线工单与派单'")
  })

  it('TechService 改技术专利服务，首页文案去除抢单并给出技术专利入口', () => {
    expect(techServiceSource).toContain('技术专利服务')
    expect(routerSource).toContain("title:'技术专利服务")
    expect(homeTechSource).toContain('产线升级服务 · 专人陪跑 + AI 赋能')
    expect(homeTechSource).toContain('平台资源匹配')
    expect(homeTechSource).toContain('专人全程陪跑')
    expect(homeTechSource).toContain('平台按业务类型综合匹配最优服务商')
    expect(homeTechSource).toContain('提交需求，平台匹配 + 专人陪跑')
    expect(homeTechSource).toContain('技术专利服务')
    expect(homeTechSource).not.toContain('抢单')
  })

  it('工单表单/详情与后台派单页契约', () => {
    expect(workOrderFormSource).toContain('name="businessType"')
    expect(workOrderFormSource).toContain('LINE_UPGRADE_BUSINESS_TYPES')
    expect(workOrderFormSource).toContain('businessType')
    expect(workOrdersSource).toContain('businessTypeLabel')
    expect(workOrdersSource).toContain('providerName')
    expect(workOrdersSource).toContain('escortName')
    expect(workOrdersSource).toContain('dispatchedAt')

    expect(adminLineUpgradeSource).toContain('techWorkOrderApi.adminDispatchOptions')
    expect(adminLineUpgradeSource).toContain('techWorkOrderApi.adminDispatch')
    expect(adminLineUpgradeSource).toContain('providerUserId')
    expect(adminLineUpgradeSource).toContain('escortUserId')
    expect(adminLineUpgradeSource).toContain('dispatchNote')
    expect(adminLineUpgradeSource).toContain('canDispatch')
    expect(adminLineUpgradeSource).toContain('techWorkOrderApi.adminAdvance')
    expect(adminLineUpgradeSource).toContain('开始对接')
    expect(adminLineUpgradeSource).toContain('确认完成')
    expect(adminLineUpgradeSource).toContain('statusAction')
    expect(adminLineUpgradeSource).toContain("item.source === 'MERCHANT'")
    expect(adminLineUpgradeSource).toContain('商户')
    expect(adminLineUpgradeSource).toContain('专家')

    expect(apiSource).toContain("adminDispatchOptions: (params) => request.get('/admin/tech-service/work-orders/dispatch-options', { params })")
    expect(adminLineUpgradeSource).toContain('serviceBusinessTypes')
    expect(adminLineUpgradeSource).toContain('serviceProfileWarning')
    expect(adminLineUpgradeSource).toContain('providerTypeMismatch')
    expect(apiSource).toContain("adminDispatch: (orderId, payload) => request.post(`/admin/tech-service/work-orders/${orderId}/dispatch`")
    expect(apiSource).toContain("adminAdvance: (orderId, status) => request.post(`/admin/tech-service/work-orders/${orderId}/advance`")
  })
})