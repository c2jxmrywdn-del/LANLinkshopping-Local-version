export const LINE_UPGRADE_BUSINESS_TYPES = Object.freeze([
  { value: 'LINE_RETROFIT', label: '产线升级改造' },
  { value: 'AUTOMATION', label: '自动化/智能化改造' },
  { value: 'PROCESS_OPTIMIZATION', label: '工艺参数与节拍优化' },
  { value: 'QUALITY_YIELD', label: '质量与良品率提升' },
  { value: 'EQUIPMENT_SELECTION', label: '设备选型与产线规划' },
  { value: 'COMMISSIONING', label: '调试/验收/中试' },
  { value: 'MAINTENANCE', label: '维保与售后陪跑' },
  { value: 'MES_DIAGNOSIS', label: '生产管理/MES 诊断' },
  { value: 'PRODUCTION_PLANNING', label: '计划排产优化' },
  { value: 'QUALITY_TRACEABILITY', label: '质量追溯体系建设' },
  { value: 'EQUIPMENT_OEE', label: '设备联网与 OEE 提升' },
  { value: 'SUPPLY_CHAIN_COLLAB', label: '供应链协同' },
  { value: 'CARBON_CBAM', label: '碳数据/CBAM 合规辅导' },
  { value: 'OTHER', label: '其他' }
])

// 生产管理与制造服务（先做诊断）：对应后端新增的 6 个业务类型，供产线升级页与技术服务页复用
export const MANUFACTURING_SERVICE_TYPES = Object.freeze([
  {
    value: 'MES_DIAGNOSIS',
    label: '生产管理/MES 诊断',
    labelEn: 'Production Management / MES Diagnosis',
    desc: '梳理工单、报工、工序流转与在制品管理现状，明确生产管理/MES 的落地范围与优先级',
    descEn: 'Review work orders, reporting, routing and WIP management, and define the scope and priorities for production management/MES rollout'
  },
  {
    value: 'PRODUCTION_PLANNING',
    label: '计划排产优化',
    labelEn: 'Production Planning & Scheduling Optimization',
    desc: '围绕交期、产能负荷、插单与物料齐套，优化排产规则与协同流程',
    descEn: 'Optimize scheduling rules and collaboration around due dates, capacity load, rush orders and material kitting'
  },
  {
    value: 'QUALITY_TRACEABILITY',
    label: '质量追溯体系建设',
    labelEn: 'Quality Traceability System',
    desc: '从首件、巡检到不良品与批次追溯，建立可查可验的质量记录体系',
    descEn: 'Build a verifiable quality record system from first-article and patrol inspection to defect and batch traceability'
  },
  {
    value: 'EQUIPMENT_OEE',
    label: '设备联网与 OEE 提升',
    labelEn: 'Equipment Connectivity & OEE Improvement',
    desc: '梳理设备联网、点检保养与停机原因，提升设备综合效率（OEE）',
    descEn: 'Review equipment connectivity, inspection/maintenance and downtime causes to improve overall equipment effectiveness (OEE)'
  },
  {
    value: 'SUPPLY_CHAIN_COLLAB',
    label: '供应链协同',
    labelEn: 'Supply Chain Collaboration',
    desc: '打通采购、库存齐套与供应商对账协同，减少缺料与信息等待',
    descEn: 'Connect procurement, inventory kitting and supplier reconciliation to reduce shortages and information delays'
  },
  {
    value: 'CARBON_CBAM',
    label: '碳数据/CBAM 合规辅导',
    labelEn: 'Carbon Data / CBAM Compliance Coaching',
    desc: '梳理能耗、工艺与批次数据，为碳核算与 CBAM 合规准备可追溯的数据基础',
    descEn: 'Structure energy, process and batch data to build a traceable foundation for carbon accounting and CBAM compliance'
  }
])

/** 规范化业务类型编码：仅接受已登记编码，非法或空值返回空串 */
export function normalizeBusinessTypeCode(code) {
  const raw = Array.isArray(code) ? code[0] : code
  const normalized = String(raw || '').trim().toUpperCase()
  if (!normalized) return ''
  return LINE_UPGRADE_BUSINESS_TYPES.some((item) => item.value === normalized) ? normalized : ''
}

export const LINE_UPGRADE_STATUS_OPTIONS = Object.freeze([
  { value: 'SUBMITTED', label: '已提交' },
  { value: 'PUBLISHED', label: '待接单' },
  { value: 'DISPATCHED', label: '平台已派单' },
  { value: 'CLAIMED', label: '已接单（旧）' },
  { value: 'IN_PROGRESS', label: '对接中' },
  { value: 'ACCEPTED', label: '已完成' },
  { value: 'CANCELLED', label: '已撤回' }
])

const BUSINESS_TYPE_LABELS = Object.fromEntries(
  LINE_UPGRADE_BUSINESS_TYPES.map((item) => [item.value, item.label])
)
const STATUS_LABELS = Object.fromEntries(
  LINE_UPGRADE_STATUS_OPTIONS.map((item) => [item.value, item.label])
)

export function businessTypeLabel(code) {
  return BUSINESS_TYPE_LABELS[code] || BUSINESS_TYPE_LABELS.OTHER
}

export function lineUpgradeStatusLabel(code) {
  return STATUS_LABELS[code] || code || '未知'
}
