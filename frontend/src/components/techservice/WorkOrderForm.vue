<template>
  <div class="wof">
    <div class="wof-head">
      <span class="wof-eyebrow">LINE UPGRADE · SERVICE WORK ORDER</span>
      <h3>提交产线升级需求</h3>
      <p>把现场情况写清楚，平台按业务类型匹配服务商，并由专人全程陪跑对接</p>
    </div>

    <a-form layout="vertical" :model="form" :rules="rules" ref="formRef" @finish="submit">
      <a-form-item label="业务类型" name="businessType">
        <a-select v-model:value="form.businessType" :options="businessTypeOptions"
                  placeholder="请选择最接近的业务类型" />
      </a-form-item>
      <div class="wof-grid">
        <a-form-item label="公司名称" name="companyName">
          <a-input v-model:value="form.companyName" :maxlength="120" placeholder="请填写公司全称" />
        </a-form-item>
        <a-form-item label="联系人" name="contactName">
          <a-input v-model:value="form.contactName" :maxlength="40" placeholder="怎么称呼您" />
        </a-form-item>
      </div>

      <a-form-item label="公司地址" name="address">
        <a-input v-model:value="form.address" :maxlength="255" placeholder="省 / 市 / 区 + 详细地址，便于按需实地考察" />
      </a-form-item>

      <div class="wof-grid">
        <a-form-item label="联系电话" name="contactPhone">
          <a-input v-model:value="form.contactPhone" :maxlength="11" placeholder="11 位手机号" />
        </a-form-item>
        <a-form-item label="电子邮箱" name="contactEmail">
          <a-input v-model:value="form.contactEmail" :maxlength="120" placeholder="用于发送方案与文档（选填）" />
        </a-form-item>
      </div>

      <a-form-item label="实际需求" name="demand">
        <a-textarea
          v-model:value="form.demand"
          :rows="5"
          :maxlength="4000"
          show-count
          placeholder="例：产线节拍上不去 / 良品率偏低 / 想做自动化改造请尽量说明现状、目标与限制条件"
        />
      </a-form-item>

      <div class="wof-grid">
        <a-form-item label="预算（选填）" name="budget">
          <a-input-number
            v-model:value="form.budget"
            :min="0"
            :precision="2"
            :step="10000"
            style="width: 100%"
            placeholder="留空表示待评估"
          >
            <template #addonBefore>¥</template>
          </a-input-number>
        </a-form-item>
        <a-form-item label="对接方式（可多选）" name="contactChannels">
          <a-checkbox-group v-model:value="form.contactChannels" :options="channelOptions" />
        </a-form-item>
      </div>

      <a-form-item label="现场资料（选填）">
        <div class="wof-upload">
          <input ref="fileInput" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf" @change="onPick" />
          <a-button :loading="uploading" @click="fileInput?.click()">
            <Paperclip :size="14" /> 上传照片 / 文档
          </a-button>
          <span class="wof-upload-hint">支持 JPG / PNG / WebP / PDF，单个不超过 25MB，最多 9 个</span>
        </div>
        <ul v-if="files.length" class="wof-files">
          <li v-for="f in files" :key="f.no">
            <span class="wof-file-name" :title="f.fileName">{{ f.fileName }}</span>
            <span class="wof-file-size">{{ formatSize(f.size) }}</span>
            <button type="button" class="wof-file-del" aria-label="移除文件" @click="removeFile(f.no)">
              <X :size="13" />
            </button>
          </li>
        </ul>
      </a-form-item>

      <a-form-item>
        <a-button type="primary" html-type="submit" size="large" block :loading="submitting">
          提交工单
        </a-button>
      </a-form-item>
    </a-form>
  </div>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { Paperclip, X } from 'lucide-vue-next'
import { attachmentApi, techWorkOrderApi } from '../../api'
import { LINE_UPGRADE_BUSINESS_TYPES, normalizeBusinessTypeCode } from '../../utils/techWorkOrder'

const props = defineProps({
  // 可选：从诊断卡片或 ?type= 进入时预选业务类型；非法值忽略
  initialBusinessType: { type: String, default: '' }
})
const emit = defineEmits(['submitted'])

const formRef = ref(null)
const fileInput = ref(null)
const uploading = ref(false)
const submitting = ref(false)
const files = ref([])

const channelOptions = [
  { label: '平台消息', value: 'MESSAGE' },
  { label: '电话', value: 'PHONE' },
  { label: '电子邮箱', value: 'EMAIL' },
]
const businessTypeOptions = LINE_UPGRADE_BUSINESS_TYPES

const form = reactive({
  businessType: normalizeBusinessTypeCode(props.initialBusinessType) || undefined,
  companyName: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  address: '',
  demand: '',
  budget: null,
  contactChannels: ['MESSAGE', 'PHONE'],
})

// 抽屉内表单保持挂载时，外部预设变化也要同步到下拉（仅合法编码覆盖）
watch(() => props.initialBusinessType, (code) => {
  const valid = normalizeBusinessTypeCode(code)
  if (valid) form.businessType = valid
})

const rules = {
  businessType: [{ required: true, message: '请选择业务类型', trigger: 'change' }],
  companyName: [{ required: true, message: '请填写公司名称', trigger: 'blur' }],
  contactName: [{ required: true, message: '请填写联系人', trigger: 'blur' }],
  contactPhone: [
    { required: true, message: '请填写联系电话', trigger: 'blur' },
    { pattern: /^1[3-9]\d{9}$/, message: '请填写正确的 11 位手机号', trigger: 'blur' },
  ],
  contactEmail: [{ type: 'email', message: '请填写正确的邮箱', trigger: 'blur' }],
  address: [{ required: true, message: '请填写公司地址', trigger: 'blur' }],
  demand: [{ required: true, message: '请描述实际需求', trigger: 'blur' }],
}

const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_FILES = 9

function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

async function onPick(event) {
  const picked = [...(event.target.files || [])]
  event.target.value = ''
  if (!picked.length) return
  if (files.value.length + picked.length > MAX_FILES) {
    message.warning(`最多上传 ${MAX_FILES} 个文件`)
    return
  }
  uploading.value = true
  try {
    // 串行上传：并发打满时后端会返回 429，逐个上传更稳，也便于定位失败的那个文件
    for (const file of picked) {
      if (file.size > MAX_FILE_BYTES) {
        message.error(`${file.name} 超过 25MB，已跳过`)
        continue
      }
      const view = await attachmentApi.upload('tech-work-order', file)
      if (view?.no) files.value.push(view)
    }
  } catch (e) {
    // 错误提示由 request.js 统一处理
  } finally {
    uploading.value = false
  }
}

function removeFile(no) {
  files.value = files.value.filter(f => f.no !== no)
}

async function submit() {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await techWorkOrderApi.create({
      ...form,
      contactChannels: form.contactChannels,
      attachmentNos: files.value.map(f => f.no),
    })
    emit('submitted', res)
    reset()
  } catch (e) {
    // 错误提示由 request.js 统一处理
  } finally {
    submitting.value = false
  }
}

function reset() {
  Object.assign(form, {
    businessType: undefined,
    companyName: '', contactName: '', contactPhone: '', contactEmail: '', address: '',
    demand: '', budget: null, contactChannels: ['MESSAGE', 'PHONE'],
  })
  files.value = []
  formRef.value?.clearValidate()
}

</script>

<style scoped>
.wof { display: flex; flex-direction: column; gap: 16px; }
.wof-head h3 { margin: 5px 0 6px; font-size: 17px; letter-spacing: -.02em; color: var(--ll-brand-base, #13233A); }
.wof-head p { margin: 0; font-size: 12.5px; line-height: 1.7; color: var(--ll-muted, #64748B); }
.wof-eyebrow {
  display: block; margin-bottom: 2px;
  font-size: 9.5px; font-weight: 800; letter-spacing: .16em;
  color: var(--ll-brand-gold-strong, #80601F);
}
.wof-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; }

.wof-upload { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.wof-upload input[type='file'] { display: none; }
.wof-upload-hint { font-size: 11px; color: var(--ll-muted, #64748B); }
.wof-files { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.wof-files li {
  display: flex; align-items: center; gap: 10px;
  padding: 7px 11px; border-radius: 9px;
  background: rgba(19, 35, 58, .035);
  border: 1px solid rgba(19, 35, 58, .07);
}
.wof-file-name { flex: 1; min-width: 0; font-size: 12px; color: var(--ll-ink, #13233A); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wof-file-size { flex-shrink: 0; font-size: 11px; color: var(--ll-muted, #64748B); }
.wof-file-del {
  flex-shrink: 0; display: grid; place-items: center;
  width: 22px; height: 22px; padding: 0;
  border: 0; border-radius: 50%; background: transparent;
  color: var(--ll-muted, #64748B); cursor: pointer;
}
.wof-file-del:hover { background: rgba(19, 35, 58, .08); color: var(--ll-ink, #13233A); }

@media (max-width: 768px) {
  .wof-grid { grid-template-columns: 1fr; }
}
</style>
