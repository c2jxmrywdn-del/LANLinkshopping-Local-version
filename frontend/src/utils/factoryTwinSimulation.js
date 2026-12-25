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

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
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
    this.totals = { stamped: 0, welded: 0, painted: 0, assembled: 0 }
    this.finishedToday = 0
    this.finishedHistory = []
    this.trend = []
    this.lastTrendAt = 0

    this.lines = LINES.map((line, index) => ({
      ...line,
      phase: (0.08 + index * 0.11) % 1,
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
    }

    this.refreshLineMetrics()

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
      const lineFactor = line ? clamp(line.actualJph / line.targetJph, 0.2, 1.05) : 1
      if (device.status !== 'fault') {
        const slowFactor = device.status === 'warning' ? 0.82 : 1
        device.phase = (device.phase + (dt / device.cycleSec) * lineFactor * slowFactor) % 1
      }
      const baseHealth = device.warning?.health ?? device.healthBase
      device.health = clamp(baseHealth + Math.sin(this.simTime * 0.027 + device.index * 0.71) * 0.75, 0, 100)
      device.cycles = device.baseCycles + Math.floor(this.simTime / device.cycleSec)
      device.runtimeHours = device.baseRuntimeHours + this.shiftElapsed / 3600
      const stepCount = Math.max(1, device.steps.length)
      device.stepIndex = Math.min(stepCount - 1, Math.floor(device.phase * stepCount))
      device.stepProgress = (device.phase * stepCount) % 1
    }

    for (const line of this.lines) {
      if (line.status === 'fault') continue
      const factor = clamp(line.actualJph / line.targetJph, 0.2, 1.05)
      line.phase = (line.phase + (dt / line.cycleSec) * factor) % 1
    }

    this.advanceFlow(dt)
  }

  advanceFlow(dt) {
    const hours = dt / 3600
    const rates = {}
    for (const stage of PRODUCTION_STAGES) {
      rates[stage.id] = this.lines
        .filter((line) => line.stage === stage.id)
        .reduce((sum, line) => sum + line.actualJph, 0)
    }

    const stamped = Math.max(0, Math.min(
      rates.stamping * hours,
      (BUFFER_CAPS.stampingOut || 180) - this.buffers.stampingOut,
    ))
    this.buffers.stampingOut += stamped
    this.totals.stamped += stamped

    const welded = Math.max(0, Math.min(rates.welding * hours, this.buffers.stampingOut))
    this.buffers.stampingOut -= welded
    this.buffers.weldingOut = Math.min(BUFFER_CAPS.weldingOut || 180, this.buffers.weldingOut + welded)
    this.totals.welded += welded

    const painted = Math.max(0, Math.min(rates.paint * hours, this.buffers.weldingOut))
    this.buffers.weldingOut -= painted
    this.buffers.paintOut = Math.min(BUFFER_CAPS.paintOut || 180, this.buffers.paintOut + painted)
    this.totals.painted += painted

    const assembled = Math.max(0, Math.min(rates.assembly * hours, this.buffers.paintOut))
    this.buffers.paintOut -= assembled
    this.totals.assembled += assembled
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
      line.oee = availability * performance * quality
      line.actualJph = line.targetJph * line.oee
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
    const ratio = line.targetJph > 0 ? Math.min(1, Math.max(0.35, line.actualJph / line.targetJph)) : 1
    return Math.max(1, Math.min(slots, Math.round(slots * ratio)))
  }

  stageWip(stage) {
    if (stage === 'assembly') {
      return this.buffers.paintOut + this.lines.filter((line) => line.stage === 'assembly').length
    }
    return this.buffers[STAGE_BUFFER[stage]] || 0
  }

  flowIntegrity() {
    const values = [this.totals.stamped, this.totals.welded, this.totals.painted, this.totals.assembled]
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
    }
  }

  getSnapshot() {
    const plantJph = this.currentJph()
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
        targetJph: line.targetJph,
        actualJph: round(line.actualJph, 1),
        actualTaktSec: round(line.actualTaktSec, 1),
        targetTaktSec: round(line.cycleSec, 1),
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
    const plant = {
      id: PLANT.id,
      name: PLANT.name,
      nameEn: PLANT.nameEn,
      designJph: PLANT.designJph,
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

    return { plant, workshops, lines, devices }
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
