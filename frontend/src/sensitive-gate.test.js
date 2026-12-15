import { describe, it, expect } from 'vitest'
import merchantDetail from './views/admin/MerchantDetail.vue?raw'
import adminProducts from './views/admin/AdminProducts.vue?raw'
import merchantReview from './views/admin/MerchantReview.vue?raw'
import apiSource from './api/index.js?raw'

/**
 * API-07：敏感明文调阅必须「验证码 → 单次票据 → 带票查询」，关闭清票/明文，
 * 且不得再出现伪造的审计流水/耗时展示。
 */
const lf = (s) => s.replace(/\r\n/g, '\n')

describe('敏感调阅二次验证门（API-07）', () => {
  const src = lf(merchantDetail)

  it('走 licenseCaptcha → licenseVerify → 带 ticket 的 adminSensitive', () => {
    expect(src).toContain("merchantApi.licenseCaptcha(detail.value.merchant.merId, 'sensitive')")
    expect(src).toContain('merchantApi.licenseVerify(')
    expect(src).toContain("purpose: 'sensitive'")
    expect(src).toMatch(/merchantApi\.adminSensitive\(\s*detail\.value\.merchant\.merId, sensitiveTicket\.value\)/)
    expect(src).toMatch(/sensitiveTicket\.value = verified\?\.ticket/)
  })

  it('API 层验证码接口支持 purpose 用途隔离', () => {
    expect(lf(apiSource)).toMatch(/licenseCaptcha: \(merId, purpose\)/)
  })

  it('关闭/取消清理票据与明文；验证失败清票并允许重试', () => {
    expect(src).toContain('@cancel="resetSensitiveModal"')
    expect(src).toMatch(/function resetSensitiveModal\(\)[\s\S]{0,500}sensitiveTicket\.value = ''/)
    expect(src).toMatch(/function closeSensitiveModal\(\)[\s\S]{0,200}resetSensitiveModal\(\)/)
    expect(src).toMatch(/catch \(e\) \{[\s\S]{0,400}sensitiveTicket\.value = ''[\s\S]{0,400}loadSensitiveCaptcha\(\)/)
  })

  it('删除伪造的审计流水/耗时展示，使用真实 auditLogId', () => {
    expect(src).not.toContain("'LOG_SENSITIVE'")
    expect(src).not.toContain("'1.1ms'")
    expect(src).not.toContain('decryptedIn')
    expect(src).toMatch(/sensitiveData\.auditLogId \?\? '—'/)
  })

  it('API 层 adminSensitive 透传 ticket 参数', () => {
    const api = lf(apiSource)
    expect(api).toMatch(/adminSensitive: \(merId, ticket\) => request\.get\([^)]*params: ticket \? \{ ticket \} : undefined/)
  })

  it('默认详情卡片只读 sensitiveMasked，不引用 merchant 明文 PII', () => {
    expect(src).toContain('detail.sensitiveMasked')
    for (const key of ['legalPersonMasked', 'legalIdCardMasked', 'bankAccountMasked',
      'contactPhoneMasked', 'contactEmailMasked']) {
      expect(src).toContain(`detail.sensitiveMasked?.${key}`)
    }
    expect(src).toContain('detail.sensitiveMasked?.bankName')
    expect(src).toContain('detail.sensitiveMasked?.businessAddress')
    for (const key of ['legalPerson', 'legalIdCard', 'bankAccount', 'contactPhone',
      'contactEmail', 'businessAddress', 'bankName']) {
      expect(src).not.toMatch(new RegExp(`detail\\.merchant\\??\\.${key}`))
    }
    // 明文只允许出现在验权后的 sensitiveData 弹窗
    expect(src).toContain('sensitiveData.legalIdCard')
    expect(src).toContain('sensitiveData.bankAccount')
  })

  it('其他管理端商户详情只消费 sensitiveMasked，不回退 merchant 明文 PII', () => {
    for (const raw of [adminProducts, merchantReview]) {
      const view = lf(raw)
      for (const key of ['legalPerson', 'legalIdCard', 'bankAccount', 'contactPhone',
        'contactEmail', 'businessAddress']) {
        expect(view).not.toMatch(new RegExp(`detail\\.merchant\\??\\.${key}`))
        expect(view).not.toMatch(new RegExp(`merchantDetail\\.merchant\\??\\.${key}`))
      }
      expect(view).toContain('sensitiveMasked')
    }
    expect(lf(merchantReview)).toContain('sensitiveData.legalIdCard')
  })
})
