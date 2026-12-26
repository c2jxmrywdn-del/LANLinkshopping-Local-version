<template>
  <aside v-if="snapshot" class="ft-hud" :aria-label="L('数字孪生层级面板', 'Digital twin level panel')">
    <div v-if="level !== 'global'" class="ft-hud-back">
      <button type="button" @click="$emit('back')">
        <ArrowLeft :size="14" /> {{ L('返回上一级', 'Back') }}
      </button>
    </div>

    <!-- 第一层：全厂概览 -->
    <template v-if="level === 'global'">
      <header class="ft-hud-head">
        <span class="ft-hud-eyebrow">PLANT OVERVIEW · 1:1</span>
        <h2>{{ L(plant.name, plant.nameEn) }}</h2>
        <p>{{ L('冲压—焊装—涂装—总装四大工艺双线并行，实时数据由同一仿真引擎驱动。', 'Four-process, two-line automotive plant driven by one live simulation engine.') }}</p>
      </header>

      <div class="ft-kpi-grid">
        <div class="ft-kpi is-primary">
          <span>{{ L('实时产能', 'Live output') }}</span>
          <b>{{ plant.actualJph }}<small>JPH</small></b>
          <em>{{ L('设计', 'Design') }} {{ plant.designJph }} JPH</em>
        </div>
        <div class="ft-kpi">
          <span>{{ L('今日产量', 'Today') }}</span>
          <b>{{ plant.dailyOutput }}<small>/ {{ plant.dailyPlan }}</small></b>
          <em>{{ plant.progress }}%</em>
        </div>
        <div class="ft-kpi">
          <span>OEE</span>
          <b>{{ plant.oee }}<small>%</small></b>
          <em>{{ L('综合效率', 'Overall efficiency') }}</em>
        </div>
        <div class="ft-kpi">
          <span>{{ L('负荷率', 'Load') }}</span>
          <b>{{ plant.loadRate }}<small>%</small></b>
          <em>{{ L('在制品', 'WIP') }} {{ plant.wip }}</em>
        </div>
      </div>

      <!-- 全厂手动产能控制（全局层级展示） -->
      <div class="ft-capacity-panel" data-testid="ft-capacity-panel">
        <div class="ft-capacity-head">
          <span>{{ L('产能手动调节', 'Manual capacity') }}</span>
          <em>{{ L('手动恒定', 'Manual hold') }}</em>
        </div>
        <div class="ft-capacity-row">
          <b class="ft-capacity-val">{{ manualTargetVal }} <small>JPH</small></b>
          <div class="ft-capacity-presets">
            <button
              v-for="pct in [50, 75, 100, 120]"
              :key="pct"
              type="button"
              :class="{ active: Math.abs(manualTargetVal - (designJph * pct / 100)) < 0.15 && plantCapacityUniform }"
              @click="$emit('set-plant-capacity', Number((designJph * pct / 100).toFixed(1)))"
            >{{ pct }}%</button>
          </div>
        </div>
        <input
          class="ft-capacity-range"
          type="range"
          min="15"
          max="90"
          step="1"
          :value="manualTargetVal"
          aria-label="Plant manual capacity JPH"
          @input="$emit('set-plant-capacity', Number($event.target.value))"
        />
        <small v-if="Math.abs(plant.actualJph - manualTargetVal) >= 0.05" class="ft-capacity-bottleneck">{{ L('瓶颈实时', 'Bottleneck live') }} {{ plant.actualJph }} JPH</small>
        <small class="ft-capacity-note">{{ L('设定值不自动漂移，设备/皮带/台车节拍同步响应', 'Setpoint holds steady; takt, belts & shuttles follow') }}</small>
      </div>

      <div class="ft-shift">
        <div class="ft-shift-top">
          <span>{{ L(plant.shiftLabel, 'Day shift 08:00-16:00') }}</span>
          <b>{{ plant.shiftProgress }}%</b>
        </div>
        <div class="ft-bar"><i :style="{ width: plant.shiftProgress + '%' }"></i></div>
        <small>{{ L('剩余', 'Remaining') }} {{ formatClock(plant.shiftRemaining) }} · {{ L('链路一致性', 'Flow integrity') }} {{ (plant.flowIntegrity * 100).toFixed(1) }}%</small>
      </div>

      <div class="ft-section-head">
        <h3>{{ L('跨工艺连廊联动', 'Cross-shop linkages') }}</h3>
        <span>{{ L('在途', 'In transit') }} {{ plant.inTransitTotal || 0 }} · AGV {{ (snapshot.agvs || []).length }}</span>
      </div>
      <div class="ft-line-list">
        <div v-for="tl in transferLinks" :key="tl.id" class="ft-line-card ft-link-card">
          <div class="ft-line-top">
            <span class="ft-status-dot" :class="tl.status"></span>
            <b>{{ L(tl.name, tl.nameEn) }}</b>
            <em class="ft-link-speed">{{ tl.beltSpeed }} m/s</em>
          </div>
          <div class="ft-handshake-row">
            <span class="ft-handshake-tag" :class="hsClass(tl.handshake)">{{ hsText(tl.handshake) }}</span>
            <span>{{ L('上下游负荷联动', 'Load-linked') }}</span>
          </div>
          <div class="ft-link-metrics">
            <span>{{ L('在途接驳', 'In transit') }} <b>{{ tl.inTransitCount }}</b></span>
            <span>{{ L('已转运', 'Transferred') }} <b>{{ tl.completedTransfers }}</b></span>
          </div>
        </div>
      </div>

      <div class="ft-section-head">
        <h3>{{ L('车间分布', 'Workshops') }}</h3>
        <span>{{ workshops.length }} {{ L('个区域', 'areas') }}</span>
      </div>
      <div class="ft-workshop-list">
        <button
          v-for="w in workshops"
          :key="w.id"
          type="button"
          class="ft-workshop-card"
          :class="{ 'is-warning': w.status === 'warning' }"
          @click="$emit('select', { level: 'workshop', id: w.id })"
        >
          <div class="ft-workshop-top">
            <span class="ft-status-dot" :class="w.status"></span>
            <b>{{ L(w.name, w.nameEn) }}</b>
            <span class="ft-workshop-kind">{{ w.kind === 'production' ? L('生产', 'Production') : L('配套', 'Support') }}</span>
            <ChevronRight :size="14" class="ft-chevron" />
          </div>
          <div v-if="w.kind === 'production'" class="ft-workshop-metrics">
            <span>{{ w.actualJph }} JPH</span>
            <span>OEE {{ w.oee }}%</span>
            <span>{{ L('负荷', 'Load') }} {{ w.loadRate }}%</span>
            <span>{{ L('在制', 'WIP') }} {{ w.wip }}</span>
          </div>
          <div v-else class="ft-workshop-metrics">
            <span>{{ L('配套运行中', 'Support running') }}</span>
            <span>{{ w.width }}m × {{ w.depth }}m</span>
          </div>
          <div v-if="w.kind === 'production'" class="ft-bar"><i :style="{ width: w.progress + '%' }"></i></div>
        </button>
      </div>

      <div v-if="plant.exceptions.length" class="ft-alert-box">
        <div class="ft-section-head">
          <h3>{{ L('待处理异常', 'Open exceptions') }}</h3>
          <span>{{ plant.exceptions.length }}</span>
        </div>
        <ul class="ft-alert-list">
          <li v-for="item in plant.exceptions.slice(0, 4)" :key="item.deviceId">
            <AlertTriangle :size="14" />
            <div>
              <b>{{ L(item.workshopName, item.workshopName) }} · {{ item.deviceName }}</b>
              <span>{{ item.message }}</span>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <!-- 第二层：车间 -->
    <template v-else-if="level === 'workshop' && workshop">
      <header class="ft-hud-head">
        <span class="ft-hud-eyebrow">WORKSHOP · {{ workshop.kind === 'production' ? 'PRODUCTION' : 'SUPPORT' }}</span>
        <h2>{{ L(workshop.name, workshop.nameEn) }}</h2>
        <p>{{ workshop.description }}</p>
      </header>

      <div v-if="workshop.kind === 'production'" class="ft-kpi-grid is-three">
        <div class="ft-kpi is-primary">
          <span>{{ L('实时产能', 'Live output') }}</span>
          <b>{{ workshop.actualJph }}<small>JPH</small></b>
          <em>{{ L('设计', 'Design') }} {{ workshop.designJph }} JPH</em>
        </div>
        <div class="ft-kpi">
          <span>{{ L('今日产量', 'Today') }}</span>
          <b>{{ workshop.dailyOutput }}<small>/ {{ workshop.dailyPlan }}</small></b>
          <em>{{ workshop.progress }}%</em>
        </div>
        <div class="ft-kpi">
          <span>OEE</span>
          <b>{{ workshop.oee }}<small>%</small></b>
          <em>{{ L('负荷率', 'Load') }} {{ workshop.loadRate }}%</em>
        </div>
        <div class="ft-kpi">
          <span>{{ L('在制品', 'WIP') }}</span>
          <b>{{ workshop.wip }}<small>{{ L('件', 'pcs') }}</small></b>
          <em>{{ L('异常', 'Exceptions') }} {{ workshop.exceptions.length }}</em>
        </div>
      </div>

      <div v-if="workshop.kind === 'production'" class="ft-capacity-panel">
        <div class="ft-capacity-head">
          <span>{{ L('全厂产能手动调节', 'Plant manual capacity') }}</span>
          <em>{{ manualTargetVal }} JPH</em>
        </div>
        <div class="ft-capacity-presets is-wide">
          <button
            v-for="pct in [50, 75, 100, 120]"
            :key="pct"
            type="button"
            :class="{ active: Math.abs(manualTargetVal - (designJph * pct / 100)) < 0.15 && plantCapacityUniform }"
            @click="$emit('set-plant-capacity', Number((designJph * pct / 100).toFixed(1)))"
          >{{ pct }}% · {{ designJph * pct / 100 }} JPH</button>
        </div>
        <small v-if="Math.abs(plant.actualJph - manualTargetVal) >= 0.05" class="ft-capacity-note">{{ L('当前瓶颈实时', 'Live bottleneck') }} {{ plant.actualJph }} JPH</small>
      </div>

      <div v-if="workshop.kind === 'production'" class="ft-section-head">
        <h3>{{ L('产线列表', 'Production lines') }}</h3>
        <span>{{ workshopLines.length }} {{ L('条', 'lines') }}</span>
      </div>
      <div v-if="workshop.kind === 'production'" class="ft-line-list">
        <button
          v-for="line in workshopLines"
          :key="line.id"
          type="button"
          class="ft-line-card"
          :class="{ 'is-warning': line.status === 'warning' }"
          @click="$emit('select', { level: 'line', id: line.id })"
        >
          <div class="ft-line-top">
            <span class="ft-status-dot" :class="line.status"></span>
            <b>{{ L(line.name, line.nameEn) }}</b>
            <span class="ft-line-jph">{{ line.actualJph }} JPH</span>
            <span class="ft-jph-stepper" @click.stop>
              <button type="button" :aria-label="`${line.name} decrease JPH`" @click.stop="$emit('set-line-capacity', { lineId: line.id, jph: Math.max(5, Number((line.actualJph - 2).toFixed(1))) })">−</button>
              <button type="button" :aria-label="`${line.name} increase JPH`" @click.stop="$emit('set-line-capacity', { lineId: line.id, jph: Math.min(90, Number((line.actualJph + 2).toFixed(1))) })">+</button>
            </span>
            <ChevronRight :size="14" class="ft-chevron" />
          </div>
          <div class="ft-bar is-thin"><i :style="{ width: line.progress + '%' }"></i></div>
          <div class="ft-line-metrics">
            <span>{{ L('节拍', 'Takt') }} {{ line.actualTaktSec }}s</span>
            <span>OEE {{ line.oee }}%</span>
            <span>{{ L('在制', 'WIP') }} {{ line.wip }}</span>
            <span>{{ L('今日', 'Today') }} {{ line.outputToday }}</span>
          </div>
        </button>
      </div>

      <template v-if="workshopShuttles.length">
        <div class="ft-section-head">
          <h3>{{ L('线间移载接驳台车', 'Cross-line shuttles') }}</h3>
          <span>{{ workshopShuttles.length }} {{ L('台联动', 'linked') }}</span>
        </div>
        <div class="ft-line-list">
          <div v-for="s in workshopShuttles" :key="s.id" class="ft-line-card ft-link-card">
            <div class="ft-line-top">
              <span class="ft-status-dot" :class="s.status"></span>
              <b>{{ L(s.name, s.nameEn) }}</b>
            </div>
            <div class="ft-link-metrics">
              <span class="ft-handshake-tag" :class="hsClass(s.handshake)">{{ shuttleStateText(s) }}</span>
              <span>{{ L('循环', 'Cycles') }} {{ s.cycles }}</span>
            </div>
          </div>
        </div>
      </template>

      <div v-if="workshop.exceptions.length" class="ft-alert-box">
        <div class="ft-section-head">
          <h3>{{ L('待处理异常', 'Open exceptions') }}</h3>
          <span>{{ workshop.exceptions.length }}</span>
        </div>
        <ul class="ft-alert-list">
          <li v-for="item in workshop.exceptions" :key="item.deviceId">
            <AlertTriangle :size="14" />
            <div>
              <b>{{ item.deviceName }}</b>
              <span>{{ item.message }}</span>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <!-- 第三层：产线 -->
    <template v-else-if="level === 'line' && line">
      <header class="ft-hud-head">
        <span class="ft-hud-eyebrow">PRODUCTION LINE · {{ workshop?.name || '' }}</span>
        <h2>{{ L(line.name, line.nameEn) }}</h2>
        <p>{{ L('设备相位、工件流转与车间产能共用同一仿真时钟。', 'Equipment phases, workpiece flow and workshop output share one simulation clock.') }}</p>
      </header>

      <div class="ft-kpi-grid is-three">
        <div class="ft-kpi is-primary">
          <span>{{ L('当前进度', 'Progress') }}</span>
          <b>{{ line.progress }}<small>%</small></b>
          <em>{{ L('节拍', 'Takt') }} {{ line.actualTaktSec }}s / {{ line.targetTaktSec }}s</em>
        </div>
        <div class="ft-kpi">
          <span>{{ L('在制品', 'WIP') }}</span>
          <b>{{ line.wip }}<small>{{ L('件', 'pcs') }}</small></b>
          <em>{{ L('今日', 'Today') }} {{ line.outputToday }}</em>
        </div>
        <div class="ft-kpi">
          <span>OEE</span>
          <b>{{ line.oee }}<small>%</small></b>
          <em>{{ L('设备健康', 'Health') }} {{ line.health }}</em>
        </div>
        <div class="ft-kpi">
          <span>{{ L('实时产能', 'Live output') }}</span>
          <b>{{ line.actualJph }}<small>JPH</small></b>
          <em>{{ L('目标', 'Target') }} {{ line.targetJph }} JPH</em>
        </div>
      </div>

      <div class="ft-capacity-panel" data-testid="ft-line-capacity-panel">
        <div class="ft-capacity-head">
          <span>{{ L('本线产能手动调节', 'Line manual capacity') }}</span>
          <em>{{ line.actualJph }} JPH</em>
        </div>
        <input
          class="ft-capacity-range"
          type="range"
          min="5"
          max="90"
          step="1"
          :value="line.actualJph"
          aria-label="Line manual capacity JPH"
          @input="$emit('set-line-capacity', { lineId: line.id, jph: Number($event.target.value) })"
        />
        <div class="ft-capacity-presets is-wide">
          <button
            v-for="v in [15, 24, 30, 40]"
            :key="v"
            type="button"
            :class="{ active: Math.abs(line.actualJph - v) < 0.15 }"
            @click="$emit('set-line-capacity', { lineId: line.id, jph: v })"
          >{{ v }} JPH</button>
        </div>
        <small class="ft-capacity-note">{{ L('仅调节本线；产线节拍、机械臂与线边接驳联动', 'Adjusts this line; takt, robots & handoff follow') }}</small>
      </div>

      <div class="ft-section-head">
        <h3>{{ L('设备清单', 'Equipment') }}</h3>
        <span>{{ lineDevices.length }} {{ L('台', 'units') }}</span>
      </div>
      <div class="ft-device-list">
        <button
          v-for="device in lineDevices"
          :key="device.id"
          type="button"
          class="ft-device-row"
          :class="[device.status, { 'is-selected': selectedId === device.id }]"
          @click="$emit('select', { level: 'device', id: device.id })"
        >
          <span class="ft-status-dot" :class="device.status"></span>
          <div class="ft-device-copy">
            <b>{{ L(device.name, device.nameEn) }}</b>
            <span>{{ L(device.stepName, device.stepName) }} · {{ device.cycleSec }}s / {{ L('循环', 'cycle') }}</span>
          </div>
          <div class="ft-device-health">
            <b>{{ device.health }}</b>
            <span>{{ L('健康度', 'Health') }}</span>
          </div>
          <ChevronRight :size="14" class="ft-chevron" />
        </button>
      </div>

      <div v-if="line.exceptions.length" class="ft-alert-box">
        <div class="ft-section-head">
          <h3>{{ L('待处理异常', 'Open exceptions') }}</h3>
          <span>{{ line.exceptions.length }}</span>
        </div>
        <ul class="ft-alert-list">
          <li v-for="item in line.exceptions" :key="item.deviceId">
            <AlertTriangle :size="14" />
            <div>
              <b>{{ item.deviceName }}</b>
              <span>{{ item.message }}</span>
            </div>
          </li>
        </ul>
      </div>
    </template>

    <!-- 第四层：设备 -->
    <template v-else-if="level === 'device' && device">
      <header class="ft-hud-head">
        <span class="ft-hud-eyebrow">EQUIPMENT · {{ device.lineName || device.workshopName }}</span>
        <h2>{{ L(device.name, device.nameEn) }}</h2>
        <p>{{ device.typeLabel }} · {{ L('单机实时工况与动作时序', 'Single-machine live condition and motion sequence') }}</p>
      </header>

      <div class="ft-device-hero" :class="device.status">
        <div class="ft-health-ring" :style="healthRingStyle">
          <b>{{ device.health }}</b>
          <span>{{ L('健康度', 'Health') }}</span>
        </div>
        <div class="ft-device-hero-copy">
          <div class="ft-status-pill" :class="device.status">
            <span class="ft-status-dot" :class="device.status"></span>
            {{ statusText(device.status) }}
          </div>
          <b>{{ L(device.stepName, device.stepName) }}</b>
          <span>{{ L('当前工序', 'Current step') }} {{ device.stepIndex + 1 }} / {{ device.steps.length }}</span>
          <div class="ft-bar is-thin"><i :style="{ width: (device.stepProgress * 100) + '%' }"></i></div>
        </div>
      </div>

      <div class="ft-section-head">
        <h3>{{ L('实时工况', 'Live condition') }}</h3>
        <span>{{ L('每秒刷新', 'Updated live') }}</span>
      </div>
      <div class="ft-metric-grid">
        <div v-for="metric in device.metrics" :key="metric.key" class="ft-metric">
          <span>{{ L(metric.label, metric.labelEn) }}</span>
          <b>{{ metric.value }}<small>{{ metric.unit }}</small></b>
        </div>
      </div>

      <div class="ft-section-head">
        <h3>{{ L('动作参数', 'Motion parameters') }}</h3>
      </div>
      <dl class="ft-motion-grid">
        <div v-for="(value, key) in device.motion" :key="key">
          <dt>{{ motionLabel(key) }}</dt>
          <dd>{{ value }}</dd>
        </div>
      </dl>

      <div class="ft-section-head">
        <h3>{{ L('工作时序', 'Work sequence') }}</h3>
        <span>{{ device.cycleSec }}s / {{ L('循环', 'cycle') }}</span>
      </div>
      <ol class="ft-sequence">
        <li
          v-for="(step, index) in device.steps"
          :key="step"
          :class="{ 'is-done': index < device.stepIndex, 'is-active': index === device.stepIndex }"
        >
          <i>{{ index + 1 }}</i>
          <span>{{ step }}</span>
          <em v-if="index === device.stepIndex">{{ Math.round(device.stepProgress * 100) }}%</em>
        </li>
      </ol>

      <div class="ft-device-foot">
        <div><span>{{ L('累计循环', 'Cycles') }}</span><b>{{ device.cycles.toLocaleString() }}</b></div>
        <div><span>{{ L('运行时长', 'Runtime') }}</span><b>{{ device.runtimeHours }} h</b></div>
        <div><span>{{ L('所属产线', 'Line') }}</span><b>{{ device.lineName || '—' }}</b></div>
      </div>

      <div v-if="device.exception" class="ft-alert-box is-single">
        <div class="ft-alert-title"><AlertTriangle :size="15" /> {{ L('设备异常', 'Equipment exception') }}</div>
        <p>{{ device.exception }}</p>
      </div>
    </template>
  </aside>
</template>

<script setup>
import { computed } from 'vue'
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
} from 'lucide-vue-next'

const props = defineProps({
  snapshot: { type: Object, default: null },
  level: { type: String, default: 'global' },
  selectedId: { type: String, default: '' },
  isEn: { type: Boolean, default: false },
})

defineEmits(['select', 'back', 'set-plant-capacity', 'set-line-capacity'])

const L = (zh, en) => (props.isEn ? (en || zh) : zh)

const plant = computed(() => props.snapshot?.plant || {})
const designJph = computed(() => plant.value.designJph || 60)
// 手动面板绑定“手动设定目标值”（单线微调时不自行跳动）；plant.actualJph 为瓶颈实时值单独展示
const manualTargetVal = computed(() => plant.value.manualTargetJph ?? plant.value.targetJph ?? plant.value.actualJph ?? 60)
const plantCapacityUniform = computed(() => plant.value.capacityUniform !== false)
const workshops = computed(() => props.snapshot?.workshops || [])
const workshop = computed(() => workshops.value.find((item) => item.id === props.selectedId) || null)
const workshopLines = computed(() => (props.snapshot?.lines || []).filter((line) => line.workshopId === workshop.value?.id))
const line = computed(() => (props.snapshot?.lines || []).find((item) => item.id === props.selectedId) || null)
const lineDevices = computed(() => (props.snapshot?.devices || []).filter((item) => item.lineId === line.value?.id))
const device = computed(() => (props.snapshot?.devices || []).find((item) => item.id === props.selectedId) || null)
const transferLinks = computed(() => props.snapshot?.transferLinks || [])
const workshopShuttles = computed(() => {
  const ids = workshop.value?.shuttleIds || []
  return (props.snapshot?.shuttles || []).filter((s) => ids.includes(s.id))
})
const hsClass = (hs) => ({
  READY: 'is-ready',
  TRANSFERRING: 'is-transfer',
  HOLD_INTERLOCK: 'is-hold',
  STANDBY_FAULT: 'is-fault',
}[hs] || 'is-ready')
const hsText = (hs) => ({
  READY: L('就绪可接', 'Ready'),
  TRANSFERRING: L('转运中', 'Transferring'),
  HOLD_INTERLOCK: L('互锁待位', 'Interlock hold'),
  STANDBY_FAULT: L('故障联锁', 'Fault hold'),
}[hs] || String(hs || 'READY'))

const shuttleStateText = (s) => {
  const map = {
    loading: L('装料接驳', 'Loading'),
    moving: L('横移转运', 'Moving'),
    unloading: props.isEn ? 'Rotating/Unloading' : (s.id.includes('paint') ? '回转/卸料' : '推料交接'),
    returning: L('空车返回', 'Returning'),
    standby: L('源线故障停靠', 'Fault standby'),
  }
  const base = map[s.state] || L('运行', 'Running')
  return s.interlockHold ? `${base} · ${L('联锁待位', 'Interlock wait')}` : base
}

const healthRingStyle = computed(() => {
  const health = Math.max(0, Math.min(100, Number(device.value?.health) || 0))
  const color = health >= 90 ? '#34d399' : health >= 75 ? '#fbbf24' : '#f87171'
  return {
    background: `conic-gradient(${color} ${health}%, rgba(148,163,184,.18) 0)`,
  }
})

const statusText = (status) => {
  const map = {
    running: L('运行中', 'Running'),
    warning: L('需关注', 'Attention'),
    fault: L('故障', 'Fault'),
    idle: L('待机', 'Idle'),
  }
  return map[status] || map.idle
}

const motionLabel = (key) => {
  const map = {
    axes: L('轴数', 'Axes'),
    speed: L('速度', 'Speed'),
    payload: L('负载', 'Payload'),
    repeatability: L('重复精度', 'Repeatability'),
    reach: L('臂展', 'Reach'),
    tonnage: L('吨位', 'Tonnage'),
    stroke: L('行程', 'Stroke'),
    flow: L('流量', 'Flow'),
    pressure: L('压力', 'Pressure'),
    load: L('载重', 'Load'),
    battery: L('电量', 'Battery'),
    navigation: L('导航', 'Navigation'),
    span: L('跨度', 'Span'),
    control: L('控制', 'Control'),
    width: L('料宽', 'Width'),
    thickness: L('料厚', 'Thickness'),
    fan: L('风机', 'Fan'),
    waterTemp: L('水温', 'Water temp'),
    loop: L('循环', 'Loop'),
  }
  return map[key] || key
}

const formatClock = (seconds) => {
  const total = Math.max(0, Math.floor(seconds || 0))
  const h = String(Math.floor(total / 3600)).padStart(2, '0')
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const s = String(total % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}
</script>

<style scoped>
.ft-hud {
  width: 348px;
  max-height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 18px 16px 20px;
  border: 1px solid rgba(125, 211, 252, .2);
  border-radius: 14px;
  background: linear-gradient(160deg, rgba(8, 17, 31, .92), rgba(10, 23, 40, .88));
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  color: #e2e8f0;
  scrollbar-width: thin;
  scrollbar-color: rgba(125, 211, 252, .25) transparent;
}

.ft-hud-back button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
  padding: 6px 10px;
  border: 1px solid rgba(125, 211, 252, .18);
  border-radius: 999px;
  background: rgba(255, 255, 255, .04);
  color: #cbd5e1;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.ft-hud-back button:hover { color: #fff; border-color: rgba(125, 211, 252, .45); }

.ft-hud-head { margin-bottom: 14px; }
.ft-hud-eyebrow {
  display: block;
  margin-bottom: 6px;
  color: #7dd3fc;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: .16em;
}
.ft-hud-head h2 { margin: 0; color: #f8fafc; font-size: 21px; line-height: 1.2; letter-spacing: -.02em; }
.ft-hud-head p { margin: 7px 0 0; color: #94a3b8; font-size: 12px; line-height: 1.6; }

.ft-kpi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.ft-kpi-grid.is-three { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.ft-kpi {
  padding: 10px 11px;
  border: 1px solid rgba(148, 163, 184, .14);
  border-radius: 13px;
  background: rgba(255, 255, 255, .035);
}
.ft-kpi.is-primary { border-color: rgba(56, 189, 248, .32); background: linear-gradient(160deg, rgba(56, 189, 248, .14), rgba(255, 255, 255, .03)); }
.ft-kpi span { display: block; color: #94a3b8; font-size: 11px; }
.ft-kpi b { display: flex; align-items: baseline; gap: 4px; margin-top: 4px; color: #f8fafc; font-size: 22px; line-height: 1.1; font-variant-numeric: tabular-nums; }
.ft-kpi b small { color: #94a3b8; font-size: 10px; font-weight: 600; }
.ft-kpi em { display: block; margin-top: 5px; color: #7dd3fc; font-size: 10.5px; font-style: normal; }

.ft-shift { margin: 4px 0 16px; padding: 11px 12px; border: 1px solid rgba(148, 163, 184, .14); border-radius: 13px; background: rgba(255, 255, 255, .03); }
.ft-shift-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 7px; color: #cbd5e1; font-size: 11px; }
.ft-shift-top b { color: #fbbf24; }
.ft-shift small { display: block; margin-top: 7px; color: #94a3b8; font-size: 10.5px; }
.ft-bar { height: 5px; overflow: hidden; border-radius: 999px; background: rgba(148, 163, 184, .18); }
.ft-bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #38bdf8, #fbbf24); transition: width .35s ease; }
.ft-bar.is-thin { height: 3px; }

.ft-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin: 16px 0 8px; }
.ft-section-head h3 { margin: 0; color: #e2e8f0; font-size: 12px; font-weight: 700; letter-spacing: .02em; }
.ft-section-head span { color: #94a3b8; font-size: 10.5px; }

.ft-workshop-list, .ft-line-list, .ft-device-list { display: grid; gap: 7px; }
.ft-workshop-card, .ft-line-card, .ft-device-row {
  width: 100%;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  border: 1px solid rgba(148, 163, 184, .14);
  border-radius: 13px;
  background: rgba(255, 255, 255, .03);
  transition: border-color .18s ease, background .18s ease, transform .18s ease;
}
.ft-workshop-card:hover, .ft-line-card:hover, .ft-device-row:hover {
  border-color: rgba(125, 211, 252, .42);
  background: rgba(56, 189, 248, .08);
  transform: translateY(-1px);
}
.ft-workshop-card.is-warning, .ft-line-card.is-warning { border-color: rgba(251, 191, 36, .28); }
.ft-workshop-card { padding: 10px 11px; }
.ft-workshop-top, .ft-line-top { display: flex; align-items: center; gap: 7px; }
.ft-workshop-top b, .ft-line-top b { flex: 1; min-width: 0; color: #f1f5f9; font-size: 12.5px; }
.ft-workshop-kind { color: #94a3b8; font-size: 10px; }
.ft-chevron { color: #94a3b8; flex: none; }
.ft-workshop-metrics, .ft-line-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 7px;
  color: #94a3b8;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.ft-workshop-card .ft-bar { margin-top: 8px; }
.ft-line-card { padding: 10px 11px; }
.ft-line-jph { color: #7dd3fc; font-size: 11px; font-weight: 700; }
.ft-capacity-panel { margin: 10px 0 12px; padding: 10px 11px; border-radius: 12px; background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(125, 211, 252, 0.24); }
.ft-capacity-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; color: #e0f2fe; font-size: 11.5px; font-weight: 700; }
.ft-capacity-head em { color: #7dd3fc; font-size: 10px; font-style: normal; font-weight: 650; }
.ft-capacity-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.ft-capacity-val { color: #f8fafc; font-size: 20px; line-height: 1.1; font-variant-numeric: tabular-nums; }
.ft-capacity-val small { color: #94a3b8; font-size: 10.5px; font-weight: 600; }
.ft-capacity-presets { display: flex; gap: 4px; }
.ft-capacity-presets button, .ft-jph-stepper button { border: 1px solid rgba(125, 211, 252, 0.25); background: rgba(15, 23, 42, 0.72); color: #cbd5e1; font: inherit; font-size: 10px; font-weight: 650; padding: 3px 6px; border-radius: 6px; cursor: pointer; }
.ft-capacity-presets button:hover, .ft-jph-stepper button:hover { border-color: rgba(125, 211, 252, 0.6); color: #f8fafc; }
.ft-capacity-presets button.active { background: #38bdf8; border-color: #38bdf8; color: #061321; }
.ft-capacity-presets.is-wide { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 6px; }
.ft-capacity-presets.is-wide button { padding: 4px 2px; font-size: 10px; }
.ft-capacity-range { width: 100%; accent-color: #38bdf8; height: 18px; cursor: pointer; margin: 2px 0; }
.ft-capacity-note { display: block; color: #94a3b8; font-size: 9.5px; line-height: 1.4; margin-top: 4px; }
.ft-capacity-bottleneck { display: block; color: #fbbf24; font-size: 10px; font-weight: 650; margin-top: 5px; }
.ft-jph-stepper { display: inline-flex; gap: 2px; margin-left: auto; }
.ft-jph-stepper button { padding: 1px 5px; font-size: 11px; line-height: 1.2; }
.ft-link-card { cursor: default; }
.ft-handshake-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 5px; color: #94a3b8; font-size: 10px; }
.ft-handshake-tag { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; line-height: 1.5; }
.ft-handshake-tag.is-ready { color: #6ee7b7; background: rgba(34, 197, 94, 0.16); border: 1px solid rgba(52, 211, 153, 0.35); }
.ft-handshake-tag.is-transfer { color: #7dd3fc; background: rgba(56, 189, 248, 0.16); border: 1px solid rgba(56, 189, 248, 0.35); }
.ft-handshake-tag.is-hold { color: #fcd34d; background: rgba(251, 191, 36, 0.16); border: 1px solid rgba(251, 191, 36, 0.35); }
.ft-handshake-tag.is-fault { color: #fca5a5; background: rgba(239, 68, 68, 0.18); border: 1px solid rgba(248, 113, 113, 0.4); }
.ft-link-speed { color: #7dd3fc; font-size: 11px; font-style: normal; font-weight: 650; }
.ft-link-metrics { display: flex; justify-content: space-between; gap: 8px; margin-top: 6px; color: #cbd5e1; font-size: 10.5px; }
.ft-link-metrics b { color: #f1f5f9; font-weight: 700; }
.ft-line-card .ft-bar { margin: 7px 0 6px; }

.ft-status-dot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: #64748b; box-shadow: 0 0 0 3px rgba(100, 116, 139, .14); }
.ft-status-dot.running { background: #34d399; box-shadow: 0 0 0 3px rgba(52, 211, 153, .15); }
.ft-status-dot.warning { background: #fbbf24; box-shadow: 0 0 0 3px rgba(251, 191, 36, .18); }
.ft-status-dot.fault { background: #f87171; box-shadow: 0 0 0 3px rgba(248, 113, 113, .2); }
.ft-status-dot.idle { background: #94a3b8; }

.ft-device-row { display: flex; align-items: center; gap: 9px; padding: 9px 10px; }
.ft-device-row.is-selected { border-color: rgba(56, 189, 248, .5); background: rgba(56, 189, 248, .1); }
.ft-device-row.fault { border-color: rgba(248, 113, 113, .3); }
.ft-device-copy { flex: 1; min-width: 0; }
.ft-device-copy b { display: block; overflow: hidden; color: #f1f5f9; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.ft-device-copy span { display: block; margin-top: 2px; overflow: hidden; color: #94a3b8; font-size: 10.5px; text-overflow: ellipsis; white-space: nowrap; }
.ft-device-health { text-align: right; flex: none; }
.ft-device-health b { display: block; color: #fbbf24; font-size: 13px; font-variant-numeric: tabular-nums; }
.ft-device-health span { display: block; color: #94a3b8; font-size: 9px; }

.ft-device-hero { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; padding: 12px; border: 1px solid rgba(148, 163, 184, .16); border-radius: 15px; background: rgba(255, 255, 255, .035); }
.ft-device-hero.warning { border-color: rgba(251, 191, 36, .3); }
.ft-device-hero.fault { border-color: rgba(248, 113, 113, .36); background: rgba(248, 113, 113, .08); }
.ft-health-ring {
  width: 76px;
  height: 76px;
  flex: none;
  display: grid;
  place-content: center;
  text-align: center;
  border-radius: 50%;
  position: relative;
}
.ft-health-ring::before { content: ''; position: absolute; inset: 7px; border-radius: 50%; background: #0a1728; }
.ft-health-ring b, .ft-health-ring span { position: relative; z-index: 1; }
.ft-health-ring b { display: block; color: #f8fafc; font-size: 21px; line-height: 1; }
.ft-health-ring span { display: block; margin-top: 3px; color: #94a3b8; font-size: 9px; }
.ft-device-hero-copy { flex: 1; min-width: 0; }
.ft-status-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 999px; background: rgba(148, 163, 184, .14); color: #cbd5e1; font-size: 10.5px; }
.ft-status-pill.running { color: #6ee7b7; background: rgba(52, 211, 153, .12); }
.ft-status-pill.warning { color: #fcd34d; background: rgba(251, 191, 36, .14); }
.ft-status-pill.fault { color: #fca5a5; background: rgba(248, 113, 113, .16); }
.ft-device-hero-copy > b { display: block; margin: 8px 0 2px; color: #f8fafc; font-size: 14px; }
.ft-device-hero-copy > span { display: block; color: #94a3b8; font-size: 10.5px; }
.ft-device-hero-copy .ft-bar { margin-top: 8px; }

.ft-metric-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
.ft-metric { padding: 9px 10px; border: 1px solid rgba(148, 163, 184, .12); border-radius: 11px; background: rgba(255, 255, 255, .03); }
.ft-metric span { display: block; color: #94a3b8; font-size: 10px; }
.ft-metric b { display: block; margin-top: 3px; color: #e0f2fe; font-size: 15px; font-variant-numeric: tabular-nums; }
.ft-metric b small { margin-left: 3px; color: #94a3b8; font-size: 9px; font-weight: 500; }

.ft-motion-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin: 0; }
.ft-motion-grid > div { padding: 8px 10px; border-radius: 10px; background: rgba(255, 255, 255, .03); }
.ft-motion-grid dt { color: #cbd5e1; font-size: 10.5px; }
.ft-motion-grid dd { margin: 3px 0 0; color: #f1f5f9; font-size: 12px; font-weight: 650; }

.ft-sequence { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; }
.ft-sequence li { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 9px; color: #94a3b8; font-size: 11px; background: rgba(255, 255, 255, .02); }
.ft-sequence li i { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 50%; background: rgba(148, 163, 184, .14); font-style: normal; font-size: 9px; }
.ft-sequence li span { flex: 1; }
.ft-sequence li em { font-style: normal; color: #fbbf24; font-variant-numeric: tabular-nums; }
.ft-sequence li.is-done { color: #94a3b8; }
.ft-sequence li.is-done i { background: rgba(52, 211, 153, .18); color: #6ee7b7; }
.ft-sequence li.is-active { color: #f8fafc; background: rgba(56, 189, 248, .1); }
.ft-sequence li.is-active i { background: #38bdf8; color: #04111f; font-weight: 800; }

.ft-device-foot { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 14px; padding-top: 11px; border-top: 1px solid rgba(148, 163, 184, .12); }
.ft-device-foot span { display: block; color: #94a3b8; font-size: 9px; }
.ft-device-foot b { display: block; margin-top: 2px; color: #cbd5e1; font-size: 11px; font-weight: 650; }

.ft-alert-box { margin-top: 14px; padding: 10px; border: 1px solid rgba(251, 191, 36, .24); border-radius: 13px; background: rgba(251, 191, 36, .06); }
.ft-alert-box .ft-section-head { margin-top: 0; }
.ft-alert-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
.ft-alert-list li { display: flex; gap: 7px; color: #fcd34d; }
.ft-alert-list li div { min-width: 0; }
.ft-alert-list b { display: block; color: #fde68a; font-size: 10.5px; }
.ft-alert-list span { display: block; margin-top: 2px; color: #d6b86a; font-size: 10px; line-height: 1.5; }
.ft-alert-box.is-single .ft-alert-title { display: flex; align-items: center; gap: 6px; color: #fcd34d; font-size: 11px; font-weight: 700; }
.ft-alert-box.is-single p { margin: 6px 0 0; color: #fde68a; font-size: 11px; line-height: 1.6; }

@media (max-width: 900px) {
  .ft-hud {
    width: 100%;
    max-height: 44vh;
    border-radius: 18px 18px 0 0;
  }
}
</style>
