<template>
  <div class="line-upgrade-page">
    <header class="lu-head">
      <div>
        <span class="lu-eyebrow">LINE UPGRADE SERVICE</span>
        <h1>产线升级服务</h1>
        <p>围绕产线升级、自动化改造、工艺优化与投产陪跑，平台按业务类型匹配服务商，并由专人全程陪跑；已审核服务商画像与履约信息可在本页查看。</p>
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

    <HomeTechSolution ref="htsRef" />
    <SupplierDirectorySection @consult="openConsult" />
  </div>
</template>

<script setup>
import { nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HomeTechSolution from '../components/techservice/HomeTechSolution.vue'
import SupplierDirectorySection from '../components/techservice/SupplierDirectorySection.vue'
import { LINE_UPGRADE_BUSINESS_TYPES } from '../utils/techWorkOrder'

const route = useRoute()
const router = useRouter()
const htsRef = ref(null)
const businessTypes = LINE_UPGRADE_BUSINESS_TYPES

function openConsult() {
  if (typeof htsRef.value?.consult === 'function') {
    htsRef.value.consult()
    return
  }
  router.push({ path: '/line-upgrade', hash: '#tech-solution' })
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

onMounted(scrollToHashSuppliers)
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
@media (max-width: 900px) {
  .lu-type-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .lu-head { flex-direction: column; align-items: flex-start; padding: 22px 20px; }
  .lu-type-grid { grid-template-columns: 1fr; }
}
</style>
