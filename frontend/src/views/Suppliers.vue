<template>
  <div class="suppliers-page">
    <header class="sp-head">
      <div class="sp-head-copy">
        <span class="sp-eyebrow">SERVICE PROVIDER DIRECTORY</span>
        <h1>服务商目录</h1>
        <p>
          平台已审核的产线升级服务商：按业务类型、响应/到场 SLA、履约评分与案例公开呈现。
          目录不展示联系方式，需求由平台统一匹配并安排专人陪跑。
        </p>
      </div>
      <div class="sp-head-actions">
        <a-button type="primary" @click="goLineUpgrade">提交产线需求</a-button>
        <a-button @click="goWorkOrders">我的工单</a-button>
      </div>
    </header>

    <section class="sp-filter" aria-label="筛选服务商">
      <label class="sp-search">
        <Search :size="15" :stroke-width="2" aria-hidden="true" />
        <input v-model="keyword" type="search" placeholder="搜索企业名、业务类型或服务标签" aria-label="搜索服务商" />
      </label>
      <div class="sp-chips" role="group" aria-label="按业务类型筛选">
        <button type="button" :class="{ active: !businessType }" @click="businessType = ''">全部</button>
        <button v-for="item in businessTypes" :key="item.value" type="button"
                :class="{ active: businessType === item.value }" @click="businessType = item.value">
          {{ item.label }}
        </button>
      </div>
    </section>

    <div v-if="loading" class="sp-state" role="status">正在加载服务商目录…</div>
    <div v-else-if="error" class="sp-state is-error" role="alert">
      <span>{{ error }}</span>
      <button type="button" @click="load">重新加载</button>
    </div>
    <div v-else-if="filtered.length === 0" class="sp-state">暂无匹配的服务商，换个业务类型或关键词试试。</div>

    <section v-else class="sp-grid" aria-label="服务商列表">
      <article v-for="supplier in filtered" :key="supplier.merId" class="sp-card">
        <div class="sp-card-head">
          <div class="sp-title">
            <b>{{ supplier.enterpriseName }}</b>
            <small v-if="supplier.industry">{{ supplier.industry }}</small>
          </div>
          <span class="sp-rating" :aria-label="`履约评分 ${formatRating(supplier.serviceRating)}`">
            <Star :size="14" :stroke-width="2.2" aria-hidden="true" />
            {{ formatRating(supplier.serviceRating) }}
          </span>
        </div>

        <div v-if="supplier.serviceBusinessTypes?.length" class="sp-types">
          <a-tag v-for="code in supplier.serviceBusinessTypes" :key="code" color="blue">
            {{ businessTypeLabel(code) }}
          </a-tag>
        </div>
        <p v-else class="sp-unconfigured">服务画像完善中，平台可按需求人工匹配</p>

        <p v-if="supplier.serviceTags?.length" class="sp-tags">
          标签：{{ supplier.serviceTags.join(' · ') }}
        </p>

        <dl class="sp-sla">
          <div>
            <dt><Clock3 :size="13" aria-hidden="true" />响应</dt>
            <dd>{{ hours(supplier.slaResponseHours) }}</dd>
          </div>
          <div>
            <dt><MapPin :size="13" aria-hidden="true" />到场</dt>
            <dd>{{ hours(supplier.slaOnsiteHours) }}</dd>
          </div>
          <div>
            <dt><CalendarCheck2 :size="13" aria-hidden="true" />验收</dt>
            <dd>{{ days(supplier.slaAcceptanceDays) }}</dd>
          </div>
        </dl>

        <footer class="sp-card-foot">
          <span>累计案例 {{ supplier.caseCount || 0 }}</span>
          <span class="sp-verified">平台审核通过</span>
        </footer>
      </article>
    </section>

    <p class="sp-note">
      目录仅展示服务能力与履约画像，不构成成交承诺；具体服务范围、SLA 与费用以双方合同约定为准。
    </p>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Search, Star, Clock3, MapPin, CalendarCheck2 } from 'lucide-vue-next'
import { supplierApi } from '../api'
import { LINE_UPGRADE_BUSINESS_TYPES, businessTypeLabel } from '../utils/techWorkOrder'

const router = useRouter()
const businessTypes = LINE_UPGRADE_BUSINESS_TYPES
const suppliers = ref([])
const loading = ref(true)
const error = ref('')
const keyword = ref('')
const businessType = ref('')

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return suppliers.value.filter((supplier) => {
    const types = supplier.serviceBusinessTypes || []
    if (businessType.value && !types.includes(businessType.value)) return false
    if (!kw) return true
    const haystack = [
      supplier.enterpriseName,
      ...(supplier.serviceTags || []),
      ...types,
      ...types.map((code) => businessTypeLabel(code))
    ].join(' ').toLowerCase()
    return haystack.includes(kw)
  })
})

function hours(value) {
  return value === null || value === undefined ? '—' : `≤ ${value}h`
}
function days(value) {
  return value === null || value === undefined ? '—' : `≤ ${value}天`
}
function formatRating(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number.toFixed(2) : '5.00'
}
function goLineUpgrade() {
  router.push('/line-upgrade')
}
function goWorkOrders() {
  router.push({ name: 'tech-work-orders' })
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    suppliers.value = (await supplierApi.publicList()) || []
  } catch (e) {
    error.value = e?.bizBody?.message || '服务商目录加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.suppliers-page {
  max-width: 1320px;
  margin: 0 auto;
  padding: 28px 18px 52px;
  color: var(--ll-ink, #13233a);
}
.sp-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding: 26px 30px;
  border-radius: 22px;
  background: linear-gradient(135deg, #13233a 0%, #1e4f7a 58%, #2c7f9e 100%);
  color: #fff;
}
.sp-eyebrow { font-size: 10px; font-weight: 800; letter-spacing: .18em; color: #c8a45c; }
.sp-head h1 { margin: 8px 0 10px; font-size: clamp(28px, 4vw, 46px); letter-spacing: -.04em; }
.sp-head p { margin: 0; max-width: 760px; font-size: 14px; line-height: 1.75; color: rgba(255,255,255,.76); }
.sp-head-actions { display: flex; gap: 10px; flex-shrink: 0; }
.sp-filter {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  margin: 22px 0 16px;
  padding: 16px 18px;
  border: 1px solid rgba(19,35,58,.08);
  border-radius: 16px;
  background: rgba(255,255,255,.86);
}
.sp-search {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 280px;
  flex: 1 1 300px;
  padding: 8px 12px;
  border: 1px solid rgba(19,35,58,.14);
  border-radius: 10px;
  background: #fff;
  color: var(--ll-muted, #64748b);
}
.sp-search input {
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  color: var(--ll-ink, #13233a);
}
.sp-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sp-chips button {
  padding: 6px 11px;
  border: 1px solid rgba(30,110,184,.16);
  border-radius: 999px;
  background: rgba(30,110,184,.05);
  color: #1e4f7a;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.sp-chips button.active { background: #1e6eb8; border-color: #1e6eb8; color: #fff; }
.sp-state {
  padding: 48px 20px;
  border: 1px dashed rgba(19,35,58,.16);
  border-radius: 16px;
  background: rgba(255,255,255,.7);
  color: var(--ll-muted, #64748b);
  text-align: center;
}
.sp-state.is-error { color: #a3322a; }
.sp-state button {
  margin-left: 10px;
  border: 0;
  background: transparent;
  color: #1e6eb8;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}
.sp-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.sp-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border: 1px solid rgba(19,35,58,.08);
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 10px 24px rgba(19,35,58,.05);
}
.sp-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.sp-title b { display: block; font-size: 15px; line-height: 1.4; }
.sp-title small { display: block; margin-top: 3px; color: var(--ll-muted, #64748b); font-size: 11px; }
.sp-rating {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(200,164,92,.13);
  color: #80601f;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.sp-types { display: flex; flex-wrap: wrap; gap: 6px; }
.sp-unconfigured { margin: 0; color: var(--ll-muted, #64748b); font-size: 12px; }
.sp-tags { margin: 0; color: #475569; font-size: 12px; line-height: 1.6; }
.sp-sla {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 10px 0 0;
  border-top: 1px dashed rgba(19,35,58,.1);
}
.sp-sla div { min-width: 0; }
.sp-sla dt {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ll-muted, #64748b);
  font-size: 11px;
}
.sp-sla dd { margin: 3px 0 0; font-size: 13px; font-weight: 700; }
.sp-card-foot {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid rgba(19,35,58,.06);
  color: var(--ll-muted, #64748b);
  font-size: 11px;
}
.sp-verified { color: #0f7b5f; font-weight: 700; }
.sp-note { margin: 18px 2px 0; color: var(--ll-muted, #64748b); font-size: 11px; line-height: 1.7; }
@media (max-width: 1000px) {
  .sp-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .sp-head { flex-direction: column; align-items: flex-start; padding: 22px 20px; }
  .sp-grid { grid-template-columns: 1fr; }
  .sp-search { min-width: 0; }
}
</style>
