<template>
  <div
    ref="shellRef"
    class="ft-shell"
    :class="[`is-${mode}`, { 'is-loading': loading, 'is-error': webglError, 'is-status-hidden': !showStatus }]"
  >
    <div ref="canvasHost" class="ft-canvas-host" :aria-label="L('汽车工厂三维数字孪生场景', '3D automotive factory digital twin scene')"></div>

    <div v-if="loading && !webglError" class="ft-loading">
      <span class="ft-spinner" aria-hidden="true"></span>
      <p>{{ L('正在装载 1:1 工厂模型与实时仿真…', 'Loading the 1:1 plant model and live simulation…') }}</p>
    </div>

    <div v-if="webglError" class="ft-fallback">
      <span class="ft-fallback-eyebrow">DIGITAL TWIN</span>
      <h3>{{ L('当前设备无法启用 WebGL', 'WebGL is unavailable on this device') }}</h3>
      <p>{{ L('请开启浏览器硬件加速，或换用支持 WebGL 2 的浏览器。你仍可查看各车间实时指标。', 'Enable hardware acceleration or use a WebGL 2 capable browser. Workshop metrics remain available below.') }}</p>
      <div class="ft-fallback-grid">
        <button
          v-for="w in snapshot?.workshops || []"
          :key="w.id"
          type="button"
          @click="applyLevel('workshop', w.id)"
        >
          <b>{{ L(w.name, w.nameEn) }}</b>
          <span>{{ w.kind === 'production' ? `${w.actualJph} JPH · OEE ${w.oee}%` : L('配套区域', 'Support area') }}</span>
        </button>
      </div>
    </div>

    <!-- 全屏模式：顶栏 -->
    <header v-if="mode === 'full'" class="ft-toolbar">
      <div class="ft-toolbar-brand">
        <BrandWordmark size="21px" />
        <span class="ft-toolbar-divider" aria-hidden="true"></span>
        <div>
          <b>{{ L('数字孪生产线', 'Digital Twin Line') }}</b>
          <small>Automotive Plant · 1:1 · Live Simulation</small>
        </div>
      </div>

      <nav class="ft-level-tabs" :aria-label="L('孪生层级', 'Twin levels')">
        <button
          v-for="tab in levelTabs"
          :key="tab.id"
          type="button"
          :class="{ active: level === tab.id }"
          @click="jumpLevel(tab.id)"
        >
          {{ L(tab.zh, tab.en) }}
        </button>
      </nav>

      <div class="ft-toolbar-actions">
        <button type="button" :title="paused ? L('继续仿真', 'Resume') : L('暂停仿真', 'Pause')" @click="togglePaused">
          <Play v-if="paused" :size="15" />
          <Pause v-else :size="15" />
          <span>{{ paused ? L('继续', 'Play') : L('暂停', 'Pause') }}</span>
        </button>
        <button type="button" :title="L('切换仿真倍速', 'Simulation speed')" @click="cycleSpeed">{{ speed }}×</button>
        <button type="button" :title="L('复位镜头', 'Reset camera')" @click="resetCamera">
          <RotateCcw :size="15" />
          <span>{{ L('复位', 'Reset') }}</span>
        </button>
        <button
          type="button"
          :class="{ 'is-off': !showStatus }"
          :title="showStatus ? L('隐藏运行状态', 'Hide running status') : L('显示运行状态', 'Show running status')"
          :aria-pressed="showStatus"
          @click="toggleStatus"
        >
          <Eye v-if="showStatus" :size="15" />
          <EyeOff v-else :size="15" />
          <span>{{ L('运行状态', 'Status') }}</span>
        </button>
        <button type="button" :title="L('全屏', 'Fullscreen')" @click="toggleFullscreen">
          <Minimize2 v-if="isFullscreen" :size="15" />
          <Maximize2 v-else :size="15" />
        </button>
        <button type="button" :title="L('操作说明', 'Controls')" @click="helpOpen = !helpOpen">
          <HelpCircle :size="15" />
        </button>
      </div>
    </header>

    <nav v-if="mode === 'full'" class="ft-breadcrumb" :aria-label="L('当前层级路径', 'Breadcrumb')">
      <template v-for="(crumb, index) in breadcrumbs" :key="crumb.level + (crumb.id || '')">
        <span v-if="index" class="ft-breadcrumb-sep">/</span>
        <button
          type="button"
          :class="{ current: index === breadcrumbs.length - 1 }"
          @click="crumb.id || crumb.level !== 'global' ? jumpToCrumb(crumb) : applyLevel('global')"
        >
          {{ crumb.label }}
        </button>
      </template>
    </nav>

    <!-- 卡片模式：顶部状态 -->
    <div v-if="mode === 'card'" class="ft-card-top">
      <div class="ft-card-live"><i aria-hidden="true"></i>{{ cardStatus }}</div>
      <div class="ft-card-actions">
        <button
          type="button"
          class="ft-card-status-toggle"
          :class="{ 'is-off': !showStatus }"
          :title="showStatus ? L('隐藏运行状态', 'Hide running status') : L('显示运行状态', 'Show running status')"
          :aria-pressed="showStatus"
          @click="toggleStatus"
        >
          <Eye v-if="showStatus" :size="13" />
          <EyeOff v-else :size="13" />
        </button>
        <button type="button" class="ft-card-expand" @click="goFull">
          {{ L('进入全景', 'Open twin') }} <ArrowUpRight :size="13" />
        </button>
      </div>
    </div>

    <div v-if="mode === 'card' && level !== 'global'" class="ft-card-back">
      <button type="button" @click="goUp">
        <ArrowLeft :size="13" /> {{ backLabel }}
      </button>
    </div>

    <!-- 全屏模式：左侧层级面板 -->
    <div v-if="mode === 'full'" class="ft-hud-slot">
      <FactoryTwinHud
        :snapshot="snapshot"
        :level="level"
        :selected-id="selectedId"
        :is-en="isEn"
        @select="handleHudSelect"
        @back="goUp"
        @set-plant-capacity="setPlantCapacity"
        @set-line-capacity="onSetLineCapacity"
      />
    </div>

    <!-- 全屏模式：右侧仿真与性能状态 -->
    <aside v-if="mode === 'full'" class="ft-side-status" :aria-label="L('仿真状态', 'Simulation status')">
      <div class="ft-side-block">
        <span>{{ L('仿真时钟', 'Simulation clock') }}</span>
        <b>{{ clockText }}</b>
        <small>{{ L('班次进度', 'Shift progress') }} {{ snapshot?.plant?.shiftProgress || 0 }}%</small>
      </div>
      <div class="ft-side-block">
        <span>{{ L('渲染性能', 'Render') }}</span>
        <b>{{ fps }} FPS</b>
        <small>{{ stats.calls }} calls · {{ formatTriangles(stats.triangles) }} tris</small>
        <small class="ft-model-source">{{ stats?.blender?.loaded ? L('Blender 1:1 原型已接入', 'Blender 1:1 models active') : L('实时几何建模', 'Live procedural geometry') }}</small>
      </div>
      <div class="ft-side-block">
        <span>{{ L('链路一致性', 'Flow integrity') }}</span>
        <b>{{ flowIntegrityText }}%</b>
        <small>{{ L('四级数据同源', 'One source across 4 levels') }}</small>
      </div>
      <div class="ft-legend">
        <span><i class="dot running"></i>{{ L('运行', 'Running') }}</span>
        <span><i class="dot warning"></i>{{ L('关注', 'Attention') }}</span>
        <span><i class="dot fault"></i>{{ L('故障', 'Fault') }}</span>
      </div>
    </aside>

    <!-- 卡片模式：底部摘要 -->
    <div v-if="mode === 'card'" class="ft-card-foot">
      <div class="ft-card-focus">
        <span>{{ L('当前视角', 'Focus') }}</span>
        <b>{{ focusName }}</b>
      </div>
      <div class="ft-card-kpis">
        <div><span>{{ L('实时产能', 'Live') }}</span><b>{{ snapshot?.plant?.actualJph || 0 }} <small>JPH</small></b></div>
        <div><span>OEE</span><b>{{ snapshot?.plant?.oee || 0 }}<small>%</small></b></div>
        <div><span>{{ L('在制', 'WIP') }}</span><b>{{ snapshot?.plant?.wip || 0 }}</b></div>
      </div>
    </div>

    <div v-if="hover" class="ft-tooltip" :style="tooltipStyle">
      <b>{{ hoverName }}</b>
      <span>{{ hoverMeta }}</span>
    </div>

    <div v-if="mode === 'full' && helpOpen" class="ft-help">
      <div class="ft-help-head">
        <b>{{ L('操作说明', 'Controls') }}</b>
        <button type="button" @click="helpOpen = false">×</button>
      </div>
      <p>{{ L('点击车间、产线、设备逐级下钻；拖拽旋转，滚轮缩放，右键平移。', 'Click workshop, line or equipment to drill down; drag to orbit, wheel to zoom, right-drag to pan.') }}</p>
      <p>{{ L('点「运行状态」可隐藏 HUD、3D 标签和实时指标，只看干净模型。', 'Use "Status" to hide the HUD, 3D labels and live metrics for a clean model view.') }}</p>
      <p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> {{ L('自由漫游', 'Free roam') }} · <kbd>Q</kbd><kbd>E</kbd> {{ L('升降', 'Up / down') }} · <kbd>Shift</kbd> {{ L('加速', 'Boost') }}</p>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowLeft,
  ArrowUpRight,
  Eye,
  EyeOff,
  HelpCircle,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-vue-next'
import BrandWordmark from '../BrandWordmark.vue'
import FactoryTwinHud from './FactoryTwinHud.vue'
import { locale } from '../../i18n'
import {
  PLANT,
  WORKSHOPS,
  LINES,
  DEVICES,
  WORKSHOP_BY_ID,
  LINE_BY_ID,
  STATUS_LABELS,
} from '../../data/factoryTwinModel.js'
import {
  FactoryTwinSimulator,
  formatShiftClock,
} from '../../utils/factoryTwinSimulation.js'

const props = defineProps({
  mode: { type: String, default: 'card' },
  initialLevel: { type: String, default: '' },
  initialId: { type: String, default: '' },
})

const emit = defineEmits(['select', 'ready'])

const router = useRouter()
const route = useRoute()
const shellRef = ref(null)
const canvasHost = ref(null)

const snapshot = ref(null)
const level = ref('global')
const selectedId = ref('')
const paused = ref(false)
const speed = ref(1)
const loading = ref(true)
const webglError = ref(false)
const hover = ref(null)
const showStatus = ref(true)
const helpOpen = ref(false)
const isFullscreen = ref(false)
const stats = ref({ calls: 0, triangles: 0, geometries: 0 })
const fps = ref(60)
const visible = ref(true)

let simulator = null
let sceneApi = null
let rafId = 0
let lastFrameAt = 0
let lastUiAt = 0
let frameCount = 0
let fpsWindowAt = 0
let intersectionObserver = null
let disposed = false

const isEn = computed(() => locale.value === 'en-US')
const L = (zh, en) => (isEn.value ? (en || zh) : zh)

const levelTabs = [
  { id: 'global', zh: '全局', en: 'Plant' },
  { id: 'workshop', zh: '车间', en: 'Workshop' },
  { id: 'line', zh: '产线', en: 'Line' },
  { id: 'device', zh: '设备', en: 'Equipment' },
]

const currentWorkshop = computed(() => (level.value === 'workshop' ? WORKSHOP_BY_ID[selectedId.value] : null))
const currentLine = computed(() => {
  if (level.value === 'line') return LINE_BY_ID[selectedId.value] || null
  if (level.value === 'device') return LINE_BY_ID[DEVICES.find((item) => item.id === selectedId.value)?.lineId] || null
  return null
})
const currentDevice = computed(() => (level.value === 'device' ? DEVICES.find((item) => item.id === selectedId.value) : null))

const focusName = computed(() => {
  if (level.value === 'device' && currentDevice.value) return L(currentDevice.value.name, currentDevice.value.nameEn)
  if (level.value === 'line' && currentLine.value) return L(currentLine.value.name, currentLine.value.nameEn)
  if (level.value === 'workshop' && currentWorkshop.value) return L(currentWorkshop.value.name, currentWorkshop.value.nameEn)
  return L(PLANT.name, PLANT.nameEn)
})

const cardStatus = computed(() => {
  const clock = formatShiftClock(snapshot.value?.plant?.shiftElapsed || 0)
  return L(`运行中 ${clock} · 智能中枢已接入`, `Running ${clock} · Smart Hub connected`)
})

const clockText = computed(() => formatShiftClock(snapshot.value?.plant?.shiftElapsed || 0))
const flowIntegrityText = computed(() => ((snapshot.value?.plant?.flowIntegrity || 0) * 100).toFixed(1))

const breadcrumbs = computed(() => {
  const items = [{ level: 'global', id: '', label: L('全厂', 'Plant') }]
  if (level.value === 'workshop' && currentWorkshop.value) {
    items.push({ level: 'workshop', id: currentWorkshop.value.id, label: L(currentWorkshop.value.name, currentWorkshop.value.nameEn) })
  } else if (level.value === 'line' && currentLine.value) {
    const workshop = WORKSHOP_BY_ID[currentLine.value.workshopId]
    if (workshop) items.push({ level: 'workshop', id: workshop.id, label: L(workshop.name, workshop.nameEn) })
    items.push({ level: 'line', id: currentLine.value.id, label: L(currentLine.value.name, currentLine.value.nameEn) })
  } else if (level.value === 'device' && currentDevice.value) {
    const workshop = WORKSHOP_BY_ID[currentDevice.value.workshopId]
    const line = currentDevice.value.lineId ? LINE_BY_ID[currentDevice.value.lineId] : null
    if (workshop) items.push({ level: 'workshop', id: workshop.id, label: L(workshop.name, workshop.nameEn) })
    if (line) items.push({ level: 'line', id: line.id, label: L(line.name, line.nameEn) })
    items.push({ level: 'device', id: currentDevice.value.id, label: L(currentDevice.value.name, currentDevice.value.nameEn) })
  }
  return items
})

const backLabel = computed(() => {
  if (level.value === 'device') return currentLine.value ? L(currentLine.value.name, currentLine.value.nameEn) : L('返回产线', 'Back to line')
  if (level.value === 'line') {
    const workshop = currentLine.value ? WORKSHOP_BY_ID[currentLine.value.workshopId] : null
    return workshop ? L(workshop.name, workshop.nameEn) : L('返回车间', 'Back to workshop')
  }
  return L('返回全厂', 'Back to plant')
})

const hoverName = computed(() => {
  if (!hover.value) return ''
  return isEn.value ? (hover.value.nameEn || hover.value.name) : hover.value.name
})

const hoverMeta = computed(() => {
  if (!hover.value || !snapshot.value) return ''
  const info = hover.value
  if (info.level === 'workshop') {
    const item = snapshot.value.workshops.find((w) => w.id === info.id)
    return item ? `${item.actualJph} JPH · OEE ${item.oee}% · ${statusText(item.status)}` : ''
  }
  if (info.level === 'line') {
    const item = snapshot.value.lines.find((line) => line.id === info.id)
    return item ? `${item.actualJph} JPH · ${L('节拍', 'Takt')} ${item.actualTaktSec}s · ${statusText(item.status)}` : ''
  }
  if (info.level === 'device') {
    const item = snapshot.value.devices.find((device) => device.id === info.id)
    return item ? `${L('健康', 'Health')} ${item.health} · ${statusText(item.status)}` : ''
  }
  return ''
})

const tooltipStyle = computed(() => {
  if (!hover.value) return {}
  const x = Math.min(hover.value.x + 16, (shellRef.value?.clientWidth || 600) - 190)
  const y = Math.min(hover.value.y + 16, (shellRef.value?.clientHeight || 360) - 64)
  return { left: `${Math.max(8, x)}px`, top: `${Math.max(8, y)}px` }
})

const statusText = (status) => {
  const item = STATUS_LABELS[status] || STATUS_LABELS.idle
  return isEn.value ? item.en : item.zh
}

const formatTriangles = (value) => {
  const count = Number(value) || 0
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count)
}

const validLevel = (value) => ['global', 'workshop', 'line', 'device'].includes(value)

function resolveInitialLevel() {
  const queryLevel = props.mode === 'full' ? String(route.query.level || '') : ''
  const queryId = props.mode === 'full' ? String(route.query.id || '') : ''
  const wantedLevel = props.initialLevel || queryLevel || 'global'
  const wantedId = props.initialId || queryId || ''
  if (!validLevel(wantedLevel)) return { level: 'global', id: '' }
  if (wantedLevel === 'global') return { level: 'global', id: '' }
  if (wantedLevel === 'workshop' && WORKSHOP_BY_ID[wantedId]) return { level: 'workshop', id: wantedId }
  if (wantedLevel === 'line' && LINE_BY_ID[wantedId]) return { level: 'line', id: wantedId }
  if (wantedLevel === 'device' && DEVICES.some((item) => item.id === wantedId)) return { level: 'device', id: wantedId }
  return { level: 'global', id: '' }
}

function applyLevel(nextLevel, id = '') {
  if (!validLevel(nextLevel)) return
  let nextId = id || ''
  if (nextLevel === 'workshop' && !WORKSHOP_BY_ID[nextId]) nextId = ''
  if (nextLevel === 'line' && !LINE_BY_ID[nextId]) nextId = ''
  if (nextLevel === 'device' && !DEVICES.some((item) => item.id === nextId)) nextId = ''
  if (nextLevel !== 'global' && !nextId) return
  level.value = nextLevel
  selectedId.value = nextLevel === 'global' ? '' : nextId
  sceneApi?.setLevel(nextLevel, selectedId.value || null)
  emit('select', { level: nextLevel, id: selectedId.value })
  if (props.mode === 'full' && route.name === 'factory-twin') {
    const query = { ...route.query }
    if (nextLevel === 'global') {
      delete query.level
      delete query.id
    } else {
      query.level = nextLevel
      query.id = selectedId.value
    }
    router.replace({ path: route.path, query }).catch(() => {})
  }
}

function handleSceneSelect(info) {
  if (!info) return
  if (info.level === 'workshop' || info.level === 'line' || info.level === 'device') {
    applyLevel(info.level, info.id)
  }
}

function handleHudSelect(info) {
  if (!info) return
  applyLevel(info.level, info.id)
}

function goUp() {
  if (level.value === 'device') {
    const device = currentDevice.value
    if (device?.lineId && LINE_BY_ID[device.lineId]) {
      applyLevel('line', device.lineId)
      return
    }
    applyLevel('workshop', device?.workshopId || '')
    return
  }
  if (level.value === 'line') {
    applyLevel('workshop', currentLine.value?.workshopId || '')
    return
  }
  if (level.value === 'workshop') {
    applyLevel('global')
  }
}

function jumpToCrumb(crumb) {
  if (crumb.level === 'global') applyLevel('global')
  else applyLevel(crumb.level, crumb.id)
}

function jumpLevel(target) {
  if (target === 'global') {
    applyLevel('global')
    return
  }
  if (target === 'workshop') {
    const id = currentWorkshop.value?.id || currentLine.value?.workshopId || WORKSHOPS.find((w) => w.kind === 'production')?.id
    if (id) applyLevel('workshop', id)
    return
  }
  if (target === 'line') {
    const workshopId = currentLine.value?.workshopId || currentWorkshop.value?.id || WORKSHOPS[0].id
    const id = currentLine.value?.id || LINES.find((line) => line.workshopId === workshopId)?.id || LINES[0].id
    if (id) applyLevel('line', id)
    return
  }
  if (target === 'device') {
    const lineId = currentLine.value?.id || LINES[0].id
    const device = currentDevice.value || DEVICES.find((item) => item.lineId === lineId)
    if (device) applyLevel('device', device.id)
  }
}

function goFull() {
  const query = {}
  if (level.value !== 'global' && selectedId.value) {
    query.level = level.value
    query.id = selectedId.value
  }
  router.push({ name: 'factory-twin', query })
}

function togglePaused() {
  paused.value = simulator ? simulator.togglePaused() : !paused.value
}

function cycleSpeed() {
  const sequence = [1, 2, 4]
  const next = sequence[(sequence.indexOf(speed.value) + 1) % sequence.length]
  speed.value = simulator ? simulator.setSpeed(next) : next
}

function setPlantCapacity(jph) {
  if (!simulator) return
  simulator.setPlantCapacityJph(jph)
  snapshot.value = simulator.getSnapshot()
}

function onSetLineCapacity(payload) {
  if (!simulator || !payload) return
  simulator.setLineCapacityJph(payload.lineId, payload.jph)
  snapshot.value = simulator.getSnapshot()
}

function resetCamera() {
  sceneApi?.resetView()
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen?.()
  } else {
    shellRef.value?.requestFullscreen?.()
  }
}

function onFullscreenChange() {
  isFullscreen.value = !!document.fullscreenElement
  sceneApi?.resize()
}

function handleHover(info) {
  if (!info || !showStatus.value) {
    hover.value = null
    return
  }
  const rect = shellRef.value?.getBoundingClientRect()
  hover.value = {
    ...info,
    x: rect ? info.clientX - rect.left : 0,
    y: rect ? info.clientY - rect.top : 0,
  }
}

function onStats(nextStats) {
  stats.value = nextStats || { calls: 0, triangles: 0, geometries: 0 }
}

function toggleStatus() {
  showStatus.value = !showStatus.value
  hover.value = null
  sceneApi?.setStatusVisible(showStatus.value)
}

function loop(now) {
  rafId = requestAnimationFrame(loop)
  if (props.mode === 'card' && !visible.value) return
  if (!lastFrameAt) lastFrameAt = now
  const dt = Math.min((now - lastFrameAt) / 1000, 0.1)
  // wallDt 用真实墙钟（封顶 0.5s），镜头过渡在低帧率下仍按真实时间完成；仿真步长 dt 保持封顶防大步跳跃
  const wallDt = Math.min(0.5, Math.max(0.001, (now - lastFrameAt) / 1000))
  lastFrameAt = now
  if (simulator) simulator.tick(dt)
  if (sceneApi && simulator) {
    sceneApi.update(dt, simulator.getRenderState(), snapshot.value, wallDt)
  }
  if (now - lastUiAt >= 200 && simulator) {
    snapshot.value = simulator.getSnapshot()
    lastUiAt = now
  }
  frameCount += 1
  if (!fpsWindowAt) fpsWindowAt = now
  if (now - fpsWindowAt >= 1000) {
    fps.value = Math.round((frameCount * 1000) / (now - fpsWindowAt))
    frameCount = 0
    fpsWindowAt = now
  }
}

onMounted(async () => {
  simulator = new FactoryTwinSimulator({ seed: 20261111, warmupHours: 5.2 })
  snapshot.value = simulator.getSnapshot()
  const initial = resolveInitialLevel()
  level.value = initial.level
  selectedId.value = initial.id

  if (typeof IntersectionObserver !== 'undefined' && shellRef.value) {
    intersectionObserver = new IntersectionObserver((entries) => {
      visible.value = entries[0]?.isIntersecting ?? true
    }, { threshold: 0.04 })
    intersectionObserver.observe(shellRef.value)
  }
  document.addEventListener('fullscreenchange', onFullscreenChange)
  rafId = requestAnimationFrame(loop)

  try {
    const { createFactoryScene } = await import('../../three/factoryScene.js')
    if (disposed || !canvasHost.value) return
    sceneApi = createFactoryScene({
      container: canvasHost.value,
      simulator,
      mode: props.mode,
      onHover: handleHover,
      onSelect: handleSceneSelect,
      onStats,
      onReady: () => {
        loading.value = false
        emit('ready')
      },
    })
    sceneApi.setLevel(level.value, selectedId.value || null, { immediate: props.mode === 'full' })
    sceneApi.setLanguage(isEn.value)
    sceneApi.setStatusVisible(showStatus.value)
    // 只读验收句柄：供自动化测试核对 HUD 数值与同一仿真源快照的一致性（不影响渲染）
    if (props.mode === 'full') {
      window.__factoryTwin = {
        getSnapshot: () => simulator?.getSnapshot() || null,
        setPlantCapacity: (jph) => { setPlantCapacity(jph); return simulator?.getSnapshot() || null },
        setLineCapacity: (lineId, jph) => { onSetLineCapacity({ lineId, jph }); return simulator?.getSnapshot() || null },
        getSceneStats: () => sceneApi?.getStats() || null,
        getCameraPose: () => sceneApi?.getCameraPose() || null,
        getBeltMotionSample: () => sceneApi?.getBeltMotionSample?.() || null,
        focusOn: (position, target) => sceneApi?.focusOn?.(position, target),
        pickScreen: (nx, ny) => sceneApi?.pickScreenNormalized?.(nx, ny) || [],
        scanWorldBoxes: (x, y, z, r) => sceneApi?.scanWorldBoxes?.(x, y, z, r) || [],
        // 按真实渲染帧（RAF）采集镜头轨迹：避免 CDP 轮询在同一帧间隙批量读取造成“零位移”假象
        sampleCameraFrames: (durationMs = 2600, maxFrames = 240) => new Promise((resolve) => {
          const frames = []
          const start = performance.now()
          const step = () => {
            const pose = sceneApi?.getCameraPose()
            if (pose) frames.push({ position: pose.position, target: pose.target, t: Math.round(performance.now() - start) })
            if (performance.now() - start >= durationMs || frames.length >= maxFrames) resolve(frames)
            else requestAnimationFrame(step)
          }
          requestAnimationFrame(step)
        }),
        getState: () => ({ level: level.value, selectedId: selectedId.value, paused: paused.value, speed: speed.value, showStatus: showStatus.value }),
      }
    }
  } catch (error) {
    console.warn('[factory-twin] scene init failed:', error)
    webglError.value = true
    loading.value = false
  }
})

onBeforeUnmount(() => {
  disposed = true
  if (window.__factoryTwin) delete window.__factoryTwin
  cancelAnimationFrame(rafId)
  intersectionObserver?.disconnect()
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  sceneApi?.dispose()
  sceneApi = null
  simulator = null
})

// 浏览器前进/后退或外部改深链时同步层级与选中目标（避免与 applyLevel 的 router.replace 循环）
watch(() => [route.query.level, route.query.id], () => {
  if (props.mode !== 'full' || route.name !== 'factory-twin') return
  const next = resolveInitialLevel()
  const currentId = level.value === 'global' ? '' : selectedId.value
  if (next.level !== level.value || next.id !== currentId) {
    applyLevel(next.level, next.id)
  }
})
watch(isEn, (value) => sceneApi?.setLanguage(value))
watch(showStatus, (value) => sceneApi?.setStatusVisible(value))
</script>

<style scoped>
.ft-shell {
  position: relative;
  overflow: hidden;
  border-radius: 20px;
  border: 1px solid rgba(125, 211, 252, .18);
  background: #050b14;
  color: #e2e8f0;
  font-family: inherit;
  isolation: isolate;
}
.ft-shell.is-card {
  width: 100%;
  height: 100%;
  min-height: 300px;
}
.ft-shell.is-full {
  height: clamp(620px, calc(100vh - 132px), 900px);
  min-height: 620px;
  border-radius: 24px;
  box-shadow: 0 28px 80px -36px rgba(5, 16, 32, .85);
}
.ft-shell:fullscreen {
  width: 100vw;
  height: 100vh;
  border-radius: 0;
}
.ft-canvas-host {
  position: absolute;
  inset: 0;
  z-index: 1;
  isolation: isolate;
  touch-action: none;
}
.ft-canvas-host :deep(.ft-canvas) { display: block; width: 100%; height: 100%; }
.ft-canvas-host :deep(.ft-label-layer) { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }

.ft-loading, .ft-fallback {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: grid;
  place-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  background: radial-gradient(80% 80% at 50% 30%, rgba(14, 42, 72, .9), rgba(5, 11, 20, .98));
}
.ft-loading p { margin: 0; color: #94a3b8; font-size: 12px; }
.ft-spinner {
  width: 30px;
  height: 30px;
  margin: 0 auto;
  border: 2px solid rgba(125, 211, 252, .2);
  border-top-color: #38bdf8;
  border-radius: 50%;
  animation: ft-spin .9s linear infinite;
}
.ft-fallback h3 { margin: 0; color: #f8fafc; font-size: 18px; }
.ft-fallback p { max-width: 520px; margin: 0 auto; color: #94a3b8; font-size: 12px; line-height: 1.6; }
.ft-fallback-eyebrow { color: #7dd3fc; font-size: 10px; font-weight: 800; letter-spacing: .18em; }
.ft-fallback-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 8px; }
.ft-fallback-grid button { padding: 10px; border: 1px solid rgba(125, 211, 252, .18); border-radius: 12px; background: rgba(255, 255, 255, .04); color: #e2e8f0; font: inherit; cursor: pointer; }
.ft-fallback-grid button:hover { border-color: rgba(125, 211, 252, .45); }
.ft-fallback-grid b { display: block; font-size: 12px; }
.ft-fallback-grid span { display: block; margin-top: 4px; color: #94a3b8; font-size: 10px; }

/* ===== 全屏工具栏 ===== */
.ft-toolbar {
  position: absolute;
  z-index: 5;
  top: 14px;
  left: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 12px;
  border: 1px solid rgba(125, 211, 252, .18);
  border-radius: 16px;
  background: rgba(7, 15, 28, .78);
  box-shadow: 0 12px 40px rgba(0, 0, 0, .25);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}
.ft-toolbar-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ft-toolbar-divider { width: 1px; height: 28px; background: rgba(148, 163, 184, .2); }
.ft-toolbar-brand b { display: block; color: #f8fafc; font-size: 13px; line-height: 1.2; }
.ft-toolbar-brand small { display: block; margin-top: 2px; color: #64748b; font-size: 9.5px; letter-spacing: .06em; }
.ft-level-tabs { display: flex; gap: 3px; margin-left: auto; padding: 3px; border: 1px solid rgba(148, 163, 184, .14); border-radius: 999px; background: rgba(255, 255, 255, .035); }
.ft-level-tabs button { padding: 7px 13px; border: 0; border-radius: 999px; background: transparent; color: #94a3b8; font: inherit; font-size: 11.5px; font-weight: 650; cursor: pointer; transition: all .18s ease; }
.ft-level-tabs button:hover { color: #e2e8f0; }
.ft-level-tabs button.active { color: #061321; background: linear-gradient(135deg, #7dd3fc, #38bdf8); box-shadow: 0 4px 14px rgba(56, 189, 248, .28); }
.ft-toolbar-actions { display: flex; align-items: center; gap: 5px; }
.ft-toolbar-actions button { display: inline-flex; align-items: center; gap: 5px; height: 32px; padding: 0 9px; border: 1px solid rgba(148, 163, 184, .16); border-radius: 9px; background: rgba(255, 255, 255, .04); color: #cbd5e1; font: inherit; font-size: 11px; cursor: pointer; }
.ft-toolbar-actions button:hover { color: #fff; border-color: rgba(125, 211, 252, .42); background: rgba(56, 189, 248, .1); }
.ft-toolbar-actions button.is-off {
  color: #fbbf24;
  border-color: rgba(251, 191, 36, .34);
  background: rgba(251, 191, 36, .1);
}

.ft-breadcrumb {
  position: absolute;
  z-index: 5;
  top: 78px;
  left: 20px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 9px;
  border-radius: 999px;
  background: rgba(7, 15, 28, .66);
  border: 1px solid rgba(148, 163, 184, .12);
  backdrop-filter: blur(12px);
}
.ft-breadcrumb button { padding: 2px 4px; border: 0; background: transparent; color: #94a3b8; font: inherit; font-size: 11px; cursor: pointer; }
.ft-breadcrumb button:hover { color: #e2e8f0; }
.ft-breadcrumb button.current { color: #7dd3fc; font-weight: 700; cursor: default; }
.ft-breadcrumb-sep { color: #475569; font-size: 10px; }

.ft-hud-slot {
  position: absolute;
  z-index: 4;
  top: 112px;
  left: 18px;
  bottom: 18px;
  display: flex;
  align-items: flex-start;
  pointer-events: none;
}
.ft-hud-slot > :deep(.ft-hud) { pointer-events: auto; }

.ft-model-source { color: #67e8f9; font-weight: 600; }

.ft-side-status {
  position: absolute;
  z-index: 4;
  right: 18px;
  bottom: 18px;
  display: grid;
  gap: 7px;
  width: 190px;
  padding: 12px;
  border: 1px solid rgba(125, 211, 252, .16);
  border-radius: 15px;
  background: rgba(7, 15, 28, .72);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}
.ft-side-block { padding-bottom: 8px; border-bottom: 1px solid rgba(148, 163, 184, .1); }
.ft-side-block:last-of-type { border-bottom: 0; }
.ft-side-block span { display: block; color: #94a3b8; font-size: 9.5px; }
.ft-side-block b { display: block; margin-top: 2px; color: #e0f2fe; font-size: 17px; font-variant-numeric: tabular-nums; }
.ft-side-block small { display: block; margin-top: 2px; color: #94a3b8; font-size: 9.5px; }
.ft-legend { display: flex; flex-wrap: wrap; gap: 5px 9px; padding-top: 4px; color: #cbd5e1; font-size: 9.5px; }
.ft-legend span { display: inline-flex; align-items: center; gap: 4px; }
.ft-legend .dot { width: 6px; height: 6px; border-radius: 50%; background: #64748b; }
.ft-legend .dot.running { background: #34d399; }
.ft-legend .dot.warning { background: #fbbf24; }
.ft-legend .dot.fault { background: #f87171; }

/* ===== 卡片模式 ===== */
.ft-card-top {
  position: absolute;
  z-index: 4;
  top: 10px;
  left: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ft-card-live {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid rgba(52, 211, 153, .28);
  background: rgba(5, 18, 28, .72);
  color: #a7f3d0;
  font-size: 11px;
  font-weight: 650;
  backdrop-filter: blur(12px);
}
.ft-card-live i { width: 6px; height: 6px; border-radius: 50%; background: #34d399; box-shadow: 0 0 0 3px rgba(52, 211, 153, .18); animation: ft-pulse 2s ease-in-out infinite; }
.ft-card-actions { display: flex; align-items: center; gap: 6px; }
.ft-card-status-toggle {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid rgba(148, 163, 184, .2);
  border-radius: 999px;
  background: rgba(7, 15, 28, .72);
  color: #bae6fd;
  cursor: pointer;
  backdrop-filter: blur(12px);
}
.ft-card-status-toggle:hover { border-color: rgba(125, 211, 252, .45); color: #fff; }
.ft-card-status-toggle.is-off { color: #fbbf24; border-color: rgba(251, 191, 36, .34); background: rgba(251, 191, 36, .12); }
.ft-card-expand {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border: 1px solid rgba(125, 211, 252, .26);
  border-radius: 999px;
  background: rgba(7, 15, 28, .72);
  color: #bae6fd;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  backdrop-filter: blur(12px);
}
.ft-card-expand:hover { background: rgba(56, 189, 248, .16); color: #fff; }
.ft-card-back { position: absolute; z-index: 4; top: 48px; left: 12px; }
.ft-card-back button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 9px;
  border: 1px solid rgba(148, 163, 184, .2);
  border-radius: 999px;
  background: rgba(7, 15, 28, .7);
  color: #cbd5e1;
  font: inherit;
  font-size: 10.5px;
  cursor: pointer;
}
.ft-card-foot {
  position: absolute;
  z-index: 4;
  left: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 11px;
  border: 1px solid rgba(125, 211, 252, .16);
  border-radius: 13px;
  background: rgba(7, 15, 28, .74);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}
.ft-card-focus { min-width: 0; flex: 1; }
.ft-card-focus span { display: block; color: #64748b; font-size: 9px; }
.ft-card-focus b { display: block; overflow: hidden; margin-top: 2px; color: #f8fafc; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.ft-card-kpis { display: flex; align-items: center; gap: 12px; }
.ft-card-kpis div { text-align: right; }
.ft-card-kpis span { display: block; color: #64748b; font-size: 8.5px; }
.ft-card-kpis b { display: block; margin-top: 1px; color: #e0f2fe; font-size: 13px; font-variant-numeric: tabular-nums; }
.ft-card-kpis small { color: #94a3b8; font-size: 8.5px; font-weight: 500; }

.ft-tooltip {
  position: absolute;
  z-index: 8;
  min-width: 150px;
  max-width: 190px;
  padding: 7px 9px;
  border: 1px solid rgba(125, 211, 252, .28);
  border-radius: 9px;
  background: rgba(5, 13, 24, .92);
  box-shadow: 0 10px 28px rgba(0, 0, 0, .35);
  pointer-events: none;
}
.ft-tooltip b { display: block; color: #f8fafc; font-size: 11px; }
.ft-tooltip span { display: block; margin-top: 2px; color: #94a3b8; font-size: 10px; }

.ft-shell.is-status-hidden .ft-hud-slot,
.ft-shell.is-status-hidden .ft-side-status,
.ft-shell.is-status-hidden .ft-card-live,
.ft-shell.is-status-hidden .ft-card-foot,
.ft-shell.is-status-hidden .ft-tooltip { display: none; }

.ft-help {
  position: absolute;
  z-index: 7;
  top: 66px;
  right: 18px;
  width: 310px;
  padding: 12px 14px;
  border: 1px solid rgba(125, 211, 252, .2);
  border-radius: 14px;
  background: rgba(7, 15, 28, .9);
  box-shadow: 0 16px 40px rgba(0, 0, 0, .35);
  backdrop-filter: blur(16px);
}
.ft-help-head { display: flex; align-items: center; justify-content: space-between; }
.ft-help-head b { color: #f8fafc; font-size: 12px; }
.ft-help-head button { border: 0; background: transparent; color: #94a3b8; font-size: 20px; line-height: 1; cursor: pointer; }
.ft-help p { margin: 8px 0 0; color: #94a3b8; font-size: 11px; line-height: 1.65; }
.ft-help kbd { display: inline-block; min-width: 18px; margin: 0 2px 0 0; padding: 1px 5px; border: 1px solid rgba(148, 163, 184, .25); border-radius: 4px; background: rgba(255, 255, 255, .05); color: #cbd5e1; font: 10px/1.5 ui-monospace, monospace; text-align: center; }

:deep(.ft-label) {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px 7px;
  border: 1px solid rgba(125, 211, 252, .22);
  border-radius: 7px;
  background: rgba(5, 13, 24, .76);
  color: #e2e8f0;
  font-family: inherit;
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
  backdrop-filter: blur(8px);
  transform: translateY(-6px);
}
:deep(.ft-label b) { font-size: 10.5px; font-weight: 700; }
:deep(.ft-label span) { color: #94a3b8; font-size: 9px; }
:deep(.ft-label--workshop) { padding: 6px 9px; border-color: rgba(125, 211, 252, .32); }
:deep(.ft-label--workshop b) { font-size: 12px; }
:deep(.ft-label--workshop span) { font-size: 9.5px; color: #7dd3fc; }
:deep(.ft-label.is-selected) { border-color: #38bdf8; box-shadow: 0 0 0 3px rgba(56, 189, 248, .16); }
:deep(.ft-label--device) { padding: 3px 6px; border-color: rgba(148, 163, 184, .2); }
:deep(.ft-label--device b) { font-size: 9.5px; }
:deep(.ft-label--device span) { font-size: 8.5px; }
.ft-shell.is-card :deep(.ft-label--workshop) { padding: 4px 6px; border-radius: 6px; }
.ft-shell.is-card :deep(.ft-label--workshop b) { font-size: 10px; }
.ft-shell.is-card :deep(.ft-label--workshop span) { font-size: 8px; }

@keyframes ft-spin { to { transform: rotate(360deg); } }
@keyframes ft-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }

@media (max-width: 1100px) {
  .ft-toolbar { flex-wrap: wrap; gap: 8px; }
  .ft-level-tabs { order: 3; width: 100%; justify-content: center; }
  .ft-toolbar-brand small { display: none; }
  .ft-hud-slot { top: 154px; }
  .ft-breadcrumb { top: 122px; }
}

@media (max-width: 900px) {
  .ft-shell.is-full { height: auto; min-height: 720px; }
  .ft-hud-slot { top: auto; left: 0; right: 0; bottom: 0; align-items: flex-end; }
  .ft-hud-slot > :deep(.ft-hud) { width: 100%; max-height: 46vh; }
  .ft-side-status { display: none; }
  .ft-breadcrumb { top: 118px; }
  .ft-toolbar-actions span { display: none; }
  .ft-toolbar-actions button { padding: 0 8px; }
  .ft-card-foot { gap: 8px; }
  .ft-card-kpis { gap: 8px; }
  .ft-card-kpis div:nth-child(3) { display: none; }
  .ft-fallback-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 560px) {
  .ft-shell.is-card { min-height: 280px; }
  .ft-toolbar { top: 8px; left: 8px; right: 8px; padding: 8px; }
  .ft-toolbar-brand { flex: 1; }
  .ft-level-tabs button { padding: 6px 9px; font-size: 10.5px; }
  .ft-card-foot { left: 8px; right: 8px; bottom: 8px; padding: 8px; }
  .ft-card-kpis div:nth-child(2) { display: none; }
  .ft-card-focus b { font-size: 11px; }
  .ft-card-expand { padding: 5px 8px; font-size: 10px; }
  .ft-card-live { font-size: 10px; padding: 5px 8px; }
}

@media (prefers-reduced-motion: reduce) {
  .ft-spinner, .ft-card-live i { animation: none; }
}
</style>
