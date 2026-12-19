import { describe, it, expect } from 'vitest'
import routerSource from '../../router/index.js?raw'
import tiersSource from '../../router/uiTiers.js?raw'
import adminLayoutSource from '../../layouts/AdminLayout.vue?raw'
import mainLayoutSource from '../../layouts/MainLayout.vue?raw'
import homeNavSource from '../../components/home/HomeNavPanel.vue?raw'
import homeTechSource from '../../components/techservice/HomeTechSolution.vue?raw'
import techServiceSource from '../techservice/TechService.vue?raw'
import sectionSource from '../../components/techservice/SupplierDirectorySection.vue?raw'
import adminPageSource from './SupplierDirectory.vue?raw'
import adminLineUpgradeSource from './AdminLineUpgrade.vue?raw'
import apiSource from '../../api/index.js?raw'
import sitemapSource from '../../../public/sitemap.xml?raw'

describe('服务商目录并入场景服务（原产线升级服务）', () => {
  it('独立路由已撤销：/suppliers 重定向到场景服务锚点，后台并入产线工单页', () => {
    expect(routerSource).not.toContain("name:'suppliers'")
    expect(routerSource).not.toContain("name:'admin-suppliers'")
    expect(routerSource).toMatch(/path:'suppliers',redirect:\{path:'\/scenario',hash:'#suppliers'\}/)
    expect(routerSource).toMatch(/path:'suppliers',redirect:\{path:'\/admin\/line-upgrade',query:\{tab:'suppliers'\}\}/)
    expect(routerSource).toMatch(/name:'scenario'[\s\S]{0,900}meta:\{seo:/)
    expect(tiersSource).not.toContain("'suppliers'")
    expect(tiersSource).not.toContain("'admin-suppliers'")
    expect(sitemapSource).not.toContain('https://lanlink.cc.cd/suppliers')
    expect(sitemapSource).toContain('https://lanlink.cc.cd/scenario')
    expect(sitemapSource).not.toContain('https://lanlink.cc.cd/line-upgrade')
  })

  it('公开导航/页脚/首页导航不再有独立入口', () => {
    expect(mainLayoutSource).not.toContain('key="suppliers"')
    expect(mainLayoutSource).not.toContain("$router.push('/suppliers')")
    expect(mainLayoutSource).not.toContain('path: \'/suppliers\'')
    expect(homeNavSource).not.toContain("path: '/suppliers'")
    expect(homeTechSource).toContain('服务商目录')
    expect(homeTechSource).toContain('goSuppliers')
    expect(homeTechSource).toContain('/scenario')
    expect(homeTechSource).toContain('#suppliers')
  })

  it('公开页：目录区块挂在场景服务页内，并支持 #suppliers 定位', () => {
    expect(techServiceSource).toContain('SupplierDirectorySection')
    expect(techServiceSource).toContain('scrollToSuppliers')
    expect(techServiceSource).toContain('#suppliers')
    expect(sectionSource).toContain('id="suppliers"')
    expect(sectionSource).toContain('supplierApi.publicList')
    expect(sectionSource).toContain('serviceBusinessTypes')
    expect(sectionSource).toContain('serviceRating')
    expect(sectionSource).toContain('caseCount')
    for (const forbidden of ['contactPhone', 'contactEmail', 'businessAddress', 'legalPerson',
      'legalIdCard', 'bankAccount', 'licenseUrl', 'taxProofUrls']) {
      expect(sectionSource).not.toContain(forbidden)
    }
  })

  it('后台：服务商目录并入产线升级页 Tab，菜单只保留一项（归属场景服务分组）', () => {
    expect(adminLayoutSource).not.toContain('admin-suppliers')
    expect(adminLayoutSource).toContain('key="admin-line-upgrade"')
    expect(adminLayoutSource).toContain('key="admin-scenario-group"')
    expect(adminLineUpgradeSource).toContain('SupplierDirectory')
    expect(adminLineUpgradeSource).toContain('a-tabs')
    expect(adminLineUpgradeSource).toContain('a-tab-pane')
    expect(adminLineUpgradeSource).toContain('服务商目录与绩效')
    expect(adminLineUpgradeSource).toContain("query.tab === 'suppliers'")
  })

  it('API 契约与后台页安全读写保持不变', () => {
    expect(apiSource).toContain("publicList: () => request.get('/public/suppliers'")
    expect(apiSource).toContain("adminList: (params) => request.get('/admin/suppliers', { params })")
    expect(apiSource).toContain("updateProfile: (merId, payload) => request.put(`/admin/suppliers/${merId}/profile`")
    expect(adminPageSource).toContain('supplierApi.adminList')
    expect(adminPageSource).toContain('supplierApi.updateProfile')
    expect(adminPageSource).toContain('serviceBusinessTypes')
    expect(adminPageSource).toContain('slaResponseHours')
    expect(adminPageSource).toContain('dispatchedCount')
    expect(adminPageSource).toContain('acceptanceRate')
    expect(adminPageSource).toContain('avgDispatchToStartHours')
    for (const forbidden of ['contactPhone', 'contactEmail', 'businessAddress', 'legalPerson',
      'legalIdCard', 'bankAccount', 'licenseUrl', 'taxProofUrls']) {
      expect(adminPageSource).not.toContain(forbidden)
    }
  })
})
