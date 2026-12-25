/**
 * 汽车工厂数字孪生：线间联动与防穿模专项验收测试（测试工程师独占文件）。
 *
 * 覆盖范围：
 *  A. Blender 原型清单与尺寸契约（manifest.json 与布局常量对齐）
 *  B. 机械臂全相位防穿模（点焊 / 喷涂 / 装配三工况，各 200 个相位点）
 *  C. 压力机滑块行程防穿模（滑块下模面与立柱净距）
 *  D. 跨线接驳与连廊联动（1.5h 预热 + 2h 故障注入长时仿真 + 180s 恢复活性 + 快照对账 + 暂停/倍速）
 *  E. 室外 AGV 环线安全（路径 1000 采样点避开建筑外扩区、同环线车辆间距 > 10m）
 *  F. 门洞墙体分段（返回墙段与门洞净开口零相交）
 *
 * 仅 import 纯数据 / 纯几何 / 仿真 / 运动学模块，不依赖 Three.js 场景或 Vue 组件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, beforeAll } from 'vitest'
import { FactoryTwinSimulator } from './factoryTwinSimulation.js'
import {
  TRANSFER_LINKS,
  TRANSFER_LINK_BY_ID,
  SHUTTLE_DIMS,
  PART_MODEL_DIMS,
  FLOOR_Y,
  BELT_TOP_Y,
  AGV_LOOPS,
  wallSegmentsForOpenings,
} from '../data/factoryTransferLayout.js'
import { WORKSHOPS } from '../data/factoryTwinModel.js'
import {
  obb3dOverlaps,
  obb3dSeparation,
  segmentIntersectsAabb,
  segmentToAabbDistance,
} from './geometryCollision.js'
import { solveRobotPoseForPhase, robotLinkPoints } from '../three/robotKinematics.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const manifestPath = path.resolve(here, '../../public/models/factory/manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))

const ROBOT_FLOOR_WORLD_Y = 0.675 // 机器人底座落地高度（与 robotKinematics ROBOT_FLOOR_Y 一致）
const PUSH_FAULT_LINES = ['stamping-a', 'paint-a']

function partObb(p) {
  const d = PART_MODEL_DIMS[p.partKey]
  return {
    x: p.x,
    z: p.z,
    halfX: d.maxAbsX,
    halfZ: d.halfZ,
    minY: p.y,
    maxY: p.y + d.height,
    yaw: p.yaw,
  }
}

function shuttleObb(s) {
  return {
    x: s.xTrack,
    z: s.z,
    halfX: SHUTTLE_DIMS.halfX,
    halfZ: SHUTTLE_DIMS.halfZ,
    minY: 0.675,
    maxY: 1.405,
    yaw: 0,
  }
}

/** 物料 OBB 的世界 XZ 轴对齐包围范围（含 yaw 旋转投影） */
function partWorldXzBounds(p, box = partObb(p)) {
  const cos = Math.abs(Math.cos(box.yaw || 0))
  const sin = Math.abs(Math.sin(box.yaw || 0))
  const extX = cos * box.halfX + sin * box.halfZ
  const extZ = sin * box.halfX + cos * box.halfZ
  return { minX: box.x - extX, maxX: box.x + extX, minZ: box.z - extZ, maxZ: box.z + extZ }
}

/** 工作车间墙体外廓矩形（外扩 margin） */
function workshopExpandedRect(w, margin = 2.2) {
  return {
    minX: w.x - w.width / 2 - margin,
    maxX: w.x + w.width / 2 + margin,
    minZ: w.z - w.depth / 2 - margin,
    maxZ: w.z + w.depth / 2 + margin,
  }
}

function pointInStrictRect(x, z, r) {
  return x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ
}

// ============================================================================
// A. Blender 原型清单与尺寸契约
// ============================================================================
describe('A. Blender 原型清单与尺寸契约', () => {
  const REQUIRED_KEYS = [
    'robot_arm',
    'servo_press',
    'coil_feeder',
    'agv_carrier',
    'shuttle_rgv',
    'car_vehicle',
    'car_shell',
    'weld_frame',
    'stamped_panel',
  ]

  it('9 个原型 key 全部存在，三角面数均在 (200, 6500) 内，minThree[1] ≈ 0（误差 ≤ 0.005）', () => {
    expect(REQUIRED_KEYS).toHaveLength(9)
    expect(manifest.assets).toBeTruthy()
    expect(Object.keys(manifest.assets)).toHaveLength(9)
    for (const key of REQUIRED_KEYS) {
      const asset = manifest.assets[key]
      expect(asset, `manifest.assets 缺少 ${key}`).toBeTruthy()
      expect(asset.triangles, `${key} 面数下限`).toBeGreaterThan(200)
      expect(asset.triangles, `${key} 面数上限`).toBeLessThan(6500)
      expect(Array.isArray(asset.minThree) && asset.minThree.length === 3).toBe(true)
      expect(Math.abs(asset.minThree[1]), `${key} minThree[1]=${asset.minThree[1]} 未落地`).toBeLessThanOrEqual(0.005)
    }
  })

  it('工具伸出长度、压力机参数与台车台面高度满足几何契约', () => {
    const kin = manifest.kinematics
    expect(kin).toBeTruthy()
    for (const kind of ['spot', 'spray', 'assembly']) {
      const len = kin.toolTipsFromWrist?.[kind]
      expect(typeof len, `toolTipsFromWrist.${kind} 应为数值`).toBe('number')
      expect(len, `toolTipsFromWrist.${kind} 下限`).toBeGreaterThanOrEqual(1.75)
      expect(len, `toolTipsFromWrist.${kind} 上限`).toBeLessThanOrEqual(1.95)
    }
    expect(kin.pressRamBottomOffsetY).toBeCloseTo(-1.0, 6)
    expect(kin.pressRamBaseY).toBeCloseTo(3.15, 6)
    expect(kin.shuttleDeckTopLocalY).toBeCloseTo(0.73, 6)
    expect(SHUTTLE_DIMS.deckTopLocalY).toBeCloseTo(kin.shuttleDeckTopLocalY, 9)
    // 0.675（落地）+ 0.73（台面本地高）= 1.405（皮带顶面），与布局常量精确对齐
    expect(FLOOR_Y).toBe(0.675)
    expect(BELT_TOP_Y).toBe(1.405)
    expect(SHUTTLE_DIMS.rootY).toBe(FLOOR_Y)
    expect(FLOOR_Y + kin.shuttleDeckTopLocalY).toBeCloseTo(BELT_TOP_Y, 9)
    expect(FLOOR_Y + SHUTTLE_DIMS.deckTopLocalY).toBeCloseTo(BELT_TOP_Y, 9)
  })
})

// ============================================================================
// B. 机械臂全相位防穿模
// ============================================================================
describe('B. 机械臂全相位防穿模', () => {
  const CASES = [
    {
      kind: 'spot',
      sideOffset: 6.0,
      carHalfW: 0.94,
      workHeight: 1.585,
      toolLength: manifest.kinematics.toolTipsFromWrist.spot,
    },
    {
      kind: 'spray',
      sideOffset: 5.9,
      carHalfW: 0.967,
      workHeight: 1.5,
      toolLength: manifest.kinematics.toolTipsFromWrist.spray,
    },
    {
      kind: 'assembly',
      sideOffset: 6.5,
      carHalfW: 1.155,
      workHeight: 1.58,
      toolLength: manifest.kinematics.toolTipsFromWrist.assembly,
    },
  ]

  it.each(CASES)('$kind 工况 200 个相位点：clamped=false，工具段不穿工件，各连杆净距达标', (cfg) => {
    expect(typeof segmentIntersectsAabb).toBe('function')
    expect(typeof segmentToAabbDistance).toBe('function')

    const workAabb = {
      minX: -5,
      maxX: 5,
      minY: 1.405,
      maxY: 1.405 + cfg.workHeight,
      minZ: -cfg.carHalfW,
      maxZ: cfg.carHalfW,
    }
    const beltAabb = { minX: -10, maxX: 10, minY: 0.675, maxY: 1.45, minZ: -3.85, maxZ: 3.85 }
    const toWorld = (p) => [p[0], p[1] + ROBOT_FLOOR_WORLD_Y, cfg.sideOffset - p[2]]

    let minToolWork = Infinity
    let minArmWork = Infinity
    let minAnyBelt = Infinity

    for (let i = 0; i < 200; i += 1) {
      const phase = i / 200 // [0, 1) 均匀 200 点
      const tag = `${cfg.kind} phase=${phase.toFixed(4)}`
      const pose = solveRobotPoseForPhase(phase, cfg.kind, cfg.sideOffset, cfg.carHalfW, cfg.toolLength)
      expect(pose.clamped, `${tag} IK 不应截断`).toBe(false)

      const pts = robotLinkPoints(pose, cfg.toolLength)
      const shoulder = toWorld(pts.shoulder)
      const elbow = toWorld(pts.elbow)
      const wrist = toWorld(pts.wrist)
      const tip = toWorld(pts.tip)

      // 工具段（腕 → 尖）距工件
      expect(segmentIntersectsAabb(wrist, tip, workAabb), `${tag} 工具段穿入工件`).toBe(false)
      const dToolWork = segmentToAabbDistance(wrist, tip, workAabb)
      expect(dToolWork, `${tag} 工具段距工件 ${dToolWork.toFixed(4)}m < 0.04m`).toBeGreaterThanOrEqual(0.04)
      minToolWork = Math.min(minToolWork, dToolWork)

      // 大臂（肩 → 肘）、小臂（肘 → 腕）距工件 ≥ 0.3m
      const dUpperWork = segmentToAabbDistance(shoulder, elbow, workAabb)
      const dForeWork = segmentToAabbDistance(elbow, wrist, workAabb)
      expect(dUpperWork, `${tag} 大臂距工件 ${dUpperWork.toFixed(4)}m`).toBeGreaterThanOrEqual(0.3)
      expect(dForeWork, `${tag} 小臂距工件 ${dForeWork.toFixed(4)}m`).toBeGreaterThanOrEqual(0.3)
      minArmWork = Math.min(minArmWork, dUpperWork, dForeWork)

      // 三段连杆距皮带机架 AABB 均 ≥ 0.3m
      const dUpperBelt = segmentToAabbDistance(shoulder, elbow, beltAabb)
      const dForeBelt = segmentToAabbDistance(elbow, wrist, beltAabb)
      const dToolBelt = segmentToAabbDistance(wrist, tip, beltAabb)
      expect(dUpperBelt, `${tag} 大臂距皮带 ${dUpperBelt.toFixed(4)}m`).toBeGreaterThanOrEqual(0.3)
      expect(dForeBelt, `${tag} 小臂距皮带 ${dForeBelt.toFixed(4)}m`).toBeGreaterThanOrEqual(0.3)
      expect(dToolBelt, `${tag} 工具段距皮带 ${dToolBelt.toFixed(4)}m`).toBeGreaterThanOrEqual(0.3)
      minAnyBelt = Math.min(minAnyBelt, dUpperBelt, dForeBelt, dToolBelt)
    }

    expect(minToolWork).toBeGreaterThanOrEqual(0.04)
    expect(minArmWork).toBeGreaterThanOrEqual(0.3)
    expect(minAnyBelt).toBeGreaterThanOrEqual(0.3)
  })
})

// ============================================================================
// C. 压力机滑块行程防穿模
// ============================================================================
describe('C. 压力机滑块行程防穿模', () => {
  it('PRESS_STROKE=0.95 全行程内滑块下模面高于皮带与冲压件，且立柱内缘避开皮带机架', () => {
    const kin = manifest.kinematics
    const PRESS_STROKE = 0.95
    const partTopY = 1.405 + 0.298 // 冲压件顶面
    const beltSafeMinY = 1.405 + 0.3 // 高于皮带面至少 0.3m
    const partSafeMinY = partTopY + 0.1 // 高于冲压件顶面至少 0.1m

    let minRamBottomY = Infinity
    let minPress = 1
    for (let i = 0; i <= 200; i += 1) {
      const press = i / 200 // press ∈ [0, 1]
      const ramBaseY = kin.pressRamBaseY - press * PRESS_STROKE
      const ramBottomWorldY = FLOOR_Y + ramBaseY + kin.pressRamBottomOffsetY
      if (ramBottomWorldY < minRamBottomY) {
        minRamBottomY = ramBottomWorldY
        minPress = press
      }
      expect(ramBottomWorldY, `press=${press} 滑块下模面低于皮带安全线`).toBeGreaterThanOrEqual(beltSafeMinY)
      expect(ramBottomWorldY - partTopY, `press=${press} 滑块距冲压件顶面净距不足`).toBeGreaterThanOrEqual(0.1)
    }
    // 最低点（下死点 press=1）复核
    expect(minPress).toBeCloseTo(1, 9)
    expect(minRamBottomY).toBeGreaterThanOrEqual(beltSafeMinY)
    expect(minRamBottomY).toBeGreaterThanOrEqual(partSafeMinY)
    // 立柱内缘避开皮带机架外沿 3.85m ≥ 0.2m 净空
    const columnInnerZ = kin.pressColumnZ - kin.pressColumnRadius
    expect(columnInnerZ).toBeGreaterThanOrEqual(3.85 + 0.2)
  })
})

// ============================================================================
// D. 跨线接驳与连廊联动（真实仿真长时运行 + 故障注入 + 暂停/倍速）
// ============================================================================
describe('D. 跨线接驳与连廊联动', () => {
  let sim
  let report

  // 确定性故障窗口（单位：2h 长时运行内的仿真秒），覆盖单线故障、双线并发故障与恢复切换
  const FAULT_WINDOWS = [
    { lineId: 'stamping-a', from: 300, to: 400 },
    { lineId: 'paint-a', from: 1500, to: 1650 },
    { lineId: 'stamping-a', from: 3000, to: 3150 },
    { lineId: 'paint-a', from: 3050, to: 3220 },
    { lineId: 'stamping-a', from: 5000, to: 5110 },
    { lineId: 'paint-a', from: 5400, to: 5520 },
  ]

  beforeAll(() => {
    sim = new FactoryTwinSimulator({ seed: 20261111, warmupHours: 1.5 })
    report = {
      cyclesAtStart: Object.fromEntries(sim.shuttles.map((s) => [s.id, s.cycles])),
      faultStepCount: 0,
      faultRestoredRunningChecks: 0,
      partOverlapViolations: 0,
      partOverlapFirst: [],
      partMinSeparation: Infinity,
      partShuttleViolations: 0,
      partShuttleFirst: [],
      partShuttleChecks: 0,
      minShuttleZGap: Infinity,
      shuttleGapViolations: 0,
      doorwaySlabCrossings: 0,
      doorwayViolations: 0,
      doorwayFirst: [],
      minDoorMargin: Infinity,
      hideViolations: 0,
      hideFirst: [],
      inTransitFieldMismatches: 0,
      snapshotChecks: 0,
      snapshotMismatches: [],
      snapshotFleetMismatches: 0,
    }

    const record = (arr, msg) => {
      if (arr.length < 10) arr.push(msg)
    }

    // 对当前 sim 状态执行全部空间/互锁不变量检查（供 2h 主运行与 180s 恢复共用）
    const checkInvariants = (label) => {
      const parts = sim.transferParts
      const boxes = parts.map(partObb)
      const shuttles = sim.shuttles.map((s) => ({ s, box: shuttleObb(s) }))

      for (let i = 0; i < parts.length; i += 1) {
        const p = parts[i]
        const cfg = TRANSFER_LINK_BY_ID[p.linkId]
        const a = boxes[i]

        // 1) 同 linkId 任意两件物料 OBB 不相交
        for (let j = i + 1; j < parts.length; j += 1) {
          if (parts[j].linkId !== p.linkId) continue
          const b = boxes[j]
          if (obb3dOverlaps(a, b, 0)) {
            report.partOverlapViolations += 1
            record(report.partOverlapFirst, `${label} ${p.id}(${p.mode},s=${p.s.toFixed(2)}) 与 ${parts[j].id}(${parts[j].mode},s=${parts[j].s.toFixed(2)}) 在 ${p.linkId} 重叠`)
          } else {
            const sep = obb3dSeparation(a, b)
            if (sep < report.partMinSeparation) report.partMinSeparation = sep
          }
        }

        // 2) 物料与所有非承载它的台车 OBB 不相交
        for (const { s, box } of shuttles) {
          if (s.id === p.shuttleId || s.carryingPartId === p.id) continue
          report.partShuttleChecks += 1
          if (obb3dOverlaps(a, box, 0)) {
            report.partShuttleViolations += 1
            record(report.partShuttleFirst, `${label} 物料 ${p.id}(${p.mode}) 与非承载台车 ${s.id}(z=${s.z.toFixed(3)}) 重叠`)
          }
        }

        // 3) 穿门洞检查：XZ 包围范围跨 doorway 墙面 slab（±0.45）时，沿墙走向严格落在净开口内
        const bnd = partWorldXzBounds(p, a)
        for (const d of cfg.doorways) {
          const isEastWest = d.side === 'east' || d.side === 'west'
          const crossesSlab = isEastWest
            ? bnd.maxX > d.wallCoordinate - 0.45 && bnd.minX < d.wallCoordinate + 0.45
            : bnd.maxZ > d.wallCoordinate - 0.45 && bnd.minZ < d.wallCoordinate + 0.45
          if (!crossesSlab) continue
          report.doorwaySlabCrossings += 1
          const lo = d.center - d.width / 2
          const hi = d.center + d.width / 2
          const minAlong = isEastWest ? bnd.minZ : bnd.minX
          const maxAlong = isEastWest ? bnd.maxZ : bnd.maxX
          const margin = Math.min(minAlong - lo, hi - maxAlong)
          report.minDoorMargin = Math.min(report.minDoorMargin, margin)
          if (!(minAlong > lo && maxAlong < hi)) {
            report.doorwayViolations += 1
            record(report.doorwayFirst, `${label} 物料 ${p.id} 穿门洞 ${d.id}(${d.side}) 超出净开口 [${lo}, ${hi}]：实际 [${minAlong.toFixed(4)}, ${maxAlong.toFixed(4)}]`)
          }
        }

        // 4) 入罩回收及时性：不得残留 s >= cfg.sHide 的物料
        if (p.s >= cfg.sHide) {
          report.hideViolations += 1
          record(report.hideFirst, `${label} 物料 ${p.id} 在 ${p.linkId} 残留 s=${p.s.toFixed(3)} >= sHide=${cfg.sHide}`)
        }
      }

      // 5) 同 linkId 两台车中心 Z 间距 > 3m
      for (const ls of sim.transferLinks) {
        const [s1, s2] = ls.shuttleStates
        const gap = Math.abs(s1.z - s2.z)
        report.minShuttleZGap = Math.min(report.minShuttleZGap, gap)
        if (!(gap > 3)) report.shuttleGapViolations += 1
      }

      // 6) 每步核对内部 inTransitCount 计数器与实际数组长度一致
      for (const ls of sim.transferLinks) {
        const actual = sim.transferParts.filter((p) => p.linkId === ls.id).length
        if (ls.inTransitCount !== actual) report.inTransitFieldMismatches += 1
      }
    }

    // 2 小时模拟（步长 0.25s，共 28800 步），期间按窗口注入/恢复源线故障
    const DT = 0.25
    const TOTAL_STEPS = Math.round((2 * 3600) / DT)
    let prevFaultSet = ''
    for (let step = 0; step < TOTAL_STEPS; step += 1) {
      const t = step * DT
      const activeFaults = PUSH_FAULT_LINES.filter((lineId) =>
        FAULT_WINDOWS.some((w) => w.lineId === lineId && t >= w.from && t < w.to),
      )
      const key = activeFaults.join(',')
      // 状态变化沿显式写入 fault / running，确保故障恢复语义真实发生
      if (key !== prevFaultSet) {
        for (const lineId of PUSH_FAULT_LINES) {
          sim.lineMap[lineId].status = activeFaults.includes(lineId) ? 'fault' : 'running'
        }
        prevFaultSet = key
      }
      if (activeFaults.length > 0) report.faultStepCount += 1

      sim.advance(DT)
      checkInvariants(`t=${t.toFixed(2)}s`)

      // 定期通过 getSnapshot() 做全量快照对账（每 5 仿真秒一次，另在结束/恢复后复核）
      if (step % 20 === 0 || step === TOTAL_STEPS - 1) {
        const snap = sim.getSnapshot()
        report.snapshotChecks += 1
        for (const sl of snap.transferLinks) {
          const actual = sim.transferParts.filter((p) => p.linkId === sl.id).length
          if (sl.inTransitCount !== actual) {
            report.snapshotMismatches.push(`t=${sim.simTime.toFixed(2)} ${sl.id}: snapshot=${sl.inTransitCount}, actual=${actual}`)
          }
        }
        if (snap.shuttles.length !== 6 || snap.agvs.length !== 4) report.snapshotFleetMismatches += 1
      }
    }

    report.cyclesAfterRun = Object.fromEntries(sim.shuttles.map((s) => [s.id, s.cycles]))
    // 故障窗口早已全部结束，确认两条注入线均已恢复 running
    for (const lineId of PUSH_FAULT_LINES) {
      if (sim.lineMap[lineId].status === 'running') report.faultRestoredRunningChecks += 1
    }

    // 活性恢复验证：把全部源线恢复 'running'，再推进 180s
    const sourceLineIds = new Set(sim.shuttles.map((s) => s.sourceLineId))
    for (const id of sourceLineIds) sim.lineMap[id].status = 'running'
    const cyclesBeforeRecovery = Object.fromEntries(sim.shuttles.map((s) => [s.id, s.cycles]))
    for (let i = 0; i < Math.round(180 / DT); i += 1) {
      sim.advance(DT)
      checkInvariants(`recovery+${(i * DT).toFixed(2)}s`)
    }
    report.cyclesAfterRecovery = Object.fromEntries(sim.shuttles.map((s) => [s.id, s.cycles]))
    report.cyclesBeforeRecovery = cyclesBeforeRecovery
    report.shuttleStatusAfterRecovery = sim.shuttles.map((s) => ({ id: s.id, status: s.status }))
    report.simTimeEnd = sim.simTime

    // 结束态再做一次显式快照对账快照留存
    report.finalSnapshot = sim.getSnapshot()
  }, 60000)

  it('故障注入确实发生且已恢复（覆盖 stamping-a / paint-a 多窗口）', () => {
    expect(report.faultStepCount).toBeGreaterThan(0)
    expect(report.faultRestoredRunningChecks).toBe(PUSH_FAULT_LINES.length)
    for (const w of FAULT_WINDOWS) {
      expect(sim.lineMap[w.lineId].status).toBe('running')
    }
  })

  it('同 linkId 任意两件物料全程 OBB 零重叠（obb3dOverlaps margin=0 均为 false）', () => {
    expect(report.partOverlapViolations, report.partOverlapFirst.join('\n')).toBe(0)
  })

  it('物料与所有非承载它的台车全程 OBB 零重叠', () => {
    expect(report.partShuttleChecks).toBeGreaterThan(0)
    expect(report.partShuttleViolations, report.partShuttleFirst.join('\n')).toBe(0)
  })

  it('同 linkId 两台车中心 Z 间距全程严格 > 3m', () => {
    expect(report.shuttleGapViolations).toBe(0)
    expect(report.minShuttleZGap).toBeGreaterThan(3)
  })

  it('穿门洞物料全程走净开口（跨 slab 时沿墙范围严格位于 center±width/2 内，且检查非空泛）', () => {
    expect(report.doorwaySlabCrossings).toBeGreaterThan(0)
    expect(report.doorwayViolations, report.doorwayFirst.join('\n')).toBe(0)
    expect(report.minDoorMargin).toBeGreaterThan(0)
  })

  it('入罩回收及时：sim.transferParts 中无任何 s >= cfg.sHide 残留物料', () => {
    expect(report.hideViolations, report.hideFirst.join('\n')).toBe(0)
    for (const p of sim.transferParts) {
      expect(p.s).toBeLessThan(TRANSFER_LINK_BY_ID[p.linkId].sHide)
    }
  })

  it('活性：2h 运行每台台车 cycles 净增长；全部恢复 running 后 180s 每台台车 cycles 均增加 ≥ 2 且无卡死', () => {
    for (const sh of sim.shuttles) {
      const start = report.cyclesAtStart[sh.id]
      const afterRun = report.cyclesAfterRun[sh.id]
      const beforeRec = report.cyclesBeforeRecovery[sh.id]
      const afterRec = report.cyclesAfterRecovery[sh.id]
      expect(afterRun, `${sh.id} 2h 运行 cycles 未净增长`).toBeGreaterThan(start)
      expect(afterRec - beforeRec, `${sh.id} 恢复后 180s cycles 增量不足`).toBeGreaterThanOrEqual(2)
    }
    for (const item of report.shuttleStatusAfterRecovery) {
      expect(item.status, `${item.id} 恢复后未处于运行态`).toBe('running')
    }
  })

  it('快照对账：getSnapshot().transferLinks[i].inTransitCount 与 transferParts 实时一致，shuttles=6、agvs=4', () => {
    expect(report.inTransitFieldMismatches).toBe(0)
    expect(report.snapshotChecks).toBeGreaterThan(1000)
    expect(report.snapshotMismatches, report.snapshotMismatches.slice(0, 10).join('\n')).toEqual([])
    expect(report.snapshotFleetMismatches).toBe(0)

    const snap = report.finalSnapshot
    expect(snap.shuttles).toHaveLength(6)
    expect(snap.agvs).toHaveLength(4)
    expect(sim.shuttles).toHaveLength(6)
    expect(sim.agvs).toHaveLength(4)
    expect(snap.transferLinks).toHaveLength(sim.transferLinks.length)
    snap.transferLinks.forEach((sl, i) => {
      expect(sl.id).toBe(sim.transferLinks[i].id)
      expect(sl.inTransitCount).toBe(sim.transferParts.filter((p) => p.linkId === sl.id).length)
    })
    expect(snap.linkCoordination.inTransitTotal).toBe(sim.transferParts.length)
  })

  it('暂停一致性：setPaused(true) 后连续 tick(0.1) 10 次，simTime 与所有 transferParts 位置完全不变', () => {
    const psim = new FactoryTwinSimulator({ seed: 42, warmupHours: 1.5 })
    for (let i = 0; i < 30; i += 1) psim.tick(0.2)
    expect(psim.transferParts.length).toBeGreaterThan(0) // 确保暂停检查非空泛

    psim.setPaused(true)
    expect(psim.paused).toBe(true)
    expect(psim.getRenderState().paused).toBe(true)
    const timeBefore = psim.simTime
    const partsPosJsonBefore = JSON.stringify(psim.transferParts.map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, s: p.s, yaw: p.yaw, mode: p.mode })))
    const partsFullJsonBefore = JSON.stringify(psim.transferParts)

    for (let i = 0; i < 10; i += 1) {
      psim.tick(0.1) // 用 tick 验证暂停（tick 内检查 paused 直接返回）
      expect(psim.simTime).toBe(timeBefore)
      expect(JSON.stringify(psim.transferParts.map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z, s: p.s, yaw: p.yaw, mode: p.mode })))).toBe(partsPosJsonBefore)
    }
    expect(JSON.stringify(psim.transferParts)).toBe(partsFullJsonBefore)

    // 取消暂停后恢复正常推进
    psim.setPaused(false)
    expect(psim.paused).toBe(false)
    const mileageBefore = psim.transferLinks.map((l) => l.beltMileage)
    for (let i = 0; i < 10; i += 1) psim.tick(0.2)
    expect(psim.simTime).toBeCloseTo(timeBefore + 2, 9)
    psim.transferLinks.forEach((l, idx) => {
      expect(l.beltMileage).toBeGreaterThan(mileageBefore[idx])
    })
  })

  it('倍速联动：setSpeed(m) 后 tick 按倍率推进 simTime 且连廊持续输送无干涉', () => {
    const ssim = new FactoryTwinSimulator({ seed: 7, warmupHours: 1.0 })
    for (const m of [0.5, 1, 2, 4]) {
      expect(ssim.setSpeed(m)).toBe(m)
      expect(ssim.speed).toBe(m)
      const t0 = ssim.simTime
      for (let i = 0; i < 20; i += 1) ssim.tick(0.1) // 未暂停 tick(0.1) 实际 advance(0.1 * m)
      expect(ssim.simTime - t0).toBeCloseTo(20 * 0.1 * m, 9)
    }
    // 倍速运行中物料之间仍无穿模
    const boxes = ssim.transferParts.map(partObb)
    for (let i = 0; i < ssim.transferParts.length; i += 1) {
      for (let j = i + 1; j < ssim.transferParts.length; j += 1) {
        if (ssim.transferParts[i].linkId !== ssim.transferParts[j].linkId) continue
        expect(obb3dOverlaps(boxes[i], boxes[j], 0)).toBe(false)
      }
    }
  })
})

// ============================================================================
// E. 室外 AGV 环线安全
// ============================================================================
describe('E. 室外 AGV 环线安全', () => {
  it.each(AGV_LOOPS.map((loop) => ({ loopId: loop.id, loop })))(
    '$loopId 环线 1000 个采样点均不在任何车间墙体外扩 2.2m 的矩形内',
    ({ loop }) => {
      expect(AGV_LOOPS.length).toBeGreaterThanOrEqual(1)
      expect(WORKSHOPS.length).toBeGreaterThan(0)
      const rects = WORKSHOPS.map((w) => ({ id: w.id, r: workshopExpandedRect(w, 2.2) }))
      for (let i = 0; i < 1000; i += 1) {
        const s = (i / 1000) * loop.totalLength
        const p = loop.pointAt(s)
        for (const { id, r } of rects) {
          const inside = pointInStrictRect(p.x, p.z, r)
          expect(inside, `${loop.id} 采样 #${i}(x=${p.x.toFixed(3)}, z=${p.z.toFixed(3)}) 侵入车间 ${id} 外扩 2.2m 矩形`).toBe(false)
        }
      }
    },
  )

  it('推进仿真 600s：同一 AGV 环线上不同 AGV 任意时刻中心距离 > 10m（且运行位置不侵建筑外扩区）', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111, warmupHours: 1.5 })
    const minDistByLoop = Object.fromEntries(AGV_LOOPS.map((l) => [l.id, Infinity]))
    const rects = WORKSHOPS.map((w) => ({ id: w.id, r: workshopExpandedRect(w, 2.2) }))
    let wallHits = 0
    const wallFirst = []
    let pairChecks = 0

    const DT = 0.25
    const STEPS = Math.round(600 / DT) // 600s
    for (let step = 0; step < STEPS; step += 1) {
      sim.advance(DT)
      for (const agv of sim.agvs) {
        for (const { id, r } of rects) {
          if (pointInStrictRect(agv.x, agv.z, r)) {
            wallHits += 1
            if (wallFirst.length < 5) wallFirst.push(`${agv.id} t=${(step * DT).toFixed(2)} 侵入 ${id}`)
          }
        }
      }
      for (const loop of AGV_LOOPS) {
        const list = sim.agvs.filter((a) => a.loopId === loop.id)
        for (let i = 0; i < list.length; i += 1) {
          for (let j = i + 1; j < list.length; j += 1) {
            pairChecks += 1
            const dist = Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z)
            if (dist < minDistByLoop[loop.id]) minDistByLoop[loop.id] = dist
          }
        }
      }
    }

    expect(pairChecks).toBeGreaterThan(0)
    for (const loop of AGV_LOOPS) {
      expect(minDistByLoop[loop.id], `${loop.id} 最小 AGV 间距 ${minDistByLoop[loop.id].toFixed(4)}m 应 > 10m`).toBeGreaterThan(10)
    }
    expect(wallHits, wallFirst.join('\n')).toBe(0)
  })
})

// ============================================================================
// F. 门洞墙体分段
// ============================================================================
describe('F. 门洞墙体分段', () => {
  const DOOR_CASES = TRANSFER_LINKS.flatMap((link) =>
    link.doorways.map((d) => ({
      label: `${link.id} → ${d.workshopId}(${d.side})`,
      doorway: d,
    })),
  )

  it('门洞配置完整性：共 6 处跨墙门洞且均有对应车间', () => {
    expect(DOOR_CASES).toHaveLength(6)
    for (const { doorway } of DOOR_CASES) {
      const ws = WORKSHOPS.find((w) => w.id === doorway.workshopId)
      expect(ws, `门洞 ${doorway.id} 对应车间不存在`).toBeTruthy()
    }
  })

  it.each(DOOR_CASES)('$label：wallSegmentsForOpenings 返回墙段均不与门洞净开口相交', ({ doorway: d }) => {
    const workshop = WORKSHOPS.find((w) => w.id === d.workshopId)
    const isEastWest = d.side === 'east' || d.side === 'west'
    const localCenter = isEastWest ? d.center - workshop.z : d.center - workshop.x
    const wallLength = isEastWest ? workshop.depth : workshop.width

    const segs = wallSegmentsForOpenings(
      wallLength,
      workshop.height,
      [{ center: localCenter, width: d.width, topY: d.topY }],
      0, // floorBase 按验收口径传 0
    )

    expect(Array.isArray(segs)).toBe(true)
    expect(segs.length).toBeGreaterThan(0)

    const opLo = localCenter - d.width / 2
    const opHi = localCenter + d.width / 2
    const opY0 = 0
    const opY1 = d.topY // 高度 < topY 的净开口区段

    for (const s of segs) {
      expect(s.end).toBeGreaterThanOrEqual(s.start)
      expect(s.y1).toBeGreaterThanOrEqual(s.y0)
      // 沿墙重叠长度与竖向重叠高度（若两者同时为正则与净开口内部相交）
      const overlapAlong = Math.min(s.end, opHi) - Math.max(s.start, opLo)
      const overlapY = Math.min(s.y1, opY1) - Math.max(s.y0, opY0)
      const intersectsOpening = overlapAlong > 1e-6 && overlapY > 1e-6
      expect(
        intersectsOpening,
        `墙段 [${s.start}, ${s.end}]×Y[${s.y0}, ${s.y1}] 侵入净开口 [${opLo}, ${opHi}]×Y[${opY0}, ${opY1})`,
      ).toBe(false)
    }

    // 门洞上方过梁段存在且完整覆盖净开口宽度、下沿不低于 topY
    const hasLintel = segs.some(
      (s) => s.start <= opLo + 1e-6 && s.end >= opHi - 1e-6 && s.y0 >= opY1 - 1e-6,
    )
    expect(hasLintel, '缺少覆盖净开口的过梁墙段').toBe(true)
  })
})
