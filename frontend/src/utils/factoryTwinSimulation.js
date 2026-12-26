import {
  PLANT,
  WORKSHOPS,
  LINES,
  DEVICES,
  PRODUCTION_STAGES,
  LINE_WIP_SLOTS,
  WORKSHOP_BY_ID,
  LINE_BY_ID,
} from '../data/factoryTwinModel.js'
import {
  TRANSFER_LINKS,
  TRANSFER_LINK_BY_ID,
  AGV_LOOPS,
  AGV_FLEET,
  FLOOR_Y,
  BELT_TOP_Y,
  PART_MODEL_DIMS,
  SHUTTLE_DIMS,
} from '../data/factoryTransferLayout.js'
import { obb3dOverlaps } from './geometryCollision.js'

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const smoothstep = (t) => {
  const u = clamp(t, 0, 1)
  return u * u * (3 - 2 * u)
}
const round = (value, digits = 1) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

const STAGE_BUFFER = {
  stamping: 'stampingOut',
  welding: 'weldingOut',
  paint: 'paintOut',
  assembly: 'finished',
}

const STAGE_TOTAL = {
  stamping: 'stamped',
  welding: 'welded',
  paint: 'painted',
  assembly: 'assembled',
}

const BUFFER_CAPS = Object.fromEntries(PRODUCTION_STAGES.map((stage) => [stage.buffer, stage.bufferCap]))

/**
 * 汽车工厂数字孪生仿真引擎。
 *
 * 一条时间轴同时驱动四级视图：
 *  - 设备相位/健康度/工况 → 产线节拍/OEE → 车间产能 → 全厂 JPH 与今日产量；
 *  - 冲压、焊装、涂装、总装之间通过在制品缓冲区流转，保证上下游数量守恒；
 *  - 固定随机种子 + 固定预热时长，保证测试与演示可复现。
 */
export class FactoryTwinSimulator {
  constructor({ seed = 20261111, warmupHours = 5.2, shiftHours = PLANT.shiftHours } = {}) {
    this.seed = seed
    this.shiftHours = shiftHours
    this.shiftLength = shiftHours * 3600
    this.simTime = 0
    this.shiftElapsed = 0
    this.speed = 1
    this.paused = false

    this.buffers = { stampingOut: 0, weldingOut: 0, paintOut: 0 }
    this.totals = { stamped: 0, welded: 0, painted: 0, assembled: 0 } // 当班显示计数（班次翻转清零，驱动 dailyOutput/outputToday/progress）
    this.cumTotals = { stamped: 0, welded: 0, painted: 0, assembled: 0 } // 全周期守恒计数（班次翻转永不清零，与 buffers 恒等）
    this.finishedToday = 0
    this.finishedHistory = []
    this.trend = []
    this.lastTrendAt = 0

    this.lines = LINES.map((line, index) => ({
      ...line,
      phase: (0.08 + index * 0.11) % 1,
      beltPhaseTotal: (0.08 + index * 0.11) % 1, // 不取模累计线相位：驱动皮带纹理避免每圈 1→0 回绕时的条纹瞬移
      oee: 0,
      actualJph: 0,
      actualTaktSec: 0,
      status: 'running',
      exceptions: [],
      health: 95,
      outputToday: 0,
      wip: 0,
      progress: 0,
      devices: [],
    }))
    this.lineMap = Object.fromEntries(this.lines.map((line) => [line.id, line]))

    this.devices = DEVICES.map((item) => ({
      ...item,
      phase: item.phase,
      status: item.warning?.status || 'running',
      health: item.warning?.health ?? item.healthBase,
      cycles: item.baseCycles,
      runtimeHours: item.baseRuntimeHours,
      exception: item.exception || '',
      stepIndex: 0,
      stepProgress: 0,
    }))
    this.deviceMap = Object.fromEntries(this.devices.map((item) => [item.id, item]))

    for (const line of this.lines) {
      line.devices = line.deviceIds.map((id) => this.deviceMap[id]).filter(Boolean)
      // 手动产能契约：ratedJph 为设计额定（30 JPH），manualJph 为用户手动设定值（默认等于额定，不自动漂移）
      line.ratedJph = line.targetJph
      line.manualJph = line.targetJph
    }
    this.capacityMode = 'manual'
    this.plantManualJph = PLANT.designJph // 全厂手动设定目标值（仅由 setPlantCapacityJph 写入，单线微调不改写该值）

    this.refreshLineMetrics()
    this.initTransfers()
    this.initAgvs()

    const warmupSeconds = Math.max(0, warmupHours * 3600)
    let remaining = warmupSeconds
    while (remaining > 1e-6) {
      const step = Math.min(5, remaining)
      this.advance(step)
      remaining -= step
    }
  }

  setSpeed(multiplier) {
    this.speed = clamp(Number(multiplier) || 1, 0.25, 8)
    return this.speed
  }

  setPaused(paused) {
    this.paused = !!paused
    return this.paused
  }

  togglePaused() {
    this.paused = !this.paused
    return this.paused
  }

  /**
   * 手动产能调节：设定全厂目标产能（JPH，两线并行均摊到 8 条产线，每条线 targetJph = JPH/2）。
   * 设定后产能指标严格恒定，仅在再次手动调用时改变，绝不随仿真时间自动起伏。
   */
  setPlantCapacityJph(jph) {
    const n = Number(jph)
    if (!Number.isFinite(n)) return this.getPlantManualTargetJph() // 非有限输入（NaN/Infinity/空串外的非法值）忽略，不突跳
    const value = round(clamp(n, 10, PLANT.designJph * 1.5), 2)
    this.plantManualJph = value
    const perLine = round(value / 2, 2)
    for (const line of this.lines) {
      line.manualJph = perLine
      line.targetJph = perLine
    }
    this.applyManualCapacity()
    return this.getPlantManualTargetJph()
  }

  setCapacityMultiplier(multiplier) {
    const m = clamp(Number(multiplier) || 1, 0.15, 1.5)
    return this.setPlantCapacityJph(round(PLANT.designJph * m, 1))
  }

  /** 单独手动调节某条产线的目标产能（JPH，范围 5~90 与 UI 滑块/步进一致），其余产线保持原设定不变 */
  setLineCapacityJph(lineId, jph) {
    const line = this.lineMap[lineId]
    if (!line) return null
    const n = Number(jph)
    if (!Number.isFinite(n)) return line.actualJph // 非法输入忽略并保持当前值
    const value = round(clamp(n, 5, PLANT.designJph * 1.5), 2) // 下限 5 杜绝 0 产能下皮带爬而机械臂冻结的脱节
    line.manualJph = value
    line.targetJph = value
    this.applyManualCapacity()
    return line.actualJph
  }

  getLineCapacityJph(lineId) {
    return this.lineMap[lineId]?.actualJph ?? null
  }

  applyManualCapacity() {
    for (const line of this.lines) {
      line.targetJph = line.manualJph
      line.actualJph = line.manualJph
      line.cycleSec = line.actualJph > 0 ? 3600 / line.actualJph : 3600
      line.actualTaktSec = 3600 / Math.max(line.actualJph, 0.01)
      if (line.baseOeeRatio != null) line.oee = line.baseOeeRatio
    }
  }

  getPlantManualTargetJph() {
    return round(this.plantManualJph ?? PLANT.designJph, 1)
  }

  tick(dtSeconds) {
    if (this.paused) return
    const dt = Math.max(0, Math.min(Number(dtSeconds) || 0, 0.25))
    if (dt <= 0) return
    this.advance(dt * this.speed)
  }

  advance(dt) {
    if (!(dt > 0)) return
    this.simTime += dt
    this.shiftElapsed += dt

    for (const device of this.devices) {
      const line = device.lineId ? this.lineMap[device.lineId] : null
      // 设备动作速率与手动产能设定同步：以额定 30 JPH 为基准按比例缩放，非自动波动
      const lineFactor = line ? clamp(line.actualJph / Math.max(line.ratedJph || 30, 1), 0, 3) : 1
      const slowFactor = device.status === 'warning' ? 0.82 : 1
      const stepCycles = device.status !== 'fault' ? (dt / device.cycleSec) * lineFactor * slowFactor : 0
      if (device.status !== 'fault') {
        device.phase = (device.phase + stepCycles) % 1
      }
      const baseHealth = device.warning?.health ?? device.healthBase
      device.health = clamp(baseHealth + Math.sin(this.simTime * 0.027 + device.index * 0.71) * 0.75, 0, 100)
      // 累计循环数与实际相位推进圈数同步（手动调产能缩放节拍后，循环数与机械动作严格一致）
      device.cycleAcc = (device.cycleAcc || 0) + stepCycles
      device.cycles = device.baseCycles + Math.floor(device.cycleAcc)
      device.runtimeHours = device.baseRuntimeHours + this.shiftElapsed / 3600
      const stepCount = Math.max(1, device.steps.length)
      device.stepIndex = Math.min(stepCount - 1, Math.floor(device.phase * stepCount))
      device.stepProgress = (device.phase * stepCount) % 1
    }

    for (const line of this.lines) {
      if (line.status === 'fault' || line.actualJph <= 0) continue // 0 产能防御：工件/皮带与设备同步冻结
      // cycleSec 已由手动产能计算（3600/actualJph），相位推进速率与设定产能精确成正比
      const dPhase = dt / line.cycleSec
      line.beltPhaseTotal += dPhase
      line.phase = (line.phase + dPhase) % 1
    }

    this.advanceFlow(dt)
    this.advanceTransfers(dt)
    this.advanceAgvs(dt)
  }

  // ==================== 线间/跨工艺高联动接驳仿真（互锁状态机 + 连续积分） ====================

  initTransfers() {
    this.shuttles = []
    this.transferLinks = []
    this.transferParts = []
    this._nextTransferPartId = 1
    for (const cfg of TRANSFER_LINKS) {
      const linkState = {
        id: cfg.id,
        cfg,
        beltSpeed: cfg.baseBeltSpeed,
        beltMileage: 0,
        inTransitCount: 0,
        beltPartCount: 0,
        deckPartCount: 0,
        completedTransfers: 0,
        absorbedCount: 0,
        interlockWaits: 0,
        status: 'running',
      }
      // 标称单周期（与 advanceShuttle 内 T_LOAD/T_MOVE/T_ROT/T_RETURN 常量一致 + 推料段时长估算），用于首轮相位错峰
      const nominalCycleSec = 4.2 + 5.0 + (cfg.needsTurn ? 2.4 : 0.6) + cfg.sLeave / (cfg.baseBeltSpeed || 1.55) + 4.4
      const shuttleStates = cfg.shuttles.map((s, idx) => ({
        id: s.id,
        linkId: cfg.id,
        name: s.name,
        nameEn: s.nameEn,
        sourceLineId: s.sourceLineId,
        xTrack: cfg.xTrack,
        zSrc: s.zSrc,
        zMerge: s.zMerge,
        z: s.zSrc,
        yaw: 0,
        returnFromYaw: 0,
        state: 'loading',
        timer: 0,
        // 首轮装料启动延时：按布局 phaseOffset（A=0、B=0.5）错开半个标称周期，使双车交替合流而非同步抢令牌
        startDelayRemaining: round((s.phaseOffset ?? (idx * 0.5)) * nominalCycleSec, 3),
        pushS: 0,
        pushStarted: false,
        carryingPartId: null,
        interlockHold: false,
        cycles: 0,
        loadedCount: 0,
        unloadedCount: 0,
        status: 'running',
        handshake: 'READY',
      }))
      linkState.mergeTokenShuttleId = null
      linkState.shuttleStates = shuttleStates
      this.shuttles.push(...shuttleStates)
      this.transferLinks.push(linkState)
    }
  }

  initAgvs() {
    this.agvs = AGV_FLEET.map((a) => {
      const loop = AGV_LOOPS.find((l) => l.id === a.loopId)
      const s = a.offsetS * loop.totalLength
      const p = loop.pointAt(s)
      return {
        id: a.id,
        loopId: a.loopId,
        name: a.name,
        nameEn: a.nameEn,
        s,
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        speed: 4.2,
        status: 'running',
      }
    })
  }

  getShuttleLinkConfig(shuttle) {
    return TRANSFER_LINK_BY_ID[shuttle.linkId]
  }

  advanceAgvs(dt) {
    if (!(dt > 0)) return
    for (const agv of this.agvs) {
      const loop = AGV_LOOPS.find((l) => l.id === agv.loopId)
      if (!loop) continue
      // 配送车速随全厂生产负荷联动（负荷越足配送越积极）
      const avgLoad = this.lines.reduce((s, l) => s + l.actualJph / (l.ratedJph || 30), 0) / this.lines.length
      agv.speed = 4.6 * clamp(avgLoad, 0.3, 1.6)
      agv.s = (agv.s + agv.speed * dt) % loop.totalLength
      const p = loop.pointAt(agv.s)
      agv.x = p.x
      agv.z = p.z
      // 航向最短角插值平滑（避免半圆接缝抖动）
      let dyaw = p.yaw - agv.yaw
      while (dyaw > Math.PI) dyaw -= Math.PI * 2
      while (dyaw < -Math.PI) dyaw += Math.PI * 2
      agv.yaw += dyaw * Math.min(1, dt * 10)
    }
  }

  advanceTransfers(dt) {
    if (!(dt > 0)) return
    for (const ls of this.transferLinks) {
      const cfg = ls.cfg
      const sourceLines = cfg.shuttles.map((s) => this.lineMap[s.sourceLineId]).filter(Boolean)
      const targetWs = WORKSHOP_BY_ID[cfg.toWorkshopId]
      const targetLines = targetWs ? targetWs.lineIds.map((id) => this.lineMap[id]).filter(Boolean) : []
      const upLoad = sourceLines.length ? sourceLines.reduce((s, l) => s + l.actualJph / (l.ratedJph || 30), 0) / sourceLines.length : 1
      const downLoad = targetLines.length ? targetLines.reduce((s, l) => s + l.actualJph / (l.ratedJph || 30), 0) / targetLines.length : 1
      // 连廊带速按手动产能设定比例联动（设定不变则带速恒定）
      const flowFactor = clamp(Math.min(upLoad, downLoad), 0.2, 1.6)
      ls.beltSpeed = cfg.baseBeltSpeed * flowFactor
      ls.beltMileage += ls.beltSpeed * dt
      ls.status = sourceLines.some((l) => l.status === 'fault') ? 'warning' : 'running'

      for (const sh of ls.shuttleStates) {
        this.advanceShuttle(sh, cfg, ls, dt)
      }

      // 连廊皮带上的物料以与推料完全相同的瞬时带速前进：同向同速 → 间距严格不变，永不追尾穿模
      const survivors = []
      for (const part of this.transferParts) {
        if (part.linkId !== cfg.id) {
          survivors.push(part)
          continue
        }
        if (part.mode === 'belt') {
          part.s += ls.beltSpeed * dt
          const pos = cfg.pointAtPushS(part.s)
          part.x = pos.x
          part.z = pos.z
          part.y = BELT_TOP_Y
          part.yaw = pos.yaw
          // 物料完全进入终点缓存站内部（到达外罩中心，四周均留 ≥1.1m 包络余量）后由下游接收
          if (part.s >= cfg.sHide) {
            ls.absorbedCount += 1
            continue
          }
        }
        survivors.push(part)
      }
      this.transferParts = survivors

      const linkParts = this.transferParts.filter((p) => p.linkId === cfg.id)
      ls.beltPartCount = linkParts.filter((p) => p.mode === 'belt').length
      ls.deckPartCount = linkParts.filter((p) => p.mode === 'shuttle').length
      ls.inTransitCount = ls.beltPartCount + ls.deckPartCount
      ls.totalLoadedCount = ls.shuttleStates.reduce((s, sh) => s + sh.loadedCount, 0)

      // 设备间握手状态（直接驱动 3D 三色/四色信号灯塔与 HUD 展示）
      for (const sh of ls.shuttleStates) {
        const line = this.lineMap[sh.sourceLineId]
        const srcFault = Boolean(line && line.status === 'fault')
        sh.handshake = srcFault || sh.state === 'standby'
          ? 'STANDBY_FAULT'
          : sh.interlockHold
            ? 'HOLD_INTERLOCK'
            : (sh.state === 'moving' || sh.state === 'unloading') ? 'TRANSFERRING' : 'READY'
      }
      ls.handshake = ls.shuttleStates.every((sh) => sh.handshake === 'STANDBY_FAULT')
        ? 'STANDBY_FAULT'
        : ls.shuttleStates.some((sh) => sh.handshake === 'HOLD_INTERLOCK')
          ? 'HOLD_INTERLOCK'
          : ls.shuttleStates.some((sh) => sh.handshake === 'TRANSFERRING') ? 'TRANSFERRING' : 'READY'
    }
  }

  transferPointAt(cfg, s) {
    return cfg.pointAtPushS(s)
  }

  advanceShuttle(sh, cfg, ls, dt) {
    const T_SLIDE = 1.8
    const T_LOAD = 4.2
    const T_MOVE = 5.0
    const T_ROT = cfg.needsTurn ? 2.4 : 0.6
    const T_RETURN = 4.4
    const MIN_SHUTTLE_GAP = 5.2 // 台车中心最小互锁安全间距（保证回转扫掠包络也不相交）

    const line = this.lineMap[sh.sourceLineId]
    const sourceFault = Boolean(line && line.status === 'fault')
    // 台车机械节拍（装料滑入/横移/回转/空车返回）随本台车源线手动产能比例缩放（60 JPH 时 scale=1 与原节拍一致）；
    // 推料段位置仍按 ls.beltSpeed 物理带速推进，所有机械动作仍逐帧执行 OBB 互锁检查。
    const shuttleRateScale = line && line.ratedJph > 0 ? clamp(line.actualJph / line.ratedJph, 0.2, 3) : 1
    const others = ls.shuttleStates.filter((o) => o.id !== sh.id)

    const findCarriedPart = () => this.transferParts.find((p) => p.id === sh.carryingPartId) || null
    const placePartOnShuttle = (part, x, z, yaw) => {
      if (!part) return
      part.mode = 'shuttle'
      part.shuttleId = sh.id
      part.x = x
      part.z = z
      part.y = BELT_TOP_Y
      part.yaw = yaw
      part.s = 0
    }

    // 防死锁优先级互锁：皮带/正在推送的物料永不等待台车（保持畅行）；
    // 台车携料移动（滑入/横移/回转）前检查候选位与所有其他物料 OBB ≥0.25m、与其他台车本体 ≥0.15m，不满足则原地保持。
    // 由于皮带物料始终向前移动且不被台车阻挡，等待时间必有界，故不会死锁。
    const canPlaceCarriedPart = (x, z, yaw) => {
      const dims = PART_MODEL_DIMS[cfg.partKey]
      const box = {
        x, z,
        halfX: dims.maxAbsX, halfZ: dims.halfZ,
        minY: BELT_TOP_Y, maxY: BELT_TOP_Y + dims.height,
        yaw,
      }
      for (const p of this.transferParts) {
        if (p.linkId !== cfg.id) continue
        if (sh.carryingPartId && p.id === sh.carryingPartId) continue
        const pd = PART_MODEL_DIMS[p.partKey]
        const pb = { x: p.x, z: p.z, halfX: pd.maxAbsX, halfZ: pd.halfZ, minY: p.y, maxY: p.y + pd.height, yaw: p.yaw }
        if (obb3dOverlaps(box, pb, 0.25)) return false
      }
      for (const o of others) {
        const sb = { x: o.xTrack, z: o.z, halfX: SHUTTLE_DIMS.halfX, halfZ: SHUTTLE_DIMS.halfZ, minY: FLOOR_Y, maxY: BELT_TOP_Y + 0.02, yaw: 0 }
        if (obb3dOverlaps(box, sb, 0.15)) return false
      }
      return true
    }

    if (sh.state === 'standby') {
      sh.z = sh.zSrc
      sh.yaw = 0
      sh.timer = 0
      sh.status = 'idle'
      sh.interlockHold = false
      if (!sourceFault) {
        sh.state = 'loading'
        sh.status = 'running'
      }
      return
    }

    if (sh.state === 'loading') {
      // 首轮相位错峰延时：仅消耗本帧内的 used=min(remaining, dt)，剩余 dt-used 继续执行本帧装料（余量不丢失），
      // 因此默认预热大步长（5s）与高倍速 tick 下首轮错峰间隔也精确等于设计 startDelay。
      let dtLoad = dt
      if ((sh.startDelayRemaining || 0) > 0 && !sourceFault) {
        const used = Math.min(sh.startDelayRemaining, dtLoad)
        sh.startDelayRemaining = Math.max(0, sh.startDelayRemaining - used)
        dtLoad -= used
        if (dtLoad <= 1e-9) {
          sh.timer = 0
          sh.z = sh.zSrc
          sh.yaw = 0
          sh.status = 'running'
          sh.interlockHold = false
          return
        }
      }
      // 若故障发生在装料已开始后，不丢弃已挂接物料：允许滑入段收拢到台面中心后停靠待命，保持 loaded/unloaded 守恒
      const maxTimerAllowed = sourceFault ? T_SLIDE : T_LOAD
      if (!sh.carryingPartId && !sourceFault) {
        const part = {
          id: `tp-${this._nextTransferPartId++}`,
          linkId: cfg.id,
          partKey: cfg.partKey,
          mode: 'shuttle',
          shuttleId: sh.id,
          s: 0,
          x: sh.xTrack,
          y: BELT_TOP_Y,
          z: sh.zSrc,
          yaw: 0,
        }
        this.transferParts.push(part)
        sh.carryingPartId = part.id
        sh.loadedCount += 1
      }
      sh.status = sourceFault ? 'idle' : 'running'
      sh.z = sh.zSrc
      sh.yaw = 0
      const nextLoadTimer = Math.min(maxTimerAllowed, sh.timer + dtLoad * shuttleRateScale)
      const ext = cfg.extByLine.find((e) => e.lineId === sh.sourceLineId)
      const startX = ext ? ext.pickupStartX : sh.xTrack - 1.4
      const pxNext = startX + (sh.xTrack - startX) * smoothstep(nextLoadTimer / T_SLIDE)
      if (canPlaceCarriedPart(pxNext, sh.zSrc, 0)) {
        sh.timer = nextLoadTimer
        placePartOnShuttle(findCarriedPart(), pxNext, sh.z, 0)
        sh.interlockHold = false
      } else {
        const holdU = smoothstep(sh.timer / T_SLIDE)
        placePartOnShuttle(findCarriedPart(), startX + (sh.xTrack - startX) * holdU, sh.z, 0)
        sh.interlockHold = !sourceFault
      }
      if (sourceFault) return // 源线故障：台面停靠等待（已载物料稳贴台面），不进入合流区
      if (sh.timer >= T_LOAD) {
        // 合流位令牌互斥：同一时刻仅一台台车持有令牌进入 zMerge 合流区，根除双向对称互顶死锁
        const tokenFree = ls.mergeTokenShuttleId == null || ls.mergeTokenShuttleId === sh.id
        if (tokenFree) {
          ls.mergeTokenShuttleId = sh.id
          sh.state = 'moving'
          sh.timer = 0
          sh.interlockHold = false
        } else {
          sh.interlockHold = true
          ls.interlockWaits += 1
        }
      }
      return
    }

    if (sh.state === 'moving') {
      sh.status = 'running'
      const nextTimer = Math.min(T_MOVE, sh.timer + dt * shuttleRateScale)
      const zNext = sh.zSrc + (sh.zMerge - sh.zSrc) * smoothstep(nextTimer / T_MOVE)
      const clear = others.every((o) => Math.abs(o.z - zNext) >= MIN_SHUTTLE_GAP) && canPlaceCarriedPart(sh.xTrack, zNext, 0)
      if (clear) {
        sh.timer = nextTimer
        sh.z = zNext
        sh.interlockHold = false
      } else {
        sh.interlockHold = true
        ls.interlockWaits += 1
      }
      sh.yaw = 0
      placePartOnShuttle(findCarriedPart(), sh.xTrack, sh.z, 0)
      if (sh.timer >= T_MOVE && !sh.interlockHold) {
        sh.state = 'unloading'
        sh.timer = 0
        sh.pushS = 0
        sh.pushStarted = false
      }
      return
    }

    if (sh.state === 'unloading') {
      sh.status = 'running'
      sh.z = sh.zMerge
      const part = findCarriedPart()
      if (sh.timer < T_ROT) {
        const targetYaw = cfg.targetYaw
        const nextTimer = Math.min(T_ROT, sh.timer + dt * shuttleRateScale)
        const yawNext = cfg.needsTurn ? targetYaw * smoothstep(nextTimer / T_ROT) : 0
        if (canPlaceCarriedPart(sh.xTrack, sh.zMerge, yawNext)) {
          sh.timer = nextTimer
          sh.yaw = yawNext
          sh.interlockHold = false
        } else {
          sh.interlockHold = true
          ls.interlockWaits += 1
        }
        placePartOnShuttle(part, sh.xTrack, sh.zMerge, sh.yaw)
        return
      }
      // 推料段：台车台面回转已完成（yaw = targetYaw），物料沿统一推送路径坐标 s 以连廊带速前进
      sh.yaw = cfg.targetYaw
      if (!sh.pushStarted) {
        // 互锁不变量：皮带上所有物料的 s 坐标均已越过安全阈值，且另一台车未处于推料中。
        // 此后新旧物料在推送/皮带段速度恒等（同为 ls.beltSpeed），s 间距守恒 → 永不追尾穿模。
        const safetyClearS = cfg.pushDist + cfg.partHalfFlowLen * 2 + 3.0
        const entryBusy = this.transferParts.some((p) => p.linkId === cfg.id && p.mode === 'belt' && p.s < safetyClearS)
        const otherPushing = others.some((o) => o.state === 'unloading' && o.pushStarted)
        if (entryBusy || otherPushing) {
          sh.interlockHold = true
          ls.interlockWaits += 1
          placePartOnShuttle(part, sh.xTrack, sh.zMerge, sh.yaw)
          return
        }
        sh.pushStarted = true
        sh.interlockHold = false
      }
      sh.pushS += ls.beltSpeed * dt
      const pos = cfg.pointAtPushS(sh.pushS)
      if (part) {
        part.mode = 'shuttle'
        part.s = sh.pushS
        part.x = pos.x
        part.z = pos.z
        part.y = BELT_TOP_Y
        part.yaw = pos.yaw
      }
      if (sh.pushS >= cfg.sLeave) {
        // 物料已完全脱离台车并落在固定承载面（皮带/过渡辊床）上：移交皮带模式（位置与速度完全连续）
        if (part) {
          part.mode = 'belt'
          part.shuttleId = null
          part.s = sh.pushS
        }
        sh.carryingPartId = null
        sh.unloadedCount += 1
        sh.state = 'returning'
        sh.timer = 0
        sh.returnFromYaw = sh.yaw
        ls.completedTransfers += 1
      }
      return
    }

    if (sh.state === 'returning') {
      sh.status = 'running'
      const nextTimer = Math.min(T_RETURN, sh.timer + dt * shuttleRateScale)
      const zNext = sh.zMerge + (sh.zSrc - sh.zMerge) * smoothstep(nextTimer / T_RETURN)
      // 返回源位不会与正在远离对方的车冲突；若另一车恰好贴近则短暂互锁等待
      const clear = others.every((o) => Math.abs(o.z - zNext) >= MIN_SHUTTLE_GAP)
      if (clear) {
        sh.timer = nextTimer
        sh.z = zNext
        sh.interlockHold = false
      } else {
        sh.interlockHold = true
        ls.interlockWaits += 1
      }
      const baseYaw = sh.returnFromYaw ?? (cfg.needsTurn ? cfg.targetYaw : 0)
      sh.yaw = baseYaw * (1 - smoothstep(sh.timer / T_RETURN))
      if (sh.timer >= T_RETURN && !sh.interlockHold) {
        if (ls.mergeTokenShuttleId === sh.id) ls.mergeTokenShuttleId = null
        sh.yaw = 0
        sh.timer = 0
        sh.cycles += 1
        if (sourceFault) {
          sh.state = 'standby'
          sh.status = 'idle'
        } else {
          sh.state = 'loading'
        }
      }
    }
  }

  advanceFlow(dt) {
    const hours = dt / 3600
    const rates = {}
    for (const stage of PRODUCTION_STAGES) {
      rates[stage.id] = this.lines
        .filter((line) => line.stage === stage.id)
        .reduce((sum, line) => sum + line.actualJph, 0)
    }

    // 库容约束必须在入账与累计 totals 之前限幅：下游缓存满时把差额留在上游库存，绝不先加 totals 再 Math.min 丢件。
    const capStampOut = BUFFER_CAPS.stampingOut || 180
    const capWeldOut = BUFFER_CAPS.weldingOut || 180
    const capPaintOut = BUFFER_CAPS.paintOut || 180

    const stamped = Math.max(0, Math.min(
      rates.stamping * hours,
      Math.max(0, capStampOut - this.buffers.stampingOut),
    ))
    this.buffers.stampingOut += stamped
    this.totals.stamped += stamped
    this.cumTotals.stamped += stamped

    const welded = Math.max(0, Math.min(
      rates.welding * hours,
      this.buffers.stampingOut,
      Math.max(0, capWeldOut - this.buffers.weldingOut),
    ))
    this.buffers.stampingOut -= welded
    this.buffers.weldingOut += welded
    this.totals.welded += welded
    this.cumTotals.welded += welded

    const painted = Math.max(0, Math.min(
      rates.paint * hours,
      this.buffers.weldingOut,
      Math.max(0, capPaintOut - this.buffers.paintOut),
    ))
    this.buffers.weldingOut -= painted
    this.buffers.paintOut += painted
    this.totals.painted += painted
    this.cumTotals.painted += painted

    const assembled = Math.max(0, Math.min(rates.assembly * hours, this.buffers.paintOut))
    this.buffers.paintOut -= assembled
    this.totals.assembled += assembled
    this.cumTotals.assembled += assembled
    this.finishedToday += assembled

    this.finishedHistory.push({ t: this.simTime, units: assembled })
    const cutoff = this.simTime - 60
    while (this.finishedHistory.length && this.finishedHistory[0].t <= cutoff) {
      this.finishedHistory.shift()
    }

    if (this.simTime - this.lastTrendAt >= 5) {
      this.trend.push({ t: round(this.simTime, 0), jph: round(this.currentJph(), 1) })
      if (this.trend.length > 36) this.trend.shift()
      this.lastTrendAt = this.simTime
    }

    if (this.shiftElapsed >= this.shiftLength) {
      // 班次翻转：清零当班显示计数（totals/finishedToday → dailyOutput/progress 随班次归零），
      // 守恒计数 cumTotals 与 buffers 永不清零（cumTotals 差值 === 缓冲库存，flowIntegrity 跨班次始终为 1）。
      this.shiftElapsed -= this.shiftLength
      this.totals = { stamped: 0, welded: 0, painted: 0, assembled: 0 }
      this.finishedToday = 0
      this.finishedHistory = []
      this.trend = []
      this.lastTrendAt = this.simTime
    }
  }

  refreshLineMetrics() {
    for (const line of this.lines) {
      const penalty = line.devices.reduce((sum, device) => sum + (device.penalty || 0), 0)
      const availability = clamp(line.baseAvailability - penalty, 0.5, 0.995)
      const performance = clamp(line.basePerformance, 0.5, 1)
      const quality = clamp(line.baseQuality, 0.5, 1)
      line.availability = availability
      line.performance = performance
      line.quality = quality
      // 基准 OEE 作为固定设备效率参考显示；实际产能严格取手动设定 manualJph（不自动变化）
      line.baseOeeRatio = availability * performance * quality
      line.oee = line.baseOeeRatio
      line.actualJph = line.manualJph != null ? line.manualJph : line.targetJph
      line.actualTaktSec = 3600 / Math.max(line.actualJph, 0.01)
      const faults = line.devices.filter((device) => device.status === 'fault')
      const warnings = line.devices.filter((device) => device.status === 'warning')
      line.status = faults.length || warnings.length ? 'warning' : 'running'
      line.exceptions = line.devices
        .filter((device) => device.exception)
        .map((device) => ({
          deviceId: device.id,
          deviceName: device.name,
          severity: device.status,
          message: device.exception,
        }))
      line.health = line.devices.length
        ? line.devices.reduce((sum, device) => sum + (device.warning?.health ?? device.healthBase), 0) / line.devices.length
        : 95
    }
  }

  currentJph() {
    if (!this.finishedHistory.length) return 0
    const cutoff = this.simTime - 60
    const units = this.finishedHistory
      .filter((item) => item.t > cutoff)
      .reduce((sum, item) => sum + item.units, 0)
    const span = Math.min(60, Math.max(1, this.simTime))
    return (units * 3600) / span
  }

  stageTotal(stage) {
    return this.totals[STAGE_TOTAL[stage]] || 0
  }

  /** 产线输送带上的实时在制品数（整数件），与 3D 线上可见工件数量一一对应。 */
  lineConveyorWip(line) {
    const slots = LINE_WIP_SLOTS[line.stage] || 4
    // 线上工件密度随手动产能相对额定值的比例变化（产能降低线上工件变稀，暂停时静态数不变）
    const ratio = line.ratedJph > 0 ? Math.min(1, Math.max(0.35, line.actualJph / line.ratedJph)) : 1
    return Math.max(1, Math.min(slots, Math.round(slots * ratio)))
  }

  stageWip(stage) {
    if (stage === 'assembly') {
      return this.buffers.paintOut + this.lines.filter((line) => line.stage === 'assembly').length
    }
    return this.buffers[STAGE_BUFFER[stage]] || 0
  }

  flowIntegrity() {
    // 使用永不清零的全周期守恒计数 cumTotals，跨班次仍满足 values[i-1]-values[i] === buffers
    const values = [this.cumTotals.stamped, this.cumTotals.welded, this.cumTotals.painted, this.cumTotals.assembled]
    const nonNegative = Object.values(this.buffers).every((value) => value >= -1e-6)
    const monotonic = values.every((value, index) => index === 0 || value <= values[index - 1] + 1e-6)
    if (!nonNegative || !monotonic) return 0
    const maxValue = Math.max(1, values[0])
    const totalDrift = values.reduce((sum, value, index) => {
      if (index === 0) return sum
      return sum + Math.abs(values[index - 1] - value - this.stageWip(PRODUCTION_STAGES[index - 1].id))
    }, 0)
    return clamp(1 - totalDrift / (maxValue * 3), 0, 1)
  }

  deviceMetric(device, definition) {
    const offset = device.warning?.metricOffset?.[definition.key] || 0
    const value = definition.base + offset
      + Math.sin(this.simTime * definition.freq + device.index * 0.77) * definition.amp
    return {
      key: definition.key,
      label: definition.label,
      labelEn: definition.labelEn,
      unit: definition.unit,
      value: round(value, definition.decimals),
      display: `${round(value, definition.decimals).toFixed(definition.decimals)} ${definition.unit}`,
    }
  }

  getRenderState() {
    // 渲染态与快照共用同一在制品数，保证 3D 可见工件数与 HUD 完全一致
    for (const line of this.lines) line.wip = this.lineConveyorWip(line)
    return {
      time: this.simTime,
      paused: this.paused,
      speed: this.speed,
      lines: this.lines,
      lineMap: this.lineMap,
      devices: this.devices,
      deviceMap: this.deviceMap,
      shuttles: this.shuttles,
      transferLinks: this.transferLinks,
      transferParts: this.transferParts,
      agvs: this.agvs,
    }
  }

  getSnapshot() {
    const productionWorkshops = WORKSHOPS.filter((workshop) => workshop.kind === 'production')

    const workshops = WORKSHOPS.map((workshop) => {
      const lines = this.lines.filter((line) => line.workshopId === workshop.id)
      // 车间展示值必须等于各条产线展示值之和，避免 0.1 的取整差造成层级对不上。
      const actualJph = round(lines.reduce((sum, line) => sum + round(line.actualJph, 1), 0), 1)
      const weightedTarget = lines.reduce((sum, line) => sum + line.targetJph, 0)
      const oeeRatio = weightedTarget > 0
        ? lines.reduce((sum, line) => sum + line.oee * line.targetJph, 0) / weightedTarget
        : 0
      const dailyPlan = workshop.designJph * this.shiftHours
      const dailyOutput = workshop.stage ? this.stageTotal(workshop.stage) : 0
      const exceptions = lines.flatMap((line) => line.exceptions)
      const status = lines.some((line) => line.status === 'warning' || line.status === 'fault')
        ? 'warning'
        : 'running'
      const wip = workshop.kind === 'production'
        ? lines.reduce((sum, line) => sum + this.lineConveyorWip(line), 0)
        : 0
      return {
        id: workshop.id,
        kind: workshop.kind,
        stage: workshop.stage,
        name: workshop.name,
        nameEn: workshop.nameEn,
        short: workshop.short,
        x: workshop.x,
        z: workshop.z,
        width: workshop.width,
        depth: workshop.depth,
        height: workshop.height,
        color: workshop.color,
        accent: workshop.accent,
        description: workshop.description,
        designJph: workshop.designJph,
        actualJph: round(actualJph, 1),
        oee: round(oeeRatio * 100, 1),
        loadRate: workshop.designJph > 0 ? round((actualJph / workshop.designJph) * 100, 1) : 0,
        dailyOutput: Math.round(dailyOutput),
        dailyPlan,
        progress: dailyPlan > 0 ? round(clamp((dailyOutput / dailyPlan) * 100, 0, 100), 1) : 0,
        wip,
        status,
        exceptions,
        lineIds: workshop.lineIds,
      }
    })

    const lines = this.lines.map((line) => {
      const workshop = workshops.find((item) => item.id === line.workshopId)
      const workshopActual = workshop?.actualJph || 0
      const share = workshopActual > 0 ? line.actualJph / workshopActual : 1 / Math.max(1, line.targetJph)
      const stageTotal = this.stageTotal(line.stage)
      const workshopWip = workshop?.wip || 0
      return {
        id: line.id,
        workshopId: line.workshopId,
        stage: line.stage,
        name: line.name,
        nameEn: line.nameEn,
        short: line.short,
        x: line.x,
        z: line.z,
        length: line.length,
        width: line.width,
        targetJph: round(line.targetJph, 2),
        actualJph: round(line.actualJph, 1),
        actualTaktSec: round(line.actualTaktSec, 1),
        targetTaktSec: round(3600 / Math.max(line.actualJph, 0.01), 1),
        oee: round(line.oee * 100, 1),
        phase: round(line.phase, 4),
        progress: round(line.phase * 100, 1),
        status: line.status,
        health: round(line.health, 1),
        wip: this.lineConveyorWip(line),
        outputToday: Math.round(stageTotal * share),
        exceptions: line.exceptions,
        deviceIds: line.deviceIds,
      }
    })

    const devices = this.devices.map((device) => {
      const line = device.lineId ? LINE_BY_ID[device.lineId] : null
      const workshop = WORKSHOP_BY_ID[device.workshopId]
      const stepCount = Math.max(1, device.steps.length)
      const stepIndex = Math.min(stepCount - 1, Math.floor(device.phase * stepCount))
      return {
        id: device.id,
        lineId: device.lineId,
        workshopId: device.workshopId,
        lineName: line?.name || '',
        workshopName: workshop?.name || '',
        name: device.name,
        nameEn: device.nameEn,
        typeLabel: device.typeLabel,
        typeLabelEn: device.typeLabelEn,
        kind: device.kind,
        x: device.x,
        z: device.z,
        status: device.status,
        health: round(device.health, 1),
        phase: round(device.phase, 4),
        stepIndex,
        stepProgress: round((device.phase * stepCount) % 1, 3),
        stepName: device.steps[stepIndex],
        steps: device.steps,
        cycleSec: device.cycleSec,
        cycles: device.cycles,
        runtimeHours: round(device.runtimeHours, 1),
        motion: device.motion,
        metrics: device.metrics.map((definition) => this.deviceMetric(device, definition)),
        exception: device.exception,
        warning: device.warning,
      }
    })

    const productionOeeTarget = this.lines
      .filter((line) => productionWorkshops.some((workshop) => workshop.id === line.workshopId))
      .reduce((sum, line) => sum + line.targetJph, 0)
    const plantOeeRatio = productionOeeTarget > 0
      ? this.lines
          .filter((line) => productionWorkshops.some((workshop) => workshop.id === line.workshopId))
          .reduce((sum, line) => sum + line.oee * line.targetJph, 0) / productionOeeTarget
      : 0
    const productionLineCount = productionWorkshops.reduce((sum, workshop) => sum + workshop.lineIds.length, 0)
    const allExceptions = workshops
      .filter((workshop) => workshop.kind === 'production')
      .flatMap((workshop) => workshop.exceptions.map((item) => ({
        ...item,
        workshopId: workshop.id,
        workshopName: workshop.name,
      })))
    const dailyPlan = PLANT.designJph * this.shiftHours
    // 手动产能模式下全厂实时产能取瓶颈工艺段的设定产能之和（各车间产能为用户设定值，恒定不自动漂移）
    const plantJph = workshops.filter((w) => w.kind === 'production').length
      ? Math.min(...workshops.filter((w) => w.kind === 'production').map((w) => w.actualJph))
      : 0
    const plant = {
      id: PLANT.id,
      name: PLANT.name,
      nameEn: PLANT.nameEn,
      designJph: PLANT.designJph,
      capacityMode: this.capacityMode,
      // 全厂手动设定目标（全局手动控件绑定此值，单线微调时不自行跳动）与全线是否等于手动均摊状态（驱动预设高亮）
      manualTargetJph: round(this.plantManualJph ?? PLANT.designJph, 1),
      capacityUniform: this.lines.every((l) => Math.abs(l.manualJph - round((this.plantManualJph ?? PLANT.designJph) / 2, 2)) < 1e-6),
      targetJph: round(this.plantManualJph ?? PLANT.designJph, 1), // 与 manualTargetJph 口径统一为全厂手动设定目标（HUD 瓶颈展示用 actualJph）
      actualJph: round(plantJph, 1),
      dailyOutput: Math.round(this.finishedToday),
      dailyPlan,
      progress: round(clamp((this.finishedToday / dailyPlan) * 100, 0, 100), 1),
      oee: round(plantOeeRatio * 100, 1),
      loadRate: round((plantJph / PLANT.designJph) * 100, 1),
      wip: workshops
        .filter((workshop) => workshop.kind === 'production')
        .reduce((sum, workshop) => sum + workshop.wip, 0),
      status: allExceptions.length ? 'warning' : 'running',
      exceptions: allExceptions,
      flowIntegrity: round(this.flowIntegrity(), 4),
      trend: this.trend.map((item) => ({ ...item })),
      shiftElapsed: Math.round(this.shiftElapsed),
      shiftRemaining: Math.max(0, Math.round(this.shiftLength - this.shiftElapsed)),
      shiftProgress: round(clamp((this.shiftElapsed / this.shiftLength) * 100, 0, 100), 1),
      shiftLabel: '白班 08:00-16:00',
      simTime: round(this.simTime, 1),
      speed: this.speed,
      paused: this.paused,
      workshopCount: WORKSHOPS.length,
      productionWorkshopCount: productionWorkshops.length,
      lineCount: productionLineCount,
      deviceCount: DEVICES.length,
    }

    const transferLinks = this.transferLinks.map((ls) => ({
      id: ls.id,
      name: ls.cfg.name,
      nameEn: ls.cfg.nameEn,
      fromStage: ls.cfg.fromStage,
      toStage: ls.cfg.toStage,
      fromWorkshopId: ls.cfg.fromWorkshopId,
      toWorkshopId: ls.cfg.toWorkshopId,
      beltSpeed: round(ls.beltSpeed, 2),
      beltMileage: round(ls.beltMileage, 2),
      inTransitCount: ls.inTransitCount,
      beltPartCount: ls.beltPartCount,
      deckPartCount: ls.deckPartCount,
      completedTransfers: ls.completedTransfers,
      absorbedCount: ls.absorbedCount,
      totalLoadedCount: ls.totalLoadedCount || 0,
      handshake: ls.handshake || 'READY',
      status: ls.status,
    }))

    const shuttles = this.shuttles.map((sh) => ({
      id: sh.id,
      linkId: sh.linkId,
      sourceLineId: sh.sourceLineId,
      name: sh.name,
      nameEn: sh.nameEn,
      state: sh.state,
      status: sh.status,
      handshake: sh.handshake || 'READY',
      z: round(sh.z, 3),
      xTrack: sh.xTrack,
      yaw: round(sh.yaw, 4),
      carrying: Boolean(sh.carryingPartId),
      loadedCount: sh.loadedCount,
      unloadedCount: sh.unloadedCount,
      interlockHold: Boolean(sh.interlockHold),
      cycles: sh.cycles,
    }))

    const agvs = this.agvs.map((a) => ({
      id: a.id,
      loopId: a.loopId,
      name: a.name,
      nameEn: a.nameEn,
      x: round(a.x, 3),
      z: round(a.z, 3),
      yaw: round(a.yaw, 4),
      speed: round(a.speed, 2),
      status: a.status,
    }))

    // 线间协同联动率：上下游流量守恒 × 台车/连廊运行效率（全部互锁无冲突运行时为 100%）
    const shuttleRunRatio = shuttles.length
      ? shuttles.filter((s) => s.status === 'running').length / shuttles.length
      : 1
    const linkCoordination = {
      linkCount: transferLinks.length,
      runningLinkCount: transferLinks.filter((l) => l.status === 'running').length,
      shuttleCount: shuttles.length,
      activeShuttles: shuttles.filter((s) => s.status === 'running').length,
      inTransitTotal: transferLinks.reduce((s, l) => s + l.inTransitCount, 0),
      agvCount: agvs.length,
      coordinationRate: round(plant.flowIntegrity * 100, 1),
      shuttleRunRatio: round(shuttleRunRatio * 100, 1),
    }
    plant.linkCoordinationRate = linkCoordination.coordinationRate
    plant.inTransitTotal = linkCoordination.inTransitTotal
    plant.transferLinkCount = transferLinks.length
    plant.shuttleCount = shuttles.length

    // 车间维度线间接驳信息（供车间级 HUD 展示）
    for (const ws of workshops) {
      const inbound = transferLinks.filter((l) => l.toWorkshopId === ws.id)
      const outbound = transferLinks.filter((l) => l.fromWorkshopId === ws.id)
      const wsShuttles = shuttles.filter((sh) => {
        const l = LINE_BY_ID[sh.sourceLineId]
        return l && l.workshopId === ws.id
      })
      ws.inboundLinks = inbound.map((l) => l.id)
      ws.outboundLinks = outbound.map((l) => l.id)
      ws.shuttleIds = wsShuttles.map((s) => s.id)
      ws.inTransitCount = outbound.reduce((s, l) => s + l.inTransitCount, 0) + inbound.reduce((s, l) => s + l.inTransitCount, 0)
    }

    return { plant, workshops, lines, devices, shuttles, transferLinks, agvs, linkCoordination }
  }
}

export function createFactoryTwinSimulator(options = {}) {
  return new FactoryTwinSimulator(options)
}

export function formatShiftClock(seconds) {
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return [hours, minutes, secs].map((value) => String(value).padStart(2, '0')).join(':')
}
