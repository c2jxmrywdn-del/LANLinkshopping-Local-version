import { describe, expect, it } from 'vitest'
import { PLATFORM_TERMS_DOC } from './legalTermsFull'
import { LEGAL_DOCS, legalDocByKey } from './legalDocs'

const CJK_RE = /[一-鿿]/g
const EN_CJK_RE = /[一-鿿]/
const EN_CJK_PUNCT_RE = /[，。；：？！（）《》【】、]/
const ASCII_PRINTABLE_RE = /^[\x20-\x7E]+$/
const CJK_PUNCT_OR_COUNT = (s) => (s.match(CJK_RE) || []).length

const ALLOWED_ARTICLES = new Set([
  2, 13, 14, 25, 41, 42, 43, 44,
  137, 156, 170, 171, 172, 180, 469, 471, 472, 473, 483, 488, 490, 491, 496, 497, 498,
  501, 506, 507, 511, 512, 533, 584, 585, 590, 591, 604, 605, 620, 621, 622, 623
])

function rangeZh(doc) {
  return doc.sections.slice(0, 22)
}
function groupZh(doc, fromCh, toCh) {
  return doc.sections.slice(fromCh - 1, toCh).map((s) => s.paras.map((p) => p.zh).join('\n')).join('\n')
}
const termsDoc = legalDocByKey('terms')

/**
 * 可复用核心不变量校验器（供正样本与变异体做可证伪性验证）
 */
function validateTerms(doc) {
  const errors = []
  if (!doc || !Array.isArray(doc.sections) || doc.sections.length !== 22) {
    errors.push('SECTION_COUNT')
    return { errors }
  }
  const seen = new Set()
  doc.sections.forEach((s, xi) => {
    const X = xi + 1
    if (!Array.isArray(s.bullets) || s.bullets.length !== 0) errors.push(`BULLETS@${X}`)
    if (!Array.isArray(s.paras)) { errors.push(`PARAS@${X}`); return }
    s.paras.forEach((p, yi) => {
      const Y = yi + 1
      const label = `${X}.${Y}`
      const m = typeof p.zh === 'string' ? p.zh.match(/^(\d+)\.(\d+)\s/) : null
      if (!m || +m[1] !== X || +m[2] !== Y || seen.has(`${m?.[1]}.${m?.[2]}`)) errors.push(`NUMBERING@${label}`)
      if (typeof p.en !== 'string' || !p.en.startsWith(`${X}.${Y} `)) errors.push(`NUMBERING_EN@${label}`)
      seen.add(`${X}.${Y}`)
      if (typeof p.en === 'string' && EN_CJK_RE.test(p.en)) errors.push(`EN_CJK@${label}`)
      if (typeof p.zh === 'string' && !p.zh.endsWith('。')) errors.push(`ZH_PERIOD@${label}`)
    })
  })
  return { errors }
}

describe('《平台用户协议》深度版契约验收', () => {
  it('1. 接线与整体结构：LEGAL_DOCS 9 项顺序、terms 元数据、22 章、bullets 全空、每章 paras 5–7', () => {
    expect(termsDoc).toBe(PLATFORM_TERMS_DOC)
    expect(termsDoc.key).toBe('terms')
    expect(termsDoc.title.zh).toBe('平台用户协议')
    expect(termsDoc.title.en).toBe('Platform User Agreement')
    expect(termsDoc.updated).toBe('2026-12-26')
    expect(LEGAL_DOCS).toHaveLength(9)
    expect(LEGAL_DOCS[0].key).toBe('terms')
    expect(LEGAL_DOCS.slice(1).map((d) => d.key)).toEqual([
      'privacy', 'cookies', 'platform', 'disclaimer',
      'merchant-agreement', 'buyer-rules', 'tech-service', 'ai-plan'
    ])
    expect(termsDoc.sections).toHaveLength(22)
    expect(rangeZh(termsDoc)).toHaveLength(22)
    for (const s of termsDoc.sections) {
      expect(Array.isArray(s.bullets)).toBe(true)
      expect(s.bullets).toHaveLength(0)
      expect(s.paras.length).toBeGreaterThanOrEqual(5)
      expect(s.paras.length).toBeLessThanOrEqual(7)
    }
  })

  it('2. 编号连续与双语 1:1：X 等于章号、Y 从 1 连续、en 前缀完全同步、全局 132 编号无重复', () => {
    const ids = []
    termsDoc.sections.forEach((s, xi) => {
      s.paras.forEach((p, yi) => {
        const X = xi + 1
        const Y = yi + 1
        expect(typeof p.zh, `zh type ${X}.${Y}`).toBe('string')
        expect(typeof p.en, `en type ${X}.${Y}`).toBe('string')
        expect(p.zh.trim().length).toBeGreaterThan(0)
        expect(p.en.trim().length).toBeGreaterThan(0)
        const m = p.zh.match(/^(\d+)\.(\d+)\s/)
        expect(m, `zh prefix at ch${X} idx${yi}: ${p.zh.slice(0, 12)}`).toBeTruthy()
        expect(+m[1]).toBe(X)
        expect(+m[2]).toBe(Y)
        expect(p.en.startsWith(`${X}.${Y} `)).toBe(true)
        ids.push(`${X}.${Y}`)
      })
    })
    expect(ids).toHaveLength(132)
    expect(new Set(ids).size).toBe(132)
  })

  it('3. 体量与中文硬指标：总汉字 ≥18000（且实测 ≥30000），每条 zh 长度 ≥85 且以“。”结尾', () => {
    let totalCjk = 0
    for (const s of termsDoc.sections) {
      for (const p of s.paras) {
        const n = CJK_PUNCT_OR_COUNT(p.zh)
        expect(n).toBeGreaterThan(0)
        totalCjk += n
        expect(p.zh.length).toBeGreaterThanOrEqual(85)
        expect(p.zh.endsWith('。'), `zh 末尾非句号：${p.zh.slice(0, 12)}`).toBe(true)
      }
    }
    expect(totalCjk).toBeGreaterThanOrEqual(18000)
    expect(totalCjk).toBeGreaterThanOrEqual(30000)
  })

  it('4. 英文纯可打印 ASCII、零 CJK/零中文标点、以 . 结尾；中英文括号配对且英文双引号成对', () => {
    for (const s of termsDoc.sections) {
      for (const p of s.paras) {
        const id = p.zh.slice(0, p.zh.indexOf(' '))
        expect(p.en.endsWith('.'), `en 未以 . 结尾 ${id}`).toBe(true)
        expect(EN_CJK_RE.test(p.en), `en 含汉字 ${id}`).toBe(false)
        expect(EN_CJK_PUNCT_RE.test(p.en), `en 含中文标点 ${id}: ${p.en.match(EN_CJK_PUNCT_RE)?.[0]}`).toBe(false)
        expect(ASCII_PRINTABLE_RE.test(p.en), `en 含非 ASCII ${id}`).toBe(true)
        expect((p.zh.match(/（/g) || []).length, `zh （ ${id}`).toBe((p.zh.match(/）/g) || []).length)
        expect((p.en.match(/\(/g) || []).length, `en ( ${id}`).toBe((p.en.match(/\)/g) || []).length)
        expect((p.en.match(/"/g) || []).length % 2, `en 双引号奇数 ${id}`).toBe(0)
      }
    }
  })

  it('5. 全文禁用词与硬编码禁词审计（脏标点/占位/旧品牌/固定账期与罚息/错误国标/虚称存证/写死资本/地域仲裁管辖）', () => {
    const banned = [
      '。。', '，，', '待填写', 'TODO', 'TBD', 'LANLinkshopping',
      'T+30', 'T+60', 'T+90', '万分之五',
      'GB/T 为国家强制', '推荐性国家标准为强制',
      '哈希存证协议版本', '已存证协议哈希',
      '不得低于10万元', '不低于 100,000 元', '重庆', '仲裁委员会'
    ]
    for (const s of termsDoc.sections) {
      for (const p of s.paras) {
        const id = p.zh.slice(0, p.zh.indexOf(' '))
        for (const b of banned) {
          expect(p.zh.includes(b) || p.en.includes(b), `条款 ${id} 含禁词「${b}」`).toBe(false)
        }
      }
    }
  })

  it('6. 法条引用白名单严格审计：zh/en 提取条号数 ≥40 且全部落在给定白名单集合内', () => {
    const zhNums = []
    const enNums = []
    for (const s of termsDoc.sections) {
      for (const p of s.paras) {
        const id = p.zh.slice(0, p.zh.indexOf(' '))
        for (const m of p.zh.matchAll(/第(\d+)条/g)) zhNums.push({ id, n: +m[1], tag: 'zh' })
        for (const m of p.zh.matchAll(/第(\d+)[–—-](\d+)条/g)) {
          zhNums.push({ id, n: +m[1], tag: 'zh-range-start' }, { id, n: +m[2], tag: 'zh-range-end' })
        }
        for (const m of p.en.matchAll(/Article\s+(\d+)/g)) enNums.push({ id, n: +m[1], tag: 'en-Article' })
        for (const m of p.en.matchAll(/Articles\s+(\d+)/g)) enNums.push({ id, n: +m[1], tag: 'en-Articles' })
      }
    }
    expect(zhNums.length).toBeGreaterThanOrEqual(40)
    expect(enNums.length).toBeGreaterThanOrEqual(40)
    const violations = [...zhNums, ...enNums]
      .filter((r) => !ALLOWED_ARTICLES.has(r.n))
      .map((r) => `${r.id} ${r.tag} 第${r.n}条（白名单外）`)
    expect(violations).toEqual([])
  })

  it('7. 实质锚点 A（第 1–5 章）：协议接受/别名/层级、职务代理与注册审核/2FA/角色权限、交易主体与演示边界/消保 2 条', () => {
    const c1 = groupZh(termsDoc, 1, 1)
    expect(c1).toContain('协议的接受与效力')
    expect(c1).toContain('《用户服务协议》')
    expect(c1).toContain('《平台用户协议》')
    expect(c1).toContain('强制性规定')
    expect(c1).toContain('优先')
    expect(c1.includes('非格式条款') || c1.includes('第498条') || c1.includes('498')).toBe(true)

    const c24 = groupZh(termsDoc, 2, 4)
    expect(c24.includes('职务代理') || c24.includes('第170条')).toBe(true)
    expect(c24).toContain('170')
    expect(c24).toContain('自助')
    expect(c24).toContain('采购方')
    expect(c24).toContain('审核')
    expect(c24.includes('两步验证') || c24.includes('2FA') || c24.includes('动态验证码')).toBe(true)
    for (const role of ['专家', '经纪人', '业务专员', '只读']) expect(c24).toContain(role)

    const c5 = groupZh(termsDoc, 5, 5)
    expect(c5).toContain('撮合')
    expect(c5).toContain('技术服务')
    expect(c5).toContain('【重点条款提示】')
    expect(c5.includes('演示环境') || c5.includes('沙箱')).toBe(true)
    expect(c5).toContain('资金')
    expect(c5).toContain('消费者权益保护法')
    expect(c5).toMatch(/第\s*2\s*条/)
    expect(c5).toContain('生活消费')
  })

  it('8. 实质锚点 B（第 6–9 章）：标准与要约/订单/电签、商户开票禁虚开与退款复核、账期动态援引与逾期管控', () => {
    const c68 = groupZh(termsDoc, 6, 8)
    expect(c68).toContain('511')
    expect(c68).toContain('要约邀请')
    expect(c68).toContain('473')
    expect(c68).toContain('491')
    expect(c68).toContain('13')
    expect(c68).toContain('14')
    expect(c68).toContain('数据电文')
    expect(c68).toContain('发票')
    expect(c68).toContain('商户')
    expect(c68).toContain('开具')
    expect(c68).toContain('虚开发票')
    expect(c68).toContain('退款')
    expect(c68).toContain('复核')

    const c9 = groupZh(termsDoc, 9, 9)
    for (const k of ['审批', '账单', '公示', '逾期', '暂停', '新增', '账期', '【重点条款提示】']) expect(c9).toContain(k)
    expect(c9.includes('T+30') || c9.includes('T+60') || c9.includes('T+90') || c9.includes('万分之五')).toBe(false)
  })

  it('9. 实质锚点 C（第 10–12 章）：实缴门槛动态援引、48/24h 现行标准、申诉不中止与司法救济、620–623/604 与瑕疵规则', () => {
    const c1011 = groupZh(termsDoc, 10, 11)
    expect(c1011).toContain('实缴资本')
    expect(c1011).toContain('现行')
    expect(c1011).toContain('专项规则')
    expect(c1011).toContain('48')
    expect(c1011).toContain('24')
    expect(c1011).toContain('不中止')
    expect(c1011).toContain('人民法院提起诉讼')

    const c12 = groupZh(termsDoc, 12, 12)
    for (const n of ['620', '621', '622', '623', '604']) expect(c12).toContain(n)
    expect(c12).toMatch(/知道或者应当知道[\s\S]{0,90}不受[\s\S]{0,40}限制/)
    expect(c12).toContain('检验期限过短')
    expect(c12).toContain('质量保证期')
    expect(c12.includes('推翻') || c12.includes('反证')).toBe(true)
  })

  it('10. 实质锚点 D（第 13–17 章）：7 日法定除外与退款、7 档会员与自动续费、技术服务/AI/数字孪生边界', () => {
    const c13 = groupZh(termsDoc, 13, 13)
    expect(c13).toContain('消费者权益保护法')
    expect(c13).toContain('25')
    expect(c13).toContain('除外')
    expect(c13.includes('原渠道') || c13.includes('原路') || c13.includes('原支付')).toBe(true)

    const s14 = termsDoc.sections[13]
    const c14Zh = s14.paras.map((p) => p.zh).join('\n')
    const c14En = s14.paras.map((p) => p.en).join('\n')
    expect(c14Zh).toContain('七个等级')
    for (const tier of ['Standard', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Black Diamond']) {
      expect(c14En).toContain(tier)
    }
    expect(c14Zh).toContain('自动续费')
    expect(c14Zh).toContain('【重点条款提示】')
    expect(c14Zh.includes('当期') || c14Zh.includes('本期')).toBe(true)

    const c15 = groupZh(termsDoc, 15, 15)
    for (const k of ['专利代理', '资产评估', '资金托管', '不沉淀', '哈希', '不能替代法定公证']) expect(c15).toContain(k)

    const c16 = groupZh(termsDoc, 16, 16)
    expect(c16.includes('人工复核') || (c16.includes('人工') && c16.includes('复核'))).toBe(true)
    expect(c16).toContain('Qwen2.5')

    const c17 = groupZh(termsDoc, 17, 17)
    expect(c17).toContain('数字孪生')
    expect(c17).toContain('产能')
    expect(c17).toContain('承诺')
  })

  it('11. 实质锚点 E（第 18–22 章）：电商 42–44 与 15 日/恶意加倍、商业秘密 501、506/590/533、送达注销与管辖/文本优先', () => {
    const c18 = groupZh(termsDoc, 18, 18)
    expect(c18).toContain('电子商务法')
    for (const n of ['42', '43', '44']) expect(c18).toContain(n)
    expect(c18).toContain('15 日')
    expect(c18).toContain('恶意')
    expect(c18).toContain('加倍')

    const c19 = groupZh(termsDoc, 19, 19)
    expect(c19).toContain('商业秘密')
    expect(c19).toContain('501')
    expect(c19).toContain('无论合同是否成立')

    const c20 = groupZh(termsDoc, 20, 20)
    for (const k of ['506', '590', '迟延', '533', '情势变更', '人民法院']) expect(c20).toContain(k)

    const c2122 = groupZh(termsDoc, 21, 22)
    for (const k of ['送达', '到达', '替代', '注销', '30 日']) expect(c2122).toContain(k)
    expect(c2122).toContain('平台运营方所在地有管辖权的人民法院')
    expect(c2122).toContain('以中文文本为准')
  })

  it('12. 重点提示标识中英计数严格相等且 ≥14', () => {
    let zhCount = 0
    let enCount = 0
    for (const s of termsDoc.sections) {
      for (const p of s.paras) {
        zhCount += p.zh.split('【重点条款提示】').length - 1
        enCount += p.en.split('IMPORTANT NOTICE:').length - 1
      }
    }
    expect(zhCount).toBe(enCount)
    expect(zhCount).toBeGreaterThanOrEqual(14)
  })

  it('13. 可证伪性自证：validateTerms 对真实文档零误报，对跳号/英文汉字/去句号三种变异全部检出', () => {
    expect(validateTerms(termsDoc).errors).toEqual([])

    // 变异 1：删除第 3 章第 2 条导致后续跳号
    const m1 = structuredClone(termsDoc)
    const removed = m1.sections[2].paras.splice(1, 1)[0]
    expect(removed.zh.startsWith('3.2 ')).toBe(true)
    const e1 = validateTerms(m1).errors
    expect(e1.length).toBeGreaterThan(0)
    expect(e1.some((e) => e.startsWith('NUMBERING'))).toBe(true)

    // 变异 2：往 1.1 的 en 注入汉字“的”
    const m2 = structuredClone(termsDoc)
    m2.sections[0].paras[0].en += '的'
    const e2 = validateTerms(m2).errors
    expect(e2).toContain('EN_CJK@1.1')

    // 变异 3：去掉 5.3 末尾句号“。”
    const m3 = structuredClone(termsDoc)
    const target = m3.sections[4].paras[2]
    expect(target.zh.startsWith('5.3 ')).toBe(true)
    target.zh = target.zh.slice(0, -1)
    const e3 = validateTerms(m3).errors
    expect(e3).toContain('ZH_PERIOD@5.3')
  })
})
