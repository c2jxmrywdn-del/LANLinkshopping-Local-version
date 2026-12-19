import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import {
  LINE_UPGRADE_BUSINESS_TYPES,
  MANUFACTURING_SERVICE_TYPES,
  normalizeBusinessTypeCode
} from '../../utils/techWorkOrder'
import homeTechSource from '../../components/techservice/HomeTechSolution.vue?raw'
import workOrderFormSource from '../../components/techservice/WorkOrderForm.vue?raw'
import supplierSectionSource from '../../components/techservice/SupplierDirectorySection.vue?raw'
import techServiceSource from '../techservice/TechService.vue?raw'
import techDemandsSource from '../techservice/TechDemands.vue?raw'
import supplierDirectorySource from './SupplierDirectory.vue?raw'
import i18nExtraSource from '../../i18n/zh-en-extra.js?raw'

const NEW_TYPES = [
  ['MES_DIAGNOSIS', '生产管理/MES 诊断'],
  ['PRODUCTION_PLANNING', '计划排产优化'],
  ['QUALITY_TRACEABILITY', '质量追溯体系建设'],
  ['EQUIPMENT_OEE', '设备联网与 OEE 提升'],
  ['SUPPLY_CHAIN_COLLAB', '供应链协同'],
  ['CARBON_CBAM', '碳数据/CBAM 合规辅导']
]

function block(source, name) {
  const start = source.indexOf(`<!-- ${name} -->`)
  const end = source.indexOf(`<!-- /${name} -->`)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end)
}

describe('B 端制造能力融入场景服务（产线升级 + 技术专利合并）：业务类型与诊断入口', () => {
  it('前后端业务类型枚举 6 个新编码/标签逐字一致，OTHER 保持最后', () => {
    // 以测试文件位置解析仓库根，避免依赖 vitest 的 cwd（从仓库根或 IDE 运行时也能找到后端枚举）
    const here = path.dirname(fileURLToPath(import.meta.url))
    const backendEnumPath = path.resolve(here, '../../../../backend/src/main/java/com/lanlink/shopping/module/techservice/domain/TechWorkOrderBusinessType.java')
    const backendEnum = fs.readFileSync(
      fs.existsSync(backendEnumPath) ? backendEnumPath : path.resolve(process.cwd(), '../backend/src/main/java/com/lanlink/shopping/module/techservice/domain/TechWorkOrderBusinessType.java'),
      'utf8'
    )
    for (const [code, label] of NEW_TYPES) {
      expect(LINE_UPGRADE_BUSINESS_TYPES.some((t) => t.value === code && t.label === label)).toBe(true)
      expect(backendEnum).toContain(`${code}("${label}")`)
      expect(MANUFACTURING_SERVICE_TYPES.some((t) => t.value === code && t.label === label)).toBe(true)
    }
    expect(LINE_UPGRADE_BUSINESS_TYPES).toHaveLength(14)
    expect(LINE_UPGRADE_BUSINESS_TYPES[LINE_UPGRADE_BUSINESS_TYPES.length - 1].value).toBe('OTHER')
    // 后端 OTHER 声明在 6 个新编码之后
    expect(backendEnum.indexOf('OTHER("其他")')).toBeGreaterThan(backendEnum.indexOf('CARBON_CBAM("碳数据/CBAM 合规辅导")'))
    expect(backendEnum.indexOf('MES_DIAGNOSIS("生产管理/MES 诊断")')).toBeGreaterThan(backendEnum.indexOf('MAINTENANCE("维保与售后陪跑")'))
  })

  it('normalizeBusinessTypeCode 仅接受已登记编码', () => {
    expect(normalizeBusinessTypeCode(' mes_diagnosis ')).toBe('MES_DIAGNOSIS')
    expect(normalizeBusinessTypeCode(['quality_traceability'])).toBe('QUALITY_TRACEABILITY')
    expect(normalizeBusinessTypeCode('NOT_A_TYPE')).toBe('')
    expect(normalizeBusinessTypeCode(undefined)).toBe('')
  })

  it('场景服务页含生产管理诊断区块、预设业务类型咨询与 ?type= 自动打开（原产线升级页已并入）', () => {
    expect(techServiceSource).toContain('生产管理与制造服务（先做诊断）')
    expect(techServiceSource).toContain('MANUFACTURING_SERVICE_TYPES')
    expect(techServiceSource).toContain('openConsult(item.value)')
    expect(techServiceSource).toContain('route.query.type')
    expect(techServiceSource).toContain('normalizeBusinessTypeCode(route.query.type)')
    expect(techServiceSource).toContain('router.replace')
    expect(techServiceSource).toContain('含生产管理/MES 与制造数字化诊断')
    expect(supplierSectionSource).toContain("emit('consult')")
    // 旧 LineUpgrade.vue 已删除，避免死代码
    const here = path.dirname(fileURLToPath(import.meta.url))
    expect(fs.existsSync(path.resolve(here, '../LineUpgrade.vue'))).toBe(false)
  })

  it('WorkOrderForm 支持 initialBusinessType 预选，HomeTechSolution 透传并保留登录 redirect', () => {
    expect(workOrderFormSource).toContain('initialBusinessType')
    expect(workOrderFormSource).toContain('normalizeBusinessTypeCode(props.initialBusinessType)')
    expect(homeTechSource).toContain(':initial-business-type="formPreset"')
    expect(homeTechSource).toContain('function consult(presetBusinessType)')
    expect(homeTechSource).toContain('/scenario?type=${code}')
    expect(homeTechSource).toContain('defineExpose({ consult })')
    expect(homeTechSource).toContain('生产管理/MES 落地诊断')
    expect(homeTechSource).toContain('计划排产与插单优化')
    expect(homeTechSource).toContain('质量追溯体系与批次追溯')
    expect(homeTechSource).toContain('设备联网与 OEE 提升')
  })

  it('场景服务页新增智能制造与生产管理服务区块（6 卡开咨询抽屉预选类型 + 七段 AI 服务链路），八大服务保持 8 卡', () => {
    const mfg = block(techServiceSource, 'TECH-MANUFACTURING-SERVICES')
    expect(mfg).toContain('智能制造与生产管理服务')
    expect(techServiceSource).toContain('MANUFACTURING_SERVICE_TYPES')
    expect(mfg).toContain('openConsult(card.value)')
    expect(mfg).toContain('AI SERVICE CHAIN')
    for (const step of ['需求诊断', '数据准备', '模型/知识', '智能应用', '服务交付', '运营迭代', '计费结算']) {
      expect(techServiceSource).toContain(`zh: '${step}'`)
    }
    expect(mfg).toContain('先规则后模型；AI 辅助决策、人工确认；数据归企业所有；按需开通、按效果验收')
    // 原八大服务保持不变
    expect(techServiceSource).toContain('八大服务，一条交付主线')
    const serviceCardsBlock = techServiceSource.slice(
      techServiceSource.indexOf('const SERVICE_CARDS = ['),
      techServiceSource.indexOf('const serviceCards = computed')
    )
    expect((serviceCardsBlock.match(/\bto:\s*'/g) || []).length).toBe(8)
  })

  it('深色模式：新增浅底区块提供 data-theme=dark 覆盖，避免白底浅字不可读', () => {
    expect(techServiceSource).toContain("[data-theme='dark'] .lu-diag")
    expect(techServiceSource).toContain("[data-theme='dark'] .lu-diag-card")
    expect(techServiceSource).toContain("[data-theme='dark'] .tech-chain")
    expect(techServiceSource).toContain("[data-theme='dark'] .tech-chain-step")
  })

  it('需求大厅行业扩展 3 项且保留原 6 项', () => {
    for (const ind of ['智能制造', '五金/机加', '注塑/塑料制品', '电子组装', '新材料', '电子信息', '新能源', '绿色低碳', '生物医药']) {
      expect(techDemandsSource).toContain(`'${ind}'`)
    }
  })

  it('后台服务标签 placeholder 给出制造类示例', () => {
    expect(supplierDirectorySource).toContain('如：五金/注塑/电子组装、MES、排产、OEE')
  })

  it('新增公开区块合规：不含价格/ROI/客户数/链主名称/国家级等承诺性表述', () => {
    const forbidden = ['万', '%', 'ROI', '赛力斯', '长安', '国家级', '回本']
    const surfaces = [
      block(techServiceSource, 'MANUFACTURING-SERVICES'),
      block(techServiceSource, 'TECH-MANUFACTURING-SERVICES'),
      JSON.stringify(MANUFACTURING_SERVICE_TYPES)
    ]
    for (const text of surfaces) {
      for (const word of forbidden) {
        expect(text, `不应出现 ${word}`).not.toContain(word)
      }
    }
  })

  it('新增中文文案均补充英文词条', () => {
    const keys = [
      ...NEW_TYPES.map(([, label]) => label),
      ...MANUFACTURING_SERVICE_TYPES.map((t) => t.desc),
      '生产管理与制造服务（先做诊断）',
      '面向中小制造企业的生产管理/MES、计划排产、质量追溯、设备联网与 OEE、供应链协同、碳数据/CBAM 合规辅导等技术服务；平台按业务类型匹配服务商并由专人陪跑，具体范围以现场诊断与合同约定为准',
      '先做诊断 →',
      '预约诊断 →',
      '智能制造与生产管理服务',
      'AI 服务链路：从需求诊断到计费结算的七段服务',
      '先规则后模型；AI 辅助决策、人工确认；数据归企业所有；按需开通、按效果验收',
      '需求诊断', '数据准备', '模型/知识', '智能应用', '服务交付', '运营迭代', '计费结算',
      '生产管理/MES 落地诊断', '计划排产与插单优化', '质量追溯体系与批次追溯',
      '五金/机加', '注塑/塑料制品', '电子组装',
      '逗号分隔，最多 8 个，每个不超过 20 字，如：五金/注塑/电子组装、MES、排产、OEE'
    ]
    for (const key of keys) {
      expect(i18nExtraSource, `缺少词条 ${key}`).toContain(`'${key}':`)
    }
  })
})
