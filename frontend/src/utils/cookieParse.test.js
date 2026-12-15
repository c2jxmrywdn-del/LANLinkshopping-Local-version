import { describe, it, expect, beforeEach } from 'vitest'
import { readCookie } from './cookieConsent'
import { readHabits } from './habitTracker'

function clearCookies() {
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0].trim()
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`
  }
}

describe('Cookie 解码容错（P2-3）', () => {
  beforeEach(() => {
    clearCookies()
    // 同 i18n.test.js：注入确定性存储桩，规避 Node 25 实验性 localStorage 差异
    const mem = {}
    globalThis.localStorage = {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v) },
      removeItem: (k) => { delete mem[k] }
    }
  })

  it('readCookie：畸形百分号编码返回空串而不是抛 URIError', () => {
    document.cookie = 'll_broken=%E0%A4%A; Path=/'
    expect(() => readCookie('ll_broken')).not.toThrow()
    expect(readCookie('ll_broken')).toBe('')
  })

  it('readCookie：正常编码仍正确解码', () => {
    document.cookie = 'll_ok=' + encodeURIComponent('中文 value') + '; Path=/'
    expect(readCookie('ll_ok')).toBe('中文 value')
  })

  it('habitTracker：畸形画像 Cookie 视为空画像，不阻断启动', () => {
    localStorage.setItem('ll_cookie_consent_v1', JSON.stringify({
      version: 1,
      categories: { necessary: true, preferences: false, analytics: true, marketing: false }
    }))
    document.cookie = 'll_habit=%E0%A4%A; Path=/'

    expect(() => readHabits()).not.toThrow()
    expect(readHabits()).toBeNull()
  })
})
