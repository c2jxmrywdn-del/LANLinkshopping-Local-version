<template>
  <TechPageShell>
    <section class="wo" aria-labelledby="wo-title">
      <header class="wo-head">
        <div>
          <span class="wo-eyebrow">SERVICE WORK ORDER</span>
          <h1 id="wo-title">{{ viewing ? '工单详情' : '我的工单' }}</h1>
          <p>{{ viewing ? '核对提交内容，并在下方直接和专人沟通' : '这里是你提交的技术解决方案工单，点开可以看详情和沟通记录' }}</p>
        </div>
        <button v-if="viewing" type="button" class="wo-back" @click="goList">全部工单</button>
      </header>

      <a-spin :spinning="loading">
        <template v-if="!viewing">
          <p v-if="!loading && !orders.length" class="wo-empty">还没有服务工单回到首页的「技术解决方案」即可创建</p>
          <ul v-else class="wo-list">
            <li v-for="item in orders" :key="item.orderId">
              <button type="button" class="wo-row" @click="openOrder(item.orderNo)">
                <span class="wo-row-top">
                  <b>{{ item.orderNo }}</b>
                  <em>{{ item.statusLabel || item.status }}</em>
                </span>
                <span class="wo-row-company">{{ item.companyName }}</span>
                <span class="wo-row-demand">{{ item.demand }}</span>
                <span class="wo-row-meta">{{ fmt(item.createTime) }}</span>
              </button>
            </li>
          </ul>
        </template>

        <article v-else-if="order" class="wo-detail">
          <div class="wo-status">
            <b>{{ order.orderNo }}</b>
            <em>{{ order.statusLabel || order.status }}</em>
          </div>
          <dl class="wo-facts">
            <div><dt>公司</dt><dd>{{ order.companyName }}</dd></div>
            <div><dt>联系人</dt><dd>{{ order.contactName }}</dd></div>
            <div><dt>电话</dt><dd>{{ order.contactPhone }}</dd></div>
            <div><dt>邮箱</dt><dd>{{ order.contactEmail || '未填写' }}</dd></div>
            <div class="span"><dt>地址</dt><dd>{{ order.address }}</dd></div>
            <div><dt>预算</dt><dd>{{ budgetText }}</dd></div>
            <div><dt>对接方式</dt><dd>{{ channelText }}</dd></div>
            <div><dt>接单专人</dt><dd>{{ order.assigneeName || '等待专人接单' }}</dd></div>
            <div><dt>提交时间</dt><dd>{{ fmt(order.createTime) }}</dd></div>
          </dl>
          <div class="wo-block">
            <h2>实际需求</h2>
            <p>{{ order.demand }}</p>
          </div>
          <div v-if="files.length" class="wo-block">
            <h2>现场资料</h2>
            <ul class="wo-files">
              <li v-for="file in files" :key="file.no">
                <a :href="file.url" target="_blank" rel="noopener noreferrer">{{ file.fileName || '附件' }}</a>
              </li>
            </ul>
          </div>

          <section id="work-order-talk" class="wo-talk">
            <div class="wo-talk-head">
              <h2>沟通</h2>
              <button type="button" class="wo-back" @click="talkOpen = !talkOpen">
                {{ talkOpen ? '收起沟通' : '展开沟通' }}
              </button>
            </div>
            <div v-show="talkOpen">
              <p v-if="notesError" class="wo-hint">沟通记录暂时没有加载出来，工单内容不受影响刷新页面后再试</p>
              <p v-else-if="!thread.length" class="wo-hint">还没有沟通补充现场情况后，接单专人会在这里回复</p>
              <ol v-else class="wo-thread">
                <li v-for="note in thread" :key="note.noteId" :class="{ mine: note.mine }">
                  <b>{{ note.mine ? '我' : (note.senderName || '专人') }}</b>
                  <p>{{ note.content }}</p>
                  <time>{{ fmt(note.createTime) }}</time>
                </li>
              </ol>
              <form class="wo-composer" @submit.prevent="send">
                <textarea
                  ref="composer"
                  v-model="draft"
                  maxlength="1000"
                  rows="3"
                  placeholder="补充现场情况，或回复专人"
                  :disabled="order.status === 'CANCELLED'"
                />
                <button type="submit" class="wo-send" :disabled="sending || order.status === 'CANCELLED'">
                  {{ sending ? '发送中…' : '发送' }}
                </button>
              </form>
            </div>
          </section>

          <div class="wo-actions">
            <button
              v-if="canCancel"
              type="button"
              class="wo-back"
              :disabled="cancelling"
              @click="cancelOrder"
            >{{ cancelling ? '撤回中…' : '撤回工单' }}</button>
          </div>
        </article>
        <template v-else-if="!loading">
          <p class="wo-empty">没有找到工单 {{ route.params.orderNo }}普通用户和商户只能查看自己提交的工单，下面是当前账号的记录</p>
          <ul v-if="orders.length" class="wo-list">
            <li v-for="item in orders" :key="item.orderId">
              <button type="button" class="wo-row" @click="openOrder(item.orderNo)">
                <span class="wo-row-top">
                  <b>{{ item.orderNo }}</b>
                  <em>{{ item.statusLabel || item.status }}</em>
                </span>
                <span class="wo-row-company">{{ item.companyName }}</span>
                <span class="wo-row-demand">{{ item.demand }}</span>
              </button>
            </li>
          </ul>
        </template>
      </a-spin>
    </section>
  </TechPageShell>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import TechPageShell from '../../components/techservice/TechPageShell.vue'
import { techWorkOrderApi } from '../../api'

const route = useRoute()
const router = useRouter()
const loading = ref(false)
const submittingNote = ref(false)
const cancelling = ref(false)
const orders = ref([])
const order = ref(null)
const thread = ref([])
const notesError = ref(false)
const draft = ref('')
const talkOpen = ref(true)
const composer = ref(null)

const viewing = computed(() => !!route.params.orderNo)
const sending = computed(() => submittingNote.value)
const files = computed(() => Array.isArray(order.value?.attachments) ? order.value.attachments : [])
const canCancel = computed(() => order.value && ['SUBMITTED', 'PUBLISHED'].includes(order.value.status) && order.value.mine !== false)
const budgetText = computed(() => {
  const value = order.value?.budget
  if (value === null || value === undefined || value === '') return '待评估'
  return `¥ ${value}`
})
const channelText = computed(() => {
  const raw = String(order.value?.contactChannels || '')
  const names = { PHONE: '电话', EMAIL: '电子邮箱', MESSAGE: '平台消息' }
  const text = raw.split(',').map(item => names[item.trim()] || '').filter(Boolean)
  return text.length ? text.join('、') : '平台消息'
})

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

function goList() {
  router.push({ name: 'tech-work-orders' })
}

function openOrder(orderNo) {
  router.push({ name: 'tech-work-order-detail', params: { orderNo }, query: { talk: '1' } })
}

async function loadNotes(orderId) {
  notesError.value = false
  try {
    const rows = await techWorkOrderApi.notes(orderId)
    thread.value = Array.isArray(rows) ? rows : []
  } catch {
    thread.value = []
    notesError.value = true
  }
}

async function load() {
  loading.value = true
  try {
    const mine = await techWorkOrderApi.mine()
    orders.value = Array.isArray(mine) ? mine : []
    const orderNo = route.params.orderNo ? String(route.params.orderNo) : ''
    if (!orderNo) {
      order.value = null
      thread.value = []
      return
    }
    let hit = orders.value.find(item => item.orderNo === orderNo)
    if (hit) {
      order.value = await techWorkOrderApi.detail(hit.orderId)
    } else {
      try {
        order.value = await techWorkOrderApi.byNo(orderNo)
      } catch {
        order.value = null
      }
    }
    if (order.value?.orderId) await loadNotes(order.value.orderId)
    talkOpen.value = true
    if (route.query.talk === '1') {
      await nextTick()
      document.getElementById('work-order-talk')?.scrollIntoView({ block: 'start' })
      composer.value?.focus()
    }
  } catch {
    orders.value = orders.value || []
  } finally {
    loading.value = false
  }
}

async function send() {
  const text = draft.value.trim()
  if (!text || !order.value?.orderId || submittingNote.value) return
  submittingNote.value = true
  try {
    const note = await techWorkOrderApi.addNote(order.value.orderId, text)
    if (note) thread.value = [...thread.value, note]
    draft.value = ''
    notesError.value = false
    message.success('已发送')
  } catch {
    // 错误提示由请求层处理
  } finally {
    submittingNote.value = false
  }
}

async function cancelOrder() {
  if (!order.value?.orderId || cancelling.value) return
  cancelling.value = true
  try {
    await techWorkOrderApi.cancel(order.value.orderId)
    message.success('工单已撤回')
    await load()
  } catch {
    // 错误提示由请求层处理
  } finally {
    cancelling.value = false
  }
}

watch(() => route.fullPath, () => { load() }, { immediate: true })
</script>

<style scoped>
.wo { max-width: 880px; margin: 0 auto; padding: 28px 16px 64px; }
.wo-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-end; margin-bottom: 18px; }
.wo-eyebrow { display: block; margin-bottom: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: .16em; color: var(--ll-brand-gold-strong, #80601F); }
.wo-head h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: -.03em; color: var(--ll-brand-base, #13233A); }
.wo-head p { margin: 0; max-width: 560px; font-size: 13.5px; line-height: 1.7; color: var(--ll-muted, #64748B); }
.wo-back, .wo-send {
  padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(19, 35, 58, .14);
  background: #fff; color: var(--ll-ink, #13233A); font: inherit; font-size: 13px; cursor: pointer;
}
.wo-send { background: var(--ll-brand-blue, #1E6EB8); border-color: transparent; color: #fff; }
.wo-send:disabled, .wo-back:disabled { opacity: .55; cursor: default; }
.wo-empty, .wo-hint { margin: 12px 0; font-size: 13.5px; line-height: 1.7; color: var(--ll-muted, #64748B); }
.wo-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.wo-row {
  width: 100%; text-align: left; font: inherit; cursor: pointer;
  padding: 14px 16px; border-radius: 16px; border: 1px solid rgba(19, 35, 58, .08);
  background: rgba(255,255,255,.86); display: flex; flex-direction: column; gap: 4px;
}
.wo-row:hover { border-color: rgba(30, 110, 184, .45); }
.wo-row-top, .wo-status { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.wo-row-top b, .wo-status b { font-size: 13px; color: var(--ll-brand-blue, #1E6EB8); }
.wo-row-top em, .wo-status em {
  font-style: normal; font-size: 12px; padding: 2px 8px; border-radius: 999px;
  background: rgba(30, 110, 184, .1); color: var(--ll-brand-blue, #1E6EB8);
}
.wo-row-company { font-size: 14px; font-weight: 650; color: var(--ll-ink, #13233A); }
.wo-row-demand {
  font-size: 13px; color: var(--ll-muted, #64748B); line-height: 1.6;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.wo-row-meta { font-size: 12px; color: var(--ll-muted, #64748B); }
.wo-detail, .wo-talk {
  padding: 18px; border-radius: 18px; border: 1px solid rgba(19, 35, 58, .08); background: rgba(255,255,255,.9);
}
.wo-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 18px; margin: 16px 0; }
.wo-facts .span { grid-column: 1 / -1; }
.wo-facts dt { font-size: 12px; color: var(--ll-muted, #64748B); }
.wo-facts dd { margin: 2px 0 0; font-size: 14px; color: var(--ll-ink, #13233A); }
.wo-block h2, .wo-talk h2 { margin: 0 0 8px; font-size: 15px; color: var(--ll-ink, #13233A); }
.wo-block p { margin: 0; white-space: pre-wrap; line-height: 1.7; font-size: 14px; }
.wo-files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.wo-files a { color: var(--ll-brand-blue, #1E6EB8); }
.wo-talk { margin-top: 14px; scroll-margin-top: 96px; }
.wo-talk-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.wo-thread { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.wo-thread li { max-width: 86%; padding: 10px 12px; border-radius: 12px; background: rgba(19, 35, 58, .04); }
.wo-thread li.mine { margin-left: auto; background: rgba(30, 110, 184, .1); }
.wo-thread b { font-size: 12px; }
.wo-thread p { margin: 4px 0; font-size: 14px; line-height: 1.6; white-space: pre-wrap; }
.wo-thread time { font-size: 11px; color: var(--ll-muted, #64748B); }
.wo-composer { display: flex; flex-direction: column; gap: 8px; }
.wo-composer textarea {
  width: 100%; resize: vertical; min-height: 76px; padding: 10px 12px; border-radius: 12px;
  border: 1px solid rgba(19, 35, 58, .14); font: inherit; font-size: 14px;
}
.wo-actions { margin-top: 14px; }
@media (max-width: 640px) {
  .wo-head, .wo-facts { grid-template-columns: 1fr; }
  .wo-head { flex-direction: column; align-items: flex-start; }
  .wo-facts { display: grid; }
}
</style>
