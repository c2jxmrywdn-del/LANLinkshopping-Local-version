import { describe, expect, it } from 'vitest'
import {
  PLANT,
  WORKSHOPS,
  LINES,
  DEVICES,
  WORKSHOP_BY_ID,
  LINE_BY_ID,
} from '../data/factoryTwinModel.js'
import {
  FactoryTwinSimulator,
  formatShiftClock,
} from './factoryTwinSimulation.js'

describe('汽车工厂数字孪生 1:1 布局', () => {
  it('厂区包含四大工艺车间与物流、能源配套', () => {
    expect(WORKSHOPS).toHaveLength(6)
    expect(WORKSHOPS.filter((item) => item.kind === 'production')).toHaveLength(4)
    expect(new Set(WORKSHOPS.map((item) => item.id))).toEqual(new Set([
      'stamping', 'welding', 'paint', 'assembly', 'logistics', 'energy',
    ]))
    expect(PLANT.scaleNote).toContain('1:1')
    expect(PLANT.designJph).toBe(60)
  })

  it('所有车间、产线和设备都落在厂区与所属车间边界内', () => {
    for (const workshop of WORKSHOPS) {
      expect(workshop.x - workshop.width / 2).toBeGreaterThanOrEqual(PLANT.bounds.minX)
      expect(workshop.x + workshop.width / 2).toBeLessThanOrEqual(PLANT.bounds.maxX)
      expect(workshop.z - workshop.depth / 2).toBeGreaterThanOrEqual(PLANT.bounds.minZ)
      expect(workshop.z + workshop.depth / 2).toBeLessThanOrEqual(PLANT.bounds.maxZ)
      expect(workshop.width).toBeGreaterThan(0)
      expect(workshop.height).toBeGreaterThan(0)
    }

    for (const line of LINES) {
      const workshop = WORKSHOP_BY_ID[line.workshopId]
      expect(workshop).toBeTruthy()
      expect(line.x - line.length / 2).toBeGreaterThanOrEqual(workshop.x - workshop.width / 2)
      expect(line.x + line.length / 2).toBeLessThanOrEqual(workshop.x + workshop.width / 2)
      expect(line.z - line.width / 2).toBeGreaterThanOrEqual(workshop.z - workshop.depth / 2)
      expect(line.z + line.width / 2).toBeLessThanOrEqual(workshop.z + workshop.depth / 2)
    }

    for (const device of DEVICES) {
      const workshop = WORKSHOP_BY_ID[device.workshopId]
      expect(workshop).toBeTruthy()
      expect(device.x).toBeGreaterThanOrEqual(workshop.x - workshop.width / 2)
      expect(device.x).toBeLessThanOrEqual(workshop.x + workshop.width / 2)
      expect(device.z).toBeGreaterThanOrEqual(workshop.z - workshop.depth / 2)
      expect(device.z).toBeLessThanOrEqual(workshop.z + workshop.depth / 2)
      if (device.lineId) {
        expect(LINE_BY_ID[device.lineId]).toBeTruthy()
      }
    }
  })

  it('四大工艺均为双线并行，设计产能一致', () => {
    for (const stage of ['stamping', 'welding', 'paint', 'assembly']) {
      const stageLines = LINES.filter((line) => line.stage === stage)
      expect(stageLines).toHaveLength(2)
      expect(stageLines.reduce((sum, line) => sum + line.targetJph, 0)).toBe(60)
    }
  })
})

describe('工厂仿真引擎', () => {
  it('预热后给出完整的四级快照与合理指标', () => {
    const simulator = new FactoryTwinSimulator()
    const snapshot = simulator.getSnapshot()

    expect(snapshot.workshops).toHaveLength(6)
    expect(snapshot.lines).toHaveLength(8)
    expect(snapshot.devices).toHaveLength(DEVICES.length)
    expect(snapshot.plant.actualJph).toBeGreaterThan(40)
    expect(snapshot.plant.actualJph).toBeLessThanOrEqual(PLANT.designJph)
    expect(snapshot.plant.dailyOutput).toBeGreaterThan(200)
    expect(snapshot.plant.dailyPlan).toBe(480)
    expect(snapshot.plant.oee).toBeGreaterThan(70)
    expect(snapshot.plant.oee).toBeLessThanOrEqual(100)
    expect(snapshot.plant.loadRate).toBeGreaterThan(60)
    expect(snapshot.plant.loadRate).toBeLessThanOrEqual(100)
    expect(snapshot.plant.wip).toBeGreaterThanOrEqual(0)
    expect(snapshot.plant.flowIntegrity).toBeGreaterThanOrEqual(0.99)
  })

  it('上下工序数量守恒，在制品缓冲与累计产量一致', () => {
    const simulator = new FactoryTwinSimulator()
    const snapshot = simulator.getSnapshot()
    const { totals, buffers } = simulator

    expect(totals.stamped).toBeGreaterThanOrEqual(totals.welded)
    expect(totals.welded).toBeGreaterThanOrEqual(totals.painted)
    expect(totals.painted).toBeGreaterThanOrEqual(totals.assembled)
    expect(totals.stamped - totals.welded).toBeCloseTo(buffers.stampingOut, 5)
    expect(totals.welded - totals.painted).toBeCloseTo(buffers.weldingOut, 5)
    expect(totals.painted - totals.assembled).toBeCloseTo(buffers.paintOut, 5)
    expect(snapshot.plant.dailyOutput).toBe(Math.round(totals.assembled))
    expect(snapshot.plant.flowIntegrity).toBeGreaterThanOrEqual(0.99)
  })

  it('车间、产线、设备指标来自同一份状态且逐级可聚合', () => {
    const simulator = new FactoryTwinSimulator()
    const snapshot = simulator.getSnapshot()

    for (const workshop of snapshot.workshops) {
      const lines = snapshot.lines.filter((line) => line.workshopId === workshop.id)
      const lineJph = lines.reduce((sum, line) => sum + line.actualJph, 0)
      expect(workshop.actualJph).toBeCloseTo(lineJph, 1)
      for (const line of lines) {
        expect(line.deviceIds.length).toBeGreaterThan(0)
        const devices = snapshot.devices.filter((device) => device.lineId === line.id)
        expect(devices).toHaveLength(line.deviceIds.length)
      }
    }

    const production = snapshot.workshops.filter((workshop) => workshop.kind === 'production')
    const bottleneck = Math.min(...production.map((workshop) => workshop.actualJph))
    expect(snapshot.plant.actualJph).toBeCloseTo(bottleneck, 0)
  })

  it('设备状态与产线异常一致，故障设备相位冻结', () => {
    const simulator = new FactoryTwinSimulator()
    const fault = simulator.devices.find((device) => device.status === 'fault')
    expect(fault).toBeTruthy()
    const before = fault.phase
    const running = simulator.devices.find((device) => device.status === 'running')
    const runningBefore = running.phase
    simulator.tick(5)
    expect(fault.phase).toBe(before)
    expect(running.phase).not.toBe(runningBefore)

    const snapshot = simulator.getSnapshot()
    const line = snapshot.lines.find((item) => item.id === fault.lineId)
    expect(line.status).toBe('warning')
    expect(line.exceptions.some((item) => item.deviceId === fault.id)).toBe(true)
    const device = snapshot.devices.find((item) => item.id === fault.id)
    expect(device.exception).toContain('焊钳')
    expect(device.metrics.every((metric) => Number.isFinite(metric.value))).toBe(true)
    expect(device.steps).toContain(device.stepName)
  })

  it('相同种子与时长得到一致结果，速度倍率改变推进速度', () => {
    const first = new FactoryTwinSimulator({ warmupHours: 0 })
    const second = new FactoryTwinSimulator({ warmupHours: 0 })
    first.tick(30)
    second.tick(30)
    expect(first.getSnapshot().plant.dailyOutput).toBe(second.getSnapshot().plant.dailyOutput)
    expect(first.getSnapshot().lines[0].phase).toBe(second.getSnapshot().lines[0].phase)

    const slow = new FactoryTwinSimulator({ warmupHours: 0 })
    const fast = new FactoryTwinSimulator({ warmupHours: 0 })
    slow.setSpeed(1)
    fast.setSpeed(4)
    slow.tick(0.25)
    fast.tick(0.25)
    expect(fast.getSnapshot().plant.simTime).toBeGreaterThan(slow.getSnapshot().plant.simTime)
  })

  it('暂停后不再推进，恢复后继续', () => {
    const simulator = new FactoryTwinSimulator()
    simulator.setPaused(true)
    const before = simulator.getSnapshot().plant.simTime
    simulator.tick(10)
    expect(simulator.getSnapshot().plant.simTime).toBe(before)
    simulator.setPaused(false)
    simulator.tick(10)
    expect(simulator.getSnapshot().plant.simTime).toBeGreaterThan(before)
  })

  it('班次时钟格式化稳定', () => {
    expect(formatShiftClock(0)).toBe('00:00:00')
    expect(formatShiftClock(3725)).toBe('01:02:05')
    expect(formatShiftClock(-5)).toBe('00:00:00')
  })
})
