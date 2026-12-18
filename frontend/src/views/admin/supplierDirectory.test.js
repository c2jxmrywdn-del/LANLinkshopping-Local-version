import { describe, it, expect } from 'vitest'
import routerSource from '../../router/index.js?raw'
import tiersSource from '../../router/uiTiers.js?raw'
import adminLayoutSource from '../../layouts/AdminLayout.vue?raw'
import mainLayoutSource from '../../layouts/MainLayout.vue?raw'
import homeNavSource from '../../components/home/HomeNavPanel.vue?raw'
import homeTechSource from '../../components/techservice/HomeTechSolution.vue?raw'
import publicPageSource from '../Suppliers.vue?raw'
import adminPageSource from './SupplierDirectory.vue?raw'
import apiSource from '../../api/index.js?raw'
import sitemapSource from '../../../public/sitemap.xml?raw'

describe('服务商目录 2.0', () => {
  it('公开/后台路由、权限与 UI 分档已登记', () => {
    expect(routerSource).toMatch(/path:'suppliers',name:'suppliers'[\s\S]{0,220}meta:\{seo:/)
    expect(routerSource).toMatch(/path:'suppliers',name:'admin-suppliers'[\s\S]{0,160}perms:\['techservice:manage'\]/)
    expect(tiersSource).toContain("'suppliers'")
    expect(tiersSource).toContain("'admin-suppliers'")
    expect(sitemapSource).toContain('https://lanlink.cc.cd/suppliers')
  })

  it('后台菜单、主导航与首页服务区均有轻量入口', () => {
    expect(adminLayoutSource).toContain('key="admin-suppliers"')
    expect(adminLayoutSource).toContain("'admin-suppliers': '服务商目录'")
    expect(mainLayoutSource).toContain('key="suppliers"')
    expect(homeNavSource).toContain("path: '/suppliers'")
    expect(homeTechSource).toContain('服务商目录')
    expect(homeTechSource).toContain('goSuppliers')
  })

  it('API 契约：公开列表、后台过滤与画像更新', () => {
    expect(apiSource).toContain("publicList: () => request.get('/public/suppliers'")
    expect(apiSource).toContain("adminList: (params) => request.get('/admin/suppliers', { params })")
    expect(apiSource).toContain("updateProfile: (merId, payload) => request.put(`/admin/suppliers/${merId}/profile`")
  })

  it('公开页只展示服务画像，不读取联系方式等 PII', () => {
    expect(publicPageSource).toContain('supplierApi.publicList')
    expect(publicPageSource).toContain('serviceBusinessTypes')
    expect(publicPageSource).toContain('serviceRating')
    expect(publicPageSource).toContain('caseCount')
    for (const forbidden of ['contactPhone', 'contactEmail', 'businessAddress', 'legalPerson',
      'legalIdCard', 'bankAccount', 'licenseUrl', 'taxProofUrls']) {
      expect(publicPageSource).not.toContain(forbidden)
    }
  })

  it('后台页含画像编辑与绩效列，且经安全 API 读写', () => {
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
