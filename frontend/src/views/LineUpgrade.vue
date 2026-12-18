<template>
  <div class="line-upgrade-page">
    <header class="lu-head">
      <div>
        <span class="lu-eyebrow">LINE UPGRADE SERVICE</span>
        <h1>产线升级服务</h1>
        <p>围绕产线升级、自动化改造、工艺优化与投产陪跑，含生产管理/MES 与制造数字化诊断；平台按业务类型匹配服务商，并由专人全程陪跑；已审核服务商画像与履约信息可在本页查看。</p>
      </div>
      <div class="lu-actions">
        <a-button type="primary" @click="goWorkOrders">我的工单</a-button>
        <a-button @click="scrollToSuppliers">服务商目录</a-button>
        <a-button @click="goTech">技术专利服务</a-button>
      </div>
    </header>

    <section class="lu-types" aria-labelledby="lu-types-title">
      <div class="lu-section-head">
        <span>BUSINESS TYPES</span>
        <h2 id="lu-types-title">业务类型</h2>
      </div>
      <div class="lu-type-grid">
        <div v-for="item in businessTypes" :key="item.value" class="lu-type">
          <b>{{ item.label }}</b>
          <small>{{ item.value }}</small>
        </div>
      </div>
    </section>

    <!-- MANUFACTURING-SERVICES -->
    <section class="lu-diag" aria-labelledby="lu-diag-title">
      <div class="lu-section-head">
        <span>MANUFACTURING SERVICES</span>
        <h2 id="lu-diag-title">生产管理与制造服务（先做诊断）</h2>
        <p class="lu-diag-desc">
          面向中小制造企业的生产管理/MES、计划排产、质量追溯、设备联网与 OEE、供应链协同、碳数据/CBAM 合规辅导等技术服务；平台按业务类型匹配服务商并由专人陪跑，具体范围以现场诊断与合同约定为准。
        </p>
      </div>
      <div class="lu-diag-grid">
        <button
          v-for="item in manufacturingTypes"
          :key="item.value"
          type="button"
          class="lu-diag-card"
          :data-business-type="item.value"
          @click="openConsult(item.value)"
        >
          <b>{{ item.label }}</b>
          <p>{{ item.desc }}</p>
          <span class="lu-diag-cta">先做诊断 →</span>
        </button>
      </div>
    </section>
    <!-- /MANUFACTURING-SERVICES -->

    <HomeTechSolution ref="htsRef" />
    <SupplierDirectorySection @consult="openConsult()" />
  </div>
</template>

<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HomeTechSolution from '../components/techservice/HomeTechSolution.vue'
import SupplierDirectorySection from '../components/techservice/SupplierDirectorySection.vue'
import {
  LINE_UPGRADE_BUSINESS_TYPES,
  MANUFACTURING_SERVICE_TYPES,
  normalizeBusinessTypeCode
} from '../utils/techWorkOrder'

const route = useRoute()
const router = useRouter()
const htsRef = ref(null)
const businessTypes = LINE_UPGRADE_BUSINESS_TYPES
const manufacturingTypes = MANUFACTURING_SERVICE_TYPES

function openConsult(businessType) {
  const code = normalizeBusinessTypeCode(businessType)
  if (typeof htsRef.value?.consult === 'function') {
    return htsRef.value.consult(code || undefined)
  }
  router.push({ path: '/line-upgrade', hash: '#tech-solution' })
  return ''
}

// 从 /tech 卡片进入（/line-upgrade?type=CODE）：自动打开咨询抽屉并预选业务类型；
// 未登录时 consult 跳转登录并携带完整 redirect（含 ?type=），登录回来后再自动打开
function applyTypeFromQuery() {
  const code = normalizeBusinessTypeCode(route.query.type)
  if (!code) return
  const result = openConsult(code)
  if (result === 'login') return
  // 打开后移除 type，避免关闭抽屉后刷新反复弹出；保留其它 query 与 hash
  const { type, ...rest } = route.query
  if (type !== undefined) {
    router.replace({ path: route.path, query: rest, hash: route.hash })
  }
}

function goWorkOrders() {
  router.push({ name: 'tech-work-orders' })
}

function goTech() {
  router.push('/tech')
}

function scrollToSuppliers() {
  const el = document.getElementById('suppliers')
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function scrollToHashSuppliers() {
  if (route.hash !== '#suppliers') return
  nextTick(() => {
    requestAnimationFrame(() => {
      const el = document.getElementById('suppliers')
      if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' })
    })
  })
}

onMounted(() => {
  scrollToHashSuppliers()
  nextTick(applyTypeFromQuery)
})
watch(() => route.query.type, (val) => {
  if (val) nextTick(applyTypeFromQuery)
})
watch(() => route.hash, scrollToHashSuppliers)
</script>

<style scoped>
.line-upgrade-page {
  max-width: 1320px;
  margin: 0 auto;
  padding: 28px 18px 52px;
  color: var(--ll-ink, #13233a);
}
.lu-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 26px 30px;
  border-radius: 22px;
  background: linear-gradient(135deg, #13233a 0%, #1e4f7a 58%, #2c7f9e 100%);
  color: #fff;
}
.lu-eyebrow { font-size: 10px; font-weight: 800; letter-spacing: .18em; color: #c8a45c; }
.lu-head h1 { margin: 8px 0 10px; font-size: clamp(28px, 4vw, 46px); letter-spacing: -.04em; }
.lu-head p { margin: 0; max-width: 680px; font-size: 14px; line-height: 1.75; color: rgba(255,255,255,.76); }
.lu-actions { display: flex; gap: 10px; flex-shrink: 0; }
.lu-types { margin: 22px 0 4px; padding: 20px 24px; border: 1px solid rgba(19,35,58,.08); border-radius: 18px; background: rgba(255,255,255,.8); }
.lu-section-head span { font-size: 9.5px; font-weight: 800; letter-spacing: .16em; color: var(--ll-brand-gold-strong, #80601f); }
.lu-section-head h2 { margin: 5px 0 14px; font-size: 20px; }
.lu-type-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.lu-type { padding: 12px 14px; border-radius: 12px; background: rgba(30,110,184,.06); border: 1px solid rgba(30,110,184,.1); }
.lu-type b { display: block; font-size: 13px; }
.lu-type small { display: block; margin-top: 4px; font-size: 9px; letter-spacing: .06em; color: var(--ll-muted, #64748b); }
.lu-diag { margin: 18px 0 4px; padding: 20px 24px 24px; border: 1px solid rgba(30,110,184,.14); border-radius: 18px; background: linear-gradient(180deg, rgba(242,249,255,.92), rgba(255,255,255,.86)); }
.lu-diag-desc { margin: 0 0 16px; max-width: 900px; font-size: 13px; line-height: 1.75; color: var(--ll-muted, #64748b); }
.lu-diag-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.lu-diag-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 16px 16px 14px;
  border: 1px solid rgba(30,110,184,.14);
  border-radius: 14px;
  background: #fff;
  color: var(--ll-ink, #13233a);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease;
}
.lu-diag-card:hover { transform: translateY(-2px); border-color: rgba(30,110,184,.4); box-shadow: 0 14px 30px -18px rgba(19,35,58,.45); }
.lu-diag-card:focus-visible { outline: 2px solid var(--ll-brand-blue, #1E6EB8); outline-offset: 2px; }
.lu-diag-card b { font-size: 14px; line-height: 1.45; }
.lu-diag-card p { margin: 0; flex: 1; font-size: 12.5px; line-height: 1.65; color: var(--ll-muted, #64748b); }
.lu-diag-cta { font-size: 12px; font-weight: 700; color: var(--ll-brand-blue, #1E6EB8); }
/* 深色模式：诊断区块翻转深底，避免浅底 + 浅色文字不可读（与 techservice.css 暗色覆盖一致） */
[data-theme='dark'] .lu-diag { background: linear-gradient(180deg, rgba(17, 24, 39, .92), rgba(22, 32, 46, .86)); border-color: rgba(255, 255, 255, .08); }
[data-theme='dark'] .lu-diag-card { background: #111827; border-color: rgba(255, 255, 255, .08); color: #e8edf5; box-shadow: none; }
[data-theme='dark'] .lu-diag-card:hover { border-color: rgba(125, 211, 252, .4); box-shadow: none; }
[data-theme='dark'] .lu-diag-desc, [data-theme='dark'] .lu-diag-card p { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .lu-diag-cta { color: #7DD3FC; }
@media (max-width: 900px) {
  .lu-type-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lu-diag-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .lu-head { flex-direction: column; align-items: flex-start; padding: 22px 20px; }
  .lu-type-grid { grid-template-columns: 1fr; }
  .lu-diag { padding: 18px 16px 20px; }
  .lu-diag-grid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .lu-diag-card { transition: none; }
  .lu-diag-card:hover { transform: none; }
}
</style>
