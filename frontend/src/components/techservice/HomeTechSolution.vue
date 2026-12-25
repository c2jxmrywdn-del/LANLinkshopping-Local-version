<template>
  <section class="hts" :class="{ 'is-embedded': embedded }" id="tech-solution" aria-labelledby="hts-title">
    <div class="hts-tint a" aria-hidden="true"></div>
    <div class="hts-tint b" aria-hidden="true"></div>

    <header class="hts-head" data-reveal="fade-up">
      <div class="hts-head-copy">
        <span class="hts-eyebrow">场景服务 · 产线升级与专人陪跑 + AI 赋能</span>
        <h2 id="hts-title">产线上的难题，<em>由人来解</em></h2>
        <p>
          工业生产中的技术难点、产线升级规划与定制化方案，从需求对接到顺利投产，
          全程有专人跟进；投产后继续提供售后响应、维保与远程协助，问题有人接，记录可追溯
          AI 负责把产线结构、运行状态和调试进度讲清楚
        </p>
      </div>
      <div class="hts-head-actions">
        <button type="button" class="hts-btn primary" :disabled="user.isAdmin" @click="consult">
          {{ submitLabel }} <ArrowRight v-if="canSubmit" :size="15" :stroke-width="2.4" />
        </button>
        <button type="button" class="hts-btn ghost" @click="goTech">
          场景服务 · 技术专利 <ArrowUpRight :size="14" :stroke-width="2.2" />
        </button>
        <button type="button" class="hts-btn ghost" @click="goWorkOrders">
          我的工单
        </button>
        <button type="button" class="hts-btn ghost" @click="goSuppliers">
          服务商目录
        </button>
        <span v-if="user.isAdmin" class="hts-role-note">运营账号请从后台发布工单</span>
      </div>
    </header>

    <!-- 双核心：平台资源匹配 / 专人全程陪跑 -->
    <div class="hts-cores" data-reveal="fade-up" data-delay="60">
      <article class="hts-core">
        <div class="hts-core-ico"><Handshake :size="19" :stroke-width="1.9" /></div>
        <div>
          <b>平台资源匹配</b>
          <p>按业务类型综合匹配最合适的服务商，平台负责筛选、协调与过程留痕，不让客户自己找资源</p>
        </div>
      </article>
      <article class="hts-core">
        <div class="hts-core-ico ai"><UserRound :size="19" :stroke-width="1.9" /></div>
        <div>
          <b>专人全程陪跑</b>
          <p>从需求梳理、服务商对接到投产后的售后跟进，固定陪跑人持续跟进，问题有人接、进度可追踪</p>
        </div>
      </article>
    </div>

    <div class="hts-main">
      <!-- 左：AI 产线预览 -->
      <div class="hts-preview" data-reveal="fade-up" data-delay="80">
        <div class="hts-card-head">
          <div>
            <span class="hts-card-eyebrow">AI PREVIEW</span>
            <h3>产线预览</h3>
          </div>
          <span class="hts-demo-badge">数字孪生 · 可交互</span>
        </div>
        <ProductionLinePreview />
        <p class="hts-preview-note">
          点击车间、产线、设备逐级下钻；四级指标由同一仿真引擎驱动，实际项目以现场勘测为准
        </p>
      </div>

      <!-- 右：服务流程 -->
      <div class="hts-flow" data-reveal="fade-up" data-delay="120">
        <div class="hts-card-head">
          <div>
            <span class="hts-card-eyebrow">PROCESS</span>
            <h3>从提出问题到投产售后</h3>
          </div>
        </div>
        <ol class="hts-steps">
          <li v-for="(s, i) in steps" :key="s.title" class="hts-step">
            <span class="hts-step-no">{{ String(i + 1).padStart(2, '0') }}</span>
            <div>
              <b>{{ s.title }}</b>
              <p>{{ s.desc }}</p>
            </div>
          </li>
        </ol>
      </div>
    </div>

    <!-- 服务场景 + 可选增值 -->
    <div class="hts-lower">
      <div class="hts-scenes" data-reveal="fade-up">
        <div class="hts-card-head">
          <div>
            <span class="hts-card-eyebrow">SCENARIOS</span>
            <h3>我们能帮上忙的场景</h3>
          </div>
        </div>
        <ul>
          <li v-for="s in scenes" :key="s">
            <Check :size="14" :stroke-width="2.6" aria-hidden="true" />
            <span>{{ s }}</span>
          </li>
        </ul>
        <p class="hts-scenes-note">面向全行业客户下面是常见问题，不在其中的也可以直接咨询</p>
      </div>

      <div class="hts-addon" data-reveal="fade-up" data-delay="60">
        <div class="hts-addon-head">
          <span class="hts-addon-tag">可选</span>
          <b>智能中枢系统配套</b>
        </div>
        <p>
          在技术方案之外，您可以自主选择是否叠加智能中枢：把产线数据、告警与调试记录集中到一处，方便后续运维不叠加也不影响技术方案本身的交付
        </p>
        <ul>
          <li><Radio :size="14" :stroke-width="2.2" /> 设备状态与告警统一查看</li>
          <li><History :size="14" :stroke-width="2.2" /> 调试与变更记录留痕</li>
          <li><BarChart3 :size="14" :stroke-width="2.2" /> 产线运行报表导出</li>
        </ul>
        <span class="hts-addon-note">按需选配，费用单独核算，签约前会说明清楚</span>
      </div>
    </div>

    <!-- 咨询入口 -->
    <div class="hts-cta" data-reveal="fade-up">
      <div class="hts-cta-copy">
        <b>提交需求，平台匹配 + 专人陪跑</b>
        <span>填写业务类型、公司、地址、联系方式、实际需求与预算，可上传现场照片或文档；平台按类型匹配服务商，并由专人全程陪跑</span>
      </div>
      <button type="button" class="hts-btn primary" :disabled="user.isAdmin" @click="consult">
        {{ submitLabel }} <ArrowRight v-if="canSubmit" :size="15" :stroke-width="2.4" />
      </button>
      <span v-if="user.isAdmin" class="hts-role-note on-dark">运营账号请从后台发布工单</span>
    </div>

    <!-- 工单表单：以抽屉形式承载，不打断首页浏览 -->
    <a-drawer
      v-model:open="formOpen"
      title="提交产线升级需求"
      :width="560"
      placement="right"
      destroy-on-close
    >
      <WorkOrderForm :initial-business-type="formPreset" @submitted="onSubmitted" />
    </a-drawer>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import {
  ArrowRight, ArrowUpRight, BarChart3, Check, Handshake, History, Radio, Sparkles, UserRound,
} from 'lucide-vue-next'
import ProductionLinePreview from './ProductionLinePreview.vue'
import WorkOrderForm from './WorkOrderForm.vue'
import { useUserStore } from '../../store/user'
import { normalizeBusinessTypeCode } from '../../utils/techWorkOrder'

// embedded：在 /scenario 场景服务页内嵌时隐藏自身顶部标题区与底部 CTA（与区块头部按钮重复），
// 首页（Home.vue）默认 false，保持原有完整头部与 CTA
const props = defineProps({
  embedded: { type: Boolean, default: false }
})
const router = useRouter()
const user = useUserStore()
const formOpen = ref(false)
const formPreset = ref('')
const emit = defineEmits(['ready'])
onMounted(() => nextTick(() => emit('ready')))
// 提交主体只限普通用户与商户：运营账号的职责是审核与派单，不作为需求方发单
const canSubmit = computed(() => user.logged && !user.isAdmin)
// 按钮文案随身份变化：未登录引导登录，运营账号引导去后台
const submitLabel = computed(() => {
  if (user.isAdmin) return '运营账号请从后台派单'
  if (!user.logged) return '登录后提交需求'
  return '提交需求，平台匹配 + 专人陪跑'
})

const steps = [
  { title: '提交服务工单', desc: '填写公司、地址、联系方式、实际需求与预算，可上传现场照片或文档' },
  { title: '平台匹配 · 专人陪跑', desc: '平台按业务类型综合匹配最优服务商，专人对接商家与客户，并通过平台消息、电话或邮箱联系您' },
  { title: '按需实地考察', desc: '需要看现场就安排到场，记录设备、节拍、场地与人员配置' },
  { title: '输出定制方案', desc: '结合工艺与预算给出升级方案，说明改什么、为什么改、要投入多少' },
  { title: '合同期全程跟进', desc: '合同期内由同一负责人跟进，节点、变更与风险都留记录' },
  { title: '调试与耐久验证', desc: '产线联调、试跑，并按约定周期做耐久测试，确认稳定后再交付' },
  { title: '顺利投产', desc: '验收通过后移交操作与维护要点，后续问题继续有人接' },
  { title: '售后持续跟进', desc: '投产后提供异常响应、定期维保与远程协助，备件和调试记录持续留痕' },
]

const scenes = [
  '生产过程中的技术难点排查',
  '产线升级规划与改造方案',
  '设备选型、工艺参数与节拍优化',
  '质量不稳、良品率上不去',
  '人工依赖重，想提升自动化程度',
  '新产线从规划到投产的整体方案',
  '投产后的异常响应、维保与远程协助',
  '生产管理/MES 落地诊断',
  '计划排产与插单优化',
  '质量追溯体系与批次追溯',
  '设备联网与 OEE 提升',
  'AI 计划排产与产能仿真',
  '物联网数据联动与私有云部署',
  '智能实时预警与动态化产线',
  '轻量化选配与分级产线联动选配',
  '技术成果转化与专利许可对接',
  '技术需求发布与专家匹配',
]

// 可选预设业务类型：仅接受已登记编码；模板 @click 直接传入事件对象时按无参处理
function consult(presetBusinessType) {
  const code = typeof presetBusinessType === 'string' ? normalizeBusinessTypeCode(presetBusinessType) : ''
  if (user.isAdmin) {
    message.info('平台运营账号不能提交服务工单，请使用普通用户或商户账号')
    return 'admin'
  }
  if (!user.logged) {
    message.info('请先登录后提交需求')
    // 在场景服务页触发时保留当前路径与 query/hash；带预设业务类型时写入 ?type=，
    // 登录回来后由场景服务页自动打开抽屉并预选该类型，并保留原分区锚点（如 #line-upgrade）
    const current = router.currentRoute.value
    let redirect = '/#tech-solution'
    if (current.path === '/scenario') {
      if (code) {
        // 保留其余 query 与当前分区 hash（如 #line-upgrade），登录回来后仍落在原分区并打开抽屉
        const rest = new URLSearchParams()
        for (const [key, value] of Object.entries(current.query || {})) {
          if (key === 'type' || value === undefined || value === null) continue
          if (Array.isArray(value)) value.forEach((v) => rest.append(key, String(v)))
          else rest.append(key, String(value))
        }
        const extra = rest.toString()
        redirect = `/scenario?type=${code}${extra ? `&${extra}` : ''}${current.hash || ''}`
      } else {
        redirect = current.fullPath
      }
    }
    router.push({ path: '/login', query: { redirect } })
    return 'login'
  }
  formPreset.value = code
  formOpen.value = true
  return 'open'
}

function onSubmitted(res) {
  formOpen.value = false
  // 提交成功跳独立页面：承载感谢文案与交流群入口，避免 drawer 关闭后信息一闪而过
  router.push({ name: 'tech-work-order-success', query: res?.orderNo ? { orderNo: res.orderNo } : {} })
}

function goTech() {
  router.push({ path: '/scenario', hash: '#tech-patent' })
}

function goWorkOrders() {
  router.push({ name: 'tech-work-orders' })
}

defineExpose({ consult })

function goSuppliers() {
  if (router.currentRoute.value.path === '/scenario') {
    const el = document.getElementById('suppliers')
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  router.push({ path: '/scenario', hash: '#suppliers' })
}
</script>

<style scoped>
.hts {
  position: relative;
  margin: 12px 0 48px;
  padding: 40px 6px 8px;
  scroll-margin-top: var(--ll-scenario-anchor-offset, 188px);
  color: var(--ll-ink, #13233A);
  /* 装饰光晕向右溢出会把手机端文档撑宽 100px；clip 只裁溢出，不影响内部 sticky/定位 */
  overflow: clip;
}
/* 场景服务内嵌模式：隐藏重复的顶部标题区与底部 CTA，并收紧上下留白（B 端信息密度） */
.hts.is-embedded {
  margin: 0 0 20px;
  padding: 4px 0 0;
}
.hts.is-embedded .hts-head,
.hts.is-embedded .hts-cta,
.hts.is-embedded .hts-tint { display: none; }
.hts.is-embedded .hts-cores { margin-bottom: 12px; }
.hts.is-embedded .hts-main { margin-bottom: 12px; }
.hts.is-embedded .hts-lower { margin-bottom: 0; }
.hts.is-embedded .hts-preview,
.hts.is-embedded .hts-flow,
.hts.is-embedded .hts-scenes,
.hts.is-embedded .hts-addon { padding: 18px 18px; }
.hts.is-embedded .hts-core { padding: 14px 16px; }
.hts.is-embedded .hts-card-head { margin-bottom: 12px; }
/* 深色模式：嵌入场景服务页时卡片翻转深底（与 techservice.css 暗色覆盖一致），文字保持浅色可读 */
[data-theme='dark'] .hts { color: var(--ll-ink, #e8edf5); }
[data-theme='dark'] .hts-core,
[data-theme='dark'] .hts-preview,
[data-theme='dark'] .hts-flow,
[data-theme='dark'] .hts-scenes,
[data-theme='dark'] .hts-addon {
  background: linear-gradient(160deg, #111827 0%, #141e30 100%);
  border-color: rgba(255, 255, 255, .08);
  box-shadow: none;
}
[data-theme='dark'] .hts-card-head h3,
[data-theme='dark'] .hts-core b,
[data-theme='dark'] .hts-scenes li,
[data-theme='dark'] .hts-addon-head b,
[data-theme='dark'] .hts-addon li,
[data-theme='dark'] .hts-step b { color: #e8edf5; }
[data-theme='dark'] .hts-core p,
[data-theme='dark'] .hts-step p,
[data-theme='dark'] .hts-scenes-note,
[data-theme='dark'] .hts-preview-note,
[data-theme='dark'] .hts-addon > p,
[data-theme='dark'] .hts-addon-note { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .hts-eyebrow,
[data-theme='dark'] .hts-card-eyebrow { color: #fbbf24; }
[data-theme='dark'] .hts-core-ico { background: rgba(111, 177, 228, .16); color: #7DD3FC; }
[data-theme='dark'] .hts-core-ico.ai { background: rgba(245, 158, 11, .18); color: #fbbf24; }
[data-theme='dark'] .hts-demo-badge { color: var(--ll-muted, #8fa0b5); background: rgba(255, 255, 255, .08); }
[data-theme='dark'] .hts-step-no { color: #7DD3FC; background: rgba(111, 177, 228, .16); border-color: rgba(125, 211, 252, .32); }
[data-theme='dark'] .hts-scenes li svg { color: #7DD3FC; }
[data-theme='dark'] .hts-addon-tag { color: #fbbf24; background: rgba(245, 158, 11, .18); }
[data-theme='dark'] .hts-addon li svg { color: #fbbf24; }
.hts-tint { position: absolute; border-radius: 50%; filter: blur(64px); pointer-events: none; }
.hts-tint.a { width: 480px; height: 300px; right: -110px; top: -30px; background: radial-gradient(circle, rgba(30, 110, 184, .14), transparent 68%); }
.hts-tint.b { width: 420px; height: 280px; left: -150px; bottom: 20px; background: radial-gradient(circle, rgba(200, 164, 92, .13), transparent 70%); }

.hts-head {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 28px;
  margin-bottom: 22px;
  padding: 0 8px;
}
.hts-eyebrow {
  display: inline-block;
  margin-bottom: 10px;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: .16em;
  color: var(--ll-brand-gold-strong, #80601F);
}
.hts-head h2 {
  margin: 0 0 10px;
  font-size: clamp(26px, 3.4vw, 38px);
  line-height: 1.16;
  letter-spacing: -.035em;
  color: var(--ll-brand-base, #13233A);
}
.hts-head h2 em { font-style: normal; color: var(--ll-brand-blue, #1E6EB8); }
.hts-head-copy p {
  margin: 0;
  max-width: 640px;
  font-size: 14px;
  line-height: 1.75;
  color: var(--ll-muted, #64748B);
}

.hts-head-actions { display: flex; gap: 10px; flex-shrink: 0; flex-wrap: wrap; }
.hts-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  padding: 10px 18px;
  border-radius: var(--ll-radius-md, 10px);
  border: 1px solid transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color .18s ease, border-color .18s ease, color .18s ease, box-shadow .18s ease;
  white-space: nowrap;
}
.hts-btn.primary {
  background: var(--ll-primary, #1E6EB8);
  color: #fff;
}
.hts-btn.primary:hover { background: var(--ll-primary-hover, #2774BD); }
.hts-btn.primary:active { background: var(--ll-primary-active, #155B9E); }
/* 运营账号不能作为需求方发单：按钮置灰不可点，旁边说明原因 */
.hts-btn.primary:disabled {
  background: rgba(19, 35, 58, .16);
  box-shadow: none;
  cursor: not-allowed;
  transform: none;
}
.hts-btn.ghost {
  background: rgba(255, 255, 255, .7);
  border-color: rgba(19, 35, 58, .14);
  color: var(--ll-ink, #13233A);
}
.hts-btn.ghost:hover { border-color: rgba(30, 110, 184, .5); color: var(--ll-brand-blue, #1E6EB8); }
.hts-btn:focus-visible { outline: 2px solid var(--ll-brand-blue, #1E6EB8); outline-offset: 2px; }
.hts-role-note {
  flex-basis: 100%;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ll-muted, #64748B);
}
.hts-role-note.on-dark { color: rgba(255, 255, 255, .66); flex-basis: auto; }

.hts-cores { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
.hts-core {
  display: flex;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 22px;
  background: linear-gradient(150deg, #FFFFFF 0%, #F4FAFF 62%, #E9F4FE 100%);
  border: 1px solid rgba(30, 110, 184, 0.14);
  box-shadow: 0 14px 34px -24px rgba(30, 110, 184, 0.38);
}
.hts-core-ico {
  flex-shrink: 0;
  width: 36px; height: 36px;
  display: grid; place-items: center;
  border-radius: var(--ll-radius-md, 10px);
  background: rgba(30, 110, 184, .10);
  color: var(--ll-primary, #1E6EB8);
}
.hts-core-ico.ai { background: rgba(200, 164, 92, .14); color: var(--ll-brand-gold-strong, #80601F); }
.hts-core b { display: block; margin-bottom: 2px; font-size: 14px; letter-spacing: -.01em; }
.hts-core p { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--ll-muted, #64748B); }

.hts-main { display: grid; grid-template-columns: 1.05fr .95fr; gap: 12px; margin-bottom: 12px; }
.hts-preview, .hts-flow, .hts-scenes, .hts-addon {
  border-radius: 24px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  background: linear-gradient(160deg, #FFFFFF 0%, #F4FAFF 64%, #E8F4FE 100%);
  box-shadow: 0 18px 44px -32px rgba(30, 110, 184, 0.42);
  padding: 16px 18px;
  min-width: 0;
}
.hts-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.hts-card-eyebrow {
  display: block;
  margin-bottom: 5px;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: .16em;
  color: var(--ll-brand-gold-strong, #80601F);
}
.hts-card-head h3 { margin: 0; font-size: 16.5px; letter-spacing: -.02em; color: var(--ll-brand-base, #13233A); }
.hts-demo-badge {
  flex-shrink: 0;
  padding: 3px 10px;
  border-radius: 99px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ll-muted, #64748B);
  background: rgba(19, 35, 58, .05);
}
.hts-preview-note { margin: 12px 0 0; font-size: 11px; line-height: 1.6; color: var(--ll-muted, #64748B); }

.hts-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.hts-step { position: relative; display: flex; gap: 14px; padding-bottom: 18px; }
.hts-step:last-child { padding-bottom: 0; }
.hts-step::before {
  content: "";
  position: absolute;
  left: 15px; top: 30px; bottom: 2px;
  width: 1.5px;
  background: linear-gradient(180deg, rgba(30, 110, 184, .28), rgba(30, 110, 184, .08));
}
.hts-step:last-child::before { display: none; }
.hts-step-no {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  width: 31px; height: 31px;
  display: grid; place-items: center;
  border-radius: 50%;
  font-size: 10.5px;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  color: var(--ll-brand-blue, #1E6EB8);
  background: rgba(30, 110, 184, .10);
  border: 1px solid rgba(30, 110, 184, .22);
}
.hts-step b { display: block; margin-bottom: 3px; font-size: 13px; color: var(--ll-ink, #13233A); }
.hts-step p { margin: 0; font-size: 12px; line-height: 1.65; color: var(--ll-muted, #64748B); }

.hts-lower { display: grid; grid-template-columns: 1.15fr .85fr; gap: 16px; margin-bottom: 16px; }
.hts-scenes ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 10px 18px; }
.hts-scenes li { display: flex; gap: 9px; font-size: 12.5px; line-height: 1.6; color: var(--ll-ink, #13233A); }
.hts-scenes li svg { flex-shrink: 0; margin-top: 3px; color: var(--ll-brand-blue, #1E6EB8); }
.hts-scenes-note { margin: 14px 0 0; font-size: 11px; line-height: 1.6; color: var(--ll-muted, #64748B); }

.hts-addon { background: linear-gradient(155deg, rgba(200, 164, 92, .14), rgba(255, 255, 255, .82) 55%, rgba(232, 244, 254, .9)); border-color: rgba(200, 164, 92, .3); }
.hts-addon-head { display: flex; align-items: center; gap: 9px; margin-bottom: 10px; }
.hts-addon-head b { font-size: 14.5px; letter-spacing: -.01em; color: var(--ll-brand-base, #13233A); }
.hts-addon-tag {
  padding: 2px 9px;
  border-radius: 99px;
  font-size: 10px;
  font-weight: 700;
  color: var(--ll-brand-gold-strong, #80601F);
  background: rgba(200, 164, 92, .18);
}
.hts-addon > p { margin: 0 0 12px; font-size: 12.5px; line-height: 1.7; color: var(--ll-muted, #64748B); }
.hts-addon ul { list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.hts-addon li { display: flex; align-items: center; gap: 9px; font-size: 12.5px; color: var(--ll-ink, #13233A); }
.hts-addon li svg { color: var(--ll-brand-gold-strong, #80601F); flex-shrink: 0; }
.hts-addon-note { font-size: 11px; line-height: 1.6; color: var(--ll-muted, #64748B); }

.hts-cta {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 20px 24px;
  border-radius: 18px;
  background: var(--ll-brand-hero-gradient, linear-gradient(125deg, #13233A, #1F3864));
  color: #fff;
  overflow: hidden;
}
.hts-cta::after {
  content: "";
  position: absolute;
  right: -60px; top: -80px;
  width: 260px; height: 260px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(200, 164, 92, .22), transparent 68%);
  pointer-events: none;
}
.hts-cta-copy b { display: block; margin-bottom: 4px; font-size: 15.5px; letter-spacing: -.01em; }
.hts-cta-copy span { font-size: 12.5px; color: rgba(255, 255, 255, .72); }

/* 窄屏：两列降单列，按钮换行 */
@media (max-width: 1024px) {
  .hts-head { flex-direction: column; align-items: flex-start; gap: 16px; }
  .hts-main, .hts-lower { grid-template-columns: 1fr; }
}
@media (max-width: 768px) {
  .hts { padding: 28px 0 4px; }
  .hts-head { padding: 0 4px; }
  .hts-cores { grid-template-columns: 1fr; }
  .hts-scenes ul { grid-template-columns: 1fr; }
  .hts-cta { flex-direction: column; align-items: flex-start; }
}
@media (max-width: 640px) {
  .hts-preview, .hts-flow, .hts-scenes, .hts-addon { padding: 14px 12px; border-radius: 18px; }
  .hts.is-embedded .hts-preview,
  .hts.is-embedded .hts-flow,
  .hts.is-embedded .hts-scenes,
  .hts.is-embedded .hts-addon { padding: 12px; }
  .hts.is-embedded .hts-scenes ul { gap: 6px; }
  .hts-step { padding-bottom: 12px; }
  .hts-head-actions { width: 100%; }
  .hts-btn { flex: 1; justify-content: center; }
}

@media (prefers-reduced-motion: reduce) {
  .hts-btn { transition: none; }
}
</style>
