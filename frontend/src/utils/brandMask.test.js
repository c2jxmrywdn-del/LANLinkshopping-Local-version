import { describe, it, expect } from 'vitest'
import { maskBrandText, BRAND_MASK_SKIP_SELECTOR } from './brandMask'
import { PLATFORM_SLUG, PUBLIC_BASE_URL } from '../config/brand'
import wordmarkSource from '../components/BrandWordmark.vue?raw'
import symbolSource from '../components/BrandSymbol.vue?raw'
import decodeSource from '../components/BrandDecodeReveal.vue?raw'
import indexHtml from '../../index.html?raw'
import splashSource from '../components/SplashScreen.vue?raw'
import productCardSource from '../components/ui/InteractiveProductCard.vue?raw'
import supportChatSource from '../components/SupportChat.vue?raw'
import qrCodeSource from '../components/ui/QrCodeScanLogin.vue?raw'
import aboutSource from '../views/AboutUs.vue?raw'
import heroBentoSource from '../components/home/HeroBento.vue?raw'
import homeSource from '../views/Home.vue?raw'
import customerCommSource from '../views/admin/CustomerCommunicationCenter.vue?raw'
import mainLayoutSource from '../layouts/MainLayout.vue?raw'

describe('品牌永久口径（厂小二）', () => {
  it('平台 slug 与公开基址保持单一预留入口', () => {
    expect(PLATFORM_SLUG).toBe('b2b-platform')
    expect(typeof PUBLIC_BASE_URL).toBe('string')
  })

  it('替换可见品牌文本，保留 URL/内部环境变量', () => {
    expect(maskBrandText('欢迎来到 LANLinkshopping')).toBe('欢迎来到 厂小二')
    expect(maskBrandText('LANLink 商城')).toBe('厂小二 商城')
    expect(maskBrandText('ABOUT LANLINK SHOPPING')).toBe('ABOUT 厂小二')
    expect(maskBrandText('https://lanlink.cc.cd/LANLinkshopping')).toBe('https://lanlink.cc.cd/LANLinkshopping')
    expect(maskBrandText('LANLINK_PAYMENT_MOCK=false')).toBe('LANLINK_PAYMENT_MOCK=false')
    expect(maskBrandText('普通文本')).toBe('普通文本')
  })

  it('开关关闭时恢复原文', () => {
    expect(maskBrandText('LANLinkshopping', false)).toBe('LANLinkshopping')
    expect(maskBrandText('LANLink', false)).toBe('LANLink')
  })

  it('观察器跳过代码/输入/词标/禁译节点', () => {
    for (const token of ['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE']) {
      expect(maskBrandText(token)).toBe(token)
    }
    expect(BRAND_MASK_SKIP_SELECTOR).toContain('.ll-wordmark')
    expect(BRAND_MASK_SKIP_SELECTOR).toContain('[data-no-translate]')
  })

  it('wordmark/符标/解码动画使用厂小二与白/琥珀/白', () => {
    expect(wordmarkSource).toContain("maskEnabled ? '厂'")
    expect(wordmarkSource).toContain("maskEnabled ? '小'")
    expect(wordmarkSource).toContain("maskEnabled ? '二'")
    expect(wordmarkSource).toMatch(/\.ll-lan \{ color: #fff/)
    expect(wordmarkSource).toMatch(/\.ll-link \{ color: var\(--ll-amber/)
    expect(wordmarkSource).toMatch(/\.ll-shopping \{ color: #fff/)
    expect(wordmarkSource).toContain('background: rgba(19, 35, 58, .95)')

    expect(symbolSource).toContain("maskEnabled ? '厂'")
    expect(symbolSource).toContain('厂小二 · 服务网络')
    expect(symbolSource).toContain('symbol-core--masked')
    expect(decodeSource).toContain('厂小二 · READY')
    expect(decodeSource).toContain('厂小二 · DECODING')
  })

  it('Splash 强制厂/二白、小琥珀，不再使用金属渐变/透明色', () => {
    expect(splashSource).toMatch(/\.ss-wordmark :deep\(\.ll-lan\),[\s\S]*?color: #fff !important;/)
    expect(splashSource).toMatch(/\.ss-wordmark :deep\(\.ll-link\) \{[\s\S]*?color: #F59E0B !important;/)
    expect(splashSource).toContain('-webkit-text-fill-color: #fff !important')
    expect(splashSource).toContain('-webkit-text-fill-color: #F59E0B !important')
    expect(splashSource).toContain('background-image: none !important')
    expect(splashSource).toContain('setTimeout(finish, 2000)')
  })

  it('商品卡与客服不再使用旧品牌 aria/LL 标记', () => {
    expect(productCardSource).toContain('aria-label="厂小二" title="厂小二">厂</span>')
    expect(productCardSource).not.toContain('aria-label="LANLinkshopping"')
    expect(productCardSource).not.toContain('>LL</span>')
    expect(productCardSource).toContain('width: 31px')
    expect(productCardSource).toContain('height: 31px')
    expect(supportChatSource).toContain('aria-label="厂小二 专属客服"')
    expect(supportChatSource).toContain('聚合型B2B综合服务平台')
    expect(supportChatSource).not.toContain('aria-label="LANLinkshopping')
  })

  it('其余装饰标记统一为厂字标并保留厂小二 aria/title', () => {
    for (const src of [qrCodeSource, aboutSource, customerCommSource]) {
      expect(src).not.toContain('>LL</span>')
    }
    expect(qrCodeSource).toContain('class="qrsl__logo" role="img" aria-label="厂小二" title="厂小二"')
    expect(qrCodeSource).toContain('class="qrsl__logo-fallback" aria-label="厂小二" title="厂小二">厂</span>')
    expect(aboutSource).toContain('class="hero-orbit" role="img" aria-label="厂小二" title="厂小二"')
    expect(aboutSource).toContain('class="orbit-core" role="img" aria-label="厂小二" title="厂小二"')
    expect(aboutSource).toContain('<span>厂</span>')
    expect(customerCommSource).toContain('class="hero-mark" role="img" aria-label="厂小二" title="厂小二"')
    expect(customerCommSource).toContain('class="hero-core" role="img" aria-label="厂小二" title="厂小二"')
    expect(customerCommSource).toContain('<span>厂</span>')
  })

  it('关于页品牌漏网修复：身份核心/轨道核心/加入弹窗/联系段落均为厂小二口径', () => {
    // 拆分元素（<strong>LAN</strong><span>Link</span>）与 CSS content('SHOPPING') 无法被 DOM mask 替换，必须源码直接修正
    expect(aboutSource).not.toContain('<strong>LAN</strong>')
    expect(aboutSource).not.toMatch(/>Link</)
    expect(aboutSource).not.toContain("content: 'SHOPPING'")
    expect(aboutSource).toContain('BRAND_MASK_ENABLED')
    expect(aboutSource).toContain('brandMaskEnabled')
    expect(aboutSource).toContain('class="identity-brand" role="img" aria-label="厂小二"')
    expect(aboutSource).toContain('<b>厂</b><i>小</i><b>二</b>')
    expect(aboutSource).toContain("brandMaskEnabled ? 'JOIN 厂小二' : 'JOIN LANLINK'")
    expect(aboutSource).toContain("brandMaskEnabled ? '厂小二 为个人毕业设计项目")
    expect(aboutSource).toContain("content: '服务网络'")
  })

  it('顶栏仅保留厂小二字标：副标题胶囊已移除，页脚定位说明保留', () => {
    expect(mainLayoutSource).not.toContain('logo-sub')
    expect(mainLayoutSource).toContain('<small>聚合型B2B综合服务平台</small>')
  })

  it('首页 Hero Bento 为纯装饰且无旧品牌与编造数字', () => {
    expect(heroBentoSource).toContain('aria-hidden="true"')
    expect(heroBentoSource).toContain('pointer-events: none')
    expect(heroBentoSource).toContain('prefers-reduced-motion: reduce')
    expect(heroBentoSource).toContain('[data-perf-tier="suspended"]')
    expect(heroBentoSource).toContain('厂小二 · B2B 业务中枢')
    expect(heroBentoSource).not.toMatch(/LANLink/i)
    const bentoTemplate = heroBentoSource.split('<style')[0]
    expect(bentoTemplate).not.toContain('万')
    expect(bentoTemplate).not.toContain('%')
    expect(homeSource).not.toContain('BrandSymbol')
    expect(homeSource).toContain('<HeroBento')
  })

  it('静态 index.html 不再展示原品牌', () => {
    expect(indexHtml).not.toContain('<title>LANLinkshopping')
    expect(indexHtml).not.toContain('content="LANLinkshopping')
    expect(indexHtml).toContain('<title>厂小二 · 聚合型B2B综合服务平台')
    expect(indexHtml).toContain('og:site_name" content="厂小二')
    expect(indexHtml).not.toContain('聚合型B2B电商平台')
    expect(indexHtml).not.toContain('B2B 电商平台')
  })
})