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

// 智能制造能力矩阵：来自「厂小二」中小制造企业生产智能管理平台思维导图的四类能力（AI 赋能 / 物联网制造 / 智能化管理 / 定制化服务），
// 每类能力对应一个可预约诊断的业务类型，点击「预约诊断」打开需求抽屉并预选该类型
export const MANUFACTURING_CAPABILITY_GROUPS = Object.freeze([
  {
    key: 'AI',
    businessType: 'PRODUCTION_PLANNING',
    badge: 'AI ENABLEMENT',
    label: 'AI 赋能',
    labelEn: 'AI enablement',
    desc: 'AI 计划排产、仿真模拟、建模与画图，辅助排产、质检与工艺决策；先规则后模型，结果由人确认',
    descEn: 'AI scheduling, simulation, modeling and drawing assist scheduling, inspection and process decisions; rules first, models second, with human confirmation',
    items: [
      {
        label: 'AI 计划排产',
        labelEn: 'AI production scheduling',
        desc: '结合交期、产能负荷、插单与物料齐套，生成可执行的排产建议',
        descEn: 'Generate executable scheduling suggestions against due dates, capacity load, rush orders and material kitting'
      },
      {
        label: 'AI 仿真模拟',
        labelEn: 'AI simulation',
        desc: '产能与节拍仿真、插单预演与交期模拟，先看结果再排产',
        descEn: 'Capacity and takt simulation, rush-order rehearsal and delivery simulation before scheduling'
      },
      {
        label: 'AI 建模',
        labelEn: 'AI modeling',
        desc: '工艺参数与设备健康建模，为质量预测和预防性维护提供依据',
        descEn: 'Process parameter and equipment health modeling for quality prediction and preventive maintenance'
      },
      {
        label: 'AI 画图',
        labelEn: 'AI drawing',
        desc: '工艺图纸识别与质检图像辅助定位，减少人工比对',
        descEn: 'Process drawing recognition and inspection image localization to reduce manual comparison'
      }
    ]
  },
  {
    key: 'IOT',
    businessType: 'EQUIPMENT_OEE',
    badge: 'IOT MANUFACTURING',
    label: '物联网制造',
    labelEn: 'IoT manufacturing',
    desc: '设备与产线数据自动采集、联动和上云，异常主动上报，质量在线识别',
    descEn: 'Automatic collection, linkage and cloud storage of equipment and line data, proactive anomaly reporting and online quality recognition',
    items: [
      {
        label: '物联网数据联动',
        labelEn: 'IoT data linkage',
        desc: '设备、工位与工单数据统一接入，跨环节联动',
        descEn: 'Unified access to equipment, workstation and work-order data with cross-step linkage'
      },
      {
        label: '自动收集产线数据上私有云',
        labelEn: 'Automatic line data collection to private cloud',
        desc: '产线运行数据自动采集并汇聚至私有云，减少人工录入',
        descEn: 'Automatic collection of production line data into a private cloud, reducing manual entry'
      },
      {
        label: '部署私有云',
        labelEn: 'Private cloud deployment',
        desc: '数据留在企业侧，支持私有云部署与权限管控',
        descEn: 'Keep data on the enterprise side with private cloud deployment and access control'
      },
      {
        label: '产品质量智能识别',
        labelEn: 'Intelligent product quality recognition',
        desc: '在线图像识别与不良品标记，辅助质量判定',
        descEn: 'Online image recognition and defect marking to assist quality decisions'
      },
      {
        label: '设备异动主动上报',
        labelEn: 'Proactive equipment anomaly reporting',
        desc: '设备状态异常主动上报，缩短响应时间',
        descEn: 'Proactively report abnormal equipment states to shorten response time'
      }
    ]
  },
  {
    key: 'MANAGEMENT',
    businessType: 'MES_DIAGNOSIS',
    badge: 'INTELLIGENT MANAGEMENT',
    label: '智能化管理',
    labelEn: 'Intelligent management',
    desc: '以实时预警、动态产线与设备联网，把生产现场变成可看、可管、可追溯的实时看板',
    descEn: 'Turn the shop floor into a visible, manageable and traceable real-time board with live alerts, dynamic lines and connected equipment',
    items: [
      {
        label: '智能实时预警检测系统',
        labelEn: 'Real-time intelligent alert system',
        desc: '关键指标越过阈值即时预警，异常可定位',
        descEn: 'Instant alerts when key metrics cross thresholds, with locatable anomalies'
      },
      {
        label: '智能实时动态化产线',
        labelEn: 'Dynamic real-time production line',
        desc: '在制、进度与设备状态实时刷新，插单与异常一目了然',
        descEn: 'Real-time refresh of WIP, progress and equipment status so rush orders and anomalies are visible'
      },
      {
        label: '设备联网',
        labelEn: 'Equipment connectivity',
        desc: '设备状态、稼动与停机原因联网采集，为 OEE 改善提供数据',
        descEn: 'Networked collection of equipment status, utilization and downtime causes for OEE improvement'
      }
    ]
  },
  {
    key: 'CUSTOM',
    businessType: 'LINE_RETROFIT',
    badge: 'CUSTOMIZED SERVICE',
    label: '定制化服务',
    labelEn: 'Customized service',
    desc: '轻量化选配与分级产线联动选配，按现场场景组合能力，先适配再扩展',
    descEn: 'Lightweight and tiered line-linkage configuration: combine capabilities by on-site scenario, fit first then expand',
    items: [
      {
        label: '轻量化选配解决生产场景中的适配问题',
        labelEn: 'Lightweight configuration for production fit',
        desc: '围绕具体生产场景按需选配模块，降低一次性投入与实施周期',
        descEn: 'Select modules on demand for the specific production scenario to lower upfront cost and rollout time'
      },
      {
        label: '分级产线联动选配服务',
        labelEn: 'Tiered production-line linkage configuration',
        desc: '按产线自动化程度分级配置，逐步打通设备、产线与看板联动',
        descEn: 'Configure by automation level step by step to connect equipment, lines and dashboards'
      }
    ]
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
