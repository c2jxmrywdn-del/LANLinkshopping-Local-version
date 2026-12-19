<template>
  <nav ref="navEl" class="tech-subnav" :class="{ 'is-scenario': isScenario }" aria-label="场景服务导航">
    <!-- 第一行：业务分区锚点（仅 /scenario） -->
    <div v-if="isScenario" class="tech-subnav-row is-anchors" role="group" aria-label="业务分区">
      <span class="tech-subnav-label">业务分区</span>
      <div ref="anchorTrack" class="tech-subnav-track" :class="fadeClass(anchorFade)" @scroll.passive="onTrackScroll">
        <button
          v-for="item in sectionAnchors"
          :key="item.id"
          type="button"
          class="tech-nav-item"
          :class="{ 'is-active': activeSection === item.id }"
          :aria-current="activeSection === item.id ? 'location' : undefined"
          @click="onAnchorClick(item.id)"
        >
          <component :is="item.icon" :size="14" :stroke-width="2" />
          <span>{{ isEn ? item.en : item.zh }}</span>
        </button>
      </div>
    </div>

    <!-- 第二行：场景服务子页链接（/scenario 上「总览」由第一行承担） -->
    <div class="tech-subnav-row is-pages" role="group" aria-label="场景服务子页导航">
      <span class="tech-subnav-label">子页</span>
      <div ref="pageTrack" class="tech-subnav-track" :class="fadeClass(pageFade)" @scroll.passive="onTrackScroll">
        <router-link
          v-for="item in pageItems"
          :key="item.to"
          :to="item.to"
          class="tech-nav-item"
          :class="{ 'is-active': isActive(item) }"
        >
          <component :is="item.icon" :size="14" :stroke-width="2" />
          <span>{{ isEn ? item.en : item.zh }}</span>
        </router-link>
      </div>
    </div>
  </nav>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useTechLang } from '../../utils/techLang'
import {
  SCENARIO_SECTION_ANCHORS,
  SCENARIO_SECTION_IDS,
  lockScenarioJump,
  readScenarioAnchorOffset,
  scrollToScenarioAnchor
} from '../../utils/scenarioNav'
import {
  Sparkles,
  MessageSquare,
  Users,
  Search,
  BadgeCheck,
  Archive,
  Layers,
  ArrowLeftRight,
  FileSignature,
  FlaskConical,
  ScrollText,
  BookOpen,
  Factory,
  Stethoscope,
  Building2,
  FileCheck
} from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const { isEn } = useTechLang()

const navEl = ref(null)
const anchorTrack = ref(null)
const pageTrack = ref(null)

const items = [
  { to: '/scenario', zh: '总览', en: 'Overview', icon: Sparkles },
  { to: '/tech/exchange', zh: '技术交流', en: 'Exchange', icon: MessageSquare },
  { to: '/tech/experts', zh: '专家库', en: 'Experts', icon: Users },
  { to: '/tech/demands', zh: '需求大厅', en: 'Demands', icon: Search },
  { to: '/tech/achievements', zh: '成果库', en: 'Achievements', icon: BadgeCheck },
  { to: '/tech/appraisal', zh: '成果鉴定', en: 'Appraisal', icon: Archive },
  { to: '/tech/hosting', zh: '托管服务', en: 'Hosting', icon: Layers },
  { to: '/tech/workspace', zh: '交易工作台', en: 'Workspace', icon: ArrowLeftRight },
  { to: '/tech/contracts', zh: '合同与结算', en: 'Contracts', icon: FileSignature },
  { to: '/tech/org-tasks', zh: '机构任务', en: 'Org Tasks', icon: Layers },
  { to: '/tech/pilot', zh: '中试资源', en: 'Pilot', icon: FlaskConical },
  { to: '/tech/open-license', zh: '开放许可', en: 'Open License', icon: ScrollText },
  { to: '/tech/policies', zh: '政策与机构', en: 'Policy', icon: BookOpen }
]

const ANCHOR_ICONS = {
  'scenario-top': Sparkles,
  'line-upgrade': Factory,
  'lu-diag': Stethoscope,
  suppliers: Building2,
  'tech-patent': FileCheck
}
const sectionAnchors = SCENARIO_SECTION_ANCHORS.map((item) => ({
  ...item,
  icon: ANCHOR_ICONS[item.id] || Sparkles
}))

// 总览项（/scenario）同时兼容旧入口 /tech、/line-upgrade；子页仍按 /tech/* 精确匹配
const OVERVIEW_PATHS = ['/scenario', '/scenario/', '/tech', '/tech/', '/line-upgrade', '/line-upgrade/']
const isScenario = computed(() => OVERVIEW_PATHS.includes(route.path))
const pageItems = computed(() => (isScenario.value ? items.filter((item) => item.to !== '/scenario') : items))

function isActive(item) {
  if (item.to === '/scenario') return OVERVIEW_PATHS.includes(route.path)
  return route.path === item.to || route.path.startsWith(item.to + '/')
}

// ===== 滚动高亮（scroll-spy） =====
const activeSection = ref('scenario-top')
let rafId = 0

function computeActive() {
  if (!isScenario.value) return
  const doc = document.documentElement
  if (window.scrollY <= 8) {
    activeSection.value = 'scenario-top'
    return
  }
  if (window.innerHeight + window.scrollY >= doc.scrollHeight - 2) {
    activeSection.value = SCENARIO_SECTION_IDS[SCENARIO_SECTION_IDS.length - 1]
    return
  }
  const offset = readScenarioAnchorOffset()
  let current = 'scenario-top'
  for (const id of SCENARIO_SECTION_IDS) {
    const el = document.getElementById(id)
    if (!el) continue
    if (el.getBoundingClientRect().top <= offset + 4) current = id
  }
  activeSection.value = current
}

function onScroll() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    computeActive()
    updateFades()
  })
}

// ===== 横向滚动渐隐提示 + active 自动滚入视野 =====
const anchorFade = reactive({ left: false, right: false })
const pageFade = reactive({ left: false, right: false })

function fadeClass(state) {
  return { 'is-fade-left': state.left, 'is-fade-right': state.right }
}

function measureFade(track, state) {
  if (!track) return
  const max = track.scrollWidth - track.clientWidth
  state.left = max > 2 && track.scrollLeft > 2
  state.right = max > 2 && track.scrollLeft < max - 2
}

function updateFades() {
  measureFade(anchorTrack.value, anchorFade)
  measureFade(pageTrack.value, pageFade)
}

// 横向滚动/触控滑动时同步渐隐遮罩（窗口 scroll 监听不会触发 track 内部滚动）
let trackRaf = 0
function onTrackScroll() {
  if (trackRaf) return
  trackRaf = requestAnimationFrame(() => {
    trackRaf = 0
    updateFades()
  })
}

function ensureVisible(track, el) {
  if (!track || !el) return
  const tr = track.getBoundingClientRect()
  const er = el.getBoundingClientRect()
  const pad = 12
  let delta = 0
  if (er.left < tr.left + pad) delta = er.left - (tr.left + pad)
  else if (er.right > tr.right - pad) delta = er.right - (tr.right - pad)
  if (!delta) return
  const reduce = typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  track.scrollTo({ left: track.scrollLeft + delta, behavior: reduce ? 'auto' : 'smooth' })
}

function ensureActiveVisible() {
  nextTick(() => {
    if (isScenario.value && anchorTrack.value) {
      const active = anchorTrack.value.querySelector('.is-active')
      ensureVisible(anchorTrack.value, active)
    }
    if (pageTrack.value) {
      const active = pageTrack.value.querySelector('.is-active')
      ensureVisible(pageTrack.value, active)
    }
    updateFades()
  })
}

// ===== 统一落点偏移：实测「顶栏 + 本导航」高度写入 CSS 变量 =====
function measureSticky() {
  const header = document.querySelector('.header')
  const headerH = header
    ? Math.round(header.getBoundingClientRect().height)
    : (window.innerWidth <= 991 ? 134 : 76)
  const navH = navEl.value ? Math.round(navEl.value.getBoundingClientRect().height) : 0
  const offset = headerH + navH + 16
  // sticky top 与落点偏移同源：登录态/窄屏顶栏高度变化（如 136px）时导航仍紧贴顶栏下沿
  document.documentElement.style.setProperty('--ll-scenario-nav-top', `${headerH}px`)
  document.documentElement.style.setProperty('--ll-scenario-anchor-offset', `${offset}px`)
}

// ===== 分区锚点点击：平滑滚动 + 同步 hash（上锁避免 watch/router 二次滚动抖动） =====
function onAnchorClick(id) {
  const reduce = typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  lockScenarioJump()
  if (id === 'scenario-top') {
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
    activeSection.value = 'scenario-top'
    if (route.hash) router.replace({ path: route.path, query: route.query, hash: '' })
    return
  }
  scrollToScenarioAnchor(id, { smooth: !reduce })
  activeSection.value = id
  if (route.hash !== `#${id}`) {
    router.replace({ path: route.path, query: route.query, hash: `#${id}` })
  }
}

watch(activeSection, () => ensureActiveVisible())
watch(() => route.path, () => nextTick(() => { computeActive(); ensureActiveVisible() }))
watch(() => route.hash, () => nextTick(computeActive))

let resizeObserver = null
onMounted(() => {
  measureSticky()
  computeActive()
  ensureActiveVisible()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', measureSticky, { passive: true })
  if (typeof ResizeObserver === 'function') {
    const header = document.querySelector('.header')
    if (header) {
      resizeObserver = new ResizeObserver(() => measureSticky())
      resizeObserver.observe(header)
    }
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('resize', measureSticky)
  if (resizeObserver) resizeObserver.disconnect()
  if (rafId) cancelAnimationFrame(rafId)
  if (trackRaf) cancelAnimationFrame(trackRaf)
  // 卸载后清除实测偏移，避免残留变量影响其它页面
  document.documentElement.style.removeProperty('--ll-scenario-anchor-offset')
  document.documentElement.style.removeProperty('--ll-scenario-nav-top')
})
</script>

<style scoped>
.tech-nav-item { line-height: 1; }
</style>
