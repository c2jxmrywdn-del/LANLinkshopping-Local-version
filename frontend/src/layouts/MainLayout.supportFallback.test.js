import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import layoutSource from './MainLayout.vue?raw'
import appSource from '../App.vue?raw'
import SupportLauncherFallback from '../components/SupportLauncherFallback.vue'

/**
 * 客服异步组件兜底（Phase A+ P2）静态 + 行为守卫：
 *  - defineAsyncComponent 必须是对象形式，含 delay/timeout/loading/error/onError 一次重试；
 *  - 模板仍以 <SupportChat /> 使用，SplashScreen 未受影响；
 *  - 兜底按钮两态：loading 禁用、error 可点击触发 retry。
 * 项目未引入 @vue/test-utils，行为用例沿用 SupportChat.test.js 的 createApp + jsdom 方式。
 */
describe('MainLayout 客服异步加载兜底', () => {
  const src = layoutSource.replace(/\r\n/g, '\n')

  it('使用对象形式 defineAsyncComponent 并配置 delay/timeout/loading/error', () => {
    expect(src).toContain('defineAsyncComponent({')
    expect(src).toContain("loader: () => import('../components/SupportChat.vue')")
    expect(src).toMatch(/delay:\s*200/)
    expect(src).toMatch(/timeout:\s*10000/)
    expect(src).toContain('loadingComponent: SupportChatFallbackLoading')
    expect(src).toContain('errorComponent: SupportChatFallbackError')
    expect(src).toContain("h(SupportLauncherFallback, { state: 'loading' })")
    expect(src).toContain("state: 'error'")
  })

  it('onError 只自动重试一次，失败后 console.warn 并放弃', () => {
    expect(src).toMatch(/onError\(error, retry, fail, attempts\)/)
    expect(src).toMatch(/attempts\s*<=\s*1[\s\S]{0,80}retry\(\)/)
    expect(src).toContain('console.warn')
    expect(src).toContain('fail()')
  })

  it('error 兜底的 retry 可重建异步实例（不依赖 Vue 3.5 未注入的 retry prop）', () => {
    expect(src).toContain('supportChatReloadTick')
    expect(src).toMatch(/onRetry:\s*\(\)\s*=>\s*\{\s*supportChatReloadTick\.value\+\+/)
  })

  it('模板用法不变且 SplashScreen 仍在 App.vue', () => {
    expect(src).toContain('<SupportChat />')
    const app = appSource.replace(/\r\n/g, '\n')
    expect(app).toContain("import SplashScreen from './components/SplashScreen.vue'")
    expect(app).toContain('<SplashScreen v-if="showSplash"')
  })
})

describe('SupportLauncherFallback 两态行为', () => {
  let mounted = []

  afterEach(() => {
    for (const { root, app } of mounted) {
      app.unmount()
      root.remove()
    }
    mounted = []
  })

  function mountFallback(props) {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({ render: () => h(SupportLauncherFallback, props) })
    app.mount(root)
    mounted.push({ root, app })
    return root
  }

  it('loading：显示加载文案且按钮禁用', () => {
    const root = mountFallback({ state: 'loading' })
    const btn = root.querySelector('button')
    expect(btn.disabled).toBe(true)
    expect(btn.getAttribute('aria-disabled')).toBe('true')
    expect(btn.textContent).toContain('客服加载中')
  })

  it('error：显示重试文案，点击触发 retry', async () => {
    let retries = 0
    const root = mountFallback({ state: 'error', onRetry: () => { retries++ } })
    const btn = root.querySelector('button')
    expect(btn.disabled).toBe(false)
    expect(btn.textContent).toContain('客服暂时不可用，点击重试')
    btn.click()
    await nextTick()
    expect(retries).toBe(1)
  })
})
