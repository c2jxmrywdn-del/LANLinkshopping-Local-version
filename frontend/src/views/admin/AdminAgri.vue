<template>
  <div class="admin-agri">
    <div class="page-head">
      <div>
        <div class="eyebrow">AGRICULTURE · ASSISTANCE</div>
        <h2>助农对接申请</h2>
        <p class="lead">查看采购对接与滞销求助申请，跟进对接状态，帮助滞销农产品对接采购方与渠道。</p>
      </div>
      <a-button :loading="loading" @click="loadList">刷新数据</a-button>
    </div>

    <a-card :bordered="false" class="card">
      <div class="toolbar">
        <a-select v-model:value="status" allow-clear placeholder="全部状态"
                  :options="statusOptions" style="width: 180px" @change="loadList" />
        <a-select v-model:value="type" allow-clear placeholder="全部类型"
                  :options="typeOptions" style="width: 160px" @change="loadList" />
        <span class="toolbar-hint">共 {{ consultations.length }} 条</span>
      </div>
      <a-table :columns="columns" :data-source="consultations" :loading="loading" row-key="consultId"
               :pagination="false" size="small">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'type'">
            <a-tag :color="record.type === 'HELP' ? 'orange' : 'green'">
              {{ record.type === 'HELP' ? '滞销求助' : '采购对接' }}
            </a-tag>
          </template>
          <template v-else-if="column.key === 'status'">
            <a-tag :color="statusColor(record.status)">{{ statusLabel(record.status) }}</a-tag>
          </template>
          <template v-else-if="column.key === 'action'">
            <a-button type="link" size="small" @click="openDetail(record)">详情</a-button>
            <a-button type="link" size="small" :loading="advancing === record.consultId"
                      @click="advance(record, 'DISPATCHED')">对接</a-button>
            <a-button type="link" size="small" :loading="advancing === record.consultId"
                      @click="advance(record, 'ACCEPTED')">完成</a-button>
            <a-button type="link" size="small" :loading="advancing === record.consultId"
                      @click="advance(record, 'REJECTED')">驳回</a-button>
          </template>
        </template>
      </a-table>
    </a-card>

    <a-drawer v-model:open="detailOpen" title="助农对接申请详情" :width="460" placement="right">
      <a-descriptions v-if="current" :column="1" size="small" bordered>
        <a-descriptions-item label="单号">{{ current.consultNo }}</a-descriptions-item>
        <a-descriptions-item label="类型">{{ current.type === 'HELP' ? '滞销求助' : '采购对接' }}</a-descriptions-item>
        <a-descriptions-item label="标题">{{ current.title || '—' }}</a-descriptions-item>
        <a-descriptions-item label="详情">{{ current.description || '—' }}</a-descriptions-item>
        <a-descriptions-item label="联系人">{{ current.contactName || '—' }}</a-descriptions-item>
        <a-descriptions-item label="联系电话">{{ current.contactPhone || '—' }}</a-descriptions-item>
        <a-descriptions-item label="状态"><a-tag :color="statusColor(current.status)">{{ statusLabel(current.status) }}</a-tag></a-descriptions-item>
        <a-descriptions-item label="备注">{{ current.note || '—' }}</a-descriptions-item>
      </a-descriptions>
    </a-drawer>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { agriAdminApi } from '../../api'

const consultations = ref([])
const loading = ref(false)
const status = ref()
const type = ref()
const detailOpen = ref(false)
const current = ref(null)
const advancing = ref(null)

const statusOptions = [
  { label: '已提交', value: 'SUBMITTED' },
  { label: '平台审核中', value: 'REVIEWING' },
  { label: '已对接', value: 'DISPATCHED' },
  { label: '对接中', value: 'IN_PROGRESS' },
  { label: '已完成', value: 'ACCEPTED' },
  { label: '已驳回', value: 'REJECTED' },
  { label: '已取消', value: 'CANCELLED' }
]
const typeOptions = [
  { label: '采购对接', value: 'PURCHASE' },
  { label: '滞销求助', value: 'HELP' }
]

const statusLabelMap = {
  SUBMITTED: '已提交', REVIEWING: '平台审核中', DISPATCHED: '已对接',
  IN_PROGRESS: '对接中', ACCEPTED: '已完成', REJECTED: '已驳回', CANCELLED: '已取消'
}
const statusColorMap = {
  SUBMITTED: 'blue', REVIEWING: 'cyan', DISPATCHED: 'green',
  IN_PROGRESS: 'gold', ACCEPTED: 'green', REJECTED: 'red', CANCELLED: 'default'
}
const statusLabel = (s) => statusLabelMap[s] || s
const statusColor = (s) => statusColorMap[s] || 'default'

const columns = [
  { title: '单号', dataIndex: 'consultNo', key: 'consultNo', width: 170 },
  { title: '类型', dataIndex: 'type', key: 'type', width: 90 },
  { title: '标题', dataIndex: 'title', key: 'title', ellipsis: true },
  { title: '联系人', dataIndex: 'contactName', key: 'contactName', width: 100 },
  { title: '电话', dataIndex: 'contactPhone', key: 'contactPhone', width: 130 },
  { title: '状态', dataIndex: 'status', key: 'status', width: 100 },
  { title: '操作', key: 'action', width: 220, fixed: 'right' }
]

async function loadList() {
  loading.value = true
  try {
    const params = {}
    if (status.value) params.status = status.value
    if (type.value) params.type = type.value
    const data = (await agriAdminApi.consultations(params))?.data
    consultations.value = data || []
  } catch (e) {
    message.error('加载助农对接申请失败')
  } finally {
    loading.value = false
  }
}

function openDetail(record) {
  current.value = record
  detailOpen.value = true
}

async function advance(record, nextStatus) {
  if (advancing.value) return
  advancing.value = record.consultId
  try {
    await agriAdminApi.advance(record.consultId, { status: nextStatus })
    message.success('已更新对接状态')
    await loadList()
    if (current.value?.consultId === record.consultId) {
      current.value = { ...current.value, status: nextStatus }
    }
  } catch (e) {
    message.error('更新状态失败')
  } finally {
    advancing.value = null
  }
}

onMounted(loadList)
</script>

<style scoped>
.admin-agri { padding: 0; }
.page-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.page-head h2 { margin: 4px 0 6px; font-size: 22px; }
.page-head .lead { margin: 0; color: var(--ll-muted, #64748B); font-size: 13px; }
.toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.toolbar-hint { color: var(--ll-muted, #64748B); font-size: 12px; margin-left: auto; }
</style>
