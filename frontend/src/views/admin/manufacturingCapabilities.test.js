import { describe, it, expect } from 'vitest'
import {
  MANUFACTURING_CAPABILITY_GROUPS,
  LINE_UPGRADE_BUSINESS_TYPES
} from '../../utils/techWorkOrder'
import techServiceSource from '../techservice/TechService.vue?raw'
import homeTechSource from '../../components/techservice/HomeTechSolution.vue?raw'
import i18nExtraSource from '../../i18n/zh-en-extra.js?raw'

// 来自「厂小二」中小制造企业生产智能管理平台思维导图的四类能力名称
const GROUP_LABELS = ['AI 赋能', '物联网制造', '智能化管理', '定制化服务']

// 能力条目需逐项覆盖思维导图叶子节点
const MINDMAP_ITEMS = [
  'AI 画图', 'AI 计划排产', 'AI 仿真模拟', 'AI 建模',
  '轻量化选配解决生产场景中的适配问题', '分级产线联动选配服务',
  '智能实时预警检测系统', '智能实时动态化产线', '设备联网',
  '物联网数据联动', '自动收集产线数据上私有云', '部署私有云', '产品质量智能识别', '设备异动主动上报'
]

function block(source, name) {
  const start = source.indexOf(`<!-- ${name} -->`)
  const end = source.indexOf(`<!-- /${name} -->`)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe('智能制造能力矩阵（思维导图四类能力融入场景服务）', () => {
  it('四类能力组与思维导图分支一一对应，能力条目完整覆盖叶子节点', () => {
    expect(MANUFACTURING_CAPABILITY_GROUPS.map((g) => g.label)).toEqual(GROUP_LABELS)
    const allItems = MANUFACTURING_CAPABILITY_GROUPS.flatMap((g) => g.items.map((i) => i.label))
    for (const item of MINDMAP_ITEMS) {
      expect(allItems, `缺少能力条目 ${item}`).toContain(item)
    }
    for (const group of MANUFACTURING_CAPABILITY_GROUPS) {
      expect(group.items.length).toBeGreaterThan(0)
      expect(group.desc).toBeTruthy()
      expect(group.descEn).toBeTruthy()
      for (const item of group.items) {
        expect(item.labelEn).toBeTruthy()
        expect(item.desc).toBeTruthy()
        expect(item.descEn).toBeTruthy()
      }
    }
  })

  it('每个能力组映射到已登记业务类型，点击预约诊断可预选该类型', () => {
    const validCodes = LINE_UPGRADE_BUSINESS_TYPES.map((t) => t.value)
    for (const group of MANUFACTURING_CAPABILITY_GROUPS) {
      expect(validCodes, `${group.label} 的业务类型 ${group.businessType} 未登记`).toContain(group.businessType)
    }
    const mfg = block(techServiceSource, 'TECH-MANUFACTURING-SERVICES')
    expect(mfg).toContain('CAPABILITY MATRIX')
    expect(techServiceSource).toContain('MANUFACTURING_CAPABILITY_GROUPS')
    expect(mfg).toContain('capabilityGroups')
    expect(mfg).toContain('openConsult(group.businessType)')
    expect(mfg).toContain('预约诊断 →')
  })

  it('公开区块合规：能力矩阵不出现价格/ROI/客户数/链主名称/国家级/回本等承诺性表述', () => {
    const forbidden = ['万', '%', 'ROI', '赛力斯', '长安', '国家级', '回本']
    const surfaces = [JSON.stringify(MANUFACTURING_CAPABILITY_GROUPS), block(techServiceSource, 'TECH-MANUFACTURING-SERVICES')]
    for (const text of surfaces) {
      for (const word of forbidden) {
        expect(text, `不应出现 ${word}`).not.toContain(word)
      }
    }
  })

  it('深色模式与窄屏：能力矩阵提供 data-theme=dark 覆盖与单列降级', () => {
    expect(techServiceSource).toContain("[data-theme='dark'] .tech-cap-card")
    expect(techServiceSource).toContain("[data-theme='dark'] .tech-cap-items li")
    expect(techServiceSource).toContain('.tech-cap-grid { grid-template-columns: 1fr; }')
  })

  it('首页场景清单补充 AI / 物联网 / 智能预警 / 定制选配场景', () => {
    for (const scene of ['AI 计划排产与产能仿真', '物联网数据联动与私有云部署', '智能实时预警与动态化产线', '轻量化选配与分级产线联动选配']) {
      expect(homeTechSource).toContain(`'${scene}'`)
    }
  })

  it('新增中文文案均补充英文词条', () => {
    const keys = [
      '四类核心能力：AI 赋能 · 物联网制造 · 智能化管理 · 定制化服务',
      '覆盖 AI 计划排产与仿真建模、设备联网与数据联动、实时预警与动态产线、轻量化与分级选配；点击「预约诊断」按对应业务类型提交需求',
      'AI 计划排产与产能仿真', '物联网数据联动与私有云部署', '智能实时预警与动态化产线', '轻量化选配与分级产线联动选配',
      ...MANUFACTURING_CAPABILITY_GROUPS.flatMap((g) => [g.label, g.desc, ...g.items.flatMap((i) => [i.label, i.desc])])
    ]
    for (const key of keys) {
      expect(i18nExtraSource, `缺少词条 ${key}`).toContain(`'${key}':`)
    }
  })
})