import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import request from './request'
import { trafficApi } from './index'

// 最终验收：匿名遥测在旧后端 401 / 网络失败时必须静默降级，绝不产生未处理 rejection
const originalAdapter = request.defaults.adapter
let calls = []

function installStorage() {
  const mem = {}
  globalThis.localStorage = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v) },
    removeItem: (k) => { delete mem[k] }
  }
}

beforeEach(() => {
  installStorage()
  localStorage.setItem('ll_cookie_consent_v1', JSON.stringify({
    version: 1,
    categories: { necessary: true, preferences: false, analytics: true, marketing: false }
  }))
  window.history.pushState({}, '', '/mall')
  calls = []
  request.defaults.adapter = async (config) => {
    calls.push(String(config.url))
    return {
      data: { code: 401, message: '请先登录' },
      status: 401, statusText: 'Unauthorized', headers: {}, config, request: {}
    }
  }
})

afterEach(() => { request.defaults.adapter = originalAdapter })

describe('匿名遥测静默链', () => {
  it('公开页 traffic 401：resolve skipped，不向上抛', async () => {
    await expect(trafficApi.trackPage({ eventType: 'VISIT' })).resolves.toEqual({ skipped: true })
    expect(calls).toContain('/merchant/traffic/events')
  })

  it('匿名非公开页（/admin）：路径白名单拦截，不发请求', async () => {
    window.history.pushState({}, '', '/admin/dashboard')
    await expect(trafficApi.trackPage({ eventType: 'VISIT' })).resolves.toEqual({ skipped: true })
    expect(calls).toHaveLength(0)
  })

  it('登录用户在任意页（/orders 的 PAY 事件）仍上报，401 也静默', async () => {
    localStorage.setItem('ll_user', JSON.stringify({ userId: 1 }))
    window.history.pushState({}, '', '/orders')
    await expect(trafficApi.trackPage({ eventType: 'PAY' })).resolves.toEqual({ skipped: true })
    expect(calls).toContain('/merchant/traffic/events')
  })

  it('运行时错误上报 401：resolve skipped，不产生二次异常', async () => {
    await expect(trafficApi.reportError({ message: 'boom', page_path: '/mall' }))
      .resolves.toEqual({ skipped: true })
    expect(calls).toContain('/merchant/traffic/events')
  })
})
