<template>
  <div class="agri-page">
    <!-- 头部横幅 -->
    <section class="agri-hero" data-reveal="blur-up">
      <div class="agri-hero-grid" aria-hidden="true"></div>
      <div class="agri-hero-copy">
        <span class="tech-eyebrow">AGRICULTURE · 助农产品</span>
        <h1>{{ isEn ? 'Agricultural assistance: helping farmers find a route for unsold produce' : '助农产品：帮农民把滞销农产品找到出路' }}</h1>
        <p>
          {{ isEn
            ? 'We connect unsold agricultural produce with buyers, channels and services — from production-sales matching and cold-chain logistics to e-commerce, branding and live sales — so farmers are not left holding the harvest.'
            : '连接滞销农产品与采购方、渠道与助农服务——从产销对接、冷链物流到电商渠道、品牌包装与直播带货，帮农户把收成变成销路，不让好产品滞在产地' }}
        </p>
        <div class="agri-hero-actions">
          <button type="button" class="tech-btn tech-btn-primary" @click="scrollTo('products')">
            {{ isEn ? 'Browse unsold produce' : '浏览滞销农产品' }}
          </button>
          <button type="button" class="tech-btn tech-btn-ghost" @click="scrollTo('help')">
            {{ isEn ? 'Submit a help request' : '发布滞销求助' }}
          </button>
        </div>
        <div class="agri-hero-stats">
          <div v-for="s in heroStats" :key="s.label" class="tech-hero-stat">
            <b class="tech-num"><NumberTicker :value="s.value" /><span v-if="s.suffix" class="tech-num-suffix">{{ s.suffix }}</span></b>
            <span>{{ s.label }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 滞销农产品专区 -->
    <section id="products" class="tech-section" ref="productsRef">
      <TechSectionHead
        eyebrow="UNSOLD PRODUCE"
        :title="isEn ? 'Unsold agricultural produce' : '滞销农产品'"
        :desc="isEn
          ? 'Produce published by farmers and cooperatives that still needs a buyer or channel. Browse by category or region; contact us to connect.'
          : '由农户与合作社发布的、仍待对接的农产品。可按品类或产地筛选，联系平台对接采购与渠道'"
      >
        <template #action>
          <SegmentedControl v-model="productCategory" :options="productCategoryOptions" :aria-label="isEn ? 'Category' : '品类'" />
        </template>
      </TechSectionHead>
      <a-spin :spinning="productsLoading">
        <div v-if="products.length" class="tech-grid">
          <article v-for="p in products" :key="p.productId" class="tech-card agri-card">
            <div class="tech-card-top">
              <span class="tech-chip indigo">{{ p.category || (isEn ? 'Produce' : '农产品') }}</span>
              <span class="tech-chip">{{ p.region || (isEn ? 'Region' : '产地') }}</span>
            </div>
            <h3>{{ p.name }}</h3>
            <p>{{ p.description }}</p>
            <div class="tech-card-meta">
              <span v-if="p.quantity">{{ p.quantity }}<small v-if="p.unit"> {{ p.unit }}</small></span>
            </div>
            <div class="tech-card-foot">
              <span class="tech-muted">{{ isEn ? 'In stock, awaiting matching' : '在架待对接' }}</span>
              <button type="button" class="tech-btn tech-btn-primary tech-btn-sm" @click="openConsult('PURCHASE', p.productId, p.name)">
                {{ isEn ? 'Connect to buy →' : '对接采购 →' }}
              </button>
            </div>
          </article>
        </div>
        <div v-else-if="!productsLoading" class="tech-empty">
          <b>{{ isEn ? 'No unsold produce published yet' : '暂无已发布的滞销农产品' }}</b>
          <span>{{ isEn ? 'Farmers and cooperatives can publish produce for matching.' : '农户与合作社可发布农产品参与对接' }}</span>
        </div>
      </a-spin>
    </section>

    <!-- 助农服务 -->
    <section class="tech-section">
      <TechSectionHead
        eyebrow="ASSISTANCE SERVICES"
        :title="isEn ? 'Assistance services' : '助农服务'"
        :desc="isEn
          ? 'A full set of services to help produce move from the field to the buyer: matching, cold chain, e-commerce, branding, live sales and policy filing.'
          : '从产地到销路的一整套助农能力：产销对接、冷链物流、电商渠道、品牌包装、直播带货与政策申报'"
      />
      <div class="tech-grid">
        <article v-for="s in services" :key="s.serviceId" class="tech-card agri-service-card">
          <div class="tech-card-top"><span class="tech-chip cyan">{{ s.category || (isEn ? 'Service' : '服务') }}</span></div>
          <h3>{{ s.name }}</h3>
          <p>{{ s.description }}</p>
        </article>
      </div>
    </section>

    <!-- 助农政策 -->
    <section class="tech-section">
      <TechSectionHead
        eyebrow="POLICY LANDSCAPE"
        :title="isEn ? 'Policies we align with' : '助农政策'"
        :desc="isEn
          ? 'Policy references are listed for context. Alignment with any policy does not imply government endorsement of the platform.'
          : '政策条目仅作业务对齐与申报参考；对接政策不代表政府对本平台的认定或背书'"
      />
      <div class="tech-grid">
        <a
          v-for="p in policies" :key="p.policyId"
          class="tech-card tech-policy-card"
          :href="p.url || undefined" target="_blank" rel="noopener noreferrer"
        >
          <div class="tech-card-top">
            <span class="tech-chip indigo">{{ p.category || (isEn ? 'Policy' : '政策') }}</span>
            <span class="tech-chip">{{ p.region || (isEn ? 'National' : '全国') }}</span>
          </div>
          <h3>{{ p.title }}</h3>
          <p>{{ p.summary }}</p>
          <div class="tech-card-foot">
            <span class="tech-muted">{{ p.issuer }}</span>
            <span v-if="p.url" class="tech-link">{{ isEn ? 'Official source ↗' : '政策原文 ↗' }}</span>
          </div>
        </a>
      </div>
    </section>

    <!-- 发布滞销求助 -->
    <section id="help" class="tech-section" ref="helpRef">
      <TechSectionHead
        eyebrow="HELP REQUEST"
        :title="isEn ? 'Submit a help request' : '发布滞销求助'"
        :desc="isEn
          ? 'Whether you are a buyer looking for produce or a farmer with unsold harvest, submit a request and the platform will follow up on matching.'
          : '无论是寻找货源的采购方，还是手握滞销收成的农户，提交申请后由平台跟进对接'"
      />
      <div class="agri-form-card tech-card">
        <a-form layout="vertical" @submit.prevent="submitConsult">
          <a-form-item :label="isEn ? 'Request type' : '申请类型'">
            <a-radio-group v-model:value="form.type">
              <a-radio value="PURCHASE">{{ isEn ? 'Purchase matching' : '采购对接' }}</a-radio>
              <a-radio value="HELP">{{ isEn ? 'Unsold produce help' : '滞销求助' }}</a-radio>
            </a-radio-group>
          </a-form-item>
          <a-form-item :label="isEn ? 'Related produce (optional)' : '关联农产品（选填）'">
            <a-select v-model:value="form.productId" :placeholder="isEn ? 'Select unsold produce' : '选择滞销农产品'" allow-clear>
              <a-select-option v-for="p in products" :key="p.productId" :value="p.productId">{{ p.name }}</a-select-option>
            </a-select>
          </a-form-item>
          <a-form-item :label="isEn ? 'Title' : '标题'">
            <a-input v-model:value="form.title" :maxlength="200" show-count :placeholder="isEn ? 'Briefly describe your need' : '简要说明需求'" />
          </a-form-item>
          <a-form-item :label="isEn ? 'Description' : '详情'">
            <a-textarea v-model:value="form.description" :maxlength="2000" show-count :rows="4"
              :placeholder="isEn ? 'Describe the produce or purchase need' : '描述农产品或采购需求'" />
          </a-form-item>
          <div class="agri-form-row">
            <a-form-item :label="isEn ? 'Contact name' : '联系人'" class="agri-form-col">
              <a-input v-model:value="form.contactName" :maxlength="60" />
            </a-form-item>
            <a-form-item :label="isEn ? 'Contact phone' : '联系电话'" class="agri-form-col">
              <a-input v-model:value="form.contactPhone" :maxlength="40" />
            </a-form-item>
          </div>
          <div class="agri-form-actions">
            <a-button type="primary" html-type="submit" :loading="submitting" :disabled="submitting">
              {{ isEn ? 'Submit request' : '提交申请' }}
            </a-button>
            <span v-if="submitMsg" class="agri-form-msg">{{ submitMsg }}</span>
          </div>
        </a-form>
      </div>
    </section>

    <!-- 对接申请入口（登录后） -->
    <section class="tech-section">
      <TechSectionHead
        eyebrow="MY REQUESTS"
        :title="isEn ? 'My assistance requests' : '我的助农申请'"
        :desc="isEn ? 'Track the assistance requests you have submitted.' : '查看你已提交的助农对接申请及跟进状态。'"
      />
      <a-spin :spinning="myLoading">
        <div v-if="myConsults.length" class="tech-grid">
          <article v-for="c in myConsults" :key="c.consultId" class="tech-card">
            <div class="tech-card-top">
              <span class="tech-chip" :class="c.type === 'HELP' ? 'amber' : 'green'">
                {{ isEn ? (c.type === 'HELP' ? 'Help' : 'Purchase') : (c.type === 'HELP' ? '滞销求助' : '采购对接') }}
              </span>
              <span class="tech-chip">{{ statusLabel(c.status) }}</span>
            </div>
            <h3>{{ c.title || c.consultNo }}</h3>
            <p>{{ c.description }}</p>
            <div class="tech-card-meta"><span>{{ c.consultNo }}</span></div>
          </article>
        </div>
        <div v-else-if="!myLoading" class="tech-empty">
          <b>{{ isEn ? 'No requests yet' : '暂无申请记录' }}</b>
          <span>{{ isEn ? 'Submit a request above to get started.' : '在上方提交申请后可在此查看' }}</span>
        </div>
      </a-spin>
    </section>

    <!-- 对接申请抽屉 -->
    <a-drawer v-model:open="formOpen" :title="isEn ? 'Connect to buy' : '对接采购'" :width="520" placement="right" destroy-on-close>
      <a-form layout="vertical" @submit.prevent="submitConsult(presetProduct)">
        <a-form-item :label="isEn ? 'Related produce' : '关联农产品'">
          <a-input :value="presetProduct?.name || ''" disabled />
        </a-form-item>
        <a-form-item :label="isEn ? 'Title' : '标题'">
          <a-input v-model:value="form.title" :maxlength="200" show-count />
        </a-form-item>
        <a-form-item :label="isEn ? 'Description' : '详情'">
          <a-textarea v-model:value="form.description" :maxlength="2000" show-count :rows="4" />
        </a-form-item>
        <div class="agri-form-row">
          <a-form-item :label="isEn ? 'Contact name' : '联系人'" class="agri-form-col">
            <a-input v-model:value="form.contactName" :maxlength="60" />
          </a-form-item>
          <a-form-item :label="isEn ? 'Contact phone' : '联系电话'" class="agri-form-col">
            <a-input v-model:value="form.contactPhone" :maxlength="40" />
          </a-form-item>
        </div>
        <div class="agri-form-actions">
          <a-button type="primary" html-type="submit" :loading="submitting" :disabled="submitting">
            {{ isEn ? 'Submit request' : '提交申请' }}
          </a-button>
        </div>
      </a-form>
    </a-drawer>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { agriApi } from '../api'
import { useTechLang } from '../utils/techLang'
import { useUserStore } from '../store/user'
import TechSectionHead from '../components/techservice/TechSectionHead.vue'
import SegmentedControl from '../components/ui/SegmentedControl.vue'
import NumberTicker from '../components/ui/NumberTicker.vue'

const { isEn } = useTechLang()
const user = useUserStore()

const products = ref([])
const services = ref([])
const policies = ref([])
const stats = ref({})
const productsLoading = ref(false)
const myLoading = ref(false)
const myConsults = ref([])

const productCategory = ref('')
const productCategoryOptions = computed(() => [
  { label: isEn.value ? 'All' : '全部', value: '' },
  { label: isEn.value ? 'Fruit' : '水果', value: '水果' },
  { label: isEn.value ? 'Vegetables' : '蔬菜', value: '蔬菜' }
])

const heroStats = computed(() => [
  { label: isEn.value ? 'Unsold produce' : '滞销农产品', value: Number(stats.value.products || 0) },
  { label: isEn.value ? 'Assistance services' : '助农服务', value: Number(stats.value.services || 0) },
  { label: isEn.value ? 'Policies' : '助农政策', value: Number(stats.value.policies || 0) }
])

const formOpen = ref(false)
const presetProduct = ref(null)
const submitting = ref(false)
const submitMsg = ref('')
const form = reactive({
  type: 'PURCHASE',
  productId: undefined,
  title: '',
  description: '',
  contactName: '',
  contactPhone: ''
})

const STATUS_LABELS = {
  SUBMITTED: { zh: '已提交', en: 'Submitted' },
  REVIEWING: { zh: '平台审核中', en: 'Under review' },
  DISPATCHED: { zh: '已对接', en: 'Matched' },
  IN_PROGRESS: { zh: '对接中', en: 'In progress' },
  ACCEPTED: { zh: '已完成', en: 'Completed' },
  REJECTED: { zh: '已驳回', en: 'Rejected' },
  CANCELLED: { zh: '已取消', en: 'Cancelled' }
}
const statusLabel = (status) => {
  const entry = STATUS_LABELS[status]
  return entry ? (isEn.value ? entry.en : entry.zh) : status
}

async function loadOverview() {
  productsLoading.value = true
  try {
    const data = await agriApi.overview()
    if (data) {
      stats.value = data.stats || {}
      services.value = data.services || []
      policies.value = data.policies || []
      // 品类筛选前先取全部在架农产品（overview 只给精选，这里按品类拉全量）
      await loadProducts()
      return
    }
  } catch (e) {
    // 忽略，保持空态
  } finally {
    productsLoading.value = false
  }
  await loadProducts()
}

async function loadProducts() {
  productsLoading.value = true
  try {
    const data = await agriApi.products({ page: 1, size: 12, category: productCategory.value || undefined })
    if (data) {
      products.value = data.records || []
    }
  } catch (e) {
    products.value = []
  } finally {
    productsLoading.value = false
  }
}

async function loadMyConsults() {
  // 仅登录用户加载本人申请；未登录时跳过（接口 silent，401 不会跳登录）
  if (!user.logged) {
    myConsults.value = []
    myLoading.value = false
    return
  }
  myLoading.value = true
  try {
    const data = await agriApi.myConsults()
    myConsults.value = data || []
  } catch (e) {
    myConsults.value = []
  } finally {
    myLoading.value = false
  }
}

function scrollTo(id) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function openConsult(type, productId, name) {
  form.type = type
  form.productId = productId
  form.title = name ? `对接：${name}` : ''
  form.description = ''
  form.contactName = ''
  form.contactPhone = ''
  presetProduct.value = productId ? { productId, name } : null
  formOpen.value = true
}

async function submitConsult(preset) {
  if (submitting.value) return
  submitting.value = true
  submitMsg.value = ''
  try {
    const payload = {
      type: form.type,
      productId: form.productId,
      title: form.title,
      description: form.description,
      contactName: form.contactName,
      contactPhone: form.contactPhone
    }
    await agriApi.submitConsult(payload)
    message.success(isEn.value ? 'Request submitted' : '申请已提交')
    submitMsg.value = isEn.value ? 'Submitted' : '已提交'
    formOpen.value = false
    form.title = ''
    form.description = ''
    form.contactName = ''
    form.contactPhone = ''
    form.productId = undefined
    await loadMyConsults()
  } catch (e) {
    message.error(e?.message || (isEn.value ? 'Submit failed' : '提交失败'))
  } finally {
    submitting.value = false
  }
}

// 品类切换时重新拉取农产品
watch(productCategory, () => loadProducts())

onMounted(() => {
  loadOverview()
  loadMyConsults()
})
</script>

<style scoped>
.agri-page { min-height: 60vh; }
.agri-hero {
  position: relative;
  overflow: hidden;
  margin-bottom: 16px;
  padding: clamp(28px, 4vw, 52px);
  border-radius: 36px;
  background:
    radial-gradient(80% 120% at 100% 0%, rgba(34, 197, 94, 0.16) 0%, transparent 60%),
    linear-gradient(135deg, #F2FBF4 0%, #E8F7EE 50%, #F4FBF7 100%);
  border: 1px solid #CDEED8;
}
.agri-hero-grid { position: absolute; inset: 0; pointer-events: none; opacity: 0.5; }
.agri-hero-copy { position: relative; max-width: 900px; }
.agri-hero h1 { margin: 10px 0 10px; font-size: clamp(26px, 3.4vw, 40px); letter-spacing: -0.03em; }
.agri-hero-copy > p { margin: 0; max-width: 720px; color: var(--ll-muted, #64748B); font-size: 14px; line-height: 1.75; }
.agri-hero-actions { display: flex; gap: 10px; margin-top: 18px; flex-wrap: wrap; }
.agri-hero-stats { display: flex; gap: 10px; margin-top: 22px; flex-wrap: wrap; }
.agri-hero-stat { display: flex; flex-direction: column; padding: 10px 14px; border-radius: 16px; background: rgba(255, 255, 255, 0.7); border: 1px solid rgba(34, 197, 94, 0.2); min-width: 120px; }
.agri-hero-stat b { font-size: 22px; }
.agri-hero-stat span { font-size: 12px; color: var(--ll-muted, #64748B); }

.agri-card h3 { font-size: 15px; }
.agri-service-card h3 { font-size: 15px; }
.agri-form-card { max-width: 720px; }
.agri-form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.agri-form-col { margin-bottom: 0; }
.agri-form-actions { display: flex; align-items: center; gap: 12px; margin-top: 8px; }
.agri-form-msg { font-size: 13px; color: var(--ll-primary, #1E6EB8); }

@media (max-width: 640px) {
  .agri-hero { padding: 24px 18px; border-radius: 24px; }
  .agri-form-row { grid-template-columns: 1fr; }
  .agri-hero-stat { min-width: 0; flex: 1 1 30%; }
}
</style>
