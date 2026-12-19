import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'
import router from '../../router/index'
import routerSource from '../../router/index.js?raw'
import tiersSource from '../../router/uiTiers.js?raw'
import capabilityMapSource from '../../router/capabilityMap.js?raw'
import mainLayoutSource from '../../layouts/MainLayout.vue?raw'
import adminLayoutSource from '../../layouts/AdminLayout.vue?raw'
import homeNavSource from '../../components/home/HomeNavPanel.vue?raw'
import techSubnavSource from '../../components/techservice/TechSubnav.vue?raw'
import homeTechSource from '../../components/techservice/HomeTechSolution.vue?raw'
import techServiceSource from '../techservice/TechService.vue?raw'
import i18nExtraSource from '../../i18n/zh-en-extra.js?raw'
import sitemapSource from '../../../public/sitemap.xml?raw'

const here = path.dirname(fileURLToPath(import.meta.url))
const srcRoot = path.resolve(here, '../..')

function allRoutes(records = router.options.routes, out = []) {
  for (const r of records) {
    out.push(r)
    if (r.children) allRoutes(r.children, out)
  }
  return out
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, out)
    else if (/\.(vue|js)$/.test(entry.name)) out.push(full)
  }
  return out
}

describe('场景服务合并（产线升级服务 + 技术专利服务）', () => {
  it('路由：/scenario 命名路由带 meta.seo，旧路由 /tech /line-upgrade /suppliers 无 name 重定向到锚点', () => {
    const routes = allRoutes()
    const scenario = routes.find((r) => r.name === 'scenario')
    expect(scenario).toBeTruthy()
    expect(scenario.path).toBe('scenario')
    expect(scenario.meta && scenario.meta.seo).toBeTruthy()
    expect(scenario.meta.seo.title).toContain('场景服务')
    expect(scenario.meta.seo.description).toContain('场景服务')
    expect(scenario.meta.seo.keywords).toContain('场景服务')
    expect(scenario.meta.seo.og && scenario.meta.seo.og.type).toBe('website')
    // 合规：SEO 文案不得出现具体金额/ROI/客户数/链主名称/国家级
    for (const word of ['ROI', '赛力斯', '长安', '国家级', '回本']) {
      expect(scenario.meta.seo.description).not.toContain(word)
    }
    expect(scenario.meta.seo.title).not.toMatch(/[¥￥]\s*\d/)

    expect(routes.find((r) => r.name === 'tech')).toBeFalsy()
    expect(routes.find((r) => r.name === 'line-upgrade')).toBeFalsy()

    const tech = routes.find((r) => r.path === 'tech')
    const lu = routes.find((r) => r.path === 'line-upgrade')
    const sup = routes.find((r) => r.path === 'suppliers')
    expect(tech.name).toBeUndefined()
    expect(tech.redirect).toEqual({ path: '/scenario', hash: '#tech-patent' })
    expect(lu.name).toBeUndefined()
    expect(lu.redirect).toEqual({ path: '/scenario', hash: '#line-upgrade' })
    expect(sup.name).toBeUndefined()
    expect(sup.redirect).toEqual({ path: '/scenario', hash: '#suppliers' })
    // 旧 /tech/* 子路由保持不动
    for (const p of ['tech/exchange', 'tech/experts', 'tech/demands', 'tech/achievements', 'tech/appraisal',
      'tech/hosting', 'tech/workspace', 'tech/contracts', 'tech/org-tasks', 'tech/pilot', 'tech/open-license',
      'tech/policies', 'tech/work-orders', 'tech/work-order/success']) {
      const child = routes.find((r) => r.path === p)
      expect(child, `${p} 子路由应保留`).toBeTruthy()
      expect(child.redirect).toBeUndefined()
    }
    expect(routerSource).toMatch(/path:'tech',redirect:\{path:'\/scenario',hash:'#tech-patent'\}/)
    expect(routerSource).toMatch(/path:'line-upgrade',redirect:\{path:'\/scenario',hash:'#line-upgrade'\}/)
    expect(routerSource).toMatch(/path:'suppliers',redirect:\{path:'\/scenario',hash:'#suppliers'\}/)
  })

  it('重定向运行时保留 query：/line-upgrade?type=CODE → /scenario?type=CODE#line-upgrade', async () => {
    const routes = allRoutes()
    const redirects = ['tech', 'line-upgrade', 'suppliers'].map((p) => {
      const r = routes.find((x) => x.path === p)
      return { path: '/' + r.path, redirect: r.redirect }
    })
    const mem = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/scenario', name: 'scenario', component: { template: '<div />' } },
        ...redirects
      ]
    })
    await mem.push('/line-upgrade?type=QUALITY_TRACEABILITY')
    expect(mem.currentRoute.value.fullPath).toBe('/scenario?type=QUALITY_TRACEABILITY#line-upgrade')
    await mem.push('/tech')
    expect(mem.currentRoute.value.fullPath).toBe('/scenario#tech-patent')
    await mem.push('/suppliers?from=home')
    expect(mem.currentRoute.value.fullPath).toBe('/scenario?from=home#suppliers')
  })

  it('路由分级/能力映射/扫描脚本同步：scenario 进 heavy，旧 tech/line-upgrade 移除', () => {
    expect(tiersSource).toMatch(/'scenario'/)
    expect(tiersSource).not.toMatch(/(?<!admin-)'line-upgrade'/)
    expect(tiersSource).not.toMatch(/'tech'/)
    expect(tiersSource).toContain("'admin-line-upgrade'")
    expect(capabilityMapSource).toContain("'scenario'")
    expect(capabilityMapSource).not.toMatch(/'tech'/)
  })

  it('顶栏/页脚/首页面板只有一个「场景服务」入口，旧路径仍高亮场景服务', () => {
    // 顶栏
    expect(mainLayoutSource).toMatch(/<a-menu-item[^>]*key="scenario"[^>]*>场景服务<\/a-menu-item>/)
    expect(mainLayoutSource).not.toContain('key="tech"')
    expect(mainLayoutSource).not.toContain('key="line-upgrade"')
    expect(mainLayoutSource.match(/v-if="caps\.moduleEnabled\('techservice'\)"/g) || []).toHaveLength(1)
    // 页脚
    expect(mainLayoutSource).toContain("$router.push('/scenario')")
    expect(mainLayoutSource).not.toContain("$router.push('/tech')")
    expect(mainLayoutSource).not.toContain("$router.push('/line-upgrade')")
    // NAV_PATHS：scenario 覆盖 /scenario、/tech/*、/line-upgrade、/suppliers
    expect(mainLayoutSource).toMatch(/key: 'scenario',\s*match:/)
    expect(mainLayoutSource).toContain("p === '/scenario'")
    expect(mainLayoutSource).toContain("p.startsWith('/tech/')")
    expect(mainLayoutSource).toContain("p === '/line-upgrade'")
    expect(mainLayoutSource).toContain("p === '/suppliers'")
    // 首页二级面板
    expect(homeNavSource).toContain("path: '/scenario'")
    expect(homeNavSource).toContain("label: '场景服务'")
    expect(homeNavSource).not.toContain("path: '/tech'")
    expect(homeNavSource).not.toContain("path: '/line-upgrade'")
    expect(homeNavSource).not.toContain('FlaskConical')
  })

  it('技术子导航：aria-label 场景服务导航，总览指向 /scenario 且兼容旧路径激活', () => {
    expect(techSubnavSource).toContain('aria-label="场景服务导航"')
    expect(techSubnavSource).toContain("{ to: '/scenario', zh: '总览'")
    expect(techSubnavSource).not.toContain("{ to: '/tech',")
    expect(techSubnavSource).toContain("'/scenario'")
    expect(techSubnavSource).toContain("'/tech'")
    expect(techSubnavSource).toContain("'/line-upgrade'")
  })

  it('后台菜单合并为 admin-scenario-group（技术专利运营 / 加入我们审核 / 产线工单与派单）', () => {
    expect(adminLayoutSource).toContain('key="admin-scenario-group"')
    expect(adminLayoutSource).toContain('<template #title>场景服务</template>')
    expect(adminLayoutSource).toContain('key="admin-tech-service"')
    expect(adminLayoutSource).toContain('key="admin-join-us"')
    expect(adminLayoutSource).toContain('key="admin-line-upgrade"')
    expect(adminLayoutSource).not.toContain('admin-tech-service-group')
    expect(adminLayoutSource).not.toContain('admin-line-upgrade-group')
    expect(adminLayoutSource).toContain("const scenarioMenuKey = 'admin-scenario-group'")
    expect(adminLayoutSource).toContain("['admin-tech-service', 'admin-join-us', 'admin-line-upgrade'].includes(name)")
    expect(adminLayoutSource).toContain("openKeys.value = [scenarioMenuKey]")
    expect(adminLayoutSource).toContain("'admin-tech-service': '技术专利运营'")
    expect(adminLayoutSource).toContain("'admin-join-us': '加入我们审核'")
    expect(adminLayoutSource).toContain("'admin-line-upgrade': '产线工单与派单'")
  })

  it('TechService 页面：合并产线升级区块与技术专利区块并保留 ?type= / hash 定位逻辑', () => {
    expect(techServiceSource).toContain('id="line-upgrade"')
    expect(techServiceSource).toContain('id="tech-patent"')
    expect(techServiceSource).toContain('id="lu-diag"')
    expect(techServiceSource).toContain('MANUFACTURING-SERVICES')
    expect(techServiceSource).toContain('TECH-MANUFACTURING-SERVICES')
    expect(techServiceSource).toContain('SupplierDirectorySection')
    expect(techServiceSource).toContain('HomeTechSolution')
    expect(techServiceSource).toContain('ref="htsRef"')
    expect(techServiceSource).toContain('function openConsult(businessType)')
    expect(techServiceSource).toContain('htsRef.value.consult')
    expect(techServiceSource).toContain('route.query.type')
    expect(techServiceSource).toContain('normalizeBusinessTypeCode(route.query.type)')
    expect(techServiceSource).toContain('router.replace')
    expect(techServiceSource).toContain('function applyTypeFromQuery()')
    expect(techServiceSource).toContain('watch(() => route.query.type')
    expect(techServiceSource).toContain('watch(() => route.hash, scrollToHash)')
    expect(techServiceSource).toContain('scrollToSuppliers')
    expect(techServiceSource).toContain("const SCENARIO_ANCHOR_IDS = ['line-upgrade', 'lu-diag', 'suppliers', 'tech-patent']")
    expect(techServiceSource).toContain('function goWorkOrders()')
    expect(techServiceSource).toContain('LINE_UPGRADE_BUSINESS_TYPES')
    expect(techServiceSource).toContain('业务类型')
    expect(techServiceSource).toContain('场景服务')
    expect(techServiceSource).toContain('SCENARIO SERVICES · 场景服务')
    expect(techServiceSource).toContain('产线升级服务')
    expect(techServiceSource).toContain('技术专利服务')
    expect(techServiceSource).toContain('提交产线需求')
    // 原技术专利区块核心内容原样保留
    for (const text of ['八大服务，一条交付主线', '政策同频，机构协同', '智能制造与生产管理服务',
      'AI 服务链路：从需求诊断到计费结算的七段服务', '不以挂牌量为目标，以真实成交为结果',
      '技术经纪人主导的全流程陪跑', '定向邀请的专家与技术经纪人', '把政策依据做进产品']) {
      expect(techServiceSource).toContain(text)
    }
    // 旧页面独立 hero 文案不再作为主标题
    expect(techServiceSource).not.toContain('技术专利服务，把技术需求变成可落地的合作')
  })

  it('HomeTechSolution 指向 /scenario 锚点与登录回跳', () => {
    expect(homeTechSource).toContain("router.push({ path: '/scenario', hash: '#tech-patent' })")
    expect(homeTechSource).toContain("router.push({ path: '/scenario', hash: '#suppliers' })")
    expect(homeTechSource).toContain("current.path === '/scenario'")
    expect(homeTechSource).toContain('`/scenario?type=${code}`')
    expect(homeTechSource).toContain("router.currentRoute.value.path === '/scenario'")
    expect(homeTechSource).not.toContain("path: '/line-upgrade'")
    expect(homeTechSource).not.toContain("router.push('/tech')")
    expect(homeTechSource).toContain('defineExpose({ consult })')
    expect(homeTechSource).toContain('场景服务 · 产线升级与专人陪跑 + AI 赋能')
    expect(homeTechSource).toContain('场景服务 · 技术专利')
  })

  it('LineUpgrade.vue 已删除且不再被任何非测试源码引用', () => {
    expect(fs.existsSync(path.resolve(srcRoot, 'views/LineUpgrade.vue'))).toBe(false)
    expect(routerSource).not.toContain('views/LineUpgrade.vue')
    const offenders = []
    for (const file of walkFiles(srcRoot)) {
      if (/\.test\.js$/.test(file)) continue
      const content = fs.readFileSync(file, 'utf8')
      // 精确匹配独立页面 LineUpgrade.vue（排除 AdminLineUpgrade.vue）
      if (/(?:^|[^A-Za-z])LineUpgrade\.vue/.test(content)) {
        offenders.push(path.relative(srcRoot, file))
      }
    }
    expect(offenders).toEqual([])
  })

  it('sitemap 收录 /scenario，移除 /tech 与 /line-upgrade 独立入口，保留 /tech/* 子页', () => {
    expect(sitemapSource).toContain('https://lanlink.cc.cd/scenario</loc>')
    expect(sitemapSource).not.toContain('https://lanlink.cc.cd/tech</loc>')
    expect(sitemapSource).not.toContain('https://lanlink.cc.cd/line-upgrade</loc>')
    expect(sitemapSource).toContain('https://lanlink.cc.cd/tech/experts</loc>')
    expect(sitemapSource).toContain('https://lanlink.cc.cd/tech/policies</loc>')
  })

  it('新增中文文案补充英文词条', () => {
    for (const key of [
      '场景服务', '场景服务导航', '场景服务分区导航',
      '场景服务 · 产线升级与专人陪跑 + AI 赋能', '场景服务 · 技术专利',
      '场景服务，从产线升级到技术落地的一站式对接',
      '产线升级 · 生产管理诊断 · 技术专利与成果转化',
      '发布技术需求', '浏览成果与专利', '找专家/技术经纪人', '生产管理诊断',
      '连接企业技术需求、高校院所成果、专家与技术经纪人、专业服务机构，提供从诊断、匹配、鉴定、托管到交易交割的全流程陪跑'
    ]) {
      expect(i18nExtraSource, `缺少词条 ${key}`).toContain(`'${key}':`)
    }
  })
})
