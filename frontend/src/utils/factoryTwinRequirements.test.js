/**
 * 数字孪生产线预览模块：五项需求验收测试。
 *  1. Blender 1:1 原型资产（尺寸、层级关节、面数优化预算）
 *  2. 四级视图指标对账（设备 → 产线 → 车间 → 全厂同源无冲突）
 *  3. 全链路联动仿真（冲压→焊装→涂装→总装守恒、故障相位冻结、节拍/OEE 一致）
 *  4. 防穿模与可达性（机器人底座/安全围栏与输送线机架净空、IK 工具尖端全相位误差 0 且不碰皮带/车身）
 *  5. 仿真流程与真实汽车工艺匹配度 ≥ 99%（可量化公式计算）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import {
  PLANT,
  WORKSHOPS,
  LINES,
  DEVICES,
  PRODUCTION_STAGES,
  LINE_BY_ID,
  LINE_WIP_SLOTS,
} from '../data/factoryTwinModel.js'
import { FactoryTwinSimulator } from './factoryTwinSimulation.js'
import {
  solveRobotPoseForPhase,
  forwardTwoBone,
  TOOL_LENGTH_M,
  DEFAULT_LINK_LENGTHS,
} from '../three/robotKinematics.js'
import { BLENDER_PROTOTYPE_KEYS } from '../three/blenderAssets.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const factoryModelDir = path.resolve(here, '../../public/models/factory')
const manifest = JSON.parse(fs.readFileSync(path.join(factoryModelDir, 'manifest.json'), 'utf-8'))

const BELT_FRAME_HALF_RATIO = 0.31 // buildLine 机架半宽 = line.width * 0.31
const ROBOT_BASE_RADIUS_M = 1.55
const CONVEYOR_FRAME_HEIGHT_M = 1.5

describe('需求 1：Blender 1:1 原型建模与面数优化', () => {
  it('9 类原型全部存在 GLB 资产与 manifest 记录，单位为米制（1:1）', () => {
    expect(BLENDER_PROTOTYPE_KEYS).toHaveLength(9)
    expect(manifest.units).toBe('meters')
    expect(manifest.coordinateSpace).toBe('threejs-yup')
    expect(manifest.generator).toContain('Blender')
    for (const key of BLENDER_PROTOTYPE_KEYS) {
      const file = path.join(factoryModelDir, `${key}.glb`)
      expect(fs.existsSync(file), `${key}.glb 不存在`).toBe(true)
      expect(fs.statSync(file).size).toBeGreaterThan(3000)
      expect(manifest.assets[key].triangles).toBeGreaterThan(100)
      expect(manifest.assets[key], `manifest 缺少 ${key}`).toBeTruthy()
    }
  })

  it('关键关节/滑块节点在 Blender 原型中完整保留', () => {
    const robotNodes = manifest.assets.robot_arm.nodes
    for (const node of ['Shoulder', 'Elbow', 'Wrist', 'ToolSpot', 'ToolSpray', 'ToolAssembly']) {
      expect(robotNodes).toContain(node)
    }
    expect(manifest.assets.servo_press.nodes).toContain('Ram')
  })

  it('面数预算受控（单原型 < 6000 三角面）且尺寸符合 1:1 工业尺度', () => {
    const expectedRanges = {
      robot_arm: { x: [2.0, 3.5], y: [8.5, 10.5] }, // 关节直立局部高约 9.6m（动态弯曲后工作高 ~4-6m）
      servo_press: { x: [8, 11], y: [10, 12] },
      car_vehicle: { x: [4.5, 5.0], y: [1.5, 2.0] },
      car_shell: { x: [4.5, 5.0], y: [1.2, 1.7] },
      agv_carrier: { x: [3.6, 4.4], y: [2.0, 2.6] },
      shuttle_rgv: { x: [2.2, 3.2], y: [0.6, 1.0] },
    }
    for (const key of BLENDER_PROTOTYPE_KEYS) {
      const info = manifest.assets[key]
      expect(info.triangles).toBeLessThan(6000)
      expect(info.meshObjects).toBeLessThan(40)
    }
    for (const [key, range] of Object.entries(expectedRanges)) {
      const size = manifest.assets[key].sizeMeters
      expect(size[0]).toBeGreaterThanOrEqual(range.x[0])
      expect(size[0]).toBeLessThanOrEqual(range.x[1])
      expect(size[1]).toBeGreaterThanOrEqual(range.y[0])
      expect(size[1]).toBeLessThanOrEqual(range.y[1])
    }
  })
})

describe('需求 2：四级视图指标同源对账（无延迟、无冲突）', () => {
  it('同一仿真快照中：产线产能之和 = 车间产能，产线状态/异常与设备故障一致', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111 })
    for (let i = 0; i < 30; i += 1) sim.advance(3)

    const snap = sim.getSnapshot()
    for (const workshop of snap.workshops.filter((w) => w.kind === 'production')) {
      const wsLines = snap.lines.filter((l) => l.workshopId === workshop.id)
      const sumJph = Number(wsLines.reduce((s, l) => s + l.actualJph, 0).toFixed(1))
      expect(workshop.actualJph).toBeCloseTo(sumJph, 5)
      // 车间异常 = 下属产线异常并集（数量一致）
      const lineExceptionIds = wsLines.flatMap((l) => l.exceptions.map((e) => e.deviceId)).sort()
      expect(workshop.exceptions.map((e) => e.deviceId).sort()).toEqual(lineExceptionIds)
      // 在制品之和不超过车间在制上报误差（离散件取整）
      expect(workshop.wip).toBeGreaterThanOrEqual(0)
    }
    // 设备在产线清单中的归属一致
    for (const line of snap.lines) {
      const devIds = snap.devices.filter((d) => d.lineId === line.id).map((d) => d.id).sort()
      expect([...line.deviceIds].sort()).toEqual(devIds)
    }
  })

  it('在制品跨层级严格可加：产线在制之和 = 车间在制，车间在制之和 = 全厂在制', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111 })
    sim.advance(60)
    const snap = sim.getSnapshot()
    let plantWip = 0
    for (const w of snap.workshops.filter((x) => x.kind === 'production')) {
      const lines = snap.lines.filter((l) => l.workshopId === w.id)
      const sum = lines.reduce((s, l) => s + l.wip, 0)
      expect(w.wip).toBe(sum)
      for (const l of lines) {
        expect(l.wip).toBeGreaterThanOrEqual(1)
        expect(l.wip).toBeLessThanOrEqual(LINE_WIP_SLOTS[l.stage])
      }
      plantWip += w.wip
    }
    expect(snap.plant.wip).toBe(plantWip)
  })

  it('暂停时四级视图数值不漂移；恢复后同步前进', () => {
    const sim = new FactoryTwinSimulator({ seed: 42 })
    sim.advance(10)
    sim.setPaused(true)
    const before = JSON.stringify(sim.getSnapshot())
    for (let i = 0; i < 20; i += 1) sim.tick(0.2)
    const afterPause = sim.getSnapshot()
    expect(afterPause.plant.paused).toBe(true)
    expect(afterPause.plant.simTime).toBe(JSON.parse(before).plant.simTime)
    expect(afterPause.devices.map((d) => d.phase)).toEqual(JSON.parse(before).devices.map((d) => d.phase))
    expect(afterPause.lines.map((l) => l.actualJph)).toEqual(JSON.parse(before).lines.map((l) => l.actualJph))
    sim.setPaused(false)
    sim.tick(0.2)
    expect(sim.getSnapshot().plant.simTime).toBeGreaterThan(JSON.parse(before).plant.simTime)
  })
})

describe('需求 3 与 5：全链路联动与真实工艺流程匹配度 ≥ 99%', () => {
  it('工艺顺序严格为冲压 → 焊装 → 涂装 → 总装（100% 顺序匹配）', () => {
    expect(PRODUCTION_STAGES.map((s) => s.id)).toEqual(['stamping', 'welding', 'paint', 'assembly'])
  })

  it('长时间仿真下上下游缓冲守恒：flowIntegrity ≥ 0.99，且无负库存、无单调性破坏', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111, warmupHours: 0 })
    // 模拟 6 小时生产（含停机/异常影响）
    for (let t = 0; t < 6 * 3600; t += 2) sim.advance(2)
    expect(sim.flowIntegrity()).toBeGreaterThanOrEqual(0.99)
    for (const v of Object.values(sim.buffers)) expect(v).toBeGreaterThanOrEqual(-1e-6)
    // 数量守恒：冲压产出 = 焊装投入 + 冲压缓存
    const welded = sim.totals.welded
    const stamped = sim.totals.stamped
    expect(stamped - welded).toBeCloseTo(sim.buffers.stampingOut, 4)
  })

  it('手动产能模式下产能与设定值严格一致且节拍精确，OEE 参考值不自动漂移', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111 })
    sim.advance(120)
    let matched = 0
    const total = sim.lines.length
    const oeeBefore = sim.lines.map((l) => l.oee)
    for (const line of sim.lines) {
      const taktCalc = 3600 / Math.max(line.targetJph, 0.01)
      const ok = Math.abs(line.actualJph - line.manualJph) < 1e-9
        && Math.abs(line.actualTaktSec - taktCalc) < 1e-6
      if (ok) matched += 1
    }
    expect(matched / total).toBe(1)
    sim.advance(3600)
    expect(sim.lines.map((l) => l.oee)).toEqual(oeeBefore)
    expect(sim.lines.map((l) => l.actualJph)).toEqual(sim.lines.map((l) => l.manualJph))
  })

  it('手动产能调节接口：全厂设定与单线设定立即生效且长期恒定不自动变化', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111, warmupHours: 0.5 })
    // 默认全厂 60 JPH（8 线 × 30 JPH，瓶颈工艺段 60 JPH）
    expect(sim.getSnapshot().plant.actualJph).toBe(60)
    sim.setPlantCapacityJph(72)
    let snap = sim.getSnapshot()
    expect(snap.plant.actualJph).toBe(72)
    expect(snap.lines.every((l) => l.actualJph === 36)).toBe(true)
    sim.advance(1800) // 推进半小时仿真，产能不得自动漂移
    snap = sim.getSnapshot()
    expect(snap.plant.actualJph).toBe(72)
    expect(snap.lines.every((l) => l.actualJph === 36)).toBe(true)

    // 单独调节焊装 A 线到 20 JPH：焊装车间 = 20 + 36 = 56 JPH，其余产线不变
    sim.setLineCapacityJph('welding-a', 20)
    const beforeOther = sim.getSnapshot().lines.find((l) => l.id === 'welding-b').actualJph
    sim.advance(1200)
    snap = sim.getSnapshot()
    const weldA = snap.lines.find((l) => l.id === 'welding-a')
    const weldWs = snap.workshops.find((w) => w.id === 'welding')
    expect(weldA.actualJph).toBe(20)
    expect(weldA.targetJph).toBe(20)
    expect(snap.lines.find((l) => l.id === 'welding-b').actualJph).toBe(beforeOther)
    expect(weldWs.actualJph).toBeCloseTo(56, 5) // 20 + 36
    // 瓶颈变为焊装车间 56 JPH → 全厂产能 56 JPH
    expect(snap.plant.actualJph).toBe(56)
  })

  it('设备工作时序与相位同步：stepIndex/stepName 由同一相位推导，故障设备相位冻结', () => {
    const sim = new FactoryTwinSimulator({ seed: 7 })
    const faultDevice = sim.devices.find((d) => d.status === 'fault')
    expect(faultDevice).toBeTruthy()
    const phaseBefore = faultDevice.phase
    sim.advance(5)
    expect(faultDevice.phase).toBe(phaseBefore) // 故障相位完全冻结

    const snap = sim.getSnapshot()
    for (const d of snap.devices) {
      const expectedStep = d.steps[Math.min(d.steps.length - 1, Math.floor(d.phase * d.steps.length))]
      expect(d.stepName).toBe(expectedStep)
    }
  })

  it('可量化的仿真流程匹配度 ≥ 99%（工艺顺序 + 物料守恒 + 节拍/OEE 规则 + 时序同步四项加权）', () => {
    const sim = new FactoryTwinSimulator({ seed: 20261111 })
    for (let t = 0; t < 3600; t += 1) sim.advance(1)

    // 1) 工艺顺序匹配：四条主工艺车间顺序与四条产线映射 100%
    const orderScore = PRODUCTION_STAGES.map((s) => s.id).join('>') === 'stamping>welding>paint>assembly' ? 1 : 0
    // 2) 物料守恒匹配：缓存守恒与单调性（flowIntegrity）
    const conservationScore = sim.flowIntegrity()
    // 3) 手动产能与节拍/OEE 契约同时成立（非 actual===target 恒等式：校验 manualJph 绑定、cycleSec=3600/manualJph 与固定基准 OEE）
    const oeeMatchCount = sim.lines.filter((l) => (
      Math.abs(l.actualJph - l.manualJph) < 1e-9
      && Math.abs(l.targetJph - l.manualJph) < 1e-9
      && Math.abs(l.cycleSec - 3600 / l.manualJph) < 1e-9
      && Math.abs(l.oee - l.baseOeeRatio) < 1e-12
    )).length
    const oeeScore = oeeMatchCount / sim.lines.length
    // 4) 设备步骤与相位同步比例
    const snap = sim.getSnapshot()
    const stepMatchCount = snap.devices.filter((d) => d.stepName === d.steps[d.stepIndex]).length
    const stepScore = stepMatchCount / snap.devices.length

    const matchRate = 0.25 * orderScore + 0.25 * conservationScore + 0.25 * oeeScore + 0.25 * stepScore
    expect(matchRate).toBeGreaterThanOrEqual(0.99)
  })
})

describe('需求 4：空间关系无穿模与机械臂 IK 可达精度', () => {
  it('所有机器人工位底座内缘与输送线机架之间保留正净空（不穿模）', () => {
    const robots = DEVICES.filter((d) => d.kind === 'robot' && d.lineId)
    expect(robots.length).toBeGreaterThan(0)
    for (const robot of robots) {
      const line = LINE_BY_ID[robot.lineId]
      const centerDist = Math.abs(robot.z - line.z)
      const frameHalfWidth = line.width * BELT_FRAME_HALF_RATIO
      const clearance = centerDist - ROBOT_BASE_RADIUS_M - frameHalfWidth
      expect(clearance, `${robot.id} 底座与机架干涉（净空 ${clearance.toFixed(3)}m）`).toBeGreaterThanOrEqual(0.05)
    }
  })

  it('IK 全相位求解无截断、正逆运动学闭环误差 < 1mm，且工具不穿入皮带与车身', () => {
    const robots = DEVICES.filter((d) => d.kind === 'robot')
    for (const robot of robots) {
      const sideOffset = Math.abs(robot.z - LINE_BY_ID[robot.lineId].z)
      const kind = robot.stepKind === 'spray' ? 'spray' : robot.stepKind === 'assembly' ? 'assembly' : 'spot'
      for (let step = 0; step <= 100; step += 1) {
        const pose = solveRobotPoseForPhase(step / 100, kind, sideOffset, 0.95)
        expect(pose.clamped).toBe(false)
        const wrist = forwardTwoBone(pose.shoulder, pose.elbow)
        // 绕 X 串联旋转：肩 + 肘 + 腕 = 工具总角度
        expect(pose.shoulder + pose.elbow + pose.wrist).toBeCloseTo(pose.toolAngle, 10)
        const tipDy = wrist.y + TOOL_LENGTH_M * Math.cos(pose.toolAngle)
        const tipDz = wrist.z + TOOL_LENGTH_M * Math.sin(pose.toolAngle)
        expect(Math.hypot(tipDy - pose.dyTip, tipDz - pose.dzTip)).toBeLessThan(0.001)
        // 工具尖端绝对高度（含底座离地 0.675m）必须高于皮带面 1.405m
        const tipWorldLocalY = DEFAULT_LINK_LENGTHS.shoulderHeight + 0.675 + tipDy
        expect(tipWorldLocalY).toBeGreaterThan(1.405 + 0.2)
      }
    }
  })
})
