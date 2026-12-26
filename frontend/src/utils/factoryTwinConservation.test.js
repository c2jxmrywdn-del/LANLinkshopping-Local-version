// @vitest-environment node
/**
 * 汽车工厂数字孪生：线间高联动「产物守恒与持续性」独立单元测试（测试工程师独占文件）。
 *
 * 边界说明：
 *  - 仅 import 纯 JS 仿真、布局数据、工艺模型与几何碰撞模块；
 *  - 不读取、不断言 public/models 下的 manifest.json 或任何 GLB；
 *  - 不启动服务、不写 dist、不修改被测实现。
 *
 * 覆盖不变量：
 *  1. 产物-工艺对应（stamping→stamped_panel、welding→weld_frame、paint→car_shell）与同刻单连廊归属；
 *  2. 三级守恒（台车装载/卸载 ↔ 携带、连廊完成交接/吸收 ↔ 皮带在制、累计装载/吸收 ↔ 总在途/台面+皮带）
 *     + 物料 ID 唯一 + 台车-物料双向无孤儿绑定（长时、故障注入/恢复、倍速/暂停全程逐步校验）；
 *  3. 源线故障联锁（停靠/加载停靠 STANDBY_FAULT）、邻车续跑、恢复后 6 台无死锁、正常吞吐与协同率；
 *  4. 握手状态域与规则一致性、快照与内部状态对账、全源线故障连廊 STANDBY_FAULT + warning；
 *  5. 4h 长时稳态在制品有界（<50）、车队规模恒定、坐标有限且 belt 物料 s>0、带速为正；
 *  6. 每 2s 抽样同连廊物料间、物料与非承载台车 OBB 零重叠；
 *  7. 可证伪性：逐类注入人为违规，证明上述检查辅助函数与 obb3dOverlaps 能精准检出对应违规；
 *  8. 手动产能模式（capacityMode='manual'）：默认/调节后 actualJph 恒定不随 advance 漂移、OEE 固定参考、
 *     10~90 JPH 钳制与整厂/单线/倍率调节接口、带速按设定比例联动，恢复 60 JPH 后守恒与活性不受影响。
 */
import { describe, it, expect } from 'vitest'
import { FactoryTwinSimulator } from './factoryTwinSimulation.js'
import {
  TRANSFER_LINKS,
  TRANSFER_LINK_BY_ID,
  SHUTTLE_DIMS,
  PART_MODEL_DIMS,
  BELT_TOP_Y,
  FLOOR_Y,
  AGV_LOOPS,
  AGV_FLEET,
} from '../data/factoryTransferLayout.js'
import { LINE_BY_ID, WORKSHOPS, PRODUCTION_STAGES, PLANT } from '../data/factoryTwinModel.js'
import { obb3dOverlaps, obb3dSeparation } from './geometryCollision.js'

const STAGE_TO_PART_KEY = Object.freeze({
  stamping: 'stamped_panel',
  welding: 'weld_frame',
  paint: 'car_shell',
})

const VALID_HANDSHAKES = new Set(['READY', 'TRANSFERRING', 'HOLD_INTERLOCK', 'STANDBY_FAULT'])
const SEED = 20261111
const DT = 0.5

function partObb(p) {
  const d = PART_MODEL_DIMS[p.partKey]
  return {
    x: p.x,
    z: p.z,
    halfX: d.maxAbsX,
    halfZ: d.halfZ,
    minY: p.y,
    maxY: p.y + d.height,
    yaw: p.yaw || 0,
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

function expectedShuttleHandshake(sh, srcFault) {
  if (srcFault || sh.state === 'standby') return 'STANDBY_FAULT'
  if (sh.interlockHold) return 'HOLD_INTERLOCK'
  return sh.state === 'moving' || sh.state === 'unloading' ? 'TRANSFERRING' : 'READY'
}

function expectedLinkHandshake(shuttlesInLink) {
  if (shuttlesInLink.length > 0 && shuttlesInLink.every((s) => s.handshake === 'STANDBY_FAULT')) {
    return 'STANDBY_FAULT'
  }
  if (shuttlesInLink.some((s) => s.handshake === 'HOLD_INTERLOCK')) return 'HOLD_INTERLOCK'
  if (shuttlesInLink.some((s) => s.handshake === 'TRANSFERRING')) return 'TRANSFERRING'
  return 'READY'
}

/**
 * 守恒与绑定检查（返回带稳定标签的错误字符串数组，空数组 = 全部通过）。
 * 直接接受 sim 实例或具有同名字段的伪状态对象，供可证伪性测试复用。
 */
function findConservationViolations(state, limit = 20) {
  const errors = []
  const push = (msg) => {
    if (errors.length < limit) errors.push(msg)
  }
  const shuttles = state.shuttles || []
  const links = state.transferLinks || []
  const parts = state.transferParts || []
  const shuttleById = new Map(shuttles.map((s) => [s.id, s]))
  const partById = new Map()
  const ids = new Set()
  let dupId = false

  for (const p of parts) {
    if (ids.has(p.id)) dupId = true
    ids.add(p.id)
    if (!partById.has(p.id)) partById.set(p.id, p)
  }
  if (dupId || ids.size !== parts.length) {
    push(`[ID唯一] transferParts 存在重复 id：parts=${parts.length}, uniqueIds=${ids.size}`)
  }

  // 1) 台车级守恒：loadedCount - unloadedCount === (carryingPartId ? 1 : 0)
  for (const sh of shuttles) {
    const expectedOnDeck = sh.carryingPartId ? 1 : 0
    if (sh.loadedCount - sh.unloadedCount !== expectedOnDeck) {
      push(`[台车守恒] ${sh.id} loaded=${sh.loadedCount} - unloaded=${sh.unloadedCount}=${sh.loadedCount - sh.unloadedCount} !== carrying=${expectedOnDeck}`)
    }

    // 2) 反向绑定：台车声明携带的物料必须真实存在、处于 shuttle 模式且 shuttleId 指向本车（无悬空引用）
    if (sh.carryingPartId != null) {
      const matches = parts.filter((p) => p.id === sh.carryingPartId)
      if (matches.length !== 1) {
        push(`[台车绑定] ${sh.id} carryingPartId=${sh.carryingPartId} 在 transferParts 中匹配数=${matches.length}（期望 1）`)
      } else {
        const cp = matches[0]
        if (cp.mode !== 'shuttle' || cp.shuttleId !== sh.id) {
          push(`[台车绑定] ${sh.id} 携带物料 ${cp.id} mode=${cp.mode}, shuttleId=${cp.shuttleId} 不一致`)
        }
      }
    }
  }

  // 3) 物料 → 台车方向绑定与高度刚性约束（孤儿 shuttle 物料强检查）
  const linkIds = new Set(links.map((l) => l.id))
  for (const p of parts) {
    if (!linkIds.has(p.linkId)) {
      push(`[连廊归属] 物料 ${p.id} linkId=${p.linkId} 不属于任何已知连廊`)
    }
    if (p.mode === 'shuttle') {
      if (p.y !== BELT_TOP_Y) {
        push(`[台车绑定] shuttle 物料 ${p.id} y=${p.y} !== BELT_TOP_Y=${BELT_TOP_Y}`)
      }
      const owner = shuttleById.get(p.shuttleId)
      if (!owner) {
        push(`[台车绑定] 孤儿 shuttle 物料 ${p.id}：shuttleId=${p.shuttleId} 对应台车不存在`)
      } else if (owner.carryingPartId !== p.id) {
        push(`[台车绑定] 孤儿 shuttle 物料 ${p.id}：台车 ${owner.id} carryingPartId=${owner.carryingPartId} !== ${p.id}`)
      } else if (owner.linkId !== p.linkId) {
        push(`[连廊归属] shuttle 物料 ${p.id} linkId=${p.linkId} 与承载台车 ${owner.id} linkId=${owner.linkId} 不一致`)
      }
    } else if (p.mode !== 'belt') {
      push(`[台车绑定] 物料 ${p.id} mode=${p.mode} 非法（非 shuttle/belt）`)
    }
  }

  // 4) 连廊级守恒与账实一致
  let sumLinkParts = 0
  for (const ls of links) {
    const linkParts = parts.filter((p) => p.linkId === ls.id)
    sumLinkParts += linkParts.length
    const beltCount = linkParts.filter((p) => p.mode === 'belt').length
    const deckCount = linkParts.filter((p) => p.mode === 'shuttle').length
    const linkShuttleLoaded = shuttles
      .filter((s) => s.linkId === ls.id)
      .reduce((sum, s) => sum + s.loadedCount, 0)

    if (ls.completedTransfers - ls.absorbedCount !== ls.beltPartCount) {
      push(`[连廊交接守恒] ${ls.id} completed=${ls.completedTransfers} - absorbed=${ls.absorbedCount} !== beltPartCount=${ls.beltPartCount}`)
    }
    if (ls.totalLoadedCount - ls.absorbedCount !== ls.inTransitCount) {
      push(`[连廊全局守恒] ${ls.id} totalLoaded=${ls.totalLoadedCount} - absorbed=${ls.absorbedCount} !== inTransitCount=${ls.inTransitCount}`)
    }
    if (ls.deckPartCount + ls.beltPartCount !== ls.inTransitCount) {
      push(`[连廊在途账实] ${ls.id} deck=${ls.deckPartCount} + belt=${ls.beltPartCount} !== inTransit=${ls.inTransitCount}`)
    }
    if (ls.inTransitCount !== linkParts.length || ls.beltPartCount !== beltCount || ls.deckPartCount !== deckCount) {
      push(`[连廊在途账实] ${ls.id} 字段 inTransit/belt/deck=${ls.inTransitCount}/${ls.beltPartCount}/${ls.deckPartCount} 与实际 ${linkParts.length}/${beltCount}/${deckCount} 不符`)
    }
    if (ls.totalLoadedCount !== linkShuttleLoaded) {
      push(`[连廊装载汇总] ${ls.id} totalLoadedCount=${ls.totalLoadedCount} !== 下属台车 loadedCount 之和=${linkShuttleLoaded}`)
    }
  }
  if (sumLinkParts !== parts.length) {
    push(`[单连廊归属] 各连廊在途物料数之和=${sumLinkParts} !== transferParts 总数=${parts.length}（存在跨连廊重复计数或遗漏）`)
  }

  return errors
}

/** 产物-工艺对应 + 同一时刻只归属一条连廊检查 */
function findPartProcessViolations(state, limit = 20) {
  const errors = []
  const push = (msg) => {
    if (errors.length < limit) errors.push(msg)
  }
  const parts = state.transferParts || []
  const seenIds = new Map()

  for (const cfg of TRANSFER_LINKS) {
    const expectedByFromStage = STAGE_TO_PART_KEY[cfg.fromStage]
    if (cfg.partKey !== expectedByFromStage) {
      push(`[工艺对应] 布局连廊 ${cfg.id} partKey=${cfg.partKey} 与 fromStage=${cfg.fromStage} 工艺原型 ${expectedByFromStage} 不符`)
    }
    for (const sc of cfg.shuttles) {
      const srcLine = LINE_BY_ID[sc.sourceLineId]
      if (!srcLine || STAGE_TO_PART_KEY[srcLine.stage] !== cfg.partKey) {
        push(`[工艺对应] 连廊 ${cfg.id} 源线 ${sc.sourceLineId} stage=${srcLine?.stage} 与 partKey=${cfg.partKey} 不匹配`)
      }
    }
  }

  for (const p of parts) {
    if (seenIds.has(p.id)) {
      push(`[单连廊归属] 物料 ${p.id} 同一时刻出现多条记录：linkId=${seenIds.get(p.id)} 与 ${p.linkId}`)
    } else {
      seenIds.set(p.id, p.linkId)
    }
    const cfg = TRANSFER_LINK_BY_ID[p.linkId]
    if (!cfg) continue
    const expectedKey = STAGE_TO_PART_KEY[cfg.fromStage]
    if (p.partKey !== expectedKey || p.partKey !== cfg.partKey) {
      push(`[工艺对应] 物料 ${p.id} 在 ${p.linkId} partKey=${p.partKey}，期望源工艺(${cfg.fromStage})原型=${expectedKey}`)
    }
  }

  for (const sh of state.shuttles || []) {
    if (!sh.carryingPartId) continue
    const srcLine = LINE_BY_ID[sh.sourceLineId]
    const carried = parts.find((p) => p.id === sh.carryingPartId)
    if (srcLine && carried) {
      const expectedKey = STAGE_TO_PART_KEY[srcLine.stage]
      if (carried.partKey !== expectedKey) {
        push(`[工艺对应] 台车 ${sh.id}（源线 ${sh.sourceLineId} stage=${srcLine.stage}）承载物料 ${carried.id} partKey=${carried.partKey} !== ${expectedKey}`)
      }
    }
  }
  return errors
}

/** 空间防碰撞检查（可选 stats 统计非空泛检查量） */
function findSpatialViolations(state, limit = 20, stats = null) {
  const errors = []
  const push = (msg) => {
    if (errors.length < limit) errors.push(msg)
  }
  const parts = state.transferParts || []
  const shuttles = state.shuttles || []
  const boxes = parts.map(partObb)

  for (let i = 0; i < parts.length; i += 1) {
    const p = parts[i]
    const a = boxes[i]
    for (let j = i + 1; j < parts.length; j += 1) {
      if (parts[j].linkId !== p.linkId) continue
      if (stats) stats.partPairs += 1
      if (obb3dOverlaps(a, boxes[j], 0)) {
        push(`[物料重叠] link=${p.linkId} ${p.id}(${p.mode},s=${p.s.toFixed?.(2) ?? p.s}) 与 ${parts[j].id}(${parts[j].mode},s=${parts[j].s.toFixed?.(2) ?? parts[j].s}) OBB 相交`)
      }
    }
    for (const s of shuttles) {
      if (s.id === p.shuttleId || s.carryingPartId === p.id) continue // 跳过承载本物料的台车
      if (stats) stats.shuttleChecks += 1
      if (obb3dOverlaps(a, shuttleObb(s), 0)) {
        push(`[台车干涉] 物料 ${p.id}(${p.mode}, link=${p.linkId}) 与非承载台车 ${s.id}(z=${s.z.toFixed?.(3) ?? s.z}) OBB 相交`)
      }
    }
  }
  return errors
}

/** 快照自洽检查（不依赖内部 sim，便于对快照副本做可证伪性验证） */
function findSnapshotSelfViolations(snap, limit = 20) {
  const errors = []
  const push = (msg) => {
    if (errors.length < limit) errors.push(msg)
  }
  for (const s of snap.shuttles || []) {
    if (s.loadedCount - s.unloadedCount !== (s.carrying ? 1 : 0)) {
      push(`[快照台车守恒] ${s.id} loaded=${s.loadedCount} - unloaded=${s.unloadedCount} !== carrying=${s.carrying ? 1 : 0}`)
    }
    if (!VALID_HANDSHAKES.has(s.handshake)) {
      push(`[快照握手域] ${s.id} handshake=${s.handshake} 非法`)
    }
    if (s.interlockHold && s.handshake !== 'HOLD_INTERLOCK' && s.handshake !== 'STANDBY_FAULT') {
      push(`[快照握手域] ${s.id} interlockHold=true 但 handshake=${s.handshake}`)
    }
  }
  for (const sl of snap.transferLinks || []) {
    if (sl.completedTransfers - sl.absorbedCount !== sl.beltPartCount) {
      push(`[快照连廊守恒] ${sl.id} completed=${sl.completedTransfers} - absorbed=${sl.absorbedCount} !== beltPartCount=${sl.beltPartCount}`)
    }
    if (sl.totalLoadedCount - sl.absorbedCount !== sl.inTransitCount) {
      push(`[快照连廊守恒] ${sl.id} totalLoaded=${sl.totalLoadedCount} - absorbed=${sl.absorbedCount} !== inTransit=${sl.inTransitCount}`)
    }
    if (sl.deckPartCount + sl.beltPartCount !== sl.inTransitCount) {
      push(`[快照连廊守恒] ${sl.id} deck+belt=${sl.deckPartCount + sl.beltPartCount} !== inTransit=${sl.inTransitCount}`)
    }
    if (!VALID_HANDSHAKES.has(sl.handshake)) {
      push(`[快照握手域] ${sl.id} handshake=${sl.handshake} 非法`)
    }
    const linkShuttles = (snap.shuttles || []).filter((s) => s.linkId === sl.id)
    if (linkShuttles.length > 0 && sl.handshake !== expectedLinkHandshake(linkShuttles)) {
      push(`[快照握手规则] ${sl.id} handshake=${sl.handshake} 与下属台车合成期望 ${expectedLinkHandshake(linkShuttles)} 不符`)
    }
  }
  return errors
}

function findSnapshotSimDiffs(sim, snap, limit = 20) {
  const errors = []
  const push = (msg) => {
    if (errors.length < limit) errors.push(msg)
  }
  for (const sh of sim.shuttles) {
    const s = snap.shuttles.find((item) => item.id === sh.id)
    if (!s) {
      push(`快照缺少台车 ${sh.id}`)
      continue
    }
    if (
      s.loadedCount !== sh.loadedCount
      || s.unloadedCount !== sh.unloadedCount
      || s.carrying !== Boolean(sh.carryingPartId)
      || s.handshake !== sh.handshake
      || s.state !== sh.state
    ) {
      push(`台车 ${sh.id} 快照与内部字段不一致：snap=${JSON.stringify({ loadedCount: s.loadedCount, unloadedCount: s.unloadedCount, carrying: s.carrying, handshake: s.handshake, state: s.state })}`)
    }
    const srcFault = sim.lineMap[sh.sourceLineId]?.status === 'fault'
    if (s.handshake !== expectedShuttleHandshake(s, srcFault)) {
      push(`[握手规则] ${s.id} handshake=${s.handshake} 与规则期望 ${expectedShuttleHandshake(s, srcFault)} 不符（srcFault=${srcFault}, state=${s.state}, interlockHold=${s.interlockHold}）`)
    }
  }
  for (const ls of sim.transferLinks) {
    const sl = snap.transferLinks.find((item) => item.id === ls.id)
    if (!sl) {
      push(`快照缺少连廊 ${ls.id}`)
      continue
    }
    const actualInTransit = sim.transferParts.filter((p) => p.linkId === ls.id).length
    if (
      sl.inTransitCount !== ls.inTransitCount
      || sl.inTransitCount !== actualInTransit
      || sl.beltPartCount !== ls.beltPartCount
      || sl.deckPartCount !== ls.deckPartCount
      || sl.completedTransfers !== ls.completedTransfers
      || sl.absorbedCount !== ls.absorbedCount
      || sl.totalLoadedCount !== ls.totalLoadedCount
      || sl.handshake !== ls.handshake
    ) {
      push(`连廊 ${ls.id} 快照计数/握手与内部或实际数组不一致`)
    }
  }
  return errors
}

function makeBucket() {
  return { checks: 0, violations: 0, samples: [] }
}

function recordErrors(bucket, errs, label) {
  if (!errs.length) return
  bucket.violations += 1
  if (bucket.samples.length < 12) bucket.samples.push(`[${label}] ${errs.join(' | ')}`)
}

function expectBucketClean(bucket, label) {
  expect(bucket.checks, `${label}：检查步数/次数应非空`).toBeGreaterThan(0)
  expect(bucket.violations, `${label} 共 ${bucket.violations}/${bucket.checks} 次校验违规，样本：\n${bucket.samples.join('\n')}`).toBe(0)
}

function runForSeconds(sim, seconds, dt, onStep) {
  const steps = Math.round(seconds / dt)
  for (let i = 0; i < steps; i += 1) {
    sim.advance(dt)
    if (onStep) onStep(i)
  }
}

describe('数字孪生产线间高联动：产物守恒与持续性（纯仿真与布局，不依赖 GLB/manifest）', () => {
  it('1. 产物-工艺对应准确性与单连廊唯一归属（1h 全过程逐步校验）', () => {
    // 布局与工艺基础契约
    expect(PRODUCTION_STAGES.map((s) => s.id)).toEqual(['stamping', 'welding', 'paint', 'assembly'])
    expect(TRANSFER_LINKS.map((l) => l.id)).toEqual([
      'link-stamping-welding',
      'link-welding-paint',
      'link-paint-assembly',
    ])
    for (const cfg of TRANSFER_LINKS) {
      expect(TRANSFER_LINK_BY_ID[cfg.id]).toBe(cfg)
      expect(cfg.shuttles).toHaveLength(2)
      const fromWs = WORKSHOPS.find((w) => w.id === cfg.fromWorkshopId)
      const toWs = WORKSHOPS.find((w) => w.id === cfg.toWorkshopId)
      expect(fromWs?.stage).toBe(cfg.fromStage)
      expect(toWs?.stage).toBe(cfg.toStage)
      expect(cfg.partKey).toBe(STAGE_TO_PART_KEY[cfg.fromStage])
      for (const s of cfg.shuttles) {
        expect(LINE_BY_ID[s.sourceLineId]?.stage).toBe(cfg.fromStage)
      }
    }

    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 0.5 })
    const processBucket = makeBucket()
    const conservationBucket = makeBucket()
    let nonEmptySamples = 0
    const STEPS = Math.round(3600 / DT)

    for (let step = 0; step < STEPS; step += 1) {
      sim.advance(DT)
      if (sim.transferParts.length > 0) nonEmptySamples += 1
      recordErrors(processBucket, findPartProcessViolations(sim, 5), `t=${(step * DT).toFixed(1)}s`)
      recordErrors(conservationBucket, findConservationViolations(sim, 5), `t=${(step * DT).toFixed(1)}s`)
      processBucket.checks += 1
      conservationBucket.checks += 1
    }

    // 校验确实覆盖了在途物料与三种工艺原型（非空泛）
    expect(nonEmptySamples).toBeGreaterThan(STEPS * 0.95)
    const coveredKeys = new Set(sim.transferParts.map((p) => p.partKey))
    expect(coveredKeys.size).toBe(3)
    expect([...coveredKeys].sort()).toEqual(['car_shell', 'stamped_panel', 'weld_frame'])
    expectBucketClean(processBucket, '1h 产物-工艺与单连廊归属')
    expectBucketClean(conservationBucket, '1h 守恒与绑定')
  })

  it('2. 三级严格守恒：2h 长时 + 每 30min 源线故障 8min + 倍速切换，每步校验', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 1 })
    const cBucket = makeBucket()
    const sBucket = makeBucket()
    const pBucket = makeBucket()

    // 每 30 分钟（1800s）注入一条不同工艺源线 fault，持续 8 分钟（480s）后恢复 running
    const faultWindows = [
      { lineId: 'stamping-a', from: 1800, to: 2280 },
      { lineId: 'welding-b', from: 3600, to: 4080 },
      { lineId: 'paint-a', from: 5400, to: 5880 },
    ]
    const speedChanges = new Map([
      [1200, 2],
      [1500, 1],
      [3000, 4],
      [3300, 1],
      [4800, 2],
      [5100, 1],
    ])

    const completed0 = sim.transferLinks.map((l) => l.completedTransfers)
    const absorbed0 = sim.transferLinks.map((l) => l.absorbedCount)
    const STEPS = Math.round(7200 / DT)
    let prevFaultKey = ''
    let faultStepCount = 0
    let faultTransitions = 0
    let snapshotChecks = 0
    let speedChangeCount = 0

    for (let step = 0; step < STEPS; step += 1) {
      const elapsed = step * DT
      const activeFaults = faultWindows.filter((w) => elapsed >= w.from && elapsed < w.to).map((w) => w.lineId)
      const faultKey = activeFaults.slice().sort().join(',')
      if (faultKey !== prevFaultKey) {
        for (const w of faultWindows) {
          sim.lineMap[w.lineId].status = activeFaults.includes(w.lineId) ? 'fault' : 'running'
        }
        if (prevFaultKey !== '' || faultKey !== '') faultTransitions += 1
        prevFaultKey = faultKey
      }
      if (activeFaults.length > 0) faultStepCount += 1

      if (speedChanges.has(elapsed)) {
        const mult = speedChanges.get(elapsed)
        sim.setSpeed(mult)
        expect(sim.speed).toBe(mult)
        speedChangeCount += 1
      }

      const tBefore = sim.simTime
      // 既有契约：advance(dt) 是底层直接推进方法，不乘 speed、不检查 paused；speed 由 tick 路径验证（见用例 3）
      sim.advance(DT)
      const dtAdvanced = sim.simTime - tBefore
      if (Math.abs(dtAdvanced - DT) > 1e-9) {
        recordErrors(cBucket, [`advance(${DT}) 实际推进 simTime=${dtAdvanced}`], `step=${step}`)
      }

      recordErrors(cBucket, findConservationViolations(sim, 4), `t=${elapsed.toFixed(1)}s`)
      cBucket.checks += 1
      if (step % 4 === 0) {
        recordErrors(pBucket, findPartProcessViolations(sim, 4), `t=${elapsed.toFixed(1)}s`)
        pBucket.checks += 1
      }

      // 每 20s 快照对账一次，另在每个故障注入/恢复沿与末步立即快照对账
      const isTransitionStep = faultWindows.some(
        (w) => Math.abs(elapsed - w.from) < 1e-6 || Math.abs(elapsed - w.to) < 1e-6,
      )
      if (step % 40 === 0 || isTransitionStep || step === STEPS - 1) {
        const snap = sim.getSnapshot()
        recordErrors(sBucket, findSnapshotSelfViolations(snap, 5), `snap t=${elapsed.toFixed(1)}s`)
        recordErrors(sBucket, findSnapshotSimDiffs(sim, snap, 5), `snap-vs-sim t=${elapsed.toFixed(1)}s`)
        sBucket.checks += 1
        snapshotChecks += 1
      }
    }

    expect(faultStepCount, '故障窗口确实生效（非空泛）').toBeGreaterThan(0)
    expect(faultTransitions).toBe(faultWindows.length * 2)
    expect(speedChangeCount).toBe(speedChanges.size)
    expect(snapshotChecks).toBeGreaterThan(300)
    for (const w of faultWindows) {
      expect(sim.lineMap[w.lineId].status).toBe('running')
    }
    sim.transferLinks.forEach((ls, i) => {
      expect(ls.completedTransfers, `${ls.id} 2h 完成交接应净增长`).toBeGreaterThan(completed0[i])
      expect(ls.absorbedCount, `${ls.id} 2h 吸收量应净增长`).toBeGreaterThan(absorbed0[i])
    })
    expectBucketClean(cBucket, '2h 逐步三级守恒')
    expectBucketClean(pBucket, '2h 抽样工艺对应')
    expectBucketClean(sBucket, '2h 快照守恒与对账')
  })

  it('3. 暂停与倍速契约：tick 受 paused/speed 控制且全程守恒', () => {
    const sim = new FactoryTwinSimulator({ seed: 7, warmupHours: 1 })
    const bucket = makeBucket()
    const check = (label) => {
      recordErrors(bucket, findConservationViolations(sim, 5), label)
      bucket.checks += 1
    }

    // 暂停：setPaused(true) 后 tick 不推进（注意 tick 内部将 dt 截断至 ≤0.25s）
    sim.setPaused(true)
    expect(sim.paused).toBe(true)
    expect(sim.getRenderState().paused).toBe(true)
    const tPaused = sim.simTime
    const partsJson = JSON.stringify(sim.transferParts)
    for (let i = 0; i < 30; i += 1) {
      sim.tick(0.25)
      expect(sim.simTime).toBe(tPaused)
      check(`paused tick #${i}`)
    }
    expect(JSON.stringify(sim.transferParts)).toBe(partsJson)

    // 契约确认：advance 不受 paused 影响（直接推进底层仿真时间），不误判为 bug
    sim.advance(1)
    expect(sim.simTime).toBeCloseTo(tPaused + 1, 9)
    check('paused 下 advance(1) 契约')
    const tAfterAdvance = sim.simTime
    sim.tick(0.25)
    expect(sim.simTime).toBe(tAfterAdvance)

    // 恢复并切换倍速：tick(0.25) 在 speed=m 时推进 simTime 0.25*m，且每步守恒
    sim.setPaused(false)
    for (const m of [0.5, 1, 2, 4, 1]) {
      expect(sim.setSpeed(m)).toBe(m)
      const t0 = sim.simTime
      for (let i = 0; i < 20; i += 1) {
        sim.tick(0.25)
        check(`speed=${m} tick #${i}`)
      }
      expect(sim.simTime - t0).toBeCloseTo(20 * 0.25 * m, 8)
    }
    expect(sim.getSnapshot().plant.paused).toBe(false)
    expectBucketClean(bucket, '暂停/倍速 tick 守恒')
  })

  it('4. 无死锁与故障联锁：stamping-a 故障停靠、stamp-b 续跑、恢复活性与正常吞吐', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 1 })
    const bucket = makeBucket()
    const runChecked = (seconds, label) => {
      const steps = Math.round(seconds / DT)
      for (let i = 0; i < steps; i += 1) {
        sim.advance(DT)
        recordErrors(bucket, findConservationViolations(sim, 4), `${label} step=${i}`)
        bucket.checks += 1
      }
    }

    const stampA = () => sim.shuttles.find((s) => s.id === 'shuttle-stamp-a')
    const stampB = () => sim.shuttles.find((s) => s.id === 'shuttle-stamp-b')
    const stampBStart = stampB().cycles

    sim.lineMap['stamping-a'].status = 'fault'
    runChecked(180, 'stamping-a fault')

    const aAfterFault = stampA()
    const stoppedCleanly = aAfterFault.state === 'standby'
      || (aAfterFault.state === 'loading' && aAfterFault.handshake === 'STANDBY_FAULT')
    expect(stoppedCleanly, `shuttle-stamp-a 故障 180s 后 state=${aAfterFault.state}, handshake=${aAfterFault.handshake} 应停靠`).toBe(true)
    expect(Math.abs(aAfterFault.z - aAfterFault.zSrc), `故障台车 z=${aAfterFault.z} 应保持在 zSrc=${aAfterFault.zSrc} 附近`).toBeLessThan(1.5)
    expect(aAfterFault.handshake).toBe('STANDBY_FAULT')
    expect(stampB().cycles, '同连廊非故障台车 shuttle-stamp-b 应持续循环').toBeGreaterThan(stampBStart)
    expect(sim.transferLinks.find((l) => l.id === 'link-stamping-welding').status).toBe('warning')

    // 恢复 running 后推进 180s：6 台台车 cycles 均净增 ≥ 1
    sim.lineMap['stamping-a'].status = 'running'
    const cyclesBefore = Object.fromEntries(sim.shuttles.map((s) => [s.id, s.cycles]))
    runChecked(180, 'recovery')
    for (const sh of sim.shuttles) {
      expect(sh.cycles - cyclesBefore[sh.id], `${sh.id} 恢复后 180s cycles 净增量`).toBeGreaterThanOrEqual(1)
      expect(sh.status, `${sh.id} 恢复后应为运行态`).toBe('running')
      expect(sh.handshake).not.toBe('STANDBY_FAULT')
    }

    // 正常无故障连续模拟 300s：每条连廊 completedTransfers 与 absorbedCount 净增 > 5，协同率 ≥ 99
    const normalSim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 1 })
    const comp0 = normalSim.transferLinks.map((l) => l.completedTransfers)
    const abs0 = normalSim.transferLinks.map((l) => l.absorbedCount)
    for (let i = 0; i < Math.round(300 / DT); i += 1) {
      normalSim.advance(DT)
      recordErrors(bucket, findConservationViolations(normalSim, 4), `normal300 step=${i}`)
      bucket.checks += 1
    }
    normalSim.transferLinks.forEach((ls, idx) => {
      expect(ls.completedTransfers - comp0[idx], `${ls.id} 300s completedTransfers 净增`).toBeGreaterThan(5)
      expect(ls.absorbedCount - abs0[idx], `${ls.id} 300s absorbedCount 净增`).toBeGreaterThan(5)
      expect(ls.status).toBe('running')
    })
    const snap = normalSim.getSnapshot()
    expect(snap.linkCoordination.coordinationRate).toBeGreaterThanOrEqual(99)
    expectBucketClean(bucket, '故障/恢复/正常吞吐守恒')
  })

  it('5. 握手状态与快照一致性（正常互锁、单源线故障、全部源线故障）', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 1 })
    const bucket = makeBucket()
    const seenHandshakes = new Set()
    let interlockHoldObserved = 0

    // 5.1 正常无故障运行 300s，每 1s 采样快照，验证握手域、规则与互锁一致性
    for (let step = 0; step < Math.round(300 / DT); step += 1) {
      sim.advance(DT)
      if (step % 2 === 0) {
        const snap = sim.getSnapshot()
        recordErrors(bucket, findSnapshotSelfViolations(snap, 5), `normal snap step=${step}`)
        recordErrors(bucket, findSnapshotSimDiffs(sim, snap, 5), `normal snapDiff step=${step}`)
        bucket.checks += 1
        for (const s of snap.shuttles) {
          seenHandshakes.add(s.handshake)
          if (s.interlockHold) {
            interlockHoldObserved += 1
            expect(s.handshake, `${s.id} 非源线故障且 interlockHold=true 时应为 HOLD_INTERLOCK`).toBe('HOLD_INTERLOCK')
          }
          expect(s.state).not.toBe('standby') // 无故障时不应出现 standby
        }
      }
    }
    expect(seenHandshakes.has('READY')).toBe(true)
    expect(seenHandshakes.has('TRANSFERRING')).toBe(true)
    expect(interlockHoldObserved, '300s 正常双线合流运行中应真实观察到互锁保持（非空泛验证 HOLD_INTERLOCK）').toBeGreaterThan(0)

    // 5.2 单源线 fault：对应台车 handshake=STANDBY_FAULT，连廊 status=warning 且握手按优先级合成
    sim.lineMap['stamping-a'].status = 'fault'
    for (let i = 0; i < Math.round(180 / DT); i += 1) {
      sim.advance(DT)
      if (i % 4 === 0 || i === Math.round(180 / DT) - 1) {
        const snap = sim.getSnapshot()
        recordErrors(bucket, findSnapshotSelfViolations(snap, 5), `single-fault snap i=${i}`)
        recordErrors(bucket, findSnapshotSimDiffs(sim, snap, 5), `single-fault diff i=${i}`)
        bucket.checks += 1
        const sa = snap.shuttles.find((s) => s.id === 'shuttle-stamp-a')
        expect(sa.handshake).toBe('STANDBY_FAULT')
        if (sa.state === 'standby') expect(sa.handshake).toBe('STANDBY_FAULT')
        const l12 = snap.transferLinks.find((l) => l.id === 'link-stamping-welding')
        expect(l12.status).toBe('warning')
        expect(l12.handshake).not.toBe('STANDBY_FAULT') // stamp-b 未故障仍在运行，连廊不应整体 STANDBY_FAULT
      }
    }
    sim.lineMap['stamping-a'].status = 'running'
    runForSeconds(sim, 90, DT)

    // 5.3 全部源线 fault：对应连廊 handshake === 'STANDBY_FAULT' 且 status === 'warning'
    const allSourceLineIds = [...new Set(sim.shuttles.map((s) => s.sourceLineId))]
    expect(allSourceLineIds.length).toBe(6)
    for (const id of allSourceLineIds) sim.lineMap[id].status = 'fault'
    runForSeconds(sim, 180, DT, (i) => {
      if (i % 20 === 0) {
        const snapMid = sim.getSnapshot()
        recordErrors(bucket, findSnapshotSelfViolations(snapMid, 5), `all-fault mid i=${i}`)
        recordErrors(bucket, findSnapshotSimDiffs(sim, snapMid, 5), `all-fault mid diff i=${i}`)
        bucket.checks += 1
      }
    })

    const allFaultSnap = sim.getSnapshot()
    recordErrors(bucket, findSnapshotSelfViolations(allFaultSnap, 5), 'all-fault end')
    recordErrors(bucket, findSnapshotSimDiffs(sim, allFaultSnap, 5), 'all-fault end diff')
    bucket.checks += 1
    for (const s of allFaultSnap.shuttles) {
      expect(s.handshake, `${s.id} 源线故障时 handshake 应为 STANDBY_FAULT`).toBe('STANDBY_FAULT')
    }
    for (const sl of allFaultSnap.transferLinks) {
      expect(sl.handshake, `${sl.id} 全部源线故障时 handshake`).toBe('STANDBY_FAULT')
      expect(sl.status, `${sl.id} 全部源线故障时 status`).toBe('warning')
    }
    for (const ls of sim.transferLinks) {
      expect(ls.handshake).toBe('STANDBY_FAULT')
      expect(ls.status).toBe('warning')
    }

    // 清理恢复：全部恢复 running 后再推进仍无 STANDBY_FAULT 残留
    for (const id of allSourceLineIds) sim.lineMap[id].status = 'running'
    runForSeconds(sim, 60, DT)
    for (const sh of sim.shuttles) expect(sh.handshake).not.toBe('STANDBY_FAULT')
    expectBucketClean(bucket, '握手与快照一致性')
  })

  it('6. 长期持续运行有界性：4h 连续运行无泄漏/累积、坐标有限、带速为正', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 1 })
    const bucket = makeBucket()
    const STEPS = Math.round(4 * 3600 / DT)
    let maxTransferParts = sim.transferParts.length
    let maxLastHourParts = sim.transferParts.length
    const lastHourStartStep = Math.round(3 * 3600 / DT)

    for (let step = 0; step < STEPS; step += 1) {
      sim.advance(DT)
      recordErrors(bucket, findConservationViolations(sim, 4), `4h step=${step} t=${(step * DT).toFixed(1)}`)
      bucket.checks += 1
      if (sim.transferParts.length > maxTransferParts) maxTransferParts = sim.transferParts.length
      if (step >= lastHourStartStep && sim.transferParts.length > maxLastHourParts) {
        maxLastHourParts = sim.transferParts.length
      }
      if (step % 4 === 0) {
        for (const p of sim.transferParts) {
          if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z) || !Number.isFinite(p.s) || p.s < 0) {
            recordErrors(bucket, [`[坐标有限] t=${(step * DT).toFixed(1)} 物料 ${p.id} 坐标/s 非法：x=${p.x},y=${p.y},z=${p.z},s=${p.s}`], `finite step=${step}`)
          }
        }
        bucket.checks += 1
      }
    }

    expect(sim.transferParts.length).toBeLessThan(50)
    expect(maxLastHourParts, `第 4 小时最大在途物料数=${maxLastHourParts} 应有界 <50（全程峰值 ${maxTransferParts}）`).toBeLessThan(50)
    expect(sim.shuttles.length).toBe(6)
    expect(sim.agvs.length).toBe(4)
    expect(sim.shuttles.length).toBe(sim.transferLinks.reduce((n, l) => n + l.shuttleStates.length, 0))
    expect(AGV_FLEET).toHaveLength(4)

    for (const p of sim.transferParts) {
      for (const k of ['x', 'y', 'z', 'yaw', 's']) {
        expect(Number.isFinite(p[k]), `物料 ${p.id} ${k}=${p[k]} 非有限数`).toBe(true)
      }
      expect(p.s, `物料 ${p.id} s 不应为负`).toBeGreaterThanOrEqual(0)
      if (p.mode === 'belt') {
        const cfg = TRANSFER_LINK_BY_ID[p.linkId]
        expect(p.s, `belt 物料 ${p.id} s 应 >0`).toBeGreaterThan(0)
        expect(p.s, `belt 物料 ${p.id} 不应残留于 sHide`).toBeLessThan(cfg.sHide)
      } else {
        expect(p.mode).toBe('shuttle')
        expect(p.y).toBe(BELT_TOP_Y)
      }
    }

    for (const ls of sim.transferLinks) {
      expect(Number.isFinite(ls.beltSpeed)).toBe(true)
      expect(ls.beltSpeed).toBeGreaterThan(0)
    }
    for (const agv of sim.agvs) {
      expect(AGV_LOOPS.some((l) => l.id === agv.loopId)).toBe(true)
      expect(Number.isFinite(agv.x) && Number.isFinite(agv.z) && Number.isFinite(agv.yaw)).toBe(true)
    }
    expectBucketClean(bucket, '4h 长时守恒与坐标有界')
  })

  it('7. 跨线防碰撞抽样：正常/多线故障/恢复全过程每 2s 采样 OBB 零重叠', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 1 })
    const stats = { partPairs: 0, shuttleChecks: 0 }
    const violationSamples = []
    let violationCount = 0
    let sampleCount = 0
    let minPartSeparation = Infinity

    // 1200s：0–600s 正常，600–900s stamping-a + paint-b 双源线并发故障，900–1200s 全部恢复
    const TOTAL_STEPS = Math.round(1200 / DT)
    const applyPhaseStatus = (t) => {
      const faultIds = t >= 600 && t < 900 ? ['stamping-a', 'paint-b'] : []
      for (const id of ['stamping-a', 'paint-b']) {
        sim.lineMap[id].status = faultIds.includes(id) ? 'fault' : 'running'
      }
    }

    for (let step = 0; step < TOTAL_STEPS; step += 1) {
      applyPhaseStatus(step * DT)
      sim.advance(DT)
      if (step % 4 === 0) { // 每 4 步（0.5s×4 = 2s）采样一次
        sampleCount += 1
        const errs = findSpatialViolations(sim, 8, stats)
        if (errs.length) {
          violationCount += 1
          if (violationSamples.length < 12) violationSamples.push(`t=${(step * DT).toFixed(1)}s: ${errs.join(' | ')}`)
        }
        // 记录同连廊非重叠物料最小净距作为证据指标
        const parts = sim.transferParts
        for (let i = 0; i < parts.length; i += 1) {
          for (let j = i + 1; j < parts.length; j += 1) {
            if (parts[i].linkId !== parts[j].linkId) continue
            const sep = obb3dSeparation(partObb(parts[i]), partObb(parts[j]))
            if (sep < minPartSeparation) minPartSeparation = sep
          }
        }
      }
    }
    applyPhaseStatus(1200) // 收尾确保恢复运行

    expect(sampleCount).toBe(600)
    expect(stats.partPairs).toBeGreaterThan(1000)
    expect(stats.shuttleChecks).toBeGreaterThan(1000)
    expect(violationCount, `碰撞违规共 ${violationCount} 个采样点，样本：\n${violationSamples.join('\n')}`).toBe(0)
    expect(minPartSeparation).toBeGreaterThanOrEqual(0)
  })

  it('8. 可证伪性：人为破坏守恒/绑定/工艺/位置时检查函数与 obb3dOverlaps 均能检出', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 0.5 })
    runForSeconds(sim, 120, DT)

    // 基线本身全部通过（正对照）
    expect(findConservationViolations(sim)).toEqual([])
    expect(findPartProcessViolations(sim)).toEqual([])
    expect(findSpatialViolations(sim)).toEqual([])
    expect(findSnapshotSelfViolations(sim.getSnapshot())).toEqual([])

    const cloneState = () => ({
      shuttles: sim.shuttles.map((s) => ({ ...s })),
      transferLinks: sim.transferLinks.map((l) => ({ ...l })),
      transferParts: sim.transferParts.map((p) => ({ ...p })),
    })
    const hasTag = (errs, tag) => errs.some((e) => e.includes(tag))

    // 8.1 台车守恒破坏（loaded 或 unloaded 单边篡改）
    const c1 = cloneState()
    c1.shuttles[0].loadedCount += 1
    expect(hasTag(findConservationViolations(c1), '[台车守恒]')).toBe(true)
    expect(c1.shuttles[0].loadedCount - c1.shuttles[0].unloadedCount).not.toBe(c1.shuttles[0].carryingPartId ? 1 : 0)

    const c2 = cloneState()
    c2.shuttles[0].unloadedCount += 2
    expect(hasTag(findConservationViolations(c2), '[台车守恒]')).toBe(true)

    // 8.2 连廊交接/全局守恒破坏
    const c3 = cloneState()
    c3.transferLinks[0].completedTransfers += 1
    expect(hasTag(findConservationViolations(c3), '[连廊交接守恒]')).toBe(true)

    const c4 = cloneState()
    c4.transferLinks[0].absorbedCount += 1
    expect(hasTag(findConservationViolations(c4), '[连廊全局守恒]')).toBe(true)

    const c5 = cloneState()
    c5.transferLinks[0].totalLoadedCount += 1
    expect(hasTag(findConservationViolations(c5), '[连廊全局守恒]')).toBe(true)

    // 8.3 孤儿 shuttle 物料与悬空 carryingPartId（保持台车计数等式仍成立，专测绑定检查本身）
    const c6 = cloneState()
    const carriedPart = c6.transferParts.find((p) => p.mode === 'shuttle' && p.shuttleId)
    expect(carriedPart, '前置状态应存在 shuttle 承载物料').toBeTruthy()
    const carrierOwner = c6.shuttles.find((s) => s.id === carriedPart.shuttleId)
    // 令 loaded - unloaded === 0 且 carryingPartId=null（计数等式成立），但物料仍挂在该台车 → 孤儿物料
    carrierOwner.carryingPartId = null
    carrierOwner.unloadedCount = carrierOwner.loadedCount
    expect(carrierOwner.loadedCount - carrierOwner.unloadedCount).toBe(0)
    expect(hasTag(findConservationViolations(c6), '[台车绑定]')).toBe(true)

    const c6b = cloneState()
    const realCarrier = c6b.shuttles.find((s) => s.id === carriedPart.shuttleId)
    expect(realCarrier).toBeTruthy()
    realCarrier.carryingPartId = 'tp-ghost-not-exist'
    expect(hasTag(findConservationViolations(c6b), '[台车绑定]')).toBe(true)

    // 8.4 物料 ID 重复与跨连廊重复出现
    const c7 = cloneState()
    c7.transferParts.push({ ...c7.transferParts[0] })
    expect(hasTag(findConservationViolations(c7), '[ID唯一]')).toBe(true)
    const otherLinkId = TRANSFER_LINKS.find((l) => l.id !== c7.transferParts[0].linkId).id
    c7.transferParts[c7.transferParts.length - 1].linkId = otherLinkId
    expect(hasTag(findPartProcessViolations(c7), '[单连廊归属]')).toBe(true)

    // 8.5 工艺原型错配（stamping 件混入焊装/总装原型）
    const c8 = cloneState()
    const victim = c8.transferParts[0]
    victim.partKey = victim.partKey === 'stamped_panel' ? 'car_shell' : 'stamped_panel'
    expect(hasTag(findPartProcessViolations(c8), '[工艺对应]')).toBe(true)

    // 8.6 两物料交换/放置到同一坐标点：obb3dOverlaps 与空间检查均检出，且远离时不误报
    const byLink = new Map()
    for (const p of sim.transferParts) {
      if (!byLink.has(p.linkId)) byLink.set(p.linkId, [])
      byLink.get(p.linkId).push(p)
    }
    const pairGroup = [...byLink.values()].find((arr) => arr.length >= 2)
    expect(pairGroup, '前置状态应存在同一连廊 ≥2 件物料').toBeTruthy()
    const c9 = cloneState()
    const targetLinkParts = c9.transferParts.filter((p) => p.linkId === pairGroup[0].linkId)
    const pA = targetLinkParts[0]
    const pB = targetLinkParts[1]
    pB.x = pA.x
    pB.z = pA.z
    pB.yaw = pA.yaw
    pB.s = pA.s
    expect(obb3dOverlaps(partObb(pA), partObb(pB), 0)).toBe(true)
    expect(hasTag(findSpatialViolations(c9), '[物料重叠]')).toBe(true)
    // 拉远后 obb3dOverlaps 恢复 false（证明并非恒 true 的空断言）
    expect(obb3dOverlaps(partObb(pA), { ...partObb(pB), x: partObb(pA).x + 50 }, 0)).toBe(false)
    expect(obb3dSeparation(partObb(pA), { ...partObb(pB), x: partObb(pA).x + 50 })).toBeGreaterThan(0)

    // 8.7 物料与非承载台车干涉（构造 Y 向重叠的合成件，排除半开 Y 平面接触干扰，专测 XZ 与分支检出）
    const c10 = cloneState()
    const shuttleTarget = c10.shuttles[0]
    const intruder = c10.transferParts.find((p) => p.id !== shuttleTarget.carryingPartId && p.shuttleId !== shuttleTarget.id)
    expect(intruder).toBeTruthy()
    intruder.x = shuttleTarget.xTrack
    intruder.z = shuttleTarget.z
    intruder.y = FLOOR_Y + 0.05
    intruder.yaw = 0
    intruder.shuttleId = null
    expect(obb3dOverlaps(partObb(intruder), shuttleObb(shuttleTarget), 0)).toBe(true)
    expect(hasTag(findSpatialViolations(c10), '[台车干涉]')).toBe(true)

    // 8.8 快照层守恒与握手篡改
    const snapBase = sim.getSnapshot()
    const badSnap1 = JSON.parse(JSON.stringify(snapBase))
    badSnap1.shuttles[0].loadedCount += 1
    expect(hasTag(findSnapshotSelfViolations(badSnap1), '[快照台车守恒]')).toBe(true)
    const badSnap2 = JSON.parse(JSON.stringify(snapBase))
    badSnap2.transferLinks[0].completedTransfers += 1
    expect(hasTag(findSnapshotSelfViolations(badSnap2), '[快照连廊守恒]')).toBe(true)
    const badSnap3 = JSON.parse(JSON.stringify(snapBase))
    badSnap3.shuttles[0].handshake = 'INVALID_STATE'
    expect(hasTag(findSnapshotSelfViolations(badSnap3), '[快照握手域]')).toBe(true)
  })

  it('9. 手动产能模式：设定后产能恒定不自动漂移、调节联动与恢复后守恒活性', () => {
    const sim = new FactoryTwinSimulator({ seed: SEED, warmupHours: 0.5 })
    const bucket = makeBucket()
    const advanceChecked = (seconds, label, extraPerStep) => {
      const steps = Math.round(seconds / DT)
      for (let i = 0; i < steps; i += 1) {
        sim.advance(DT)
        recordErrors(bucket, findConservationViolations(sim, 4), `${label} step=${i}`)
        bucket.checks += 1
        if (extraPerStep) extraPerStep(i)
      }
    }

    // 9.1 默认手动产能基线：capacityMode='manual'，每线 manualJph=targetJph=actualJph=30，oee 为固定参考
    expect(sim.capacityMode).toBe('manual')
    expect(PLANT.designJph).toBe(60)
    for (const l of sim.lines) {
      expect(l.ratedJph).toBe(30)
      expect(l.manualJph).toBe(30)
      expect(l.targetJph).toBe(30)
      expect(l.actualJph).toBe(30)
      expect(l.oee).toBeCloseTo(l.baseOeeRatio, 12)
    }
    const oeeBaseline = sim.lines.map((l) => l.oee)
    const snapDefault = sim.getSnapshot()
    expect(snapDefault.plant.capacityMode).toBe('manual')
    expect(snapDefault.plant.actualJph).toBe(60)
    expect(snapDefault.plant.targetJph).toBe(60)
    expect(snapDefault.lines.every((l) => l.actualJph === 30 && l.targetJph === 30)).toBe(true)

    // 未调用任何产能方法推进 600s：actualJph/targetJph 与 oee 严格不变
    advanceChecked(600, 'default-600s', () => {
      for (const l of sim.lines) {
        if (l.actualJph !== 30 || l.targetJph !== 30 || l.manualJph !== 30) {
          recordErrors(bucket, [`[产能漂移] 默认未调节 ${l.id} actual=${l.actualJph}, target=${l.targetJph}, manual=${l.manualJph}`], `default t=${sim.simTime}`)
        }
      }
    })
    expect(sim.lines.map((l) => l.oee)).toEqual(oeeBaseline)

    // 9.2 setPlantCapacityJph(72)：8 线均摊为 36，推进 600s 后快照 actualJph 仍恒为 36，带速按比例 1.2 联动
    expect(sim.setPlantCapacityJph(72)).toBe(72)
    expect(sim.getSnapshot().lines.every((l) => Math.abs(l.actualJph - 36) < 1e-9)).toBe(true)
    advanceChecked(600, 'manual-72-600s', (i) => {
      if (i % 10 === 0) {
        for (const l of sim.lines) {
          if (l.actualJph !== 36 || l.targetJph !== 36 || l.manualJph !== 36) {
            recordErrors(bucket, [`[产能漂移] 72 JPH 下 ${l.id} actual=${l.actualJph}, target=${l.targetJph}`], `72JPH t=${sim.simTime}`)
          }
        }
      }
    })
    const snap72 = sim.getSnapshot()
    expect(snap72.lines.every((l) => Math.abs(l.actualJph - 36) < 1e-9)).toBe(true)
    expect(snap72.lines.every((l) => l.targetJph === 36)).toBe(true)
    expect(snap72.plant.capacityMode).toBe('manual')
    expect(snap72.plant.actualJph).toBe(72)
    expect(snap72.plant.targetJph).toBe(72)
    expect(sim.lines.map((l) => l.oee)).toEqual(oeeBaseline) // oee 不随产能设定或时间变化
    for (const ls of sim.transferLinks) {
      expect(ls.beltSpeed).toBeCloseTo(ls.cfg.baseBeltSpeed * 1.2, 9)
      expect(ls.beltSpeed).toBeGreaterThan(0)
    }

    // 9.3 单线调节、倍率调节与 10~90 JPH 边界钳制契约
    expect(sim.setLineCapacityJph('stamping-a', 40)).toBe(40)
    expect(sim.lineMap['stamping-a'].actualJph).toBe(40)
    for (const l of sim.lines) {
      if (l.id !== 'stamping-a') expect(l.actualJph).toBe(36)
    }
    expect(sim.setLineCapacityJph('nonexistent-line', 40)).toBeNull()
    advanceChecked(30, 'single-line-40', () => {
      if (sim.lineMap['stamping-a'].actualJph !== 40) {
        recordErrors(bucket, [`[产能漂移] 单线设定 stamping-a=40 后漂移为 ${sim.lineMap['stamping-a'].actualJph}`], `line40 t=${sim.simTime}`)
      }
    })

    expect(sim.setCapacityMultiplier(1.5)).toBe(90)
    for (const l of sim.lines) expect(l.actualJph).toBe(45)
    advanceChecked(30, 'multiplier-1.5-45', () => {
      if (sim.lines.some((l) => l.actualJph !== 45)) {
        recordErrors(bucket, ['[产能漂移] 倍率设定后未保持 45'], `mult t=${sim.simTime}`)
      }
    })
    expect(sim.setPlantCapacityJph(200)).toBe(90) // 上限 PLANT.designJph*1.5 = 90
    expect(sim.setPlantCapacityJph(5)).toBe(10)   // 下限 10 JPH

    // 9.4 源线 fault 期间手动产能仍不自动变化；先恢复 status='running' 再恢复 60 JPH 验证守恒与活性
    sim.setPlantCapacityJph(72)
    sim.lineMap['stamping-a'].status = 'fault'
    advanceChecked(60, 'fault-under-manual-72', () => {
      for (const l of sim.lines) {
        if (l.actualJph !== 36) {
          recordErrors(bucket, [`[产能漂移] fault 下 ${l.id} actualJph=${l.actualJph} 未保持手动值 36`], `fault72 t=${sim.simTime}`)
        }
      }
    })
    sim.lineMap['stamping-a'].status = 'running' // 测 liveness 前显式恢复源线状态

    expect(sim.setPlantCapacityJph(60)).toBe(60)
    expect(sim.getSnapshot().lines.every((l) => Math.abs(l.actualJph - 30) < 1e-9)).toBe(true)
    expect(sim.getSnapshot().plant.actualJph).toBe(60)

    // 暂停在手动产能下同样冻结（使用 setPaused + tick 契约）
    sim.setPaused(true)
    const tBeforePause = sim.simTime
    for (let i = 0; i < 10; i += 1) sim.tick(0.25)
    expect(sim.simTime).toBe(tBeforePause)
    expect(sim.lines.every((l) => l.actualJph === 30)).toBe(true)
    sim.setPaused(false)

    const comp0 = sim.transferLinks.map((l) => l.completedTransfers)
    const abs0 = sim.transferLinks.map((l) => l.absorbedCount)
    const cycles0 = Object.fromEntries(sim.shuttles.map((s) => [s.id, s.cycles]))
    advanceChecked(300, 'restored-60-liveness-300s')
    sim.transferLinks.forEach((ls, i) => {
      expect(ls.completedTransfers - comp0[i], `${ls.id} 恢复 60 JPH 后 300s 完成交接净增`).toBeGreaterThan(5)
      expect(ls.absorbedCount - abs0[i], `${ls.id} 恢复 60 JPH 后 300s 吸收净增`).toBeGreaterThan(5)
      expect(ls.beltSpeed).toBeCloseTo(ls.cfg.baseBeltSpeed, 9)
      expect(ls.status).toBe('running')
    })
    for (const sh of sim.shuttles) {
      expect(sh.cycles - cycles0[sh.id], `${sh.id} 恢复 60 JPH 后 300s cycles 净增`).toBeGreaterThanOrEqual(1)
    }
    const snap60End = sim.getSnapshot()
    expect(snap60End.lines.every((l) => Math.abs(l.actualJph - 30) < 1e-9)).toBe(true)
    expect(snap60End.plant.actualJph).toBe(60)
    expect(snap60End.linkCoordination.coordinationRate).toBeGreaterThanOrEqual(99)
    expectBucketClean(bucket, '手动产能全过程守恒与设定恒定')
  })
})
