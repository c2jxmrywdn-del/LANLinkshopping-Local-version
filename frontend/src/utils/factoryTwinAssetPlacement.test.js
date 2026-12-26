/**
 * 超精细 Blender 原型装配、静态防穿模、皮带贴图真实零滑移与手动产能/接驳联动契约测试（纯逻辑，不依赖 WebGL）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { LINES, DEVICES } from '../data/factoryTwinModel.js'
import { FactoryTwinSimulator } from './factoryTwinSimulation.js'
import {
  TRANSFER_LINKS,
  FLOOR_Y,
  BELT_TOP_Y,
  endHoodBoxes,
  deviceMountTransform,
  beltTextureOffsetForPhase,
  beltTextureOffsetForMileage,
  beltTextureSurfaceWorldX,
} from '../data/factoryTransferLayout.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(fs.readFileSync(path.resolve(here, '../../public/models/factory/manifest.json'), 'utf-8'))

const aabb = (minX, maxX, minY, maxY, minZ, maxZ, tag) => ({ minX, maxX, minY, maxY, minZ, maxZ, tag })
const fromCenterSize = (cx, cy, cz, w, h, d, tag) => aabb(cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2, cz - d / 2, cz + d / 2, tag)
function overlap1d(a0, a1, b0, b1) {
  return Math.min(a1, b1) - Math.max(a0, b0) > 1e-6
}
function boxesOverlap(a, b) {
  return overlap1d(a.minX, a.maxX, b.minX, b.maxX)
    && overlap1d(a.minY, a.maxY, b.minY, b.maxY)
    && overlap1d(a.minZ, a.maxZ, b.minZ, b.maxZ)
}

/** 旋转后 2D OBB 的 AABB 外包络（按 yaw 绕 Y 旋转本地矩形角点，不忽略旋转） */
function rotatedFootprintAabb(x, floorY, z, minL, maxL, height, yaw, tag) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const corners = [
    [minL[0], minL[2]], [minL[0], maxL[2]], [maxL[0], minL[2]], [maxL[0], maxL[2]],
  ].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c])
  const xs = corners.map((p) => p[0])
  const zs = corners.map((p) => p[1])
  return aabb(Math.min(...xs), Math.max(...xs), floorY, floorY + height, Math.min(...zs), Math.max(...zs), tag)
}

describe('超精细 Blender 原型节点与安装契约', () => {
  it('J6Flange / Coil / Turntable 节点存在且运动学长度契约精确', () => {
    expect(manifest.assets.robot_arm.nodes).toContain('J6Flange')
    expect(manifest.assets.coil_feeder.nodes).toContain('Coil')
    expect(manifest.assets.shuttle_rgv.nodes).toContain('Turntable')
    for (const v of Object.values(manifest.kinematics.toolTipsFromWrist)) expect(v).toBeCloseTo(1.85, 2)
    expect(manifest.kinematics.shuttleDeckTopLocalY).toBeCloseTo(0.73, 3)
    expect(manifest.kinematics.pressRamBottomOffsetY).toBeCloseTo(-1.0, 3)
  })

  it('开卷落料机按真实偏航与落地高度安装：右沿距机架西端 5cm、出料面精确等高 1.405m、桥板与机架/皮带/落料机零重叠', () => {
    const feederAsset = manifest.assets.coil_feeder
    const lines = LINES.filter((l) => l.stage === 'stamping')
    for (const line of lines) {
      const feeder = DEVICES.find((d) => d.lineId === line.id && d.kind === 'feeder')
      const mount = deviceMountTransform(feeder)
      expect(mount.floorY).toBeCloseTo(FLOOR_Y, 9)
      expect(mount.floorY + 0.73).toBeCloseTo(BELT_TOP_Y, 9)
      const fb = rotatedFootprintAabb(feeder.x, mount.floorY, feeder.z, feederAsset.minThree, feederAsset.maxThree, feederAsset.maxThree[1], mount.rotationY, 'feeder')
      const half = line.length / 2
      const frameWestWorld = line.x - half
      expect(frameWestWorld - fb.maxX).toBeCloseTo(0.05, 6)
      expect(fb.minX).toBeGreaterThan(-250 + 0.45 + 2.0)

      const beltWestLocal = -half + 0.8
      const bridgeStartLocal = -half - 0.04
      const bridgeEndLocal = beltWestLocal - 0.03
      const bridge = aabb(line.x + bridgeStartLocal, line.x + bridgeEndLocal, BELT_TOP_Y - 0.07, BELT_TOP_Y, line.z - 1.0, line.z + 1.0, 'bridge')
      const frameBox = aabb(frameWestWorld, line.x + half, 1.01, 1.31, line.z - line.width * 0.31, line.z + line.width * 0.31, 'frameBox')
      expect(bridge.maxY).toBeCloseTo(mount.floorY + 0.73, 9) // 桥板顶面 == 开卷出料面 == 皮带面
      expect(boxesOverlap(bridge, fb)).toBe(false)
      expect(boxesOverlap(bridge, frameBox)).toBe(false)
      expect(boxesOverlap(fb, frameBox)).toBe(false)
    }
  })

  it('压力机安装偏航固定为 0，混凝土底座顶面低于皮带面（不侵入带面与物料通道），侧柜不碰料车', () => {
    const pressAsset = manifest.assets.servo_press
    const concreteTopLocalY = 0.55
    for (const line of LINES.filter((l) => l.stage === 'stamping')) {
      for (const press of DEVICES.filter((d) => d.lineId === line.id && d.kind === 'press')) {
        const mount = deviceMountTransform(press)
        expect(mount.rotationY).toBe(0)
        expect(mount.floorY + concreteTopLocalY).toBeLessThan(BELT_TOP_Y - 0.1)
        const pb = rotatedFootprintAabb(press.x, mount.floorY, press.z, pressAsset.minThree, pressAsset.maxThree, pressAsset.maxThree[1], mount.rotationY, 'press')
        expect(pb.minX).toBeGreaterThan(line.x - line.length / 2)
        expect(pb.maxX).toBeLessThan(line.x + line.length / 2)
      }
      const cartInnerZ = line.width / 2 + 1.6
      const sideOuterZ = pressAsset.maxThree[2] // manifest 实测最大 Z 外沿（含顶盘 7.47m）
      expect(sideOuterZ).toBeLessThan(cartInnerZ)
    }
  })
})

describe('端头棚/立柱/桥板与全产线附件静态防穿模（AABB 两两不相交）', () => {
  function accessoryBoxes(line) {
    const W = line.width
    const L = line.length
    const half = L / 2
    const list = []
    list.push(fromCenterSize(0, 1.16, 0, L, 0.3, W * 0.62, 'frameMain'))
    for (const sz of [-1, 1]) {
      list.push(fromCenterSize(0, 1.34, sz * W * 0.31, L, 0.34, 0.26, 'sideRail'))
      list.push(fromCenterSize(0, 1.24, sz * W * 0.32, L, 0.16, 0.1, 'rubberStrip'))
      list.push(aabb(-half, half, 1.47, 1.57, sz * W * 0.31 - 0.08, sz * W * 0.31 + 0.08, 'boltBand'))
      list.push(fromCenterSize(0, 1.44, sz * W * 0.27, L - 1.6, 0.06, 0.12, 'beltEdge'))
      const legCount = Math.max(3, Math.round(L / 12))
      for (let i = 0; i <= legCount; i += 1) {
        list.push(fromCenterSize(-half + (i / legCount) * L, 0.925, sz * W * 0.28, 0.24, 0.5, 0.24, 'leg'))
      }
    }
    list.push(fromCenterSize(0, 1.54, -W * 0.32, L - 2.0, 0.06, 0.08, 'ledStrip'))
    list.push(fromCenterSize(0, BELT_TOP_Y, 0, L - 1.6, 0.01, W * 0.52, 'beltPlane'))
    const driveX = half - 3.2
    list.push(fromCenterSize(driveX, 1.25, -W / 2 - 0.85, 1.5, 1.15, 1.15, 'driveMotor'))
    list.push(fromCenterSize(driveX, 1.25, -W / 2 - 1.8, 1.35, 1.12, 1.12, 'driveGear'))
    list.push(fromCenterSize(-half + 2.8, 0.9, W / 2 + 0.55, 0.8, 0.45, 0.7, 'tensionBox'))
    list.push(aabb(-half - 2, half + 2, FLOOR_Y, FLOOR_Y + 0.03, -W / 2 - 1.39, -W / 2 - 1.21, 'floorStripeN'))
    list.push(aabb(-half - 2, half + 2, FLOOR_Y, FLOOR_Y + 0.03, W / 2 + 1.21, W / 2 + 1.39, 'floorStripeS'))
    list.push(aabb(-half - 2, half + 2, FLOOR_Y, FLOOR_Y + 0.03, W / 2 + 4.06, W / 2 + 4.34, 'floorStripeG'))
    for (const cx of [-half + 6, half - 6]) {
      list.push(aabb(cx - 0.65, cx + 0.65, FLOOR_Y, FLOOR_Y + 2.65, W / 2 + 2.4 - 0.65, W / 2 + 2.4 + 0.65, 'controlCabinet'))
    }
    list.push(aabb(-half + 2.5 - 0.45, -half + 2.5 + 0.45, FLOOR_Y, 8.4, W / 2 + 3.1 - 0.45, W / 2 + 3.1 + 0.45, 'lightTower'))

    if (line.stage === 'stamping') {
      list.push(fromCenterSize(-half + 13, 0.92, -(W / 2 + 3.4), 6.2, 0.55, 3.6, 'stampCartN'))
      list.push(fromCenterSize(half - 13, 0.92, W / 2 + 3.4, 6.2, 0.55, 3.6, 'stampCartS'))
      for (let i = 0; i < 3; i += 1) list.push(fromCenterSize(half - 13, 1.26 + i * 0.15, W / 2 + 3.4, 4.8, 0.12, 2.4, 'stampStack'))
      list.push(fromCenterSize(half - 4, 1.25, W / 2 + 3.2, 3.2, 2.2, 3.2, 'stampBoxS'))
      list.push(fromCenterSize(half - 4, 2.42, W / 2 + 3.2, 3.0, 0.25, 3.0, 'stampOrangeS'))
      list.push(fromCenterSize(-half + 4, 0.9, -W / 2 - 3.0, 4.6, 0.7, 2.8, 'stampBoxN'))
      list.push(fromCenterSize(-half + 2, 0.75, -W / 2 - 3.0, 0.5, 0.5, 3.4, 'stampSmall1'))
      list.push(fromCenterSize(-half + 6, 0.75, -W / 2 - 3.0, 0.5, 0.5, 3.4, 'stampSmall2'))
      list.push(aabb(-half - 0.04, -half + 0.77, BELT_TOP_Y - 0.07, BELT_TOP_Y, -1.0, 1.0, 'infeedBridge'))
      for (const sz of [-1, 1]) list.push(fromCenterSize(0, 9.4, sz * (W / 2 + 3.2), L - 8, 0.55, 0.55, 'craneRunway'))
      const craneX = -half + 6
      list.push(fromCenterSize(craneX, 10.7, 0, 0.7, 0.7, W + 7, 'craneBridge'))
      list.push(fromCenterSize(craneX, 8.4, 0, 0.16, 4.6, 0.16, 'craneRope'))
      list.push(fromCenterSize(craneX, 6.1, 0, 1.6, 0.45, 0.55, 'craneHook'))
    }

    if (line.stage === 'welding' || line.stage === 'assembly') {
      for (const robot of DEVICES.filter((d) => d.lineId === line.id && d.kind === 'robot')) {
        const rx = robot.x - line.x
        const rz = robot.z - line.z
        const side = Math.sign(rz) || 1
        const zBack = rz + side * 2.65
        const zFrontSide = rz - side * 1.25
        list.push(aabb(rx - 2.53, rx + 2.53, FLOOR_Y, FLOOR_Y + 2.3, zBack - 0.08, zBack + 0.08, 'fenceBack'))
        list.push(aabb(rx - 2.53, rx - 2.37, FLOOR_Y, FLOOR_Y + 2.3, Math.min(zBack, zFrontSide) - 0.08, Math.max(zBack, zFrontSide) + 0.08, 'fenceLeft'))
        list.push(aabb(rx + 2.37, rx + 2.53, FLOOR_Y, FLOOR_Y + 2.3, Math.min(zBack, zFrontSide) - 0.08, Math.max(zBack, zFrontSide) + 0.08, 'fenceRight'))
        list.push(fromCenterSize(rx - 2.45, FLOOR_Y + 1.1, zFrontSide, 0.16, 2.3, 0.16, 'curtainL'))
        list.push(fromCenterSize(rx + 2.45, FLOOR_Y + 1.1, zFrontSide, 0.16, 2.3, 0.16, 'curtainR'))
      }
    }

    if (line.stage === 'welding') {
      list.push(fromCenterSize(-half + 6, 1.15, -W / 2 - 3.2, 5.2, 2.0, 2.2, 'weldRack'))
      list.push(fromCenterSize(-half + 6, 2.7, -W / 2 - 3.2, 2.0, 1.7, 1.7, 'weldDrum'))
      list.push(fromCenterSize(half - 14, 0.85, -W / 2 - 3.1, 4.8, 1.2, 2.0, 'weldRackE'))
      for (let i = 0; i < 4; i += 1) list.push(fromCenterSize(half - 15.6 + i * 1.1, 1.75, -W / 2 - 3.1, 0.8, 0.8, 1.2, 'weldBoxE'))
    }

    if (line.stage === 'paint') {
      const boothLength = L * 0.76
      const boothHeight = 9.0
      const boothDepth = W + 5
      const portalHalfW = 2.3
      const portalTopY = 4.8
      const sideSegD = (boothDepth - portalHalfW * 2) / 2
      for (const sz of [-1, 1]) list.push(aabb(-boothLength / 2, boothLength / 2, 0, boothHeight, sz * boothDepth / 2 - 0.07, sz * boothDepth / 2 + 0.07, 'boothSide'))
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const segZ = sz * (portalHalfW + sideSegD / 2)
          list.push(fromCenterSize(sx * boothLength / 2, boothHeight / 2, segZ, 0.16, boothHeight, sideSegD, 'boothEndSeg'))
        }
        list.push(fromCenterSize(sx * boothLength / 2, (portalTopY + boothHeight) / 2, 0, 0.16, boothHeight - portalTopY, portalHalfW * 2, 'boothHeader'))
      }
      for (let i = 0; i <= 6; i += 1) {
        const px = -boothLength / 2 + (i / 6) * boothLength
        for (const sz of [-1, 1]) list.push(fromCenterSize(px, boothHeight / 2, sz * (boothDepth / 2 + 0.2), 0.3, boothHeight, 0.3, 'boothColumn'))
      }
      list.push(fromCenterSize(0, boothHeight + 0.2, 0, boothLength, 0.38, boothDepth, 'boothRoof'))
      const ovenLength = L * 0.2
      const ovenX = half - ovenLength / 2 - 1.5
      const tunnelHalfZ = 4.9
      for (const sz of [-1, 1]) list.push(fromCenterSize(ovenX, 2.875, sz * tunnelHalfZ, ovenLength, 4.4, 0.24, 'ovenWall'))
      list.push(fromCenterSize(ovenX, 5.25, 0, ovenLength + 0.4, 0.35, tunnelHalfZ * 2 + 0.5, 'ovenRoof'))
      for (const sz of [-1, 1]) {
        list.push(fromCenterSize(ovenX, 2.5, sz * (tunnelHalfZ - 0.28), ovenLength - 1.6, 0.16, 0.1, 'heaterLow'))
        list.push(fromCenterSize(ovenX, 3.3, sz * (tunnelHalfZ - 0.28), ovenLength - 1.6, 0.16, 0.1, 'heaterHigh'))
      }
      list.push(fromCenterSize(-half + 12, 1.6, W / 2 + 4.8, 5.2, 2.4, 2.4, 'chemCabinet'))
      list.push(fromCenterSize(-half + 10.5, 3.3, W / 2 + 4.8, 1.0, 3.0, 1.0, 'chemTank'))
      list.push(fromCenterSize(half - 12, 1.4, -W / 2 - 3.2, 2.2, 2.6, 1.8, 'paintRack'))
      list.push(fromCenterSize(0, 7.9, 0, L - 4, 0.24, 0.34, 'paintBeam'))
    }

    if (line.stage === 'assembly') {
      for (let i = 0; i < 6; i += 1) {
        const x = -half + 18 + i * ((L - 36) / 5)
        for (const sz of [-1, 1]) list.push(fromCenterSize(x, 4.3, sz * (W / 2 + 4.6), 0.45, 8.6, 0.45, 'asmPost'))
        list.push(fromCenterSize(x, 8.75, 0, 0.6, 0.5, W + 10, 'asmCrossbeam'))
        list.push(fromCenterSize(x, 8.45, 0, 1.0, 0.35, 1.0, 'asmTopBox'))
      }
      for (let i = 0; i < 5; i += 1) {
        const tx = -half + 24 + i * 48
        for (let s = 0; s < 4; s += 1) list.push(fromCenterSize(tx, 1.05 + s * 0.34, -W / 2 - 6.8, 1.24, 0.32, 1.24, 'tireStack'))
        list.push(fromCenterSize(tx + 4, 0.9, W / 2 + 6.4, 3.4, 1.0, 2.0, 'seatRack'))
        list.push(fromCenterSize(tx + 4, 1.9, W / 2 + 6.4, 2.8, 1.1, 1.6, 'seatBox'))
      }
      const archX = half - 10
      for (const sz of [-1, 1]) list.push(fromCenterSize(archX, 2.7, sz * (W / 2 + 2.6), 0.5, 5.4, 0.5, 'archPost'))
      list.push(fromCenterSize(archX, 5.45, 0, 0.65, 0.55, W + 6, 'archBeam'))
      list.push(fromCenterSize(archX, 5.08, 0, 0.12, 0.28, W + 3.5, 'archLightW'))
      list.push(fromCenterSize(archX, 4.6, 0, 0.18, 0.18, W + 2, 'archLightC'))
    }
    return list
  }

  it('全部 8 条产线的线首/线尾棚所有构件（侧墙/顶盖/灯带/立柱）与机架及附件 AABB 零相交', () => {
    const collisions = []
    for (const line of LINES) {
      const bg = accessoryBoxes(line)
      for (const isTail of [false, true]) {
        const hood = endHoodBoxes(line, isTail)
        for (const hb of hood) {
          for (const ab of bg) {
            if (boxesOverlap(hb, ab)) collisions.push(`${line.id} ${isTail ? 'tail' : 'head'} ${hb.kind}(${hb.cx.toFixed(2)},${hb.cy.toFixed(2)},${hb.cz.toFixed(2)}) × ${ab.tag}`)
          }
        }
        for (let i = 0; i < hood.length; i += 1) {
          for (let j = i + 1; j < hood.length; j += 1) {
            if (boxesOverlap(hood[i], hood[j])) collisions.push(`${line.id} hoodSelfOverlap ${hood[i].kind}×${hood[j].kind}`)
          }
        }
      }
    }
    expect(collisions).toEqual([])
  })

  it('静态防穿模检查具备可证伪性：旧版侧墙内移位置确实撞上烘干炉顶板与加热灯管', () => {
    const line = LINES.find((l) => l.stage === 'paint')
    const bg = accessoryBoxes(line)
    const hood = endHoodBoxes(line, true)
    const oldWall = { ...hood.find((b) => b.kind === 'sideWall' && b.side === 1) }
    oldWall.cz = 4.53
    oldWall.minZ = oldWall.cz - oldWall.d / 2
    oldWall.maxZ = oldWall.cz + oldWall.d / 2
    expect(bg.some((ab) => ab.tag === 'ovenRoof' && boxesOverlap(oldWall, ab))).toBe(true)
    expect(bg.some((ab) => ab.tag.startsWith('heater') && boxesOverlap(oldWall, ab))).toBe(true)
  })
})

describe('皮带贴图 UV（含 repeat.x）真实零滑移公式', () => {
  const wrapDelta = (d, span) => {
    let r = ((d % span) + span) % span
    if (r > span / 2) r -= span
    return r
  }

  it('跨多次纹理周期回绕后，纹理特征世界位移与工件位移严格相等（含 repeat≈28 情形）', () => {
    for (const line of LINES) {
      const beltPlaneLen = line.length - 1.6
      const repeatX = Math.max(2, line.length / 4.2)
      const texPeriodLen = beltPlaneLen / repeatX
      const spanX = line.length - 0.9
      let prevPhase = 0.31
      let prevSurf = beltTextureSurfaceWorldX(beltTextureOffsetForPhase(prevPhase, spanX, beltPlaneLen, repeatX), repeatX, beltPlaneLen)
      let accumSurf = 0
      let accumPhaseMeters = 0
      for (let i = 0; i < 4000; i += 1) {
        const phase = (prevPhase + 0.0001) % 1
        const surf = beltTextureSurfaceWorldX(beltTextureOffsetForPhase(phase, spanX, beltPlaneLen, repeatX), repeatX, beltPlaneLen)
        accumSurf += wrapDelta(surf - prevSurf, texPeriodLen)
        accumPhaseMeters += wrapDelta((phase - prevPhase) * spanX, spanX)
        prevPhase = phase
        prevSurf = surf
      }
      const expected = 0.4 * spanX
      expect(accumSurf).toBeCloseTo(expected, 5)
      expect(accumPhaseMeters).toBeCloseTo(expected, 5)
      expect(Math.abs(accumSurf - accumPhaseMeters)).toBeLessThan(1e-6)
      expect(Math.abs(accumSurf - expected / repeatX)).toBeGreaterThan(expected * 0.8)
    }
  })

  it('连廊皮带贴图按累计里程滚动时同样与里程零滑移', () => {
    for (const cfg of TRANSFER_LINKS) {
      const mainLen = cfg.belt.endMainS - cfg.belt.startMainS
      const repeatX = Math.max(2, mainLen / 3.6)
      const texPeriodLen = mainLen / repeatX
      let mileage = 12.345
      let prevSurf = beltTextureSurfaceWorldX(beltTextureOffsetForMileage(mileage, mainLen, repeatX), repeatX, mainLen)
      let accum = 0
      for (let i = 0; i < 5000; i += 1) {
        mileage += 0.0077
        const surf = beltTextureSurfaceWorldX(beltTextureOffsetForMileage(mileage, mainLen, repeatX), repeatX, mainLen)
        accum += wrapDelta(surf - prevSurf, texPeriodLen)
        prevSurf = surf
      }
      expect(accum).toBeCloseTo(5000 * 0.0077, 5)
    }
  })
})

describe('手动产能边界、非对称守恒与跨班次稳定性', () => {
  it('输入 0/负数/NaN/Infinity 单调一致处理，单线 5~90 与 UI 滑块/步进量程完全一致', () => {
    const sim = new FactoryTwinSimulator({ warmupHours: 0 })
    const seq = [0, 0.5, 5, 10, 30, 60, 120, 200].map((v) => sim.setPlantCapacityJph(v))
    expect(seq).toEqual([10, 10, 10, 10, 30, 60, 90, 90])
    const beforeNaN = sim.getPlantManualTargetJph()
    expect(sim.setPlantCapacityJph(NaN)).toBe(beforeNaN)
    expect(sim.setPlantCapacityJph(Infinity)).toBe(beforeNaN)
    expect(sim.setLineCapacityJph('stamping-a', 0)).toBe(5)
    expect(sim.setLineCapacityJph('stamping-a', 1000)).toBe(90)
    expect(sim.setLineCapacityJph('stamping-a', NaN)).toBe(90)
    const l = sim.lineMap['stamping-a']
    const d = l.devices.find((x) => x.kind === 'press')
    sim.setLineCapacityJph('stamping-a', 5)
    const phL0 = l.phase
    const phD0 = d.phase
    const t0 = sim.simTime
    sim.advance(10)
    expect(((l.phase - phL0) % 1 + 1) % 1).toBeCloseTo((sim.simTime - t0) / (3600 / 5), 6)
    expect(d.phase).not.toBe(phD0)
  })

  it('极端非对称手动产能连续运行 14 仿真小时：cumTotals 跨班次守恒为 1，且班次翻转时当班 dailyOutput/progress 正常归零', () => {
    const sim = new FactoryTwinSimulator({ warmupHours: 0.5 })
    for (const id of ['stamping-a', 'stamping-b', 'welding-a', 'welding-b']) sim.setLineCapacityJph(id, 60)
    for (const id of ['paint-a', 'paint-b']) sim.setLineCapacityJph(id, 5)
    const totalSec = 14 * 3600
    const dt = 2
    const errors = []
    let rollovers = 0
    let prevShiftElapsed = sim.shiftElapsed
    for (let t = 0; t < totalSec; t += dt) {
      sim.advance(dt)
      // 守恒用 cumTotals 差值恒等于 buffers（跨班次永不破坏）
      if (Math.abs((sim.cumTotals.stamped - sim.cumTotals.welded) - sim.buffers.stampingOut) > 1e-6) errors.push(`stampingOut diff t=${t}`)
      if (Math.abs((sim.cumTotals.welded - sim.cumTotals.painted) - sim.buffers.weldingOut) > 1e-6) errors.push(`weldingOut diff t=${t}`)
      if (Math.abs((sim.cumTotals.painted - sim.cumTotals.assembled) - sim.buffers.paintOut) > 1e-6) errors.push(`paintOut diff t=${t}`)
      for (const k of ['stampingOut', 'weldingOut', 'paintOut']) {
        if (sim.buffers[k] < -1e-9 || sim.buffers[k] > 180 + 1e-9) errors.push(`${k} out of bounds ${sim.buffers[k]} t=${t}`)
      }
      // 班次翻转检测：shiftElapsed 回绕时，当班 totals 与 finishedToday 同步清零（显示计数归零、守恒 cumTotals 不清零）
      if (sim.shiftElapsed < prevShiftElapsed - 1e-6) {
        rollovers += 1
        if (sim.totals.assembled !== 0 || sim.finishedToday !== 0 || sim.totals.stamped !== 0) errors.push(`rollover 当班计数未清零 t=${t}`)
      }
      prevShiftElapsed = sim.shiftElapsed
      if (errors.length > 20) break
    }
    expect(rollovers).toBeGreaterThanOrEqual(1) // 确认确实跨越了班次边界（非空泛验证）
    expect(errors).toEqual([])
    expect(sim.flowIntegrity()).toBeGreaterThanOrEqual(0.999)
    const snapEnd = sim.getSnapshot()
    expect(snapEnd.plant.flowIntegrity).toBeGreaterThanOrEqual(0.999)
    expect(snapEnd.plant.dailyOutput).toBe(Math.round(sim.totals.assembled))
    // 当班进度与当班产量一致（不会钉在 100%）
    expect(snapEnd.plant.progress).toBeLessThan(100)
    for (const id of ['stamping-a', 'welding-b']) expect(sim.lineMap[id].actualJph).toBe(60)
    for (const id of ['paint-a', 'paint-b']) expect(sim.lineMap[id].actualJph).toBe(5)
  }, 20000)

  it('手动目标与瓶颈实时值解耦：单线微调不改全局手动设定值与均摊标志', () => {
    const sim = new FactoryTwinSimulator({ warmupHours: 0 })
    sim.setPlantCapacityJph(60)
    expect(sim.getSnapshot().plant.manualTargetJph).toBe(60)
    expect(sim.getSnapshot().plant.capacityUniform).toBe(true)
    sim.setLineCapacityJph('stamping-a', 20)
    const p = sim.getSnapshot().plant
    expect(p.manualTargetJph).toBe(60)
    expect(p.capacityUniform).toBe(false)
    expect(p.actualJph).toBeLessThan(60)
    expect(sim.getPlantManualTargetJph()).toBe(60)
  })
})

describe('首轮相位错峰精度与接驳节拍随手动产能联动', () => {
  it('非整除步长（0.37s）与大步长（5s）下首轮启动延时余量均不丢失，B 车精确在 startDelay 到期开始装料计时', () => {
    for (const step of [0.37, 5]) {
      const sim = new FactoryTwinSimulator({ warmupHours: 0 })
      const shB = sim.shuttles.find((s) => s.id === 'shuttle-stamp-b')
      const delayB = shB.startDelayRemaining
      expect(delayB).toBeGreaterThan(7)
      for (let t = 0; t < delayB + 3.0; t += step) sim.advance(step)
      const expectedTimer = Math.min(4.2, Math.max(0, sim.simTime - delayB))
      expect(shB.timer).toBeCloseTo(expectedTimer, 8)
      // 不整除步长情况下，旧实现会因整步丢弃产生最大 1 个 step 的偏差；此处用 1e-8 精度锁定无丢余量
    }
  })

  it('低产能设定下台车机械节拍同步放慢，接驳完成速率随手动产能显著缩放', () => {
    const measure = (jph) => {
      const sim = new FactoryTwinSimulator({ warmupHours: 0 })
      sim.setPlantCapacityJph(jph)
      for (let t = 0; t < 300; t += 2) sim.advance(2)
      const c0 = sim.transferLinks.map((l) => l.completedTransfers)
      for (let t = 0; t < 1800; t += 2) sim.advance(2)
      return sim.transferLinks.map((l, i) => ((l.completedTransfers - c0[i]) / 1800) * 3600)
    }
    const low = measure(12)
    const nominal = measure(60)
    low.forEach((rate, i) => {
      expect(nominal[i]).toBeGreaterThan(rate * 3)
    })
  })
})

describe('主线皮带跨圈回绕零瞬移（beltPhaseTotal）', () => {
  it('连续跨越 ≥2 次 line.phase 1→0 回绕时，纹理特征单帧位移严格等于理论步长（而旧取模 phase 在同点出现 >0.2m 跳变）', () => {
    const wrap = (d, span) => { let r = ((d % span) + span) % span; if (r > span / 2) r -= span; return r }
    const sim = new FactoryTwinSimulator({ warmupHours: 0 })
    const line = sim.lineMap['stamping-a']
    const beltPlaneLen = line.length - 1.6
    const repeatX = Math.max(2, line.length / 4.2)
    const texPeriodLen = beltPlaneLen / repeatX
    const spanX = line.length - 0.9
    let prevTotal = line.beltPhaseTotal
    let prevWrapped = line.phase
    let prevSurfUnwrapped = beltTextureSurfaceWorldX(beltTextureOffsetForPhase(prevTotal, spanX, beltPlaneLen, repeatX), repeatX, beltPlaneLen)
    let prevSurfOld = beltTextureSurfaceWorldX(beltTextureOffsetForPhase(prevWrapped, spanX, beltPlaneLen, repeatX), repeatX, beltPlaneLen)
    let wraps = 0
    let maxErrUnwrapped = 0
    let maxJumpOld = 0
    const dt = 0.25
    for (let i = 0; i < Math.ceil(300 / dt); i += 1) {
      sim.advance(dt)
      if (line.phase < prevWrapped) wraps += 1
      const surfNew = beltTextureSurfaceWorldX(beltTextureOffsetForPhase(line.beltPhaseTotal, spanX, beltPlaneLen, repeatX), repeatX, beltPlaneLen)
      const surfOld = beltTextureSurfaceWorldX(beltTextureOffsetForPhase(line.phase, spanX, beltPlaneLen, repeatX), repeatX, beltPlaneLen)
      const expectedStep = (dt / line.cycleSec) * spanX
      maxErrUnwrapped = Math.max(maxErrUnwrapped, Math.abs(wrap(surfNew - prevSurfUnwrapped, texPeriodLen) - expectedStep))
      maxJumpOld = Math.max(maxJumpOld, Math.abs(wrap(surfOld - prevSurfOld, texPeriodLen) - expectedStep))
      prevTotal = line.beltPhaseTotal
      prevWrapped = line.phase
      prevSurfUnwrapped = surfNew
      prevSurfOld = surfOld
    }
    expect(wraps).toBeGreaterThanOrEqual(2) // 确实跨过相位回绕点（非空泛）
    expect(maxErrUnwrapped).toBeLessThan(1e-9) // beltPhaseTotal 全程无瞬移
    expect(maxJumpOld).toBeGreaterThan(0.2) // 旧取模公式在回绕帧确有 >0.2m 跳变（证伪对照）
  })
})
