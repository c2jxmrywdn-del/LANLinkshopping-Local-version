import { describe, it, expect } from 'vitest'
import routerSource from './router/index.js?raw'
import mainSource from './main.js?raw'
import homeSource from './views/Home.vue?raw'

/**
 * P1 慢网三处：
 * 1) 重型路由注册 10s 超时 → 复用 toast + 回首页；
 * 2) Home lazy 最终失败 → settled + 紧凑重试卡（不保留上千 px 占位）；
 * 3) antd 壳层 3s→6s 超时，晚到补装幂等。
 */
const lf = (s) => s.replace(/\r\n/g, '\n')

describe('慢网兜底守卫', () => {
  it('router：heavy 模块注册 Promise.race 10s 超时并回首页', () => {
    const s = lf(routerSource)
    expect(s).toContain('HEAVY_LOAD_TIMEOUT_MS=10000')
    expect(s).toMatch(/Promise\.race\(\[load,timeout\]\)/)
    expect(s).toContain('antd-heavy load timeout (10s)')
    expect(s).toMatch(/message\.error\('页面模块加载失败/)
    expect(s).toMatch(/return \{ name: 'home' \}/)
  })

  it('main.js：antd 壳层超时 6s，晚到补装保留', () => {
    const s = lf(mainSource)
    expect(s).toContain('antd shell load timeout (6s)')
    expect(s).toContain('6000')
    expect(s).not.toContain('antd shell load timeout (3s)')
    expect(s).toMatch(/shellImport\s*\n\s*\.then\(\(\{ installAntdShell \}\)/)
  })

  it('Home：lazy 失败置 settled 并渲染紧凑重试卡', () => {
    const s = lf(homeSource)
    expect(s).toContain('onPulseLoadFailed')
    expect(s).toContain('onTechLoadFailed')
    expect(s).toMatch(/pulseSettled\.value = true/)
    expect(s).toContain('home-lazy-error')
    expect(s).toContain('retryPulse')
    expect(s).toContain('retryTech')
    expect(s).toContain('pulseReloadTick')
    expect(s).toMatch(/\.home-lazy-error \{[\s\S]{0,300}padding: 20px 16px/)
  })
})
