/**
 * 汽车工厂数字孪生 1:1 布局基准。
 *
 * 单位：米。坐标系：X 东西向，Z 南北向，Y 高度。
 * 参考主流整车工厂四大工艺布局：冲压 → 焊装 → 涂装 → 总装，
 * 并补充物流仓储与能源配套，形成完整厂区。
 */
export const PLANT = {
  id: 'plant',
  name: 'LANLink 汽车智慧工厂',
  nameEn: 'LANLink Automotive Smart Plant',
  width: 560,
  depth: 360,
  areaM2: 201600,
  bounds: { minX: -280, maxX: 280, minZ: -180, maxZ: 180 },
  designJph: 60,
  shiftHours: 8,
  annualCapacity: 120000,
  scaleNote: '1:1 米制建模；厂区 560m × 360m',
  reference: '冲压—焊装—涂装—总装四大工艺，双线并行，设计节拍 60 JPH',
}

export const WORKSHOPS = [
  {
    id: 'stamping',
    kind: 'production',
    stage: 'stamping',
    name: '冲压车间',
    nameEn: 'Stamping Workshop',
    short: '冲压',
    x: -180,
    z: -75,
    width: 140,
    depth: 80,
    height: 15,
    color: 0x2563eb,
    accent: 0x60a5fa,
    designJph: 60,
    lineIds: ['stamping-a', 'stamping-b'],
    description: '双线开卷落料与四序压力机，承担车身覆盖件和结构件冲压。',
  },
  {
    id: 'welding',
    kind: 'production',
    stage: 'welding',
    name: '焊装车间',
    nameEn: 'Welding Workshop',
    short: '焊装',
    x: -25,
    z: -75,
    width: 150,
    depth: 80,
    height: 17,
    color: 0x0ea5e9,
    accent: 0x38bdf8,
    designJph: 60,
    lineIds: ['welding-a', 'welding-b'],
    description: '双线点焊机器人集群与定位夹具，完成白车身总成焊接。',
  },
  {
    id: 'paint',
    kind: 'production',
    stage: 'paint',
    name: '涂装车间',
    nameEn: 'Paint Workshop',
    short: '涂装',
    x: 130,
    z: -75,
    width: 130,
    depth: 80,
    height: 18,
    color: 0x7c3aed,
    accent: 0xa78bfa,
    designJph: 60,
    lineIds: ['paint-a', 'paint-b'],
    description: '密闭喷房、喷涂机器人与烘干固化线，完成电泳、面漆与清漆工艺。',
  },
  {
    id: 'assembly',
    kind: 'production',
    stage: 'assembly',
    name: '总装车间',
    nameEn: 'Final Assembly Workshop',
    short: '总装',
    x: 55,
    z: 80,
    width: 270,
    depth: 90,
    height: 19,
    color: 0x059669,
    accent: 0x34d399,
    designJph: 60,
    lineIds: ['assembly-a', 'assembly-b'],
    description: '双线滑板输送与总装机器人，完成内饰、底盘、轮胎与整车下线检测。',
  },
  {
    id: 'logistics',
    kind: 'support',
    stage: null,
    name: '物流仓储中心',
    nameEn: 'Logistics Center',
    short: '物流',
    x: 235,
    z: 80,
    width: 80,
    depth: 90,
    height: 13,
    color: 0xb45309,
    accent: 0xfbbf24,
    designJph: 0,
    lineIds: [],
    description: '立体库、零部件配送与成品发运，支撑双线准时化生产。',
  },
  {
    id: 'energy',
    kind: 'support',
    stage: null,
    name: '能源动力中心',
    nameEn: 'Energy Center',
    short: '能源',
    x: -205,
    z: 80,
    width: 90,
    depth: 60,
    height: 10,
    color: 0x0f766e,
    accent: 0x2dd4bf,
    designJph: 0,
    lineIds: [],
    description: '变配电、空压站、循环水与冷却塔，为四大工艺提供公用动力。',
  },
]

export const LINES = [
  {
    id: 'stamping-a',
    workshopId: 'stamping',
    stage: 'stamping',
    name: '冲压 A 线',
    nameEn: 'Stamping Line A',
    short: 'A',
    x: -180,
    z: -95,
    length: 118,
    width: 12,
    targetJph: 30,
    baseAvailability: 0.965,
    basePerformance: 0.975,
    baseQuality: 0.993,
    color: 0x38bdf8,
  },
  {
    id: 'stamping-b',
    workshopId: 'stamping',
    stage: 'stamping',
    name: '冲压 B 线',
    nameEn: 'Stamping Line B',
    short: 'B',
    x: -180,
    z: -57,
    length: 118,
    width: 12,
    targetJph: 30,
    baseAvailability: 0.958,
    basePerformance: 0.972,
    baseQuality: 0.992,
    color: 0x38bdf8,
  },
  {
    id: 'welding-a',
    workshopId: 'welding',
    stage: 'welding',
    name: '焊装 A 线',
    nameEn: 'Welding Line A',
    short: 'A',
    x: -25,
    z: -95,
    length: 126,
    width: 13,
    targetJph: 30,
    baseAvailability: 0.955,
    basePerformance: 0.965,
    baseQuality: 0.991,
    color: 0x22d3ee,
  },
  {
    id: 'welding-b',
    workshopId: 'welding',
    stage: 'welding',
    name: '焊装 B 线',
    nameEn: 'Welding Line B',
    short: 'B',
    x: -25,
    z: -57,
    length: 126,
    width: 13,
    targetJph: 30,
    baseAvailability: 0.95,
    basePerformance: 0.962,
    baseQuality: 0.99,
    color: 0x22d3ee,
  },
  {
    id: 'paint-a',
    workshopId: 'paint',
    stage: 'paint',
    name: '涂装 A 线',
    nameEn: 'Paint Line A',
    short: 'A',
    x: 130,
    z: -95,
    length: 104,
    width: 13,
    targetJph: 30,
    baseAvailability: 0.935,
    basePerformance: 0.958,
    baseQuality: 0.986,
    color: 0xa78bfa,
  },
  {
    id: 'paint-b',
    workshopId: 'paint',
    stage: 'paint',
    name: '涂装 B 线',
    nameEn: 'Paint Line B',
    short: 'B',
    x: 130,
    z: -57,
    length: 104,
    width: 13,
    targetJph: 30,
    baseAvailability: 0.928,
    basePerformance: 0.955,
    baseQuality: 0.985,
    color: 0xa78bfa,
  },
  {
    id: 'assembly-a',
    workshopId: 'assembly',
    stage: 'assembly',
    name: '总装 A 线',
    nameEn: 'Assembly Line A',
    short: 'A',
    x: 55,
    z: 60,
    length: 240,
    width: 15,
    targetJph: 30,
    baseAvailability: 0.962,
    basePerformance: 0.972,
    baseQuality: 0.994,
    color: 0x34d399,
  },
  {
    id: 'assembly-b',
    workshopId: 'assembly',
    stage: 'assembly',
    name: '总装 B 线',
    nameEn: 'Assembly Line B',
    short: 'B',
    x: 55,
    z: 100,
    length: 240,
    width: 15,
    targetJph: 30,
    baseAvailability: 0.955,
    basePerformance: 0.968,
    baseQuality: 0.993,
    color: 0x34d399,
  },
]

const METRIC_TEMPLATES = {
  feeder: [
    { key: 'temperature', label: '轴承温度', labelEn: 'Bearing temp', unit: '°C', base: 46, amp: 2.1, freq: 0.55, decimals: 1 },
    { key: 'vibration', label: '振动', labelEn: 'Vibration', unit: 'mm/s', base: 1.4, amp: 0.3, freq: 0.95, decimals: 2 },
    { key: 'current', label: '主电机电流', labelEn: 'Motor current', unit: 'A', base: 16.5, amp: 1.6, freq: 0.72, decimals: 1 },
    { key: 'pressure', label: '液压压力', labelEn: 'Hydraulic pressure', unit: 'MPa', base: 0.62, amp: 0.03, freq: 0.44, decimals: 2 },
  ],
  press: [
    { key: 'temperature', label: '液压油温', labelEn: 'Oil temp', unit: '°C', base: 54, amp: 2.8, freq: 0.48, decimals: 1 },
    { key: 'vibration', label: '机身振动', labelEn: 'Frame vibration', unit: 'mm/s', base: 2.3, amp: 0.42, freq: 0.88, decimals: 2 },
    { key: 'current', label: '主电机电流', labelEn: 'Motor current', unit: 'A', base: 26.4, amp: 2.2, freq: 0.63, decimals: 1 },
    { key: 'pressure', label: '滑块压力', labelEn: 'Slide pressure', unit: 'MPa', base: 0.68, amp: 0.04, freq: 0.5, decimals: 2 },
  ],
  robot: [
    { key: 'temperature', label: '本体温度', labelEn: 'Body temp', unit: '°C', base: 51, amp: 2.4, freq: 0.67, decimals: 1 },
    { key: 'vibration', label: '关节振动', labelEn: 'Joint vibration', unit: 'mm/s', base: 1.7, amp: 0.32, freq: 1.02, decimals: 2 },
    { key: 'current', label: '伺服电流', labelEn: 'Servo current', unit: 'A', base: 9.8, amp: 1.3, freq: 0.83, decimals: 1 },
    { key: 'pressure', label: '气源压力', labelEn: 'Air pressure', unit: 'MPa', base: 0.52, amp: 0.03, freq: 0.46, decimals: 2 },
  ],
  agv: [
    { key: 'temperature', label: '电池温度', labelEn: 'Battery temp', unit: '°C', base: 34, amp: 1.8, freq: 0.35, decimals: 1 },
    { key: 'vibration', label: '底盘振动', labelEn: 'Chassis vibration', unit: 'mm/s', base: 1.1, amp: 0.22, freq: 0.78, decimals: 2 },
    { key: 'current', label: '驱动电流', labelEn: 'Drive current', unit: 'A', base: 12.6, amp: 1.4, freq: 0.62, decimals: 1 },
    { key: 'pressure', label: '举升压力', labelEn: 'Lift pressure', unit: 'MPa', base: 0.38, amp: 0.03, freq: 0.4, decimals: 2 },
  ],
  crane: [
    { key: 'temperature', label: '电机温度', labelEn: 'Motor temp', unit: '°C', base: 42, amp: 2.0, freq: 0.4, decimals: 1 },
    { key: 'vibration', label: '运行振动', labelEn: 'Run vibration', unit: 'mm/s', base: 1.6, amp: 0.3, freq: 0.72, decimals: 2 },
    { key: 'current', label: '起升电流', labelEn: 'Hoist current', unit: 'A', base: 18.2, amp: 1.8, freq: 0.55, decimals: 1 },
    { key: 'pressure', label: '制动压力', labelEn: 'Brake pressure', unit: 'MPa', base: 0.56, amp: 0.03, freq: 0.36, decimals: 2 },
  ],
  cooling: [
    { key: 'temperature', label: '出水温度', labelEn: 'Outlet temp', unit: '°C', base: 29, amp: 1.3, freq: 0.32, decimals: 1 },
    { key: 'vibration', label: '风机振动', labelEn: 'Fan vibration', unit: 'mm/s', base: 1.9, amp: 0.35, freq: 0.68, decimals: 2 },
    { key: 'current', label: '风机电流', labelEn: 'Fan current', unit: 'A', base: 21.5, amp: 1.5, freq: 0.48, decimals: 1 },
    { key: 'pressure', label: '循环水压', labelEn: 'Water pressure', unit: 'MPa', base: 0.45, amp: 0.025, freq: 0.3, decimals: 2 },
  ],
}

const STEPS = {
  feeder: ['卷料上料', '矫平', '送料', '剪切'],
  press: ['上料定位', '滑块下行', '保压成型', '回程出件'],
  spot: ['等待车身', '抓取焊钳', '定位焊点', '点焊作业', '焊缝检测', '复位待机'],
  spray: ['工件识别', '预清洁', '喷涂作业', '膜厚检测', '复位'],
  assembly: ['取件', '对位', '拧紧装配', '扭矩复核', '复位'],
  agv: ['装料', '路径行驶', '对接卸料', '返回充电'],
  crane: ['挂钩', '起吊', '横移', '落位'],
  cooling: ['循环水泵', '冷却塔风机', '换热'],
}

function device(spec) {
  const metrics = (METRIC_TEMPLATES[spec.metricKind || spec.kind] || METRIC_TEMPLATES.robot).map((item) => ({ ...item }))
  return {
    lineId: null,
    workshopId: null,
    cycleSec: 60,
    motion: {},
    steps: STEPS[spec.stepKind || spec.kind] || STEPS.robot,
    metrics,
    healthBase: 96,
    baseCycles: 1200,
    baseRuntimeHours: 1280,
    ...spec,
  }
}

const stampingDevices = LINES.filter((line) => line.workshopId === 'stamping').flatMap((line) => {
  const base = line.x - line.length / 2
  const prefix = line.short
  const devices = [
    device({
      id: `${line.id}-feeder`,
      lineId: line.id,
      workshopId: 'stamping',
      name: `${prefix} 线开卷落料机`,
      nameEn: `${prefix} line coil feeder`,
      typeLabel: '开卷落料',
      typeLabelEn: 'Coil feeder',
      kind: 'feeder',
      // 开卷落料机布置在线首皮带机架西端外侧（偏航 0、落地 FLOOR_Y=0.675m）：maxX=3.39 → 右沿精确在机架西端 base-0.05m，出料面 0.675+0.73=1.405m 与皮带等高
      x: base - 3.44,
      z: line.z,
      cycleSec: 28,
      motion: { speed: '18 m/min', width: '1850 mm', thickness: '0.8-2.5 mm', repeatability: '±0.15 mm' },
    }),
  ]
  for (let i = 0; i < 4; i += 1) {
    devices.push(device({
      id: `${line.id}-press-${i + 1}`,
      lineId: line.id,
      workshopId: 'stamping',
      name: `${prefix} 线 ${i + 1}# 压力机`,
      nameEn: `${prefix} line press #${i + 1}`,
      typeLabel: '伺服压力机',
      typeLabelEn: 'Servo press',
      kind: 'press',
      x: base + 31 + i * 25,
      z: line.z,
      cycleSec: 24 + i * 2,
      motion: { tonnage: `${2200 + i * 100} t`, stroke: '320 mm', speed: '18 spm', repeatability: '±0.02 mm' },
      ...(line.id === 'stamping-a' && i === 2
        ? {
            warning: {
              status: 'warning',
              health: 84.1,
              message: '液压油温偏高，已进入关注队列',
              penalty: 0.015,
              metricOffset: { temperature: 8.5 },
            },
          }
        : {}),
    }))
  }
  return devices
})

const weldingDevices = LINES.filter((line) => line.workshopId === 'welding').flatMap((line) => {
  const base = line.x - line.length / 2
  const prefix = line.short
  // 机器人底座位于输送线侧旁（线宽 13m 时机架半宽 4.03m，中心距 6.0m → 底座内缘距机架 0.42m），伸臂可达车身侧围
  const sideOffset = line.width / 2 - 0.5
  return Array.from({ length: 6 }, (_, i) => device({
    id: `${line.id}-robot-${i + 1}`,
    lineId: line.id,
    workshopId: 'welding',
    name: `${prefix} 线 ${i + 1}# 点焊机器人`,
    nameEn: `${prefix} line spot robot #${i + 1}`,
    typeLabel: '点焊机器人',
    typeLabelEn: 'Spot welding robot',
    kind: 'robot',
    stepKind: 'spot',
    x: base + 15 + i * 19,
    z: line.z + (i % 2 === 0 ? -1 : 1) * sideOffset,
    cycleSec: 32 + (i % 3) * 2,
    motion: { axes: 6, speed: '180°/s', payload: '165 kg', repeatability: '±0.05 mm', reach: '2.65 m' },
    ...(line.id === 'welding-b' && i === 5
      ? {
          warning: {
            status: 'fault',
            health: 62.4,
            message: '焊钳压力不足，等待维修处理',
            penalty: 0.06,
            metricOffset: { pressure: -0.18, current: 2.6 },
          },
        }
      : line.id === 'welding-b' && i === 3
        ? {
            warning: {
              status: 'warning',
              health: 78.6,
              message: '焊枪冷却水温偏高',
              penalty: 0.02,
              metricOffset: { temperature: 9.2 },
            },
          }
        : {}),
  }))
})

const paintDevices = LINES.filter((line) => line.workshopId === 'paint').flatMap((line) => {
  const base = line.x - line.length / 2
  const prefix = line.short
  // 喷房内两侧工位：线宽 13m 时机架半宽 4.03m，中心距 5.9m → 底座内缘距机架 0.32m，且位于喷房内
  const sideOffset = line.width / 2 - 0.6
  return Array.from({ length: 3 }, (_, i) => device({
    id: `${line.id}-robot-${i + 1}`,
    lineId: line.id,
    workshopId: 'paint',
    name: `${prefix} 线 ${i + 1}# 喷涂机器人`,
    nameEn: `${prefix} line spray robot #${i + 1}`,
    typeLabel: '喷涂机器人',
    typeLabelEn: 'Spray robot',
    kind: 'robot',
    stepKind: 'spray',
    x: base + 18 + i * 34,
    z: line.z + (i % 2 === 0 ? -1 : 1) * sideOffset,
    cycleSec: 44 + i * 3,
    motion: { axes: 6, speed: '1.2 m/s', flow: '420 ml/min', pressure: '0.45 MPa', repeatability: '±0.08 mm' },
    ...(line.id === 'paint-a' && i === 1
      ? {
          warning: {
            status: 'warning',
            health: 81.6,
            message: '雾化器压力波动，建议检查供漆阀',
            penalty: 0.03,
            metricOffset: { pressure: -0.07, vibration: 0.4 },
          },
        }
      : {}),
  }))
})

const assemblyDevices = LINES.filter((line) => line.workshopId === 'assembly').flatMap((line) => {
  const base = line.x - line.length / 2
  const prefix = line.short
  // 总装线宽 15m 时机架半宽 4.65m，中心距 6.5m → 底座内缘距机架 0.3m
  const sideOffset = line.width / 2 - 1.0
  const devices = Array.from({ length: 4 }, (_, i) => device({
    id: `${line.id}-robot-${i + 1}`,
    lineId: line.id,
    workshopId: 'assembly',
    name: `${prefix} 线 ${i + 1}# 总装机器人`,
    nameEn: `${prefix} line assembly robot #${i + 1}`,
    typeLabel: '总装机器人',
    typeLabelEn: 'Assembly robot',
    kind: 'robot',
    stepKind: 'assembly',
    x: base + 35 + i * 55,
    z: line.z + (i % 2 === 0 ? -1 : 1) * sideOffset,
    cycleSec: 38 + i * 2,
    motion: { axes: 6, speed: '200°/s', payload: '210 kg', repeatability: '±0.06 mm', reach: '2.8 m' },
  }))
  devices.push(device({
    id: `${line.id}-agv`,
    lineId: line.id,
    workshopId: 'assembly',
    name: `${prefix} 线 AGV 转运车`,
    nameEn: `${prefix} line AGV`,
    typeLabel: 'AGV 转运车',
    typeLabelEn: 'AGV',
    kind: 'agv',
    x: base + 220,
    z: line.z + line.width / 2 + 2.0,
    cycleSec: 76,
    motion: { load: '1.2 t', speed: '1.5 m/s', battery: '78%', navigation: 'SLAM' },
    ...(line.id === 'assembly-b'
      ? {
          warning: {
            status: 'warning',
            health: 76.2,
            message: 'AGV 电量低于 25%，请安排回充',
            penalty: 0.02,
            metricOffset: { temperature: 4.2 },
          },
        }
      : {}),
  }))
  return devices
})

const supportDevices = [
  device({
    id: 'logistics-crane-1',
    workshopId: 'logistics',
    name: '物流 1# 行车',
    nameEn: 'Logistics crane #1',
    typeLabel: '仓储行车',
    typeLabelEn: 'Warehouse crane',
    kind: 'crane',
    x: 220,
    z: 80,
    cycleSec: 88,
    motion: { load: '5 t', span: '22 m', speed: '32 m/min', control: 'PLC' },
  }),
  device({
    id: 'logistics-crane-2',
    workshopId: 'logistics',
    name: '物流 2# 行车',
    nameEn: 'Logistics crane #2',
    typeLabel: '仓储行车',
    typeLabelEn: 'Warehouse crane',
    kind: 'crane',
    x: 255,
    z: 80,
    cycleSec: 92,
    motion: { load: '5 t', span: '22 m', speed: '32 m/min', control: 'PLC' },
  }),
  device({
    id: 'energy-cooling-1',
    workshopId: 'energy',
    name: '能源 1# 冷却塔',
    nameEn: 'Energy cooling tower #1',
    typeLabel: '冷却塔',
    typeLabelEn: 'Cooling tower',
    kind: 'cooling',
    x: -232,
    z: 76,
    cycleSec: 120,
    motion: { flow: '320 m³/h', fan: '7.5 kW', waterTemp: '29 °C', loop: '闭式循环' },
  }),
  device({
    id: 'energy-cooling-2',
    workshopId: 'energy',
    name: '能源 2# 冷却塔',
    nameEn: 'Energy cooling tower #2',
    typeLabel: '冷却塔',
    typeLabelEn: 'Cooling tower',
    kind: 'cooling',
    x: -205,
    z: 76,
    cycleSec: 120,
    motion: { flow: '320 m³/h', fan: '7.5 kW', waterTemp: '29 °C', loop: '闭式循环' },
  }),
]

export const DEVICES = [...stampingDevices, ...weldingDevices, ...paintDevices, ...assemblyDevices, ...supportDevices]
  .map((item, index) => ({
    ...item,
    index,
    phase: (index * 0.137) % 1,
    status: item.warning?.status || 'running',
    health: item.warning?.health ?? item.healthBase,
    penalty: item.warning?.penalty ?? 0,
    exception: item.warning?.message || '',
    warning: item.warning || null,
    baseCycles: 1200 + index * 86,
    baseRuntimeHours: 1280 + index * 27,
  }))

for (const line of LINES) {
  line.deviceIds = DEVICES.filter((item) => item.lineId === line.id).map((item) => item.id)
  line.cycleSec = 3600 / line.targetJph
}

for (const workshop of WORKSHOPS) {
  workshop.lineIds = LINES.filter((line) => line.workshopId === workshop.id).map((line) => line.id)
  workshop.deviceIds = DEVICES.filter((item) => item.workshopId === workshop.id).map((item) => item.id)
}

export const WORKSHOP_BY_ID = Object.fromEntries(WORKSHOPS.map((item) => [item.id, item]))
export const LINE_BY_ID = Object.fromEntries(LINES.map((item) => [item.id, item]))
export const DEVICE_BY_ID = Object.fromEntries(DEVICES.map((item) => [item.id, item]))

// 同步输送线上各产线的工位容量（线上在制车身/板料数，与 3D 槽位数严格一致）
export const LINE_WIP_SLOTS = Object.freeze({ stamping: 5, welding: 8, paint: 6, assembly: 10 })

export const PRODUCTION_STAGES = [
  { id: 'stamping', label: '冲压', labelEn: 'Stamping', buffer: 'stampingOut', bufferCap: 180 },
  { id: 'welding', label: '焊装', labelEn: 'Welding', buffer: 'weldingOut', bufferCap: 180 },
  { id: 'paint', label: '涂装', labelEn: 'Paint', buffer: 'paintOut', bufferCap: 180 },
  { id: 'assembly', label: '总装', labelEn: 'Assembly', buffer: 'finished', bufferCap: 0 },
]

export const STATUS_COLORS = {
  running: 0x22c55e,
  warning: 0xf59e0b,
  fault: 0xef4444,
  idle: 0x64748b,
}

export const STATUS_LABELS = {
  running: { zh: '运行中', en: 'Running' },
  warning: { zh: '需关注', en: 'Attention' },
  fault: { zh: '故障', en: 'Fault' },
  idle: { zh: '待机', en: 'Idle' },
}
