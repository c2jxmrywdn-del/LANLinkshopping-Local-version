<template>
  <div class="admin-suppliers">
    <div class="page-head">
      <div>
        <div class="eyebrow">SUPPLIER DIRECTORY · SLA</div>
        <h2>服务商目录与绩效</h2>
        <p class="lead">维护已审核商户的服务业务类型、标签、SLA 与评分，并按平台派单工单查看履约绩效；不读取联系方式等敏感信息。</p>
      </div>
      <a-button :loading="loading" @click="load">刷新数据</a-button>
    </div>

    <a-card :bordered="false" class="card">
      <div class="toolbar">
        <a-input v-model:value="keyword" allow-clear placeholder="搜索企业名 / 服务标签 / 业务类型"
                 style="width: 280px" @press-enter="load" />
        <a-select v-model:value="businessType" allow-clear placeholder="全部业务类型"
                  :options="businessTypeOptions" style="width: 210px" @change="load" />
        <a-select v-model:value="status" allow-clear placeholder="全部状态"
                  :options="statusOptions" style="width: 150px" @change="load" />
        <a-button type="primary" @click="load">查询</a-button>
        <span class="toolbar-hint">共 {{ suppliers.length }} 家</span>
      </div>

      <a-table :columns="columns" :data-source="suppliers" :loading="loading" row-key="merId"
               :pagination="false" size="small" :scroll="{ x: 1480 }">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'enterprise'">
            <div class="supplier-name">
              <b>{{ record.enterpriseName }}</b>
              <a-tag v-if="!record.profileConfigured" color="orange">待完善画像</a-tag>
            </div>
          </template>
          <template v-else-if="column.key === 'serviceBusinessTypes'">
            <div class="tag-wrap">
              <a-tag v-for="code in record.serviceBusinessTypes" :key="code" color="blue">
                {{ businessTypeLabel(code) }}
              </a-tag>
              <span v-if="!record.serviceBusinessTypes?.length" class="muted">未配置</span>
            </div>
          </template>
          <template v-else-if="column.key === 'serviceTags'">
            <span v-if="record.serviceTags?.length">{{ record.serviceTags.join(' · ') }}</span>
            <span v-else class="muted">—</span>
          </template>
          <template v-else-if="column.key === 'sla'">
            <div class="sla-cell">
              <span>响应 {{ hours(record.slaResponseHours) }}</span>
              <span>到场 {{ hours(record.slaOnsiteHours) }}</span>
              <span>验收 {{ days(record.slaAcceptanceDays) }}</span>
            </div>
          </template>
          <template v-else-if="column.key === 'serviceRating'">
            {{ rating(record.serviceRating) }}
          </template>
          <template v-else-if="column.key === 'caseCount'">
            {{ record.caseCount || 0 }}
          </template>
          <template v-else-if="column.key === 'performance'">
            <div class="perf-cell">
              <span>派单 {{ record.dispatchedCount || 0 }} / 完成 {{ record.completedCount || 0 }}</span>
              <span>验收率 {{ rate(record.acceptanceRate) }}</span>
              <span>平均开始 {{ perfHours(record.avgDispatchToStartHours) }} · 完成 {{ perfHours(record.avgDispatchToCompleteHours) }}</span>
            </div>
          </template>
          <template v-else-if="column.key === 'status'">
            <a-tag :color="statusColor(record.status)">{{ statusLabel(record.status) }}</a-tag>
          </template>
          <template v-else-if="column.key === 'action'">
            <a-button type="link" size="small" @click="openEdit(record)">编辑画像</a-button>
          </template>
        </template>
      </a-table>
    </a-card>

    <a-modal v-model:open="editOpen" title="编辑服务商画像" width="680px"
             ok-text="保存画像" cancel-text="取消" :confirm-loading="saving" @ok="save">
      <p class="modal-tip">
        仅维护服务能力与 SLA；手机号、地址、证件与银行信息不在本页读取或展示。
      </p>
      <a-form layout="vertical">
        <a-form-item label="服务业务类型">
          <a-select v-model:value="form.serviceBusinessTypes" mode="multiple" :options="businessTypeOptions"
                    placeholder="选择可承接的产线升级业务类型" />
        </a-form-item>
        <a-form-item label="服务标签">
          <a-input v-model:value="form.tagsText" placeholder="逗号分隔，最多 8 个，每个不超过 20 字，如：五金/注塑/电子组装、MES、排产、OEE" />
        </a-form-item>
        <div class="form-grid">
          <a-form-item label="响应 SLA（小时）">
            <a-input-number v-model:value="form.slaResponseHours" :min="0" :max="720" style="width: 100%" />
          </a-form-item>
          <a-form-item label="到场 SLA（小时）">
            <a-input-number v-model:value="form.slaOnsiteHours" :min="0" :max="720" style="width: 100%" />
          </a-form-item>
          <a-form-item label="验收周期（天）">
            <a-input-number v-model:value="form.slaAcceptanceDays" :min="0" :max="365" style="width: 100%" />
          </a-form-item>
        </div>
        <div class="form-grid">
          <a-form-item label="服务评分（0–5）">
            <a-input-number v-model:value="form.serviceRating" :min="0" :max="5" :step="0.1" :precision="2"
                            style="width: 100%" />
          </a-form-item>
          <a-form-item label="服务案例数">
            <a-input-number v-model:value="form.caseCount" :min="0" :max="100000" style="width: 100%" />
          </a-form-item>
        </div>
      </a-form>
    </a-modal>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { supplierApi } from '../../api'
import { LINE_UPGRADE_BUSINESS_TYPES, businessTypeLabel } from '../../utils/techWorkOrder'

const loading = ref(false)
const saving = ref(false)
const suppliers = ref([])
const keyword = ref('')
const businessType = ref(undefined)
const status = ref(undefined)
const editOpen = ref(false)
const editing = ref(null)
const form = reactive({
  serviceBusinessTypes: [],
  tagsText: '',
  slaResponseHours: null,
  slaOnsiteHours: null,
  slaAcceptanceDays: null,
  serviceRating: 5,
  caseCount: 0
})

const businessTypeOptions = LINE_UPGRADE_BUSINESS_TYPES
const statusOptions = [
  { value: 'approved', label: '已审核' },
  { value: 'pending', label: '待审核' },
  { value: 'rejected', label: '已驳回' },
  { value: 'closed', label: '已关闭' }
]

const columns = [
  { title: '企业', key: 'enterprise', width: 220, fixed: 'left' },
  { title: '服务业务类型', key: 'serviceBusinessTypes', width: 240 },
  { title: '服务标签', key: 'serviceTags', width: 170 },
  { title: 'SLA', key: 'sla', width: 200 },
  { title: '评分', key: 'serviceRating', width: 80 },
  { title: '案例数', key: 'caseCount', width: 90 },
  { title: '履约绩效', key: 'performance', width: 260 },
  { title: '状态', key: 'status', width: 95 },
  { title: '操作', key: 'action', width: 100, fixed: 'right' }
]

function hours(value) {
  return value === null || value === undefined ? '—' : `${value}h`
}
function days(value) {
  return value === null || value === undefined ? '—' : `${value}天`
}
function rating(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number.toFixed(2) : '5.00'
}
function rate(value) {
  const number = Number(value)
  return Number.isFinite(number) ? `${number.toFixed(1)}%` : '0.0%'
}
function perfHours(value) {
  return value === null || value === undefined ? '—' : `${value}h`
}
function statusLabel(value) {
  return statusOptions.find((item) => item.value === value)?.label || '未知'
}
function statusColor(value) {
  return { approved: 'green', pending: 'blue', rejected: 'red', closed: 'default' }[value] || 'default'
}

async function load() {
  loading.value = true
  try {
    const params = {}
    if (keyword.value?.trim()) params.keyword = keyword.value.trim()
    if (businessType.value) params.businessType = businessType.value
    if (status.value) params.status = status.value
    suppliers.value = (await supplierApi.adminList(params)) || []
  } catch (e) {
    message.error(e?.bizBody?.message || '服务商目录加载失败')
  } finally {
    loading.value = false
  }
}

function openEdit(record) {
  editing.value = record
  form.serviceBusinessTypes = [...(record.serviceBusinessTypes || [])]
  form.tagsText = (record.serviceTags || []).join(',')
  form.slaResponseHours = record.slaResponseHours
  form.slaOnsiteHours = record.slaOnsiteHours
  form.slaAcceptanceDays = record.slaAcceptanceDays
  form.serviceRating = record.serviceRating === null || record.serviceRating === undefined
    ? 5 : Number(record.serviceRating)
  form.caseCount = record.caseCount || 0
  editOpen.value = true
}

async function save() {
  if (!editing.value) return
  saving.value = true
  try {
    const tags = form.tagsText.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean)
    if (tags.length > 8) {
      message.warning('服务标签最多 8 个')
      return
    }
    await supplierApi.updateProfile(editing.value.merId, {
      serviceBusinessTypes: form.serviceBusinessTypes || [],
      serviceTags: tags,
      slaResponseHours: form.slaResponseHours,
      slaOnsiteHours: form.slaOnsiteHours,
      slaAcceptanceDays: form.slaAcceptanceDays,
      serviceRating: form.serviceRating,
      caseCount: form.caseCount
    })
    message.success('服务商画像已更新')
    editOpen.value = false
    await load()
  } catch (e) {
    message.error(e?.bizBody?.message || '服务商画像保存失败')
  } finally {
    saving.value = false
  }
}

defineExpose({ load })

onMounted(load)
</script>

<style scoped>
.admin-suppliers { padding: 4px 0; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.eyebrow { font-size: 10px; font-weight: 800; letter-spacing: .16em; color: var(--ll-brand-gold-strong, #80601F); }
.page-head h2 { margin: 5px 0 6px; color: var(--ll-ink, #13233a); }
.lead { margin: 0; max-width: 820px; color: var(--ll-gray, #667085); font-size: 13px; line-height: 1.6; }
.card { border-radius: 14px; }
.toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.toolbar-hint { margin-left: auto; color: var(--ll-gray, #667085); font-size: 12px; }
.supplier-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tag-wrap { display: flex; flex-wrap: wrap; gap: 4px; }
.sla-cell, .perf-cell { display: flex; flex-direction: column; gap: 2px; font-size: 12px; line-height: 1.5; }
.perf-cell span:last-child { color: var(--ll-gray, #667085); }
.muted { color: var(--ll-gray, #98a2b3); }
.modal-tip { margin: 0 0 14px; color: var(--ll-gray, #667085); font-size: 12px; line-height: 1.6; }
.form-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 14px; }
.form-grid:last-child { grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (max-width: 640px) {
  .page-head { flex-direction: column; }
  .form-grid, .form-grid:last-child { grid-template-columns: 1fr; }
}
</style>
