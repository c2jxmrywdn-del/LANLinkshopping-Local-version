/**
 * 产线间高联动接驳与跨工艺物流布局（单一数据源，供仿真器、Three.js 场景与防穿模测试共同使用）。
 *
 * 坐标与高度契约（米，Three.js 世界坐标，Y 向上）：
 *  - 车间地坪 Y = 0.675m；产线皮带顶面 Y = 1.405m；
 *  - RGV 台车 Turntable 辊筒顶面本地 Y = 0.73m → 落地 0.675 后台面顶面恰为 1.405m；
 *  - 跨线接驳：6 台 RGV 台车沿 Z 向轨道在各自源线侧 zSrc 与合流位 zMerge 之间往复（A 车区间 [-95,-76]、B 车区间 [-57,-76] 内部互不重叠）；
 *    台车停稳于 zMerge 后（Link 3 先回转 90° 使车身长轴对齐连廊流向），物料沿 +X 从台车中心推到连廊中心线，再沿连廊流向 flowDir 连续输送至下游缓存站。
 *  - 连廊中心线、缓存站、墙面门洞均由同一配置推导，确保穿墙必走门洞净空、物料入罩回收时整体位于外罩包络内。
 */
import { LINES, LINE_BY_ID, WORKSHOPS } from './factoryTwinModel.js'

export const FLOOR_Y = 0.675
export const BELT_TOP_Y = 1.405

// 与 Blender shuttle_rgv 实测包围盒一致（测试比对 manifest）
export const SHUTTLE_DIMS = Object.freeze({
  rootY: FLOOR_Y,
  halfX: 1.45,      // 含轮轴/安全触边的最大 X 半宽（manifest 实测 1.4425 向上取整）
  halfZ: 1.51,      // 最大 Z 半长（manifest 实测 1.51）
  deckHalfX: 1.20,
  deckHalfZ: 1.50,
  deckTopLocalY: 0.73,
})

// 与 Blender manifest.json 实测包围盒一致（单元测试逐一比对）
export const PART_MODEL_DIMS = Object.freeze({
  stamped_panel: { halfX: 1.2, halfZ: 0.93, height: 0.297, maxAbsX: 1.2 },
  weld_frame: { halfX: 2.125, halfZ: 0.94, height: 1.585, maxAbsX: 2.125 },
  car_shell: { halfX: 2.38, halfZ: 0.972, height: 1.502, maxAbsX: 2.38 },
  car_vehicle: { halfX: 2.4, halfZ: 1.155, height: 1.581, maxAbsX: 2.4 },
})

export function lineBeltXBounds(line) {
  const halfBelt = (line.length - 1.6) / 2
  return { west: line.x - halfBelt, east: line.x + halfBelt, frameWest: line.x - line.length / 2, frameEast: line.x + line.length / 2 }
}

function makeLink(cfg) {
  const partDim = PART_MODEL_DIMS[cfg.partKey]
  const flow = cfg.flowDir // 单位向量：Links 1/2 为 (1,0)，Link 3 为 (0,1)
  const pushDir = { x: 1, z: 0 } // 台车统一沿 +X 方向把物料推上连廊
  const pushDist = cfg.xLink - cfg.xTrack // 横向推送距离（Links 1/2 连廊就在推料线上 pushDist = 0）

  // 物料在推送/连廊段航向固定为 targetYaw（长轴沿连廊 flowDir），推送与连廊段速度恒等于 ls.beltSpeed
  const targetYaw = flow.x === 1 ? 0 : flow.z === 1 ? -Math.PI / 2 : Math.PI / 2
  const partHalfAlongX = flow.x !== 0 ? partDim.maxAbsX : partDim.halfZ // 推送方向（+X）上物料半尺寸
  const sLeave = SHUTTLE_DIMS.halfX + partHalfAlongX + 0.28 // 物料 X 后缘距台车中心达 (1.45+0.28)=1.73m 时彻底离车并落在固定承载面上

  const origin = { x: cfg.xLink, z: cfg.zMerge } // 进入连廊主段的原点（物料横推到 xLink 后即以此为中心沿 flowDir 前进）
  const pointAtMain = (extra) => ({
    x: origin.x + flow.x * extra,
    z: origin.z + flow.z * extra,
  })

  // 统一连续位置函数：横推弧坐标 s ∈ [0, ∞)
  //   s ∈ [0, pushDist]：从台车中心 (xTrack, zMerge) 沿 +X 平移到 (xLink, zMerge)
  //   s ≥ pushDist     ：从 (xLink, zMerge) 沿连廊方向 flow 前进 (s - pushDist)
  const pointAtPushS = (s) => {
    if (s <= pushDist) return { x: cfg.xTrack + s, z: cfg.zMerge, yaw: targetYaw }
    return { ...pointAtMain(s - pushDist), yaw: targetYaw }
  }

  const hoodFlowLen = partDim.maxAbsX * 2 + 2.2 // 沿物流方向外廓长（两端各留 1.1m）
  const hoodCrossWid = partDim.halfZ * 2 + 3.2   // 垂直物流方向外廓宽（两侧各留 1.6m）
  const hoodHeight = 4.6
  // 主段里程 mainS = push 后的连廊里程 = s - pushDist；sHide 对应主段里程 mainHideS
  const mainHideS = cfg.hoodCenterMainS
  const sHide = pushDist + mainHideS

  // 连廊皮带几何范围（沿主段里程 mainS 从 beltStartMainS 铺到 beltEndMainS）
  const beltStartMainS = flow.x !== 0 ? (SHUTTLE_DIMS.halfX + 0.08) : -1.35
  const beltEndMainS = mainHideS + hoodFlowLen * 0.22

  // 横向固定过渡辊床（仅在 pushDist > 0 时存在；填补台车右沿与连廊皮带之间的缝隙，X 严格在台车外包络之外）
  const crossTable = pushDist > 0.5
    ? {
        xStart: cfg.xTrack + SHUTTLE_DIMS.halfX + 0.06,
        xEnd: cfg.xLink - 1.15,
        zMin: cfg.zMerge - 1.35,
        zMax: cfg.zMerge + 1.35,
        topY: BELT_TOP_Y,
      }
    : null

  // 源线尾固定衔接辊道（X 终点严格小于台车左沿 6cm，与台车永不重叠）
  const extByLine = cfg.shuttles.map((sh) => {
    const line = LINE_BY_ID[sh.sourceLineId]
    const bounds = lineBeltXBounds(line)
    const xStart = bounds.frameEast + 0.05
    const xEnd = cfg.xTrack - SHUTTLE_DIMS.halfX - 0.06
    return {
      lineId: line.id,
      z: line.z,
      xStart,
      xEnd,
      width: 2.4,
      centerX: (xStart + xEnd) / 2,
      lengthX: Math.max(0.2, xEnd - xStart),
      pickupStartX: (xStart + xEnd) / 2, // 从固定衔接辊道中心起步滑入台车，全程有支撑面
    }
  })

  const doorways = cfg.doorways.map((d, idx) => ({
    id: `${cfg.id}-door-${idx + 1}`,
    linkId: cfg.id,
    workshopId: d.workshopId,
    side: d.side,
    center: d.center,
    width: d.width,
    topY: 5.5,
    wallCoordinate: d.wallCoordinate,
  }))

  return {
    ...cfg,
    flow,
    pushDir,
    pushDist,
    targetYaw,
    partHalfAlongX,
    sLeave,
    sHide,
    mainHideS,
    origin,
    pointAtPushS,
    pointAtMain,
    partHeight: partDim.height,
    partHalfFlowLen: partDim.maxAbsX,
    hood: {
      center: pointAtMain(mainHideS),
      flowAxis: flow.x !== 0 ? 'x' : 'z',
      flowLength: hoodFlowLen,
      crossWidth: hoodCrossWid,
      height: hoodHeight,
      baseY: FLOOR_Y,
      wallThickness: 0.25,
    },
    belt: {
      startMainS: beltStartMainS,
      endMainS: beltEndMainS,
      width: 2.3,
      topY: BELT_TOP_Y,
      guardOffset: 1.42, // 侧护栏立柱距连廊中心线偏移（内缘 1.36m，大于物料半宽+0.4m）
      guardStartMainS: flow.x !== 0 ? beltStartMainS : 3.4, // 连廊 3 前段为回转/横推区，护栏立柱后移避开扫掠包络
      canopyClearY: 4.35, // 防雨廊架顶梁下沿（高于物料顶与推送包络）
    },
    crossTable,
    extByLine,
    doorways,
  }
}

const RAW_LINKS = [
  {
    id: 'link-stamping-welding',
    name: '冲压 → 焊装 物流连廊',
    nameEn: 'Stamping to Welding Link',
    fromStage: 'stamping',
    toStage: 'welding',
    fromWorkshopId: 'stamping',
    toWorkshopId: 'welding',
    partKey: 'stamped_panel',
    flowDir: { x: 1, z: 0 },
    needsTurn: false,
    xTrack: -117.6,
    xLink: -117.6, // pushDist = 0
    zMerge: -76,
    hoodCenterMainS: 25.8, // 外罩中心 X = -117.6 + 25.8 = -91.8m
    baseBeltSpeed: 1.55,
    shuttles: [
      { id: 'shuttle-stamp-a', name: '冲压 A 线跨线接驳台车', nameEn: 'Stamping A Shuttle', sourceLineId: 'stamping-a', zSrc: -95, zMerge: -76, phaseOffset: 0 },
      { id: 'shuttle-stamp-b', name: '冲压 B 线跨线接驳台车', nameEn: 'Stamping B Shuttle', sourceLineId: 'stamping-b', zSrc: -57, zMerge: -76, phaseOffset: 0.5 },
    ],
    doorways: [
      { workshopId: 'stamping', side: 'east', center: -76, width: 6.4, wallCoordinate: -110 },
      { workshopId: 'welding', side: 'west', center: -76, width: 6.4, wallCoordinate: -100 },
    ],
  },
  {
    id: 'link-welding-paint',
    name: '焊装 → 涂装 物流连廊',
    nameEn: 'Welding to Paint Link',
    fromStage: 'welding',
    toStage: 'paint',
    fromWorkshopId: 'welding',
    toWorkshopId: 'paint',
    partKey: 'weld_frame',
    flowDir: { x: 1, z: 0 },
    needsTurn: false,
    xTrack: 42.4,
    xLink: 42.4,
    zMerge: -76,
    hoodCenterMainS: 31.0, // 外罩中心 X = 42.4 + 31.0 = 73.4m
    baseBeltSpeed: 1.55,
    shuttles: [
      { id: 'shuttle-weld-a', name: '焊装 A 线跨线接驳台车', nameEn: 'Welding A Shuttle', sourceLineId: 'welding-a', zSrc: -95, zMerge: -76, phaseOffset: 0 },
      { id: 'shuttle-weld-b', name: '焊装 B 线跨线接驳台车', nameEn: 'Welding B Shuttle', sourceLineId: 'welding-b', zSrc: -57, zMerge: -76, phaseOffset: 0.5 },
    ],
    doorways: [
      { workshopId: 'welding', side: 'east', center: -76, width: 6.4, wallCoordinate: 50 },
      { workshopId: 'paint', side: 'west', center: -76, width: 6.4, wallCoordinate: 65 },
    ],
  },
  {
    id: 'link-paint-assembly',
    name: '涂装 → 总装 物流连廊',
    nameEn: 'Paint to Assembly Link',
    fromStage: 'paint',
    toStage: 'assembly',
    fromWorkshopId: 'paint',
    toWorkshopId: 'assembly',
    partKey: 'car_shell',
    flowDir: { x: 0, z: 1 }, // 沿 +Z 向南进入总装
    needsTurn: true, // 台车回转 90° 使车身长轴对齐 +Z 后，再横向推上 xLink=187.2 的南北向连廊
    xTrack: 184.05,
    xLink: 187.8, // pushDist = 3.75m：使台车载荷/回转扫掠最大 X (186.61m) 小于皮带物料最小 X (186.83m)，水平包络硬隔离
    zMerge: -76,
    hoodCenterMainS: 124.0, // 外罩中心 Z = -76 + 124.0 = 48.0m
    baseBeltSpeed: 1.7,
    shuttles: [
      { id: 'shuttle-paint-a', name: '涂装 A 线跨线接驳台车', nameEn: 'Paint A Shuttle', sourceLineId: 'paint-a', zSrc: -95, zMerge: -76, phaseOffset: 0 },
      { id: 'shuttle-paint-b', name: '涂装 B 线跨线接驳台车', nameEn: 'Paint B Shuttle', sourceLineId: 'paint-b', zSrc: -57, zMerge: -76, phaseOffset: 0.5 },
    ],
    doorways: [
      { workshopId: 'paint', side: 'south', center: 187.8, width: 5.6, wallCoordinate: -35 },
      { workshopId: 'assembly', side: 'north', center: 187.75, width: 3.05, wallCoordinate: 35 },
    ],
  },
]

export const TRANSFER_LINKS = Object.freeze(RAW_LINKS.map(makeLink))
export const TRANSFER_LINK_BY_ID = Object.freeze(Object.fromEntries(TRANSFER_LINKS.map((l) => [l.id, l])))

export function buildDoorwayIndex(links = TRANSFER_LINKS) {
  const index = Object.fromEntries(WORKSHOPS.map((w) => [w.id, { east: [], west: [], north: [], south: [] }]))
  for (const link of links) {
    for (const d of link.doorways) index[d.workshopId][d.side].push(d)
  }
  return index
}

export const DOORWAY_INDEX = buildDoorwayIndex()

/**
 * 墙面分段计算（真实门洞开洞）：
 * 返回 [{ start, end, y0, y1, center, span, centerY, heightY }]（start/end 沿墙走向坐标，y0/y1 为相对车间地坪高度偏移）。
 */
export function wallSegmentsForOpenings(wallLength, height, openings = [], floorBase = FLOOR_Y) {
  const minC = -wallLength / 2
  const maxC = wallLength / 2
  // openings.center 传入的是世界坐标（沿墙走向），统一转成墙局部坐标在调用方处理，此处按局部坐标入参约定
  const sorted = [...openings].sort((a, b) => a.center - b.center)
  const segs = []
  let cursor = minC
  for (const op of sorted) {
    const lo = Math.max(minC, op.center - op.width / 2)
    const hi = Math.min(maxC, op.center + op.width / 2)
    if (lo > cursor + 0.05) segs.push({ start: cursor, end: lo, y0: 0, y1: height })
    const topLocal = Math.min(height, op.topY - floorBase)
    if (topLocal < height - 0.05 && hi > lo) {
      segs.push({ start: lo, end: hi, y0: topLocal, y1: height })
    }
    cursor = Math.max(cursor, hi)
  }
  if (maxC > cursor + 0.05) segs.push({ start: cursor, end: maxC, y0: 0, y1: height })
  return segs.map((s) => ({
    ...s,
    center: (s.start + s.end) / 2,
    span: s.end - s.start,
    centerY: floorBase + (s.y0 + s.y1) / 2,
    heightY: s.y1 - s.y0,
  }))
}

function buildStadiumLoop(id, name, nameEn, cx, cz, halfStraight, radius) {
  const straight = halfStraight * 2
  const arc = Math.PI * radius
  const totalLength = straight * 2 + arc * 2
  function pointAt(sRaw) {
    const s = ((sRaw % totalLength) + totalLength) % totalLength
    if (s < straight) {
      return { x: cx - halfStraight + s, z: cz - radius, yaw: 0 }
    }
    const s2 = s - straight
    if (s2 < arc) {
      const ang = -Math.PI / 2 + (s2 / radius)
      const x = cx + halfStraight + Math.cos(ang) * radius
      const z = cz + Math.sin(ang) * radius
      const tx = -Math.sin(ang)
      const tz = Math.cos(ang)
      return { x, z, yaw: Math.atan2(-tz, tx) }
    }
    const s3 = s2 - arc
    if (s3 < straight) {
      return { x: cx + halfStraight - s3, z: cz + radius, yaw: Math.PI }
    }
    const s4 = s3 - straight
    const ang = Math.PI / 2 + (s4 / radius)
    const x = cx - halfStraight + Math.cos(ang) * radius
    const z = cz + Math.sin(ang) * radius
    const tx = -Math.sin(ang)
    const tz = Math.cos(ang)
    return { x, z, yaw: Math.atan2(-tz, tx) }
  }
  return { id, name, nameEn, cx, cz, halfStraight, radius, totalLength, pointAt }
}

// 北环：z=-128 跑道，最南到 z≈-122.5，距车间北墙外表面 -115.45 有 ≥5m 净空，距北环路 -145 有 ≥9m 净空
// 南环：z=137 跑道，最北到 z≈131.5，距总装南墙/防撞柱 ≥3.2m，最南到 z≈142.5 距南环路 145 有余量
export const AGV_LOOPS = Object.freeze([
  buildStadiumLoop('agv-loop-north', '北侧跨厂配送环线', 'North Inter-plant AGV Loop', -25, -128, 175, 5.5),
  buildStadiumLoop('agv-loop-south', '南侧成品协同环线', 'South Assembly AGV Loop', -10, 137, 110, 5.5),
])

export const AGV_FLEET = Object.freeze([
  { id: 'agv-milk-n1', loopId: 'agv-loop-north', name: '厂际配送 AGV 1#', nameEn: 'Milk-run AGV #1', offsetS: 0 },
  { id: 'agv-milk-n2', loopId: 'agv-loop-north', name: '厂际配送 AGV 2#', nameEn: 'Milk-run AGV #2', offsetS: 0.5 },
  { id: 'agv-milk-s1', loopId: 'agv-loop-south', name: '总装协同 AGV 3#', nameEn: 'Assembly AGV #3', offsetS: 0.2 },
  { id: 'agv-milk-s2', loopId: 'agv-loop-south', name: '总装协同 AGV 4#', nameEn: 'Assembly AGV #4', offsetS: 0.7 },
])

export { LINES, WORKSHOPS }

// ==================== 端头上下料棚 / 设备安装 / 皮带贴图共用纯几何契约（场景与测试同源） ====================

/**
 * 线首（isTail=false）/ 线尾（isTail=true）上下料棚构件盒列表（lineGroup 局部坐标，cy 为相对地坪参考的世界 Y）。
 * 约束：
 *  - 内侧开口与线首/线尾裁剪面精确对齐，使回绕工件 100% 处于被裁掉区域；
 *  - 侧墙内面严格在线体侧梁/胶条/灯带外侧，涂装线尾棚额外避让烘干炉顶板与侧壁；
 *  - 侧墙底面贴地坪 FLOOR_Y，顶盖底面高于线体附件（涂装线尾棚高于烘干炉顶板 5.425m）；
 *  - 防撞立柱位于侧墙外侧且纵向位于朝向线内的棚口之外，不碰侧墙/侧梁/胶条/控制柜。
 */
export function endHoodBoxes(line, isTail) {
  const half = line.length / 2
  const xMin = isTail ? half - 5.2 : -half - 1.0
  const xMax = isTail ? half - 0.5 : -half + 5.0 // 内侧开口对齐裁剪面：线首棚内口 -L/2+5.0（xMax），线尾棚内口 +L/2-5.2（xMin）
  const lenH = xMax - xMin
  const cxH = (xMin + xMax) / 2
  const wallTh = 0.24
  const mouthX = isTail ? xMin : xMax // 朝向线内可见工件来向的开口端

  // 涂装线尾棚与烘干炉 X 范围 [half - L*0.2 - 1.7, half - 1.3] 相交时，外扩到炉顶板外侧并抬高顶盖至炉顶之上
  const ovenLen = line.length * 0.2
  const ovenMinX = half - ovenLen - 1.7
  const ovenMaxX = half - 1.3
  const overlapsOvenX = line.stage === 'paint' && xMax > ovenMinX && xMin < ovenMaxX

  const innerHalfZ = overlapsOvenX ? Math.max(line.width * 0.32 + 0.3, 5.3) : line.width * 0.32 + 0.3
  const wallH = overlapsOvenX ? 5.0 : 4.8 // FLOOR_Y+wallH 为顶盖下沿（涂装避让时 5.675 > 炉顶 5.425）

  const boxes = [
    { kind: 'sideWall', side: -1, w: lenH, h: wallH, d: wallTh, cx: cxH, cy: FLOOR_Y + wallH / 2, cz: -(innerHalfZ + wallTh / 2) },
    { kind: 'sideWall', side: 1, w: lenH, h: wallH, d: wallTh, cx: cxH, cy: FLOOR_Y + wallH / 2, cz: innerHalfZ + wallTh / 2 },
    { kind: 'roof', w: lenH, h: 0.24, d: (innerHalfZ + wallTh) * 2, cx: cxH, cy: FLOOR_Y + wallH + 0.12, cz: 0 },
    { kind: 'roofStrip', w: lenH * 0.6, h: 0.08, d: 0.12, cx: cxH, cy: FLOOR_Y + wallH + 0.24 + 0.04, cz: innerHalfZ },
  ]
  // 立柱朝向线内方向（线首朝 +X，线尾朝 -X），位于侧墙纵向范围之外 5cm、横向位于侧墙外表面之外 5cm
  const dirIn = isTail ? -1 : 1
  for (const sz of [-1, 1]) {
    boxes.push({
      kind: 'bollard',
      side: sz,
      w: 0.22,
      h: 3.9,
      d: 0.22,
      cx: mouthX + dirIn * 0.16,
      cy: FLOOR_Y + 1.95,
      cz: sz * (innerHalfZ + wallTh + 0.16),
    })
  }
  return boxes.map((b) => ({
    ...b,
    minX: b.cx - b.w / 2, maxX: b.cx + b.w / 2,
    minY: b.cy - b.h / 2, maxY: b.cy + b.h / 2,
    minZ: b.cz - b.d / 2, maxZ: b.cz + b.d / 2,
  }))
}

/**
 * 非机器人线边/跨线设备安装高度与偏航（场景与测试同源）：
 *  - feeder：落地 FLOOR_Y（0.675m），出料导板本地 0.73m → 世界 1.405m 与皮带面精确等高；偏航 0（无旋转侵入机架）。
 *  - press：跨皮带门式压力机偏航固定 0，避免混凝土底座旋转后侵入机架主箱与侧梁。
 */
export function deviceMountTransform(device) {
  const baseRot = (device.index % 5) * 0.16 - 0.25
  if (device.kind === 'feeder') return { floorY: FLOOR_Y, rotationY: 0 }
  if (device.kind === 'press') return { floorY: FLOOR_Y, rotationY: 0 }
  if (device.kind === 'cooling') return { floorY: 0.65, rotationY: baseRot }
  return { floorY: FLOOR_Y, rotationY: baseRot }
}

/** 主线皮带贴图 offset.x（含 repeat.x，保证带面纹理世界位移 = Δphase * spanX） */
export function beltTextureOffsetForPhase(phase, spanX, beltPlaneLen, repeatX) {
  const rx = repeatX || 1
  const raw = -(phase * spanX * rx) / beltPlaneLen
  return raw - Math.floor(raw)
}

/** 连廊皮带贴图 offset.x（含 repeat.x，保证带面纹理世界位移 = ΔbeltMileage） */
export function beltTextureOffsetForMileage(mileage, beltPlaneLen, repeatX) {
  const rx = repeatX || 1
  const raw = -(mileage * rx) / beltPlaneLen
  return raw - Math.floor(raw)
}

/** 从渲染中的 offset.x 反算带面纹理特征世界位置（对纹理周期 texPeriodLen = beltPlaneLen/repeatX 取模意义下精确） */
export function beltTextureSurfaceWorldX(offsetX, repeatX, beltPlaneLen) {
  return -(offsetX / (repeatX || 1)) * beltPlaneLen
}
