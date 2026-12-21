import { describe, it, expect } from 'vitest'
import routerSource from '../../router/index.js?raw'
import uiTiersSource from '../../router/uiTiers.js?raw'
import agriPageSource from '../AgriProducts.vue?raw'
import agriAdminSource from './AdminAgri.vue?raw'
import apiSource from '../../api/index.js?raw'
import mainLayoutSource from '../../layouts/MainLayout.vue?raw'
import homeNavSource from '../../components/home/HomeNavPanel.vue?raw'
import adminLayoutSource from '../../layouts/AdminLayout.vue?raw'
import i18nExtraSource from '../../i18n/zh-en-extra.js?raw'

describe('助农产品板块', () => {
  it('路由与分层：/agri 命名路由注册并归入 heavy，扫描常量同步', () => {
    expect(routerSource).toMatch(/path:'agri',name:'agri'/)
    expect(routerSource).toContain('AgriProducts.vue')
    expect(uiTiersSource).toContain("'agri'")
    // 扫描脚本命名路由数已同步（新增一个 agri 路由）
    expect(routerSource).toContain("keywords:'助农产品,农产品滞销")
  })

  it('顶栏 / 首页面板 / 页脚 / 管理端菜单均有助农产品入口', () => {
    // 顶栏
    expect(mainLayoutSource).toContain('>助农产品</a-menu-item>')
    expect(mainLayoutSource).toMatch(/key: 'agri',\s*match:/)
    // 首页二级面板
    expect(homeNavSource).toContain("{ path: '/agri', label: '助农产品'")
    // 页脚
    expect(mainLayoutSource).toContain("$router.push('/agri')")
    // 管理端菜单
    expect(adminLayoutSource).toContain('key="admin-agri-group"')
    expect(adminLayoutSource).toContain('助农对接申请')
  })

  it('API 层：公开浏览走 /agri/public，对接申请走 /agri（登录 + CSRF）', () => {
    expect(apiSource).toContain("overview: () => request.get('/agri/public/overview')")
    expect(apiSource).toContain("products: (params) => request.get('/agri/public/products', { params })")
    expect(apiSource).toContain("services: () => request.get('/agri/public/services')")
    expect(apiSource).toContain("policies: (params) => request.get('/agri/public/policies', { params })")
    expect(apiSource).toContain("submitConsult: (payload) => request.post('/agri/consultations', payload)")
    expect(apiSource).toContain("myConsults: () => request.get('/agri/consultations/my', { silent: true })")
    // 管理后台
    expect(apiSource).toContain("consultations: (params) => request.get('/admin/agri/consultations', { params })")
  })

  it('公开页包含滞销农产品、助农服务、助农政策、发布求助四大区块', () => {
    expect(agriPageSource).toContain('滞销农产品')
    expect(agriPageSource).toContain('助农服务')
    expect(agriPageSource).toContain('助农政策')
    expect(agriPageSource).toContain('发布滞销求助')
    expect(agriPageSource).toContain('对接采购')
    expect(agriPageSource).toContain('我的助农申请')
  })

  it('管理端页面含对接申请列表与状态跟进', () => {
    expect(agriAdminSource).toContain('助农对接申请')
    expect(agriAdminSource).toContain('agriAdminApi')
    expect(agriAdminSource).toContain('DISPATCHED')
    expect(agriAdminSource).toContain('ACCEPTED')
  })

  it('新增中文文案均补充英文词条', () => {
    const keys = [
      '助农产品', '助农产品：帮农民把滞销农产品找到出路', '浏览滞销农产品', '发布滞销求助',
      '滞销农产品', '助农服务', '助农政策', '对接采购 →', '在架待对接',
      '申请类型', '采购对接', '滞销求助', '关联农产品（选填）', '联系人', '联系电话',
      '提交申请', '我的助农申请', '助农对接申请', '助农对接申请详情', '已对接', '已驳回'
    ]
    for (const key of keys) {
      expect(i18nExtraSource, `缺少词条 ${key}`).toContain(`'${key}':`)
    }
  })
})
