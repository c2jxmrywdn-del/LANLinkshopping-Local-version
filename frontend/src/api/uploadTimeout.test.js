import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import request from './request'
import { productApi, merchantApi } from './index'

// API-04：商品图/入驻材料/完税证明属于 10-25MB 慢网上传，必须显式 120s，不能吃全局 15s
const originalAdapter = request.defaults.adapter
let seen = []

beforeEach(() => {
  seen = []
  request.defaults.adapter = async (config) => {
    if (String(config.url).includes('/user/csrf-token')) {
      return {
        data: { code: 200, message: 'ok', data: { token: 'csrf-test' } },
        status: 200, statusText: 'OK', headers: {}, config, request: {}
      }
    }
    seen.push({ url: String(config.url), timeout: config.timeout })
    return {
      data: { code: 200, message: 'ok', data: {} },
      status: 200, statusText: 'OK', headers: {}, config, request: {}
    }
  }
})

afterEach(() => { request.defaults.adapter = originalAdapter })

function timeoutOf(urlPart) {
  const hit = seen.find((x) => x.url.includes(urlPart))
  return hit ? hit.timeout : undefined
}

describe('上传类请求超时（API-04）', () => {
  it('商品主图上传显式 120s', async () => {
    await productApi.uploadImage(new FormData())
    expect(timeoutOf('/product/image')).toBe(120000)
  })

  it('入驻材料上传显式 120s', async () => {
    await merchantApi.applyUpload('license', new Blob(['x'], { type: 'image/jpeg' }))
    expect(timeoutOf('/merchant/apply-upload')).toBe(120000)
  })

  it('营业执照上传显式 120s', async () => {
    await merchantApi.uploadLicense(new FormData())
    expect(timeoutOf('/merchant/license')).toBe(120000)
  })

  it('完税证明上传显式 120s', async () => {
    await merchantApi.submitTaxProof(new Blob(['x'], { type: 'application/pdf' }), '2026-11')
    expect(timeoutOf('/merchant/tax-proof')).toBe(120000)
  })

  it('全局默认仍是 15s（只有上传类显式放宽）', () => {
    expect(request.defaults.timeout).toBe(15000)
  })
})
