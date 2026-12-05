<template>
  <div class="plp">
    <!--
      产线 3D 预览：纯 CSS 3D（perspective + preserve-3d）实现，不引入 3D 引擎
      理由：区块在首页首屏可见，Three.js 会给首屏增加约 600KB 体积；
      这里所有动画只动 transform/opacity，合成层完成，滚动与拖拽都不掉帧
    -->
    <div
      class="plp-stage"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @pointerleave="onUp"
      @dblclick="resetView"
    >
      <div class="plp-world" :style="worldStyle">
        <!-- 车间地面 -->
        <div class="plp-floor"></div>

        <!-- 主传送带：三层叠板形成厚度 -->
        <div class="plp-belt">
          <div v-for="n in 3" :key="'belt' + n" class="belt-layer" :style="{ transform: `translateZ(${(n - 1) * 4}px)` }"></div>
          <div class="belt-rollers">
            <i v-for="n in 14" :key="'r' + n" :style="{ left: (20 + (n - 1) * 46) + 'px' }"></i>
          </div>
        </div>

        <!-- 流动的物料 -->
        <div class="plp-packet" aria-hidden="true"></div>

        <!-- 工位模块：叠板挤出 + 可点击 -->
        <div
          v-for="m in MODULES"
          :key="m.id"
          class="plp-mod"
          :class="{ active: activeId === m.id }"
          :style="{ transform: `translate3d(${m.x}px, -34px, 0)` }"
          role="button"
          tabindex="0"
          :aria-label="m.name"
          @click.stop="select(m.id)"
          @keydown.enter.prevent="select(m.id)"
          @keydown.space.prevent="select(m.id)"
        >
          <div class="plp-stack">
            <div
              v-for="n in STACK_LAYERS"
              :key="n"
              class="plp-layer"
              :class="{ top: n === STACK_LAYERS }"
              :style="{ transform: `translateZ(${(n - 1) * 8}px)`, opacity: 0.55 + (n / STACK_LAYERS) * 0.45 }"
            ></div>
          </div>
          <!-- 标签做逆旋转回到屏幕平面，保证任何视角都正着读 -->
          <span class="plp-label" :style="labelStyleFor(m.id)">{{ m.short }}</span>
          <!-- 模块状态灯：浮在模块上方的信号点 -->
          <i class="plp-orb" :style="{ transform: `translateZ(${STACK_LAYERS * 8 + 26}px)` }"></i>
        </div>

        <!-- 智能中枢：悬浮在产线上方的控制面板 -->
        <div class="plp-hub" :class="{ on: hubOn }">
          <div class="hub-plate"></div>
          <span class="hub-label" :style="hubLabelStyle">智能中枢</span>
        </div>
      </div>

      <!-- 状态角标 -->
      <div class="plp-live" aria-live="polite">
        <i></i>{{ statusText }}
      </div>
      <span class="plp-drag-hint">拖拽旋转 · 双击复位</span>
    </div>

    <!-- 模块详情（与 3D 场景联动） -->
    <div class="plp-detail">
      <div class="plp-detail-head">
        <span class="plp-detail-eyebrow">MODULE</span>
        <b>{{ active.name }}</b>
      </div>
      <p>{{ active.desc }}</p>
      <div class="plp-metrics">
        <div v-for="k in active.metrics" :key="k.label" class="plp-metric">
          <b>{{ k.value }}</b>
          <span>{{ k.label }}</span>
        </div>
      </div>
    </div>

    <!-- 模块切换 -->
    <div class="plp-tabs" role="tablist" aria-label="产线模块">
      <button
        v-for="m in MODULES"
        :key="'tab-' + m.id"
        type="button"
        role="tab"
        :aria-selected="activeId === m.id"
        :class="{ on: activeId === m.id }"
        @click="select(m.id)"
      >
        {{ m.short }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * 产线预览（AI 赋能可视化）
 *
 * 这里是**示意模型**：结构、模块划分与状态字段对应真实产线的常见形态，
 * 数值为演示数据，不对接真实设备真正接入客户产线时，把 MODULES 换成
 * 后端返回的模块清单、把 statusText 换成实时遥测即可，组件结构不用动
 */
const MODULES = [
  {
    id: 'feed', short: '上料', x: 30,
    name: '自动上料单元',
    desc: '振动盘与机械臂协同，按节拍把原料送到工位，减少人工搬运与漏料',
    metrics: [
      { label: '节拍', value: '6s/件' },
      { label: '良品率', value: '99.2%' },
    ],
  },
  {
    id: 'machine', short: '加工', x: 166,
    name: '数控加工单元',
    desc: '主轴与刀具库按工艺参数自动切换，加工精度由在线测头实时补偿',
    metrics: [
      { label: '主轴转速', value: '12000rpm' },
      { label: '定位精度', value: '±0.01mm' },
    ],
  },
  {
    id: 'vision', short: '检测', x: 302,
    name: '视觉检测单元',
    desc: '工业相机多角度取图，AI 模型识别外观缺陷并自动分拣不良品',
    metrics: [
      { label: '检出率', value: '99.6%' },
      { label: '误判率', value: '0.3%' },
    ],
  },
  {
    id: 'pack', short: '包装', x: 438,
    name: '自动包装单元',
    desc: '按订单规格自动装袋、贴标、码垛，与 WMS 对接后可追溯每件去向',
    metrics: [
      { label: '包装速度', value: '45件/分' },
      { label: '追溯覆盖', value: '100%' },
    ],
  },
  {
    id: 'service', short: '售后', x: 574,
    name: '售后服务单元',
    desc: '投产后持续记录设备运行与维保情况，异常告警、备件更换和远程协助由专人跟进',
    metrics: [
      { label: '响应时效', value: '2小时' },
      { label: '维保留痕', value: '100%' },
    ],
  },
]

/** 叠板层数：8 层 × 8px ≈ 64px 的视觉厚度，兼顾圆润边缘与 DOM 数量 */
const STACK_LAYERS = 8

const activeId = ref('feed')
const hubOn = ref(true)
const uptime = ref(0)
const active = computed(() => MODULES.find(m => m.id === activeId.value) || MODULES[0])

// 拖拽视角：默认等距俯视，限制在可读范围内，避免转到背面看不见结构
const rotX = ref(58)
const rotZ = ref(-32)
let dragging = null

const worldStyle = computed(() => ({
  // scale 用 CSS 变量控制：桌面 .8、窄屏 .62，保证 700px 宽的产线完整落在卡片内
  transform: `rotateX(${rotX.value}deg) rotateZ(${rotZ.value}deg) scale(var(--plp-scale, .8))`,
}))

// 逆旋转：抵消 world 的 rotateX/rotateZ，让文字始终面向屏幕
const billboard = computed(() => `rotateZ(${-rotZ.value}deg) rotateX(${-rotX.value}deg)`)

/**
 * 模块标签：贴在顶面上方
 *
 * <p>选中模块的整个叠板会抬升 16px，如果标签停在 64px 就会被顶板盖住，
 * 所以选中态同步多抬 20px；未选中时只比顶面高一点点，视觉上像贴在顶部的铭牌
 */
function labelStyleFor(id) {
  const lift = activeId.value === id ? 20 : 0
  return { transform: `translateZ(${STACK_LAYERS * 8 + lift}px) ${billboard.value}` }
}

// 中枢标签比面板再高 4px，避免和面板平面重合导致 z-fighting
const hubLabelStyle = computed(() => ({
  transform: `translateZ(4px) ${billboard.value}`,
}))

function onDown(e) {
  dragging = { x: e.clientX, y: e.clientY, rx: rotX.value, rz: rotZ.value }
  e.currentTarget.setPointerCapture?.(e.pointerId)
}

function onMove(e) {
  if (!dragging) return
  const dx = e.clientX - dragging.x
  const dy = e.clientY - dragging.y
  rotZ.value = clamp(dragging.rz + dx * 0.18, -70, 10)
  rotX.value = clamp(dragging.rx - dy * 0.16, 30, 75)
}

function onUp() {
  dragging = null
}

function resetView() {
  rotX.value = 58
  rotZ.value = -32
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v))
}

const uptimeText = computed(() => {
  const total = uptime.value
  const pad = n => String(n).padStart(2, '0')
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`
})

const statusText = computed(() => {
  const hub = hubOn.value ? '智能中枢已接入' : '智能中枢未接入'
  return `运行中 ${uptimeText.value} · ${hub}`
})

function select(id) {
  activeId.value = id
}

let timer = null
onMounted(() => {
  timer = setInterval(() => { uptime.value += 1 }, 1000)
})
onBeforeUnmount(() => { if (timer) clearInterval(timer) })
</script>

<style scoped>
.plp { display: flex; flex-direction: column; gap: 14px; }

/* ===== 3D 舞台 ===== */
.plp-stage {
  position: relative;
  aspect-ratio: 560 / 320;
  border-radius: 18px;
  border: 1px solid rgba(19, 35, 58, .08);
  background:
    radial-gradient(120% 90% at 50% 0%, rgba(34, 211, 238, .10), transparent 55%),
    linear-gradient(160deg, #0F1E33 0%, #13233A 55%, #16304A 100%);
  overflow: hidden;
  perspective: 1300px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.plp-stage:active { cursor: grabbing; }

.plp-world {
  position: absolute;
  left: 50%;
  top: 54%;
  width: 700px;
  height: 210px;
  margin-left: -350px;
  margin-top: -105px;
  transform-style: preserve-3d;
  transform-origin: 50% 50%;
  will-change: transform;
  --plp-scale: .62;
}

/* 地面网格：一层薄板 + 线性渐变网格 */
.plp-floor {
  position: absolute;
  left: -60px;
  top: -120px;
  width: 820px;
  height: 460px;
  border-radius: 18px;
  background-image:
    linear-gradient(rgba(255, 255, 255, .055) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, .055) 1px, transparent 1px);
  background-size: 40px 40px;
  -webkit-mask-image: radial-gradient(ellipse 70% 65% at 50% 50%, #000 35%, transparent 78%);
  mask-image: radial-gradient(ellipse 70% 65% at 50% 50%, #000 35%, transparent 78%);
}

/* 传送带：三层叠板 + 滚轮 */
.plp-belt {
  position: absolute;
  left: 10px;
  top: 42px;
  width: 660px;
  height: 34px;
  transform-style: preserve-3d;
}
.belt-layer {
  position: absolute;
  inset: 0;
  border-radius: 10px;
  background: linear-gradient(90deg, rgba(30, 110, 184, .35), rgba(14, 165, 233, .55), rgba(30, 110, 184, .35));
  border: 1px solid rgba(34, 211, 238, .30);
}
.belt-rollers i {
  position: absolute;
  top: 13px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(255, 255, 255, .55);
  box-shadow: 0 0 6px rgba(34, 211, 238, .55);
  transform: translateZ(14px);
}

/* 流动物料：一个小方块沿产线循环 */
.plp-packet {
  position: absolute;
  top: 48px;
  left: 10px;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: linear-gradient(180deg, #67E8F9, #0891B2);
  box-shadow: 0 0 14px rgba(34, 211, 238, .85);
  transform: translate3d(0, 0, 18px);
  animation: plpRun 5.2s linear infinite;
}
@keyframes plpRun {
  0% { transform: translate3d(0, 0, 18px); opacity: 0; }
  8% { opacity: 1; }
  92% { opacity: 1; }
  100% { transform: translate3d(626px, 0, 18px); opacity: 0; }
}

/* 工位模块 */
.plp-mod {
  position: absolute;
  left: 0;
  top: 0;
  width: 84px;
  height: 84px;
  transform-style: preserve-3d;
  cursor: pointer;
  outline: none;
}
.plp-stack {
  position: absolute;
  inset: 0;
  transform-style: preserve-3d;
  transition: transform .25s cubic-bezier(.22, 1, .36, 1);
}
.plp-layer {
  position: absolute;
  inset: 0;
  border-radius: 14px;
  background: linear-gradient(160deg, #22406A, #162944);
  border: 1px solid rgba(255, 255, 255, .16);
}
.plp-layer.top {
  background: linear-gradient(160deg, #2C537F, #1B3455);
}

.plp-mod:hover .plp-layer,
.plp-mod:focus-visible .plp-layer {
  border-color: rgba(34, 211, 238, .55);
}
.plp-mod.active .plp-stack { transform: translateZ(16px); }
.plp-mod.active .plp-layer {
  background: linear-gradient(160deg, #2B7FB8, #14496F);
  border-color: rgba(34, 211, 238, .85);
}
.plp-mod.active .plp-layer.top {
  background: linear-gradient(160deg, #3FA9DC, #1B6A94);
  box-shadow: 0 0 22px rgba(34, 211, 238, .35);
}

/* 标签与信号点 */
.plp-label {
  position: absolute;
  left: 50%;
  top: 50%;
  margin-left: -34px;
  margin-top: -11px;
  width: 68px;
  text-align: center;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: .02em;
  color: rgba(255, 255, 255, .96);
  transform-style: preserve-3d;
  pointer-events: none;
  text-shadow: 0 1px 8px rgba(0, 0, 0, .75);
}
.plp-mod.active .plp-label { color: #E6FBFF; }

.plp-orb {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 7px;
  height: 7px;
  margin-left: -3.5px;
  margin-top: -3.5px;
  border-radius: 50%;
  background: #22D3EE;
  box-shadow: 0 0 10px rgba(34, 211, 238, .9);
  animation: plpOrb 2.6s ease-in-out infinite;
}
.plp-mod.active .plp-orb { background: #A5F3FC; }
@keyframes plpOrb {
  0%, 100% { opacity: .45; }
  50% { opacity: 1; }
}

/* 智能中枢：悬浮控制面板 */
.plp-hub {
  position: absolute;
  left: 50%;
  top: -52px;
  width: 172px;
  height: 58px;
  margin-left: -86px;
  transform: translateZ(96px);
  transform-style: preserve-3d;
}
.hub-plate {
  position: absolute;
  inset: 0;
  border-radius: 12px;
  background: linear-gradient(160deg, rgba(60, 48, 24, .92), rgba(13, 24, 40, .94));
  border: 1.5px solid rgba(246, 211, 138, .95);
  box-shadow: 0 0 34px rgba(200, 164, 92, .45), inset 0 1px 0 rgba(255, 255, 255, .28);
}
.hub-label {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 18px;
  font-weight: 750;
  letter-spacing: .04em;
  color: #FFE7B0;
  transform-style: preserve-3d;
  pointer-events: none;
  text-shadow: 0 1px 8px rgba(0, 0, 0, .8);
}
.plp-hub.on .hub-plate { animation: hubPulse 3.2s ease-in-out infinite; }
@keyframes hubPulse {
  0%, 100% { box-shadow: 0 0 20px rgba(200, 164, 92, .18); }
  50% { box-shadow: 0 0 34px rgba(200, 164, 92, .38); }
}

/* 状态角标与拖拽提示 */
.plp-live {
  position: absolute;
  top: 14px;
  left: 16px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 11px;
  border-radius: 99px;
  font-size: 11px;
  font-weight: 600;
  color: #D8E6F5;
  background: rgba(255, 255, 255, .08);
  border: 1px solid rgba(255, 255, 255, .14);
  backdrop-filter: blur(8px);
  pointer-events: none;
}
.plp-live i {
  width: 7px; height: 7px; border-radius: 50%;
  background: #22D3EE;
  box-shadow: 0 0 0 0 rgba(34, 211, 238, .6);
  animation: plpPulse 2s ease-out infinite;
}
@keyframes plpPulse {
  0% { box-shadow: 0 0 0 0 rgba(34, 211, 238, .55); }
  100% { box-shadow: 0 0 0 9px rgba(34, 211, 238, 0); }
}

.plp-drag-hint {
  position: absolute;
  right: 14px;
  bottom: 12px;
  font-size: 10.5px;
  color: rgba(255, 255, 255, .45);
  pointer-events: none;
}

/* ===== 详情与切换（保持原样） ===== */
.plp-detail {
  padding: 16px 18px;
  border-radius: 14px;
  background: rgba(30, 110, 184, .05);
  border: 1px solid rgba(30, 110, 184, .14);
}
.plp-detail-head { display: flex; align-items: baseline; gap: 10px; margin-bottom: 6px; }
.plp-detail-eyebrow {
  font-size: 9.5px; font-weight: 800; letter-spacing: .15em;
  color: var(--ll-brand-gold-strong, #80601F);
}
.plp-detail-head b { font-size: 14px; color: var(--ll-ink, #13233A); letter-spacing: -.01em; }
.plp-detail p { margin: 0 0 12px; font-size: 12.5px; line-height: 1.7; color: var(--ll-muted, #64748B); }

.plp-metrics { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.plp-metric {
  display: flex; flex-direction: column; gap: 2px;
  padding: 9px 12px; border-radius: 10px;
  background: rgba(255, 255, 255, .75);
  border: 1px solid rgba(19, 35, 58, .07);
}
.plp-metric b { font-size: 15px; font-variant-numeric: tabular-nums; color: var(--ll-brand-blue, #1E6EB8); letter-spacing: -.01em; }
.plp-metric span { font-size: 11px; color: var(--ll-muted, #64748B); }

.plp-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.plp-tabs button {
  padding: 6px 14px;
  border-radius: 99px;
  border: 1px solid rgba(19, 35, 58, .14);
  background: transparent;
  color: var(--ll-muted, #64748B);
  font: inherit; font-size: 12px; font-weight: 600;
  cursor: pointer;
  transition: all .18s ease;
}
.plp-tabs button:hover { border-color: rgba(30, 110, 184, .45); color: var(--ll-brand-blue, #1E6EB8); }
.plp-tabs button.on {
  background: var(--ll-brand-blue, #1E6EB8);
  border-color: var(--ll-brand-blue, #1E6EB8);
  color: #fff;
}

@media (prefers-reduced-motion: reduce) {
  .plp-packet, .plp-orb, .plp-live i, .plp-hub.on .hub-plate { animation: none; }
}

@media (max-width: 640px) {
  .plp-stage { border-radius: 14px; }
  .plp-world { transform-origin: 50% 55%; }
  /* 窄屏卡片只有 ~340px 宽：缩到 .48 让整条产线完整落进卡片 */
  .plp-world { --plp-scale: .48; }
  /* 状态条已移到底部；中枢面板下移并降低悬浮高度，避免顶部被卡片裁切 */
  .plp-hub { top: 2px; transform: translateZ(72px); }
  /* 缩放会连带缩小标签，所以移动端把字号与宽度补偿回来 */
  .plp-label { font-size: 20px; width: 84px; margin-left: -42px; margin-top: -14px; }
  .hub-label { font-size: 22px; }
  /* 顶部留给智能中枢，状态条移到左下 */
  .plp-live { top: auto; bottom: 10px; left: 12px; font-size: 10px; padding: 4px 9px; }
  .plp-drag-hint { display: none; }
  .plp-metrics { grid-template-columns: 1fr; }
}
</style>
