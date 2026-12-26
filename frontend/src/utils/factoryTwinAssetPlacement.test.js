/**
 * 新超精细 Blender 原型与场景安装位置契约测试（J6Flange / Coil / Turntable 节点、开卷机防漂移净空）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { LINES, DEVICES } from '../data/factoryTwinModel.js'
import { FactoryTwinSimulator } from './factoryTwinSimulation.js'
import { TRANSFER_LINKS } from '../data/factoryTransferLayout.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(fs.readFileSync(path.resolve(here, '../../public/models/factory/manifest.json'), 'utf-8'))

describe('超精细 Blender 原型节点与安装契约', () => {
  it('J6Flange 腕部自转节点、Coil 钢卷自转节点、Turntable 回转节点全部存在且坐标契约精确', () => {
    expect(manifest.assets.robot_arm.nodes).toContain('J6Flange')
    expect(manifest.assets.coil_feeder.nodes).toContain('Coil')
    expect(manifest.assets.shuttle_rgv.nodes).toContain('Turntable')
    for (const v of Object.values(manifest.kinematics.toolTipsFromWrist)) {
      expect(v).toBeCloseTo(1.85, 2)
    }
    expect(manifest.kinematics.shuttleDeckTopLocalY).toBeCloseTo(0.73, 3)
    expect(manifest.kinematics.pressRamBottomOffsetY).toBeCloseTo(-1.0, 3)
  })

  it('开卷落料机出料口精确停在线首机架西端外侧 5cm，不穿皮带且远离车间西墙', () => {
    const feederAsset = manifest.assets.coil_feeder
    const lines = LINES.filter((l) => l.stage === 'stamping')
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      const feeder = DEVICES.find((d) => d.lineId === line.id && d.kind === 'feeder')
      expect(feeder).toBeTruthy()
      const frameWest = line.x - line.length / 2
      const feederMaxX = feeder.x + feederAsset.maxThree[0]
      const feederMinX = feeder.x + feederAsset.minThree[0]
      expect(frameWest - feederMaxX).toBeCloseTo(0.05, 2) // 精确 5cm 衔接缝
      expect(feederMinX).toBeGreaterThan(-250 + 0.45 + 2.0) // 距车间西墙内表面 >2m
      // 落料机 Z 半宽不越入线首上料棚侧墙（棚侧墙内面 = line.width*0.31 + 0.38）
      expect(feederAsset.maxThree[2]).toBeLessThan(line.width * 0.31 + 0.3)
    }
  })
})

describe('跨线接驳相位错峰与持续流转契约', () => {
  it('首轮 phaseOffset 延时期间严格满足台车物料守恒，稳态双车均衡交替且连廊极少空流', () => {
    const sim = new FactoryTwinSimulator({ warmupHours: 0 })
    // 前 60s（覆盖错峰延时与首轮合流）每步校验守恒
    for (let i = 0; i < 600; i += 1) {
      sim.advance(0.1)
      for (const sh of sim.shuttles) {
        expect(sh.loadedCount - sh.unloadedCount).toBe(sh.carryingPartId ? 1 : 0)
      }
      for (const p of sim.transferParts) {
        if (p.mode === 'shuttle') {
          const owner = sim.shuttles.find((s) => s.id === p.shuttleId)
          expect(owner && owner.carryingPartId === p.id).toBe(true)
        }
      }
    }
    // 预热至稳态后统计 300s 内连廊空流占比与双车周期均衡度
    for (let i = 0; i < 1000; i += 1) sim.advance(0.1)
    const emptyTicks = Object.fromEntries(TRANSFER_LINKS.map((l) => [l.id, 0]))
    const samples = 600
    for (let i = 0; i < samples; i += 1) {
      for (let k = 0; k < 5; k += 1) sim.advance(0.1)
      for (const ls of sim.transferLinks) {
        expect(ls.shuttleStates.every((s) => (s.startDelayRemaining || 0) === 0)).toBe(true)
        if (ls.beltPartCount === 0) emptyTicks[ls.id] += 1
      }
    }
    for (const ls of sim.transferLinks) {
      expect(Math.abs(ls.shuttleStates[0].cycles - ls.shuttleStates[1].cycles)).toBeLessThanOrEqual(2)
      expect(emptyTicks[ls.id] / samples).toBeLessThan(0.08)
    }
  })

  it('手动产能一经设定，随仿真推进保持恒定，设备节拍与线相位严格按设定比例推进', () => {
    const sim = new FactoryTwinSimulator({ warmupHours: 0.2 })
    sim.setPlantCapacityJph(72)
    const snap0 = sim.getSnapshot()
    expect(snap0.plant.capacityMode).toBe('manual')
    expect(snap0.plant.actualJph).toBe(72)
    const phase0 = sim.lineMap['stamping-a'].phase
    const t0 = sim.simTime
    for (let i = 0; i < 500; i += 1) sim.advance(0.1)
    const expectedDPhase = (sim.simTime - t0) / (3600 / 36)
    const dPhase = ((sim.lineMap['stamping-a'].phase - phase0) % 1 + 1) % 1
    expect(Math.abs(dPhase - expectedDPhase)).toBeLessThan(1e-9)
    expect(sim.getSnapshot().plant.actualJph).toBe(72)
  })
})
