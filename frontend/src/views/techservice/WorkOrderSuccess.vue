<template>
  <TechPageShell>
    <section class="wos" aria-labelledby="wos-title">
      <div class="wos-card" data-reveal="fade-up">
        <div class="wos-icon" aria-hidden="true">
          <CheckCircle2 :size="38" :stroke-width="1.6" />
        </div>
        <h1 id="wos-title">工单已提交</h1>
        <p class="wos-thanks">
          感谢您对本平台的信任与支持，在工作日的24小时内将会有专员与您联系，请您耐心等待
        </p>
        <p v-if="orderNo" class="wos-no">
          工单编号 <code>{{ orderNo }}</code>
        </p>

        <div class="wos-groups" aria-label="交流群">
          <article v-for="g in groups" :key="g.key" class="wos-group">
            <div class="wos-qr">
              <img
                v-if="qrMap[g.key]"
                :src="qrMap[g.key]"
                :alt="`${g.name}二维码`"
                width="148"
                height="148"
              />
              <span v-else-if="qrMap[g.key] === false" class="wos-qr-pending">请使用下方链接</span>
              <span v-else class="wos-qr-pending">二维码生成中</span>
            </div>
            <b>{{ g.name }}</b>
            <small>{{ g.hint }}</small>
            <a
              v-if="g.link"
              class="wos-group-link"
              :href="g.link"
              :title="g.label"
              target="_blank"
              rel="noopener noreferrer"
            >{{ g.label }}</a>
            <button
              v-else
              type="button"
              class="wos-group-link"
              @click="copyLabel(g)"
            >{{ g.label }}</button>
          </article>
        </div>

        <div class="wos-actions">
          <button type="button" class="wos-btn primary" @click="goHome">返回首页</button>
          <button type="button" class="wos-btn ghost" @click="goMine">查看我的工单</button>
        </div>
      </div>
    </section>
  </TechPageShell>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { CheckCircle2 } from 'lucide-vue-next'
import TechPageShell from '../../components/techservice/TechPageShell.vue'
import { resolveCommunityGroups } from '../../config/techCommunityGroups'
import { renderQrToDataUrl } from '../../utils/qrCode'

const route = useRoute()
const router = useRouter()
const orderNo = ref(String(route.query.orderNo || ''))

const groups = resolveCommunityGroups({
  wecom: import.meta.env.VITE_TECH_GROUP_WECOM,
  feishu: import.meta.env.VITE_TECH_GROUP_FEISHU,
  dingtalk: import.meta.env.VITE_TECH_GROUP_DINGTALK,
})
const qrMap = reactive({})

async function copyLabel(group) {
  const text = group.label
  try {
    await navigator.clipboard.writeText(text)
    message.success('微信号已复制')
  } catch {
    message.info(text)
  }
}

function goHome() {
  router.push('/')
}

function goMine() {
  if (orderNo.value) {
    router.push({ name: 'tech-work-order-detail', params: { orderNo: orderNo.value }, query: { talk: '1' } })
    return
  }
  router.push({ name: 'tech-work-orders' })
}

onMounted(async () => {
  await Promise.all(groups.map(async (group) => {
    try {
      qrMap[group.key] = await renderQrToDataUrl(group.qrText, { width: 296, margin: 1 })
    } catch {
      qrMap[group.key] = false
    }
  }))
})
</script>

<style scoped>
.wos {
  display: flex;
  justify-content: center;
  padding: 48px 16px 64px;
}

.wos-card {
  width: 100%;
  max-width: 760px;
  padding: 40px 40px 32px;
  border-radius: 24px;
  border: 1px solid rgba(19, 35, 58, .07);
  background: linear-gradient(180deg, rgba(255, 255, 255, .96), rgba(255, 255, 255, .80));
  box-shadow: 0 34px 80px -46px rgba(19, 35, 58, .45), inset 0 1px 0 rgba(255, 255, 255, .95);
  text-align: center;
}

.wos-icon {
  display: grid;
  place-items: center;
  width: 72px;
  height: 72px;
  margin: 0 auto 18px;
  border-radius: 50%;
  background: rgba(16, 185, 129, .10);
  border: 1px solid rgba(16, 185, 129, .22);
  color: #10B981;
}

.wos h1 {
  margin: 0 0 12px;
  font-size: 26px;
  letter-spacing: -.02em;
  color: var(--ll-brand-base, #13233A);
}

.wos-thanks {
  margin: 0 auto;
  max-width: 480px;
  font-size: 14px;
  line-height: 1.8;
  color: var(--ll-muted, #64748B);
}

.wos-no {
  margin: 14px 0 0;
  font-size: 12.5px;
  color: var(--ll-muted, #64748B);
}
.wos-no code {
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(19, 35, 58, .06);
  font-size: 12.5px;
  color: var(--ll-brand-blue, #1E6EB8);
}

.wos-groups {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin: 28px 0 22px;
  text-align: center;
}
.wos-group {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 14px 10px 12px;
  border-radius: 16px;
  border: 1px solid rgba(19, 35, 58, .08);
  background: rgba(255, 255, 255, .72);
}
.wos-qr {
  display: grid;
  place-items: center;
  width: 148px;
  height: 148px;
  margin-bottom: 4px;
  border-radius: 12px;
  background: #fff;
  border: 1px solid rgba(19, 35, 58, .08);
  overflow: hidden;
}
.wos-qr img {
  width: 148px;
  height: 148px;
  display: block;
}
.wos-qr-pending {
  font-size: 12px;
  color: var(--ll-muted, #64748B);
}
.wos-group b {
  font-size: 13px;
  color: var(--ll-ink, #13233A);
}
.wos-group small {
  font-size: 11px;
  line-height: 1.5;
  color: var(--ll-muted, #64748B);
}
.wos-group-link {
  max-width: 100%;
  margin-top: 2px;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ll-brand-blue, #1E6EB8);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wos-actions {
  display: flex;
  gap: 12px;
  justify-content: center;
}
.wos-btn {
  padding: 11px 22px;
  border-radius: 11px;
  border: 1px solid transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  transition: transform .18s ease, border-color .18s ease;
}
.wos-btn.primary {
  background: var(--ll-brand-blue, #1E6EB8);
  color: #fff;
  box-shadow: 0 8px 20px -8px rgba(30, 110, 184, .65);
}
.wos-btn.primary:hover { transform: translateY(-1px); }
.wos-btn.ghost {
  background: rgba(255, 255, 255, .7);
  border-color: rgba(19, 35, 58, .14);
  color: var(--ll-ink, #13233A);
}
.wos-btn.ghost:hover { border-color: rgba(30, 110, 184, .5); color: var(--ll-brand-blue, #1E6EB8); }

@media (max-width: 640px) {
  .wos { padding: 28px 12px 48px; }
  .wos-card { padding: 28px 20px 24px; border-radius: 18px; }
  .wos h1 { font-size: 22px; }
  .wos-groups { grid-template-columns: 1fr; }
  .wos-group { max-width: 280px; margin: 0 auto; width: 100%; }
  .wos-actions { flex-direction: column; }
  .wos-btn { width: 100%; }
}
</style>
