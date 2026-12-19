<template>
  <section id="suppliers" class="supplier-directory" aria-labelledby="suppliers-title">
    <header class="sd-head">
      <div class="sd-head-copy">
        <span class="sd-eyebrow">SERVICE PROVIDER DIRECTORY</span>
        <h2 id="suppliers-title">服务商目录</h2>
        <p>平台已审核的产线升级服务商：按业务类型、响应/到场 SLA、履约评分与案例公开呈现。目录不展示联系方式，需求由平台统一匹配并安排专人陪跑。</p>
      </div>
      <a-button type="primary" class="sd-cta" @click="emit('consult')">提交产线需求</a-button>
    </header>

    <div class="sd-filter" aria-label="筛选服务商">
      <label class="sd-search">
        <Search :size="15" :stroke-width="2" aria-hidden="true" />
        <input v-model="keyword" type="search" placeholder="搜索企业名、业务类型或服务标签" aria-label="搜索服务商" />
      </label>
      <div class="sd-chips" role="group" aria-label="按业务类型筛选">
        <button type="button" :class="{ active: !businessType }" @click="businessType = ''">全部</button>
        <button v-for="item in businessTypes" :key="item.value" type="button"
                :class="{ active: businessType === item.value }" @click="businessType = item.value">
          {{ item.label }}
        </button>
      </div>
    </div>

    <div v-if="loading" class="sd-state" role="status">正在加载服务商目录…</div>
    <div v-else-if="error" class="sd-state is-error" role="alert">
      <span>{{ error }}</span>
      <button type="button" @click="load">重新加载</button>
    </div>
    <div v-else-if="filtered.length === 0" class="sd-state">暂无匹配的服务商，换个业务类型或关键词试试。</div>

    <div v-else class="sd-grid" aria-label="服务商列表">
      <article v-for="supplier in filtered" :key="supplier.merId" class="sd-card">
        <div class="sd-card-head">
          <div class="sd-title">
            <b>{{ supplier.enterpriseName }}</b>
            <small v-if="supplier.industry">{{ supplier.industry }}</small>
          </div>
          <span class="sd-rating" :aria-label="`履约评分 ${formatRating(supplier.serviceRating)}`">
            <Star :size="14" :stroke-width="2.2" aria-hidden="true" />
            {{ formatRating(supplier.serviceRating) }}
          </span>
        </div>

        <div v-if="supplier.serviceBusinessTypes?.length" class="sd-types">
          <a-tag v-for="code in supplier.serviceBusinessTypes" :key="code" color="blue">
            {{ businessTypeLabel(code) }}
          </a-tag>
        </div>
        <p v-else class="sd-unconfigured">服务画像完善中，平台可按需求人工匹配</p>

        <p v-if="supplier.serviceTags?.length" class="sd-tags">
          标签：{{ supplier.serviceTags.join(' · ') }}
        </p>

        <dl class="sd-sla">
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

        <footer class="sd-card-foot">
          <span>累计案例 {{ supplier.caseCount || 0 }}</span>
          <span class="sd-verified">平台审核通过</span>
        </footer>
      </article>
    </div>

    <p class="sd-note">目录仅展示服务能力与履约画像，不构成成交承诺；具体服务范围、SLA 与费用以双方合同约定为准。</p>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { Search, Star, Clock3, MapPin, CalendarCheck2 } from 'lucide-vue-next'
import { supplierApi } from '../../api'
import { LINE_UPGRADE_BUSINESS_TYPES, businessTypeLabel } from '../../utils/techWorkOrder'

const emit = defineEmits(['consult'])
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
.supplier-directory {
  position: relative;
  margin: 12px 0 4px;
  padding: 18px 20px;
  border-radius: 24px;
  background: linear-gradient(155deg, #F6FBFF 0%, #E9F4FE 55%, #F8FCFF 100%);
  border: 1px solid rgba(30, 110, 184, 0.14);
  scroll-margin-top: var(--ll-scenario-anchor-offset, 188px);
  color: var(--ll-ink, #13233a);
}
.sd-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 10px; }
.sd-head-copy { min-width: 0; }
.sd-cta { flex-shrink: 0; }
.sd-eyebrow { display: block; margin-bottom: 4px; font-size: 10px; font-weight: 700; letter-spacing: .14em; color: var(--ll-muted, #64748b); }
.sd-head h2 { margin: 0 0 6px; font-size: 20px; letter-spacing: -.02em; color: var(--ll-ink, #0F172A); }
.sd-head p { margin: 0; max-width: 820px; font-size: 12.5px; line-height: 1.65; color: var(--ll-muted, #64748b); }
.sd-filter {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 10px;
  padding: 10px 12px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  border-radius: 16px;
  background: linear-gradient(160deg, #FFFFFF 0%, #F4FAFF 100%);
}
.sd-search {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 240px;
  flex: 1 1 260px;
  padding: 7px 10px;
  border: 1px solid rgba(19,35,58,.14);
  border-radius: 10px;
  background: #fff;
  color: var(--ll-muted, #64748b);
}
.sd-search input {
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  color: var(--ll-ink, #13233a);
}
.sd-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sd-chips button {
  padding: 5px 10px;
  border: 1px solid rgba(30,110,184,.16);
  border-radius: 999px;
  background: rgba(30,110,184,.05);
  color: #1e4f7a;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.sd-chips button.active { background: #1e6eb8; border-color: #1e6eb8; color: #fff; }
.sd-state {
  padding: 44px 20px;
  border: 1px dashed rgba(19,35,58,.16);
  border-radius: 16px;
  background: rgba(255,255,255,.7);
  color: var(--ll-muted, #64748b);
  text-align: center;
}
.sd-state.is-error { color: #a3322a; }
.sd-state button {
  margin-left: 10px;
  border: 0;
  background: transparent;
  color: #1e6eb8;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}
.sd-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.sd-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  border-radius: 20px;
  background: linear-gradient(165deg, #FFFFFF 0%, #F4FAFF 100%);
  box-shadow: 0 12px 30px -22px rgba(30, 110, 184, 0.34);
}
.sd-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.sd-title b { display: block; font-size: 15px; line-height: 1.4; }
.sd-title small { display: block; margin-top: 3px; color: var(--ll-muted, #64748b); font-size: 11px; }
.sd-rating {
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
.sd-types { display: flex; flex-wrap: wrap; gap: 6px; }
.sd-unconfigured { margin: 0; color: var(--ll-muted, #64748b); font-size: 12px; }
.sd-tags { margin: 0; color: #475569; font-size: 12px; line-height: 1.6; }
.sd-sla {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin: 0;
  padding: 8px 0 0;
  border-top: 1px dashed rgba(19,35,58,.1);
}
.sd-sla div { min-width: 0; }
.sd-sla dt {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ll-muted, #64748b);
  font-size: 11px;
}
.sd-sla dd { margin: 3px 0 0; font-size: 13px; font-weight: 700; }
.sd-card-foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid rgba(19,35,58,.06);
  color: var(--ll-muted, #64748b);
  font-size: 11px;
}
.sd-verified { color: #0f7b5f; font-weight: 700; }
.sd-note { margin: 10px 2px 0; color: var(--ll-muted, #64748b); font-size: 11px; line-height: 1.65; }
/* 深色模式：目录卡片/筛选条翻转深底（B 端主题完整覆盖） */
[data-theme='dark'] .supplier-directory { background: linear-gradient(155deg, #111827 0%, #16202e 100%); border-color: rgba(255,255,255,.08); }
[data-theme='dark'] .sd-filter { background: linear-gradient(160deg, #111827, #141e30); border-color: rgba(255,255,255,.08); }
[data-theme='dark'] .sd-search { background: #0d1420; border-color: rgba(255,255,255,.12); }
[data-theme='dark'] .sd-card { background: linear-gradient(165deg, #111827, #141e30); border-color: rgba(255,255,255,.08); box-shadow: none; }
[data-theme='dark'] .sd-head h2 { color: #e8edf5; }
[data-theme='dark'] .sd-title b { color: #e8edf5; }
[data-theme='dark'] .sd-tags { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .sd-sla { border-top-color: rgba(255,255,255,.1); }
[data-theme='dark'] .sd-card-foot { border-top-color: rgba(255,255,255,.08); }
[data-theme='dark'] .sd-rating { background: rgba(245, 158, 11, .18); color: #fbbf24; }
[data-theme='dark'] .sd-verified { color: #34d399; }
[data-theme='dark'] .sd-chips button { background: rgba(111, 177, 228, .12); border-color: rgba(125, 211, 252, .28); color: #bae6fd; }
[data-theme='dark'] .sd-chips button.active { background: #1e6eb8; border-color: #1e6eb8; color: #fff; }
[data-theme='dark'] .sd-state { background: rgba(255, 255, 255, .04); border-color: rgba(255, 255, 255, .16); }
@media (max-width: 1200px) {
  .sd-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 1000px) {
  .sd-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .supplier-directory { padding: 14px 12px; border-radius: 18px; }
  .sd-head { flex-direction: column; align-items: flex-start; }
  .sd-cta { min-height: 44px; }
  .sd-grid { grid-template-columns: 1fr; gap: 8px; }
  .sd-search { min-width: 0; }
  .sd-filter { padding: 8px 10px; gap: 8px; }
  .sd-card { padding: 12px; gap: 6px; }
  .sd-chips { gap: 6px; }
  .sd-chips button { min-height: 36px; }
}
</style>
