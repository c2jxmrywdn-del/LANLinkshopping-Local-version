/**
 * src/utils/seo.js 单元测试（P1-19 按路由 TDK 注入，CSR 方案）：
 * 覆盖 title / meta[name=description|keywords] / meta[property=og:*] 的写入、
 * {param} 占位与函数求值、路由离开恢复全局兜底、i18n 语言标题委托
 * index.html 是兜底真源；测试用等价的最小 head 结构模拟其基线，
 * 每个用例通过 vi.resetModules() 重建模块内状态（baseline/current/localeTitle）
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import router from '../router'
import indexHtml from '../../index.html?raw'

const POSITIONING = '聚合型B2B综合服务平台'

const BASELINE_HEAD = '<title>BASE TITLE</title>' +
  '<meta name="description" content="BASE DESC" />' +
  '<meta name="keywords" content="BASE KW" />' +
  '<meta property="og:title" content="BASE OG TITLE" />' +
  '<meta property="og:description" content="BASE OG DESC" />' +
  '<meta property="og:url" content="https://lanlink.cc.cd/" />' +
  '<meta property="og:image" content="https://lanlink.cc.cd/logo-256.png" />' +
  '<meta property="og:type" content="website" />'

function contentOf(key) {
  const el = key.startsWith('og:')
    ? document.head.querySelector(`meta[property="${key}"]`)
    : document.head.querySelector(`meta[name="${key}"]`)
  return el ? el.getAttribute('content') : null
}

beforeEach(() => {
  document.head.innerHTML = BASELINE_HEAD
  document.title = 'BASE TITLE'
  vi.resetModules()
})

const loadSeo = () => import('../utils/seo')

describe('setRouteSeo 注入', () => {
  it('写入 document.title 与 description/keywords/og', async () => {
    const seo = await loadSeo()
    const resolved = seo.setRouteSeo({
      title: '测试页 · LANLinkshopping',
      description: '测试页描述',
      keywords: 'a,b,c',
      og: { 'og:title': '测试页 OG' }
    }, { fullPath: '/mall' })
    expect(document.title).toBe('测试页 · 厂小二')
    expect(contentOf('description')).toBe('测试页描述。聚合型B2B综合服务平台')
    expect(contentOf('keywords')).toBe('a,b,c,聚合型B2B综合服务平台')
    expect(contentOf('og:title')).toBe('测试页 OG')
    expect(contentOf('og:description')).toBe('测试页描述。聚合型B2B综合服务平台')
    expect(resolved.title).toBe('测试页 · 厂小二')
    expect(resolved.og['og:title']).toBe('测试页 OG')
  })

  it('{param} 占位从 route.params 取值', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({ title: '商品详情 {id} · LANLinkshopping' }, { params: { id: '42' }, fullPath: '/product/42' })
    expect(document.title).toBe('商品详情 42 · 厂小二')
  })

  it('函数字段可用 route 求值，抛错时回退空串（不写该标签）', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({
      title: r => `商品 ${r.params.id}`,
      description: () => { throw new Error('no data') }
    }, { params: { id: '9' } })
    expect(document.title).toBe('商品 9')
    expect(contentOf('description')).toBe('BASE DESC')
    expect(contentOf('og:description')).toBe('BASE OG DESC')
  })

  it('og:url 默认取当前路由 fullPath', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({ title: 'T' }, { fullPath: '/venue' })
    expect(contentOf('og:url')).toBe(window.location.origin + '/venue')
  })

  it('品牌屏蔽同时作用于 title/description/keywords/og 文案，URL 不变', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({
      title: 'LANLinkshopping · 商品',
      description: 'LANLink 商品描述',
      keywords: 'LANLinkshopping,工业品',
      og: { 'og:title': 'LANLink OG', 'og:description': 'LANLinkshopping OG' }
    }, { fullPath: '/product/42' })
    expect(document.title).toBe('厂小二 · 商品')
    expect(contentOf('description')).toBe('厂小二 商品描述。聚合型B2B综合服务平台')
    expect(contentOf('keywords')).toBe('厂小二,工业品,聚合型B2B综合服务平台')
    expect(contentOf('og:title')).toBe('厂小二 OG')
    expect(contentOf('og:description')).toBe('厂小二 OG。聚合型B2B综合服务平台')
    expect(contentOf('og:url')).toBe(window.location.origin + '/product/42')
  })
})

describe('恢复全局兜底', () => {
  it('resetRouteSeo 还原基线 title 与全部受管 meta', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({
      title: '临时标题', description: '临时描述', keywords: '临时词',
      og: { 'og:title': '临时OG', 'og:image': 'https://cdn.example.com/x.png' }
    })
    seo.resetRouteSeo()
    expect(document.title).toBe('BASE TITLE')
    expect(contentOf('description')).toBe('BASE DESC')
    expect(contentOf('keywords')).toBe('BASE KW')
    expect(contentOf('og:title')).toBe('BASE OG TITLE')
    expect(contentOf('og:description')).toBe('BASE OG DESC')
    expect(contentOf('og:url')).toBe('https://lanlink.cc.cd/')
    expect(contentOf('og:image')).toBe('https://lanlink.cc.cd/logo-256.png')
  })

  it('基线中不存在的标签：注入时创建，恢复时移除', async () => {
    document.head.innerHTML = '<title>BASE TITLE</title><meta name="description" content="BASE DESC" />'
    const seo = await loadSeo()
    seo.setRouteSeo({ title: 'T', description: 'D', keywords: 'K' })
    expect(contentOf('keywords')).toBe('K,聚合型B2B综合服务平台')
    seo.resetRouteSeo()
    expect(contentOf('keywords')).toBeNull()
    expect(contentOf('description')).toBe('BASE DESC')
    expect(document.title).toBe('BASE TITLE')
  })

  it('连续注入两个路由不残留上一路由文案', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({ title: 'A 页标题', description: 'A 描述', keywords: 'A词' })
    seo.setRouteSeo({ title: 'B 页标题', description: 'B 描述', keywords: 'B词' })
    expect(document.title).toBe('B 页标题')
    expect(contentOf('description')).toBe('B 描述。聚合型B2B综合服务平台')
    expect(contentOf('keywords')).toBe('B词,聚合型B2B综合服务平台')
  })
})

describe('applyRouteSeo（路由 meta 驱动）', () => {
  it('meta.seo 存在时注入', async () => {
    const seo = await loadSeo()
    seo.applyRouteSeo({ meta: { seo: { title: '活动中心', description: '活动描述' } }, fullPath: '/activity' })
    expect(document.title).toBe('活动中心')
    expect(contentOf('description')).toBe('活动描述。聚合型B2B综合服务平台')
    expect(contentOf('og:url')).toBe(window.location.origin + '/activity')
  })

  it('meta.seo 缺失（私域路由）时恢复兜底', async () => {
    const seo = await loadSeo()
    seo.applyRouteSeo({ meta: { seo: { title: 'A', description: 'D' } } })
    expect(document.title).toBe('A')
    seo.applyRouteSeo({ meta: {}, fullPath: '/me' })
    expect(document.title).toBe('BASE TITLE')
    expect(contentOf('description')).toBe('BASE DESC')
    expect(seo.getRouteSeo()).toBeNull()
  })

  it('非法入参不抛错', async () => {
    const seo = await loadSeo()
    expect(seo.setRouteSeo(null)).toBeNull()
    expect(seo.applyRouteSeo(null)).toBeNull()
    expect(document.title).toBe('BASE TITLE')
  })
})

describe('i18n 语言标题委托', () => {
  it('无路由级 SEO 时设置语言级标题', async () => {
    const seo = await loadSeo()
    seo.applyLocaleTitle('LANLinkshopping · Aggregated B2B Integrated Service Platform')
    expect(document.title).toBe('厂小二 · Aggregated B2B Integrated Service Platform')
  })

  it('路由级 SEO 生效期间切换语言保持路由标题，离开后回落语言标题', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({ title: '路由标题', description: 'D' })
    seo.applyLocaleTitle('EN TITLE')
    expect(document.title).toBe('路由标题')
    seo.resetRouteSeo()
    expect(document.title).toBe('EN TITLE')
  })

  it('空串与非字符串上报不覆盖已登记的语言标题', async () => {
    const seo = await loadSeo()
    seo.applyLocaleTitle('ZH TITLE')
    seo.applyLocaleTitle('')
    seo.applyLocaleTitle(null)
    expect(document.title).toBe('ZH TITLE')
  })
})

describe('平台定位全量追写', () => {
  function collectRouteSeo(records, base = '', out = []) {
    for (const record of records) {
      const path = record.path.startsWith('/') ? record.path : `${base}/${record.path}`.replace(/\/+/g, '/')
      if (record.meta && record.meta.seo) out.push({ path, seo: record.meta.seo })
      if (record.children) collectRouteSeo(record.children, path, out)
    }
    return out
  }

  it('全部声明 meta.seo 的路由经注入后 description/og:description/keywords 均含定位', async () => {
    const seo = await loadSeo()
    const all = collectRouteSeo(router.options.routes)
    expect(all.length).toBeGreaterThanOrEqual(30)
    for (const { path, seo: recordSeo } of all) {
      seo.setRouteSeo(recordSeo, { fullPath: path || '/' })
      for (const key of ['description', 'og:description', 'keywords']) {
        const content = contentOf(key) || ''
        expect(content, `${path || '/'} 的 ${key}`).toContain(POSITIONING)
        expect((content.match(/聚合型B2B综合服务平台/g) || []).length, `${path || '/'} 的 ${key} 不得重复`).toBe(1)
      }
    }
  })

  it('真实路由 /mall /tech /line-upgrade /about 的 description/og/keywords 均含且仅含一次定位', async () => {
    const seo = await loadSeo()
    for (const path of ['/mall', '/tech', '/line-upgrade', '/about']) {
      const route = router.resolve(path)
      expect(route.name, `${path} 应命中真实路由`).not.toBe('not-found')
      const resolved = seo.setRouteSeo(route.meta.seo, route)
      expect(resolved.description, path).toContain(POSITIONING)
      expect(contentOf('description'), path).toContain(POSITIONING)
      expect(contentOf('og:description'), path).toContain(POSITIONING)
      expect(contentOf('keywords'), path).toContain(POSITIONING)
      expect((contentOf('description').match(/聚合型B2B综合服务平台/g) || []).length, path).toBe(1)
      expect((contentOf('og:description').match(/聚合型B2B综合服务平台/g) || []).length, path).toBe(1)
      expect((contentOf('keywords').match(/聚合型B2B综合服务平台/g) || []).length, path).toBe(1)
    }
  })

  it('已含定位的描述与关键词不重复追写', async () => {
    const seo = await loadSeo()
    seo.setRouteSeo({
      title: '定位页',
      description: '服务定位：聚合型B2B综合服务平台',
      keywords: '聚合型B2B综合服务平台,B2B',
      og: { 'og:description': '聚合型B2B综合服务平台' }
    })
    expect((contentOf('description').match(/聚合型B2B综合服务平台/g) || []).length).toBe(1)
    expect((contentOf('og:description').match(/聚合型B2B综合服务平台/g) || []).length).toBe(1)
    expect((contentOf('keywords').match(/聚合型B2B综合服务平台/g) || []).length).toBe(1)
  })

  it('index.html 全局兜底 TDK 的 description/keywords/og:description 含定位', () => {
    expect(indexHtml).toMatch(/name="description" content="[^"]*聚合型B2B综合服务平台/)
    expect(indexHtml).toMatch(/name="keywords" content="[^"]*聚合型B2B综合服务平台/)
    expect(indexHtml).toMatch(/property="og:description" content="[^"]*聚合型B2B综合服务平台/)
  })
})

describe('toAbsoluteUrl（og:image 用）', () => {
  it('相对路径补 origin，绝对 URL 透传，空值返回空串', async () => {
    const seo = await loadSeo()
    expect(seo.toAbsoluteUrl('/products/a.webp')).toBe(window.location.origin + '/products/a.webp')
    expect(seo.toAbsoluteUrl('https://cdn.example.com/x.png')).toBe('https://cdn.example.com/x.png')
    expect(seo.toAbsoluteUrl('')).toBe('')
    expect(seo.toAbsoluteUrl(null)).toBe('')
  })
})
