<template>
  <div class="admin-marketing-email">
    <div class="page-head">
      <div>
        <h2>营销邮件</h2>
        <p class="lead">仅向已明确订阅营销邮件的账号提交；发送由服务端 Agent Loadout 通道处理，页面不会直接发信。</p>
      </div>
      <a-button :loading="configLoading" @click="loadConfig">刷新配置</a-button>
    </div>

    <a-alert v-if="configError" type="error" show-icon :message="configError" class="alert" />
    <a-alert v-if="!config.configured" type="warning" show-icon class="alert"
             message="营销邮件通道尚未配置，发送已禁用"
             description="请先配置 Agent Loadout 发信凭据与退订签名/公共 API 地址，再刷新本页。" />

    <a-card :bordered="false" class="form-card">
      <a-form layout="vertical">
        <a-form-item label="收件人（每行一个，也可用逗号/分号分隔）" required>
          <a-textarea v-model:value="recipientsText" :rows="6"
                      :placeholder="`最多 ${maxRecipients} 个已订阅营销邮件的邮箱`" />
          <div class="hint">已识别 {{ recipientCount }} / {{ maxRecipients }} 个收件人</div>
        </a-form-item>
        <a-form-item label="邮件主题" required>
          <a-input v-model:value="subject" :maxlength="998" show-count
                   placeholder="例如：本周工业品集采优惠清单" />
        </a-form-item>
        <a-form-item label="正文" required>
          <a-textarea v-model:value="text" :rows="8" :maxlength="500000"
                      placeholder="请输入邮件正文；系统会自动追加商业推广标识与退订说明。" />
        </a-form-item>
        <a-form-item label="退订地址（系统配置，只读）">
          <a-input v-model:value="unsubscribeUrl" readonly placeholder="配置完成后自动带出" />
          <div class="hint">该地址由服务端配置生成；发送时后端会校验其与签名退订配置完全一致。</div>
        </a-form-item>
        <a-form-item label="幂等键">
          <a-space>
            <a-input v-model:value="idempotencyKey" readonly style="width: 420px; max-width: 100%" />
            <a-button @click="idempotencyKey = newIdempotencyKey()">重新生成</a-button>
          </a-space>
          <div class="hint">同一幂等键与同一收件人重复提交时，服务端可据此避免重复投递。</div>
        </a-form-item>
        <a-form-item>
          <a-checkbox v-model:checked="consentConfirmed">
            我确认本批收件人已明确订阅营销邮件，并已获得发送商业推广邮件的同意
          </a-checkbox>
        </a-form-item>
        <a-button type="primary" :loading="sending" :disabled="!canSend" @click="confirmSend">
          提交发送
        </a-button>
      </a-form>
    </a-card>

    <a-card v-if="result" :bordered="false" class="result-card" title="发送结果">
      <a-alert :type="result.failed ? 'warning' : 'success'" show-icon class="alert"
               :message="result.message || '营销邮件处理完成'" />
      <a-descriptions :column="3" bordered size="small" class="summary">
        <a-descriptions-item label="已排队（queued）">{{ result.queued || 0 }}</a-descriptions-item>
        <a-descriptions-item label="未同意跳过（skippedNoConsent）">{{ result.skippedNoConsent || 0 }}</a-descriptions-item>
        <a-descriptions-item label="失败（failed）">{{ result.failed || 0 }}</a-descriptions-item>
      </a-descriptions>
      <a-table :columns="resultColumns" :data-source="result.results || []" row-key="recipientIndex"
               size="small" :pagination="false">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <a-tag :color="statusColor(record.status)">{{ statusText(record.status) }}</a-tag>
          </template>
        </template>
      </a-table>
    </a-card>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { Modal, message } from 'ant-design-vue'
import { adminApi } from '../../api'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const config = ref({ configured: false, unsubscribeUrl: '', maxRecipients: 20 })
const configLoading = ref(false)
const configError = ref('')
const recipientsText = ref('')
const subject = ref('')
const text = ref('')
const unsubscribeUrl = ref('')
const consentConfirmed = ref(false)
const idempotencyKey = ref(newIdempotencyKey())
const sending = ref(false)
const result = ref(null)

const resultColumns = [
  { title: '收件人序号', dataIndex: 'recipientIndex', key: 'recipientIndex', width: 110 },
  { title: '处理状态', key: 'status', width: 190 },
  { title: '说明', dataIndex: 'reason', key: 'reason' }
]
const maxRecipients = computed(() => Number(config.value.maxRecipients) || 20)
const recipients = computed(() => recipientsText.value
  .split(/[\n,;，；]+/)
  .map((item) => item.trim())
  .filter(Boolean))
const recipientCount = computed(() => recipients.value.length)
const canSend = computed(() => config.value.configured
  && consentConfirmed.value
  && !sending.value
  && recipientCount.value > 0
  && recipientCount.value <= maxRecipients.value
  && !!subject.value.trim()
  && !!text.value.trim()
  && !!unsubscribeUrl.value)

function newIdempotencyKey() {
  try {
    if (globalThis.crypto?.randomUUID) return `mkt-${globalThis.crypto.randomUUID()}`
  } catch (e) { /* 回退到时间戳随机串 */ }
  return `mkt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

async function loadConfig() {
  configLoading.value = true
  configError.value = ''
  try {
    const data = await adminApi.marketingEmailConfig()
    config.value = {
      configured: !!data?.configured,
      unsubscribeUrl: data?.unsubscribeUrl || '',
      maxRecipients: Number(data?.maxRecipients) || 20
    }
    unsubscribeUrl.value = config.value.unsubscribeUrl
  } catch (e) {
    config.value = { configured: false, unsubscribeUrl: '', maxRecipients: 20 }
    configError.value = e?.bizBody?.message || e?.message || '营销邮件配置加载失败'
  } finally {
    configLoading.value = false
  }
}

function validate() {
  if (!config.value.configured) throw new Error('营销邮件通道尚未配置')
  if (!consentConfirmed.value) throw new Error('请先勾选已获得订阅同意')
  const list = recipients.value
  if (!list.length) throw new Error('请填写至少一个收件人')
  if (list.length > maxRecipients.value) throw new Error(`单次最多 ${maxRecipients.value} 个收件人`)
  const seen = new Set()
  for (const email of list) {
    if (!EMAIL_RE.test(email)) throw new Error(`收件人格式不正确：${email}`)
    const key = email.toLowerCase()
    if (seen.has(key)) throw new Error(`收件人重复：${email}`)
    seen.add(key)
  }
  if (!subject.value.trim()) throw new Error('请填写邮件主题')
  if (!text.value.trim()) throw new Error('请填写邮件正文')
  if (!unsubscribeUrl.value.trim()) throw new Error('退订地址尚未配置')
  return list
}

function confirmSend() {
  let list
  try {
    list = validate()
  } catch (e) {
    message.error(e.message || '请检查表单')
    return
  }
  Modal.confirm({
    title: '确认提交营销邮件',
    content: `将向 ${list.length} 位已订阅收件人提交邮件队列；请再次确认主题与正文无误。`,
    okText: '确认发送',
    cancelText: '取消',
    async onOk() {
      sending.value = true
      try {
        result.value = await adminApi.marketingEmailSend({
          recipients: list,
          subject: subject.value.trim(),
          text: text.value.trim(),
          unsubscribeUrl: unsubscribeUrl.value.trim(),
          idempotencyKey: idempotencyKey.value,
          consentConfirmed: true
        })
        message.success('营销邮件已提交，服务端结果如下')
        idempotencyKey.value = newIdempotencyKey()
      } catch (e) {
        message.error(e?.bizBody?.message || e?.message || '营销邮件提交失败')
        throw e
      } finally {
        sending.value = false
      }
    }
  })
}

function statusText(status) {
  return {
    queued: '已排队',
    skipped_no_consent: '未订阅，已跳过',
    failed: '失败'
  }[status] || status || '—'
}

function statusColor(status) {
  return { queued: 'green', skipped_no_consent: 'orange', failed: 'red' }[status] || 'default'
}

onMounted(loadConfig)
</script>

<style scoped>
.admin-marketing-email { padding: 4px 0; }
.page-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.page-head h2 { margin: 0 0 6px; color: var(--ll-ink, #13233a); }
.lead, .hint { margin: 6px 0 0; color: var(--ll-gray, #667085); font-size: 13px; }
.alert { margin-bottom: 16px; }
.form-card, .result-card { border-radius: 14px; }
.result-card { margin-top: 16px; }
.summary { margin-bottom: 16px; }
@media (max-width: 640px) {
  .page-head { flex-direction: column; }
  .page-head .ant-btn { align-self: flex-end; }
}
</style>
