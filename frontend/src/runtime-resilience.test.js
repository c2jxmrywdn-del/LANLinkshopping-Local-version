import { describe, it, expect } from 'vitest'
import mainLayout from './layouts/MainLayout.vue?raw'
import myOrders from './views/MyOrders.vue?raw'
import productDetail from './views/ProductDetail.vue?raw'
import api from './api/index.js?raw'
import loginView from './views/Login.vue?raw'
import chatView from './views/Chat.vue?raw'
import centerChatView from './views/merchant/CenterChat.vue?raw'
import routerSource from './router/index.js?raw'
import vercelConfig from '../vercel.json?raw'
import checkoutView from './views/Checkout.vue?raw'
import homeView from './views/Home.vue?raw'
import requestSource from './api/request.js?raw'
import errorReportSource from './utils/errorReport.js?raw'

/**
 * 运行时质量审计修复的行为守卫（与 MainLayout.supportFallback.test.js 同风格：
 * 项目未引入 @vue/test-utils，重型布局/页面用源码契约测试防止回归）。
 */
const lf = (s) => s.replace(/\r\n/g, '\n')

describe('运行态韧性修复（C-1/C-2/C-7/C-8）', () => {
  it('C-1 顶栏购物车加载失败必须被 catch，不产生未处理 rejection', () => {
    expect(lf(mainLayout)).toMatch(/cart\.load\(\)\.catch\(\(\)\s*=>\s*\{\}\)/)
  })

  it('C-2 我的订单加载失败落页面内错误态，且提供重试入口', () => {
    const src = lf(myOrders)
    expect(src).toContain("const loadError = ref('')")
    expect(src).toMatch(/catch \(e\) \{[\s\S]{0,200}loadError\.value = '订单加载失败，请稍后重试'/)
    expect(src).toContain('v-if="loadError"')
    expect(src).toContain('@click="load"')
    // 拦截器负责 toast，页面内不得再弹一次 message.error
    expect(src).not.toMatch(/loadError\.value[\s\S]{0,200}message\.error/)
  })

  it('C-7 详情页匿名不请求 productAlerts，登录后就绪再补拉', () => {
    const src = lf(productDetail)
    expect(src).toMatch(/async function loadMyAlert\(\) \{\n  if \(!user\.logged\)/)
    expect(src).toMatch(/productAlerts\(route\.params\.id, \{ silent: true \}\)/)
    expect(src).toMatch(/watch\(\(\) => user\.logged, \(logged\) => \{ if \(logged\) loadMyAlert\(\) \}\)/)
  })

  it('C-8 /auth/me 匿名探测静默，不弹提示也不跳登录', () => {
    expect(lf(api)).toContain("me: () => request.get('/auth/me', { silent: true })")
  })
})

describe('静态审计 P2 守卫', () => {
  it('P2-1 matchMedia add/remove 使用同一个 handler 引用', () => {
    const chat = lf(chatView)
    expect(chat).toContain('mobileMqHandler')
    expect(chat).toMatch(/removeEventListener\?\.\('change', mobileMqHandler\)/)

    const center = lf(centerChatView)
    expect(center).toContain('narrowMqHandler')
    expect(center).toMatch(/removeEventListener\?\.\('change', narrowMqHandler\)/)
  })

  it('P2-4 /auth/me 瞬时失败会复位 sessionHydrated，允许下次导航重试', () => {
    const src = lf(routerSource)
    expect(src).toMatch(/if\(!ok\)sessionHydrated=false/)
    expect(src).toMatch(/catch\(e\)\{\s*sessionHydrated=false/)
  })

  it('P2-5 登录后购物车加载失败不阻断成功提示与跳转', () => {
    expect(lf(loginView)).toMatch(/await cart\.load\(\)\.catch\(\(\) => \{\}\)/)
  })

  it('P2-6 chunk 加载失败自动 reload 一次 + assets immutable 缓存', () => {
    const src = lf(routerSource)
    expect(src).toContain('router.onError')
    expect(src).toContain('ll_chunk_reload_once')
    expect(src).toContain('dynamically imported module')
    const vercel = lf(vercelConfig)
    expect(vercel).toContain('/assets/(.*)')
    expect(vercel).toContain('public, max-age=31536000, immutable')
  })
})

describe('最终验收闭环（E3/E4/匿名遥测）', () => {
  it('E3 Checkout：关键初始化失败有汇总 alert + 重试，且提交按钮 disabled', () => {
    const src = lf(checkoutView)
    expect(src).toContain('v-if="loadFailed"')
    expect(src).toContain('class="checkout-load-error"')
    expect(src).toContain('@click="initCheckout"')
    expect(src).toContain(':disabled="quoting || loadFailed"')
    expect(src).toContain("failures.push('收货地址')")
    expect(src).toContain("failures.push('金额汇总')")
    expect(src).toContain("failures.push('支付方式')")
    expect(src).toMatch(/if \(loadFailed\.value\)[\s\S]{0,80}return/)
  })

  it('E4 Home：industries/hot 都有 catch + 可见重试态（不再 try/finally 裸抛）', () => {
    const src = lf(homeView)
    expect(src).toMatch(/try \{ industries\.value = await homeApi\.industries\(\) \}\s*catch/)
    expect(src).toMatch(/try \{ hot\.value = await homeApi\.hot\(8\) \}\s*catch/)
    expect(src).toContain('homeLoadError')
    expect(src).toContain('loadHomeSections')
    expect(src).toContain('class="home-load-error"')
    expect(src).toContain('role="alert"')
    expect(src).toContain('部分首页内容加载失败')
    expect(src).toContain('@click="loadHomeSections"')
    expect(src).not.toContain('<a-alert')
  })

  it('匿名遥测：consent/登录/路径白名单门控 + 内部 catch 静默', () => {
    const src = lf(api)
    expect(src).toContain('ANON_TELEMETRY_PATHS')
    expect(src).toContain('telemetryPathAllowed')
    expect(src).toMatch(/trackPage:[\s\S]{0,600}\.catch\(\(\) => \(\{ skipped: true \}\)\)/)
    expect(src).toMatch(/reportError:[\s\S]{0,700}\.catch\(\(\) => \(\{ skipped: true \}\)\)/)
    expect(src).toMatch(/sessionStorage\.getItem[\s\S]{0,200}catch/)
  })

  it('CSRF 共享 Promise 创建即挂 catch；errorReport 对上报 Promise 兜底', () => {
    expect(lf(requestSource)).toContain('pending.catch(() => {})')
    expect(lf(errorReportSource)).toMatch(/Promise\.resolve\(trafficApi\?\.reportError\?\.\(/)
  })
})
