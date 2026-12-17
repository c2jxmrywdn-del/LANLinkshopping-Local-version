export const LINE_UPGRADE_BUSINESS_TYPES = Object.freeze([
  { value: 'LINE_RETROFIT', label: '产线升级改造' },
  { value: 'AUTOMATION', label: '自动化/智能化改造' },
  { value: 'PROCESS_OPTIMIZATION', label: '工艺参数与节拍优化' },
  { value: 'QUALITY_YIELD', label: '质量与良品率提升' },
  { value: 'EQUIPMENT_SELECTION', label: '设备选型与产线规划' },
  { value: 'COMMISSIONING', label: '调试/验收/中试' },
  { value: 'MAINTENANCE', label: '维保与售后陪跑' },
  { value: 'OTHER', label: '其他' }
])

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
