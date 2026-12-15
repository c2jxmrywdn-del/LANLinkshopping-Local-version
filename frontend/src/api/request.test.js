import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'

// API-05：引导期 401 必须能观察到“清会话 + 跳登录”的副作用
vi.mock('../router', () => ({
  default: {
    currentRoute: { value: { path: '/cart', fullPath: '/cart' } },
    push: vi.fn()
  }
}))

import request from './request'
import router from '../router'

// P2-2：成功分支不能对 200 空体/204 直接取 body.data（null/undefined.data 会 TypeError）
const originalAdapter = request.defaults.adapter

function respond(data, status = 200) {
  return async (config) => ({ data, status, statusText: 'OK', headers: {}, config, request: {} })
}

describe('request 空响应体（P2-2）', () => {
  afterEach(() => { request.defaults.adapter = originalAdapter })

  it('200 空体（undefined）返回 undefined，不抛 TypeError', async () => {
    request.defaults.adapter = respond(undefined, 200)
    await expect(request.get('/__empty_200')).resolves.toBeUndefined()
  })

  it('204 空体（空串）返回空串，不抛 TypeError', async () => {
    request.defaults.adapter = respond('', 204)
    await expect(request.get('/__empty_204')).resolves.toBe('')
  })

  it('正常 R 信封仍返回 data（不改变正常响应）', async () => {
    request.defaults.adapter = respond({ code: 200, message: '操作成功', data: { a: 1 } }, 200)
    await expect(request.get('/__ok')).resolves.toEqual({ a: 1 })
  })
})

describe('CSRF 引导 401（API-05）', () => {
  beforeEach(() => { router.push.mockClear() })
  afterEach(() => { request.defaults.adapter = originalAdapter })

  it('令牌端点 401：清会话 + 跳登录 + 抛出 bizCode=401，不静默吞掉', async () => {
    request.defaults.adapter = async (config) => {
      if (String(config.url).includes('/user/csrf-token')) {
        return {
          data: { code: 401, message: '请先登录' },
          status: 401, statusText: 'Unauthorized', headers: {}, config, request: {}
        }
      }
      return {
        data: { code: 200, message: 'ok', data: {} },
        status: 200, statusText: 'OK', headers: {}, config, request: {}
      }
    }

    await expect(request.post('/cart/add', { prodId: 1 })).rejects.toMatchObject({
      bizCode: 401,
      config: expect.objectContaining({ silent: true })
    })
    expect(router.push).toHaveBeenCalledWith(expect.objectContaining({ path: '/login' }))
  })

  it('并发写请求共享同一令牌引导：两个调用都收到受控 401（无未处理 rejection）', async () => {
    let tokenCalls = 0
    request.defaults.adapter = async (config) => {
      if (String(config.url).includes('/user/csrf-token')) {
        tokenCalls += 1
        return {
          data: { code: 401, message: '请先登录' },
          status: 401, statusText: 'Unauthorized', headers: {}, config, request: {}
        }
      }
      return {
        data: { code: 200, message: 'ok', data: {} },
        status: 200, statusText: 'OK', headers: {}, config, request: {}
      }
    }

    const results = await Promise.allSettled([
      request.post('/cart/add', { prodId: 1 }),
      request.post('/cart/update', { cartId: 1, quantity: 2 })
    ])

    expect(results.map(r => r.status)).toEqual(['rejected', 'rejected'])
    expect(results[0].reason.bizCode).toBe(401)
    expect(results[1].reason.bizCode).toBe(401)
    expect(tokenCalls).toBe(1)
  })
})
