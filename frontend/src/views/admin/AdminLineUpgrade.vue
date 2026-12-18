<template>
  <div class="admin-line-upgrade">
    <div class="page-head">
      <div>
        <div class="eyebrow">LINE UPGRADE · DISPATCH</div>
        <h2>产线工单与派单</h2>
        <p class="lead">按业务类型查看客户产线升级需求，为工单匹配服务商与陪跑专人，并持续跟进交付状态。</p>
      </div>
      <a-button :loading="loading || supplierLoading" @click="refreshCurrent">刷新数据</a-button>
    </div>

    <a-tabs v-model:activeKey="activeTab" class="lu-tabs" @change="onTabChange">
      <a-tab-pane key="orders" tab="工单与派单">
        <a-card :bordered="false" class="card">
          <div class="toolbar">
            <a-select v-model:value="businessType" allow-clear placeholder="全部业务类型"
                      :options="businessTypeOptions" style="width: 210px" @change="loadList" />
            <a-select v-model:value="status" allow-clear placeholder="全部状态"
                      :options="statusOptions" style="width: 160px" @change="loadList" />
            <span class="toolbar-hint">共 {{ orders.length }} 条</span>
          </div>
          <a-table :columns="columns" :data-source="orders" :loading="loading" row-key="orderId"
                   :pagination="false" size="small">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'businessType'">
                <a-tag color="blue">{{ record.businessTypeLabel || businessTypeLabel(record.businessType) }}</a-tag>
              </template>
              <template v-else-if="column.key === 'status'">
                <a-tag :color="statusColor(record.status)">{{ record.statusLabel || lineUpgradeStatusLabel(record.status) }}</a-tag>
              </template>
              <template v-else-if="column.key === 'provider'">
                {{ record.providerName || record.assigneeName || '待匹配' }}
              </template>
              <template v-else-if="column.key === 'escort'">
                {{ record.escortName || '待安排' }}
              </template>
              <template v-else-if="column.key === 'action'">
                <a-button type="link" size="small" @click="openDetail(record)">详情</a-button>
                <a-button v-if="canDispatch(record)" type="link" size="small" @click="openDispatch(record)">派单</a-button>
                <a-button v-if="statusAction(record)" type="link" size="small"
                          :loading="advancing === record.orderId"
                          @click="advance(record, statusAction(record).status)">
                  {{ statusAction(record).label }}
                </a-button>
              </template>
            </template>
          </a-table>
        </a-card>
      </a-tab-pane>
      <a-tab-pane key="suppliers" tab="服务商目录与绩效">
        <SupplierDirectory v-if="activeTab === 'suppliers'" ref="supplierRef" />
      </a-tab-pane>
    </a-tabs>

    <a-drawer v-model:open="drawerOpen" title="产线工单详情" width="720" destroy-on-close>
      <a-spin :spinning="detailLoading">
        <template v-if="detail">
          <a-descriptions :column="2" bordered size="small">
            <a-descriptions-item label="工单号">{{ detail.orderNo }}</a-descriptions-item>
            <a-descriptions-item label="状态">{{ detail.statusLabel || lineUpgradeStatusLabel(detail.status) }}</a-descriptions-item>
            <a-descriptions-item label="业务类型">{{ detail.businessTypeLabel || businessTypeLabel(detail.businessType) }}</a-descriptions-item>
            <a-descriptions-item label="客户公司">{{ detail.companyName }}</a-descriptions-item>
            <a-descriptions-item label="联系人">{{ detail.contactName }}</a-descriptions-item>
            <a-descriptions-item label="联系电话">{{ detail.contactPhone }}</a-descriptions-item>
            <a-descriptions-item label="匹配服务商">{{ detail.providerName || detail.assigneeName || '待匹配' }}</a-descriptions-item>
            <a-descriptions-item label="陪跑专人">{{ detail.escortName || '待安排' }}</a-descriptions-item>
            <a-descriptions-item label="派单时间">{{ fmt(detail.dispatchedAt) || '—' }}</a-descriptions-item>
            <a-descriptions-item label="提交时间">{{ fmt(detail.createTime) }}</a-descriptions-item>
            <a-descriptions-item label="地址" :span="2">{{ detail.address }}</a-descriptions-item>
            <a-descriptions-item label="派单备注" :span="2">{{ detail.dispatchNote || '—' }}</a-descriptions-item>
          </a-descriptions>
          <div class="detail-block">
            <h3>实际需求</h3>
            <p>{{ detail.demand }}</p>
          </div>
          <div class="detail-actions">
            <a-button v-if="canDispatch(detail)" type="primary" @click="openDispatch(detail)">派单</a-button>
            <a-button v-if="statusAction(detail)" type="primary" :loading="advancing === detail.orderId"
                      @click="advance(detail, statusAction(detail).status)">
              {{ statusAction(detail).label }}
            </a-button>
          </div>
        </template>
      </a-spin>
    </a-drawer>

    <a-modal v-model:open="dispatchOpen" title="产线工单派单" width="600px"
             ok-text="确认派单" cancel-text="取消" :confirm-loading="dispatching" @ok="submitDispatch">
      <a-alert v-if="!optionsLoaded" type="info" show-icon message="正在加载服务商与陪跑人选项…" />
      <a-form layout="vertical">
        <a-form-item label="工单">
          <a-input :value="dispatchTarget ? `${dispatchTarget.orderNo} · ${dispatchTarget.companyName}` : ''" disabled />
        </a-form-item>
        <a-form-item label="服务商" required>
          <a-select v-model:value="dispatchForm.providerUserId" placeholder="选择已启用的服务商"
                    show-search option-filter-prop="label">
            <a-select-option v-for="item in providers" :key="item.userId" :value="item.userId"
                             :label="providerSearchLabel(item)">
              <div class="provider-option">
                <b>{{ item.name || item.userId }}（{{ item.source === 'MERCHANT' ? '商户' : '专家' }}）</b>
                <small>业务类型：{{ providerTypesText(item) }}</small>
                <small v-if="item.serviceTags?.length">标签：{{ item.serviceTags.join(' · ') }}</small>
                <small>{{ providerSlaText(item) }}</small>
              </div>
            </a-select-option>
          </a-select>
        </a-form-item>
        <a-alert v-if="providerTypeMismatch" type="warning" show-icon class="dispatch-warning"
                 message="服务商服务类型未覆盖该工单业务类型，仍可派单，请确认后跟进" />
        <a-alert v-else-if="selectedProvider && !selectedProvider.profileConfigured" type="info" show-icon
                 class="dispatch-warning" message="该服务商未配置服务画像，本次按允许处理" />
        <a-form-item label="陪跑专人" required>
          <a-select v-model:value="dispatchForm.escortUserId" :options="escortOptions"
                    placeholder="选择平台运营陪跑人" show-search option-filter-prop="label" />
        </a-form-item>
        <a-form-item label="派单备注">
          <a-textarea v-model:value="dispatchForm.dispatchNote" :rows="3" :maxlength="1000"
                      show-count placeholder="可填写匹配原因、对接要求或注意事项" />
        </a-form-item>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Modal, message } from 'ant-design-vue'
import { techWorkOrderApi } from '../../api'
import SupplierDirectory from './SupplierDirectory.vue'
import {
  LINE_UPGRADE_BUSINESS_TYPES,
  LINE_UPGRADE_STATUS_OPTIONS,
  businessTypeLabel,
  lineUpgradeStatusLabel
} from '../../utils/techWorkOrder'

const route = useRoute()
const router = useRouter()
const activeTab = ref(route.query.tab === 'suppliers' ? 'suppliers' : 'orders')
function onTabChange(key) {
  const query = { ...route.query }
  if (key === 'suppliers') query.tab = 'suppliers'
  else delete query.tab
  router.replace({ query })
}
watch(() => route.query.tab, (tab) => {
  activeTab.value = tab === 'suppliers' ? 'suppliers' : 'orders'
})

const supplierRef = ref(null)
const supplierLoading = ref(false)
function refreshCurrent() {
  if (activeTab.value === 'suppliers') {
    if (typeof supplierRef.value?.load === 'function') {
      supplierLoading.value = true
      Promise.resolve(supplierRef.value.load()).finally(() => { supplierLoading.value = false })
    }
    return
  }
  loadList()
}

const loading = ref(false)
const detailLoading = ref(false)
const dispatching = ref(false)
const advancing = ref(null)
const businessType = ref(undefined)
const status = ref(undefined)
const orders = ref([])
const detail = ref(null)
const drawerOpen = ref(false)
const dispatchOpen = ref(false)
const dispatchTarget = ref(null)
const optionsLoaded = ref(false)
const providers = ref([])
const escorts = ref([])
const dispatchForm = reactive({ providerUserId: undefined, escortUserId: undefined, dispatchNote: '' })

const businessTypeOptions = LINE_UPGRADE_BUSINESS_TYPES
const statusOptions = LINE_UPGRADE_STATUS_OPTIONS
const selectedProvider = computed(() => providers.value.find((item) => item.userId === dispatchForm.providerUserId))
const providerTypeMismatch = computed(() => {
  const provider = selectedProvider.value
  const target = dispatchTarget.value
  if (!provider || !target) return false
  const types = provider.serviceBusinessTypes || []
  if (!types.length || !target.businessType) return false
  return !types.includes(target.businessType)
})
function providerTypesText(item) {
  const types = item.serviceBusinessTypes || []
  return types.length ? types.map((code) => businessTypeLabel(code)).join(' / ') : '未配置服务画像'
}
function providerSlaText(item) {
  const sla = item.sla || {}
  const response = sla.responseHours === null || sla.responseHours === undefined ? '—' : `${sla.responseHours}h`
  const onsite = sla.onsiteHours === null || sla.onsiteHours === undefined ? '—' : `${sla.onsiteHours}h`
  const acceptance = sla.acceptanceDays === null || sla.acceptanceDays === undefined ? '—' : `${sla.acceptanceDays}天`
  const rating = item.rating === null || item.rating === undefined ? '—' : Number(item.rating).toFixed(2)
  return `SLA 响应 ${response} · 到场 ${onsite} · 验收 ${acceptance} · 评分 ${rating} · 案例 ${item.caseCount || 0}`
}
function providerSearchLabel(item) {
  return `${item.name || item.userId} ${item.source === 'MERCHANT' ? '商户' : '专家'} ${providerTypesText(item)} ${(item.serviceTags || []).join(' ')}`
}
const escortOptions = computed(() => escorts.value.map((item) => ({ value: item.userId, label: `${item.nickname || item.userId}${item.roleName ? ' · ' + item.roleName : ''}` })))

const columns = [
  { title: '工单号', dataIndex: 'orderNo', key: 'orderNo', width: 170 },
  { title: '业务类型', key: 'businessType', width: 140 },
  { title: '客户', key: 'companyName', dataIndex: 'companyName' },
  { title: '状态', key: 'status', width: 105 },
  { title: '服务商', key: 'provider', width: 140 },
  { title: '陪跑人', key: 'escort', width: 120 },
  { title: '提交时间', key: 'createTime', width: 150, customRender: ({ record }) => fmt(record.createTime) },
  { title: '操作', key: 'action', width: 250, fixed: 'right' }
]

function fmt(value) {
  if (!value) return ''
  if (Array.isArray(value)) {
    const [year, month, day, hour = 0, minute = 0] = value
    const pad = (n) => String(n).padStart(2, '0')
    return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}`
  }
  const text = String(value).replace('T', ' ')
  return text.length >= 16 ? text.slice(0, 16) : text
}

function statusColor(code) {
  return {
    SUBMITTED: 'default', PUBLISHED: 'blue', DISPATCHED: 'purple',
    CLAIMED: 'cyan', IN_PROGRESS: 'orange', ACCEPTED: 'green', CANCELLED: 'default'
  }[code] || 'default'
}

function canDispatch(record) {
  return record && ['SUBMITTED', 'PUBLISHED'].includes(record.status)
}

function statusAction(record) {
  if (!record) return null
  if (['DISPATCHED', 'CLAIMED'].includes(record.status)) {
    return { status: 'IN_PROGRESS', label: '开始对接' }
  }
  if (record.status === 'IN_PROGRESS') {
    return { status: 'ACCEPTED', label: '确认完成' }
  }
  return null
}

function advance(record, targetStatus) {
  const action = targetStatus === 'ACCEPTED' ? '确认完成' : '开始对接'
  Modal.confirm({
    title: `${action}工单`,
    content: `确认将工单 ${record.orderNo} 变更为「${targetStatus === 'ACCEPTED' ? '已完成' : '对接中'}」？`,
    okText: action,
    cancelText: '取消',
    async onOk() {
      advancing.value = record.orderId
      try {
        await techWorkOrderApi.adminAdvance(record.orderId, targetStatus)
        message.success(targetStatus === 'ACCEPTED' ? '工单已完成' : '已开始对接')
        await loadList()
        if (detail.value?.orderId === record.orderId) {
          detail.value = await techWorkOrderApi.adminDetail(record.orderId)
        }
      } catch (e) {
        message.error(e?.bizBody?.message || '状态推进失败，请刷新后重试')
        throw e
      } finally {
        advancing.value = null
      }
    }
  })
}

async function loadList() {
  loading.value = true
  try {
    const params = {}
    if (businessType.value) params.businessType = businessType.value
    if (status.value) params.status = status.value
    orders.value = (await techWorkOrderApi.adminList(params)) || []
  } catch (e) {
    message.error(e?.bizBody?.message || '产线工单加载失败')
  } finally {
    loading.value = false
  }
}

async function openDetail(record) {
  drawerOpen.value = true
  detailLoading.value = true
  detail.value = null
  try {
    detail.value = await techWorkOrderApi.adminDetail(record.orderId)
  } catch (e) {
    message.error(e?.bizBody?.message || '工单详情加载失败')
  } finally {
    detailLoading.value = false
  }
}

async function loadOptions(record) {
  optionsLoaded.value = false
  try {
    const params = {}
    if (record?.businessType) params.businessType = record.businessType
    const data = await techWorkOrderApi.adminDispatchOptions(params)
    providers.value = data?.providers || []
    escorts.value = data?.escorts || []
    optionsLoaded.value = true
  } catch (e) {
    message.error(e?.bizBody?.message || '派单选项加载失败')
  }
}

async function openDispatch(record) {
  dispatchTarget.value = record
  dispatchForm.providerUserId = undefined
  dispatchForm.escortUserId = undefined
  dispatchForm.dispatchNote = ''
  dispatchOpen.value = true
  await loadOptions(record)
}

async function submitDispatch() {
  if (!dispatchTarget.value) return
  if (!dispatchForm.providerUserId || !dispatchForm.escortUserId) {
    message.warning('请选择服务商和陪跑专人')
    return
  }
  dispatching.value = true
  try {
    const result = await techWorkOrderApi.adminDispatch(dispatchTarget.value.orderId, {
      providerUserId: dispatchForm.providerUserId,
      escortUserId: dispatchForm.escortUserId,
      dispatchNote: dispatchForm.dispatchNote?.trim() || undefined
    })
    if (result?.serviceProfileWarning) {
      message.warning(`派单成功；${result.serviceProfileWarning}`)
    } else {
      message.success('派单成功，已通知客户、服务商与陪跑人')
    }
    dispatchOpen.value = false
    await loadList()
    if (detail.value?.orderId === dispatchTarget.value.orderId) {
      detail.value = await techWorkOrderApi.adminDetail(dispatchTarget.value.orderId)
    }
  } catch (e) {
    message.error(e?.bizBody?.message || '派单失败，请刷新后重试')
  } finally {
    dispatching.value = false
  }
}

onMounted(loadList)
</script>

<style scoped>
.admin-line-upgrade { padding: 4px 0; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.lu-tabs :deep(.ant-tabs-nav) { margin-bottom: 14px; }
.eyebrow { font-size: 10px; font-weight: 800; letter-spacing: .16em; color: var(--ll-brand-gold-strong, #80601F); }
.page-head h2 { margin: 5px 0 6px; color: var(--ll-ink, #13233a); }
.lead { margin: 0; color: var(--ll-gray, #667085); font-size: 13px; }
.card { border-radius: 14px; }
.toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.toolbar-hint { margin-left: auto; color: var(--ll-gray, #667085); font-size: 12px; }
.detail-block { margin-top: 16px; }
.detail-block h3 { margin: 0 0 8px; font-size: 15px; color: var(--ll-ink, #13233a); }
.detail-block p { margin: 0; white-space: pre-wrap; line-height: 1.7; font-size: 14px; }
.detail-actions { margin-top: 16px; }
.provider-option { display: flex; flex-direction: column; gap: 2px; padding: 2px 0; line-height: 1.45; }
.provider-option b { font-size: 13px; }
.provider-option small { color: var(--ll-gray, #667085); font-size: 11px; }
.dispatch-warning { margin-bottom: 14px; }
@media (max-width: 640px) {
  .page-head { flex-direction: column; }
  .toolbar { flex-wrap: wrap; }
  .toolbar-hint { margin-left: 0; }
}
</style>
