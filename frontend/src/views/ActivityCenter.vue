<template>
  <div class="cp-page">
    <!-- Apple iOS 灵动岛 (Dynamic Island) 态势感知与真实业务通报 (全端适配 Safe Area) -->
    <AppleDynamicIsland
      :title="islandData.title"
      :icon="islandData.icon"
      :description="islandData.description"
      :badge="islandData.badge"
      :status-type="islandData.statusType"
      :progress="islandData.progress"
      :progress-text="islandData.progressText"
      :primary-text="islandData.primaryText"
      @primary-click="handleIslandAction"
    />

    <!--
      企业采购工作台式页头。

      改版前是营销页大标题 + 胶囊按钮，读起来像消费电商的促销页；
      企业客户关心的是「这个月能省多少、账期够不够用、还有什么待办」，
      所以这里换成：面包屑式标题 + 一句话定位 + 四个可核对指标的汇总条。
    -->
    <header class="cp-hero">
      <div class="cp-hero-copy">
        <span class="cp-eyebrow">PROCUREMENT POLICY · 采购政策中心</span>
        <h1>采购政策与账期</h1>
        <p>集中查看平台采购券、价格政策与积分返利，管理企业账期额度与待办事项。</p>
      </div>
      <div class="cp-hero-links">
        <button type="button" class="cp-btn primary" @click="$router.push('/coupons')">
          我的采购券 <span class="cp-btn-count" v-if="couponCount">{{ couponCount }}</span>
        </button>
        <button type="button" class="cp-btn" @click="$router.push('/credit-term')">企业账期</button>
        <button type="button" class="cp-btn" @click="$router.push('/activity/rules')">政策规则</button>
      </div>
    </header>

    <!-- 企业采购汇总条：四个可核对的数字，替代原来的"进行中活动数" -->
    <section class="cp-summary" aria-label="采购汇总">
      <div class="cp-sum-item">
        <span class="cp-sum-label">生效政策</span>
        <b class="cp-sum-value"><NumberTicker :value="activePolicyCount" /><i>项</i></b>
      </div>
      <div class="cp-sum-item">
        <span class="cp-sum-label">本月可节省</span>
        <b class="cp-sum-value"><i>¥</i><NumberTicker :value="monthSaving" /></b>
      </div>
      <div class="cp-sum-item">
        <span class="cp-sum-label">账期可用额度</span>
        <b class="cp-sum-value" :class="{ muted: !userHasCredit }">
          <template v-if="userHasCredit"><i>¥</i><NumberTicker :value="Number(creditAvailable)" /></template>
          <template v-else>{{ creditAvailable }}</template>
        </b>
      </div>
      <div class="cp-sum-item">
        <span class="cp-sum-label">待办</span>
        <b class="cp-sum-value"><NumberTicker :value="todoCount" /><i>项</i></b>
      </div>
    </section>

    <!-- Apple Cards Carousel 真实 B2B 热销现货画廊 (Aceternity UI 移植，全端自适应触控) -->
    <section id="apple-carousel-sec" class="apple-showcase-section">
      <AppleCardsCarousel
        :items="carouselProducts"
        title="平台热销大促甄选"
        subtitle="LANLINK B2B SPOTLIGHT · 官方直发"
        @add-cart="handleAddToCart"
        @card-action="handleProductBuy"
      />
    </section>

    <!--
      企业采购面板：账期额度 / 价格政策 / 会员协议价 / 签到返利。
      改版前是 3D 倾斜玻璃卡 + 镜面高光，视觉上像消费品的沉浸式体验；
      这里换成平铺的业务面板：左边是数值与状态，右边是唯一的主操作。
    -->
    <section class="cp-panels">
      <header class="cp-panels-head">
        <div>
          <span class="cp-eyebrow">ACCOUNT OVERVIEW · 账户与政策</span>
          <h2>企业采购账户</h2>
        </div>
        <p>以下数据来自你的企业账户，可随时核对；金额与额度以结算页和账期账单为准。</p>
      </header>
      <div class="cp-panels-grid">
        <!-- 业务卡片 1: 企业信用账期 (真实授信状态) -->
        <article class="cp-panel">
          <div class="cp-panel-top">
            <span class="cp-panel-tag">CREDIT TERMS</span>
            <span class="cp-panel-status" :class="userHasCredit ? 'ok' : 'idle'">
              {{ userHasCredit ? '授信已生效' : '未开通' }}
            </span>
          </div>
          <h3>企业账期额度</h3>
          <p class="cp-panel-desc">
            {{ userHasCredit
              ? `可用额度 ¥${creditLimit}，支持先采购后付款与对公集中核销，按月出账。`
              : '开通后可享循环授信，采购时直接使用账期结算，按月对账还款。' }}
          </p>
          <dl class="cp-panel-kv">
            <div><dt>可用额度</dt><dd>{{ userHasCredit ? '¥' + creditLimit : '—' }}</dd></div>
            <div><dt>结算方式</dt><dd>先货后款</dd></div>
          </dl>
          <button type="button" class="cp-panel-btn" @click="$router.push('/credit-term')">
            {{ userHasCredit ? '查看账期账单' : '申请开通账期' }}
          </button>
        </article>

        <!-- 业务卡片 2: 真实后端秒杀活动 (动态提取自 acts 中的 flash_sale) -->
        <article class="cp-panel">
          <div class="cp-panel-top">
            <span class="cp-panel-tag">PRICE POLICY</span>
            <span class="cp-panel-status" :class="activeFlashSale ? 'ok' : 'idle'">
              {{ activeFlashSale ? '生效中' : '暂无' }}
            </span>
          </div>
          <h3>{{ activeFlashSale ? activeFlashSale.title : '阶梯价格政策' }}</h3>
          <p class="cp-panel-desc">
            {{ activeFlashSale
              ? `当前政策剩余 ${remainText(activeFlashSale.endTime)}，在有效期内下单自动适用，无需领券。`
              : '按采购量分档计价，达到对应数量后结算页自动按阶梯单价计算。' }}
          </p>
          <dl class="cp-panel-kv">
            <div><dt>优惠方式</dt><dd>{{ activeFlashSale ? rateText(activeFlashSale.discountRate) + ' 折' : '阶梯折扣' }}</dd></div>
            <div><dt>适用范围</dt><dd>{{ activeFlashSale && activeFlashSale.indName ? activeFlashSale.indName + '行业' : '全场商品' }}</dd></div>
          </dl>
          <button type="button" class="cp-panel-btn" @click="activeFlashSale ? goDetail(activeFlashSale) : $router.push('/mall')">
            查看适用商品
          </button>
        </article>

        <!-- 业务卡片 3: VIP 批发采购与会员积分抵扣 -->
        <article class="cp-panel">
          <div class="cp-panel-top">
            <span class="cp-panel-tag">MEMBER TERMS</span>
            <span class="cp-panel-status" :class="user.isVip ? 'ok' : 'idle'">
              {{ user.isVip ? 'VIP 生效' : '未开通 VIP' }}
            </span>
          </div>
          <h3>会员协议价与积分抵扣</h3>
          <p class="cp-panel-desc">
            VIP 企业账户享阶梯协议价，累计积分可按规则抵扣货款，专属顾问协同跟单。
          </p>
          <dl class="cp-panel-kv">
            <div><dt>协议折扣</dt><dd>9.5 折</dd></div>
            <div><dt>积分抵扣</dt><dd>可用</dd></div>
          </dl>
          <button type="button" class="cp-panel-btn" @click="$router.push('/membership')">查看会员条款</button>
        </article>

        <!-- 业务卡片 4: 每日签到（会员激励：连续天数徽标 + 本月签到日历 + 幂等签到） -->
        <article class="cp-panel ck-card">
          <div class="cp-panel-top">
            <span class="cp-panel-tag">POINTS REBATE</span>
            <span class="cp-panel-status" :class="checkinState.signedToday ? 'ok' : 'idle'">{{ checkinBadgeText }}</span>
          </div>
          <div class="glass-deal-inner ck-inner">
            <div class="ck-info">
              <h3>每日签到返积分</h3>
              <p class="glass-deal-desc ck-note">{{ checkinNote }}</p>
              <!-- 7 天签到积分阶梯（可视化）：后端 checkinPointsFor 档位为 10 分起步、连签每日 +5、第 7 天起封顶 40，
                   此处仅做前端展示，档位与断签/幂等口径全部沿用后端 -->
              <div v-if="logged()" class="ck-ladder" role="img" aria-label="连续签到 7 天积分阶梯">
                <span v-for="(pts, idx) in CK_LADDER" :key="idx" class="ck-lstep"
                      :class="{ done: ladderDone(idx), next: ladderNext(idx) }">
                  <b>{{ idx + 1 }}</b>
                  <small>+{{ pts }}</small>
                  <i v-if="ladderTag(idx)">{{ ladderTag(idx) }}</i>
                </span>
              </div>
              <p class="ck-ladder-note" v-if="ladderNote">{{ ladderNote }}</p>
              <div class="glass-deal-footer">
                <div class="glass-deal-price">
                  <Gift :size="20" class="ck-gift" />
                  <span class="amount">{{ signedThisMonth }}</span>
                  <span class="credit-sub">本月已签</span>
                </div>
                <button type="button" class="cp-panel-btn" :disabled="checkinState.signedToday || checkinLoading" @click="doCheckin">
                  {{ checkinState.signedToday ? '已签到' : '立即签到' }}
                </button>
              </div>
            </div>
            <div class="ck-cal" role="img" aria-label="本月签到日历">
              <div class="ck-week"><span v-for="w in CK_WEEK" :key="w">{{ w }}</span></div>
              <div class="ck-grid">
                <i v-for="n in checkinLead" :key="'lead' + n" class="ck-blank" aria-hidden="true"></i>
                <span v-for="d in checkinDays" :key="d" class="ck-cell"
                      :class="{ signed: signedPointsOf(d) !== undefined, today: d === todayNum }">
                  <b>{{ d }}</b>
                  <small v-if="signedPointsOf(d) !== undefined">+{{ signedPointsOf(d) }}</small>
                </span>
              </div>
            </div>
          </div>
        </article>
      </div>
    </section>

    <!-- iOS 分段控件 -->
    <div id="activity-tabs-sec" class="cp-seg" role="tablist">
      <button v-for="t in TABS" :key="t.key" type="button" role="tab"
              class="cp-seg-item" :class="{ on: tab === t.key }" @click="switchTab(t.key)">
        {{ t.label }}
      </button>
    </div>

    <!-- 领券 tab 引流入口：独立券池页（一键批量领取，逐券原子） -->
    <div v-if="tab === 'coupon'" class="cp-tab-entry">
      <button type="button" class="cp-tab-entry-btn" @click="$router.push('/coupons')">
        进入领券中心，一键批量领取 <ArrowRight :size="12" :stroke-width="2.4" />
      </button>
    </div>

    <a-spin :spinning="loading">
      <div class="cp-grid" v-if="acts.length">
        <template v-for="c in acts" :key="c.campaignId">
          <!-- ============ 券票（领券活动） ============ -->
          <article v-if="c.type === 'coupon'" class="tk" :class="accent(c.accent)" @click="goDetail(c)">
            <div class="tk-stub">
              <span class="tk-kind">{{ c.discountRate ? '折扣' : '满减券' }}</span>
              <div class="tk-value">
                <template v-if="c.discountRate"><b>{{ rateText(c.discountRate) }}</b><i>折</i></template>
                <template v-else><i>¥</i><b>{{ trimZero(c.benefitAmount) }}</b></template>
              </div>
              <span class="tk-th">{{ c.threshold > 0 ? `满${trimZero(c.threshold)}可用` : '无门槛' }}</span>
            </div>
            <div class="tk-body">
              <div class="tk-row1">
                <span class="tk-scope">{{ c.scope === 'prod' && c.merName ? '店铺 · ' + c.merName : (c.indName ? c.indName + '专享' : '全场通用') }}</span>
                <span class="tk-remain" v-if="c.remainQuota >= 0">余 {{ c.remainQuota }}</span>
              </div>
              <h3>{{ c.title }}</h3>
              <div class="tk-valid">{{ validText(c) }}</div>
              <div class="tk-actions">
                <button type="button" class="tk-btn" :disabled="!c.canClaim || !!actingId" @click.stop="claim(c)">
                  {{ actingId === c.campaignId ? '领取中…' : (c.limitReached ? '已领取' : (c.remainQuota === 0 ? '已抢完' : '立即领取')) }}
                </button>
                <span class="tk-stamp" v-if="c.limitReached">已领取</span>
              </div>
            </div>
          </article>

          <!-- ============ 限时秒杀：深色卡 + Border Beam Panel ============ -->
          <BeamPanel v-else-if="c.type === 'flash_sale'" role="article" class="fk" :radius="22" :seed="7"
                     :colors="['#ffb340']" :hover-speed="300" @click="goDetail(c)">
            <Meteors class="fk-meteors" :number="5" :min-duration="5" :max-duration="9"
                     color="#f2b544" tail-length="64px" />
            <div class="fk-tag"><Zap :size="13" class="inline-block shrink-0 align-middle mr-1 text-amber-400" /> <AnimatedShinyText class="on-dark" :shimmer-width="80">限时秒杀</AnimatedShinyText></div>
            <div class="fk-count">
              <span class="fk-cd">{{ remainText(c.endTime) }}</span>
              <span class="fk-cd-label" v-if="remainMs(c.endTime) > 0">后结束</span>
            </div>
            <h3>{{ c.title }}</h3>
            <div class="fk-benefit">
              <b>{{ rateText(c.discountRate) }}</b><i>折</i>
              <em v-if="c.benefitAmount">最高减 ¥{{ trimZero(c.benefitAmount) }}</em>
            </div>
            <div class="fk-foot">
              <span>{{ c.indName ? c.indName + '行业' : '全场商品' }} · 满足门槛自动享</span>
              <button type="button" class="fk-btn" @click.stop="$router.push('/mall')">去抢购</button>
            </div>
          </BeamPanel>

          <!-- ============ 满减 / 折扣：白卡 ============ -->
          <article v-else-if="['full_reduce','discount'].includes(c.type)" class="pc" :class="accent(c.accent)" @click="goDetail(c)">
            <div class="pc-head">
              <span class="pc-type">{{ typeLabel(c.type) }}</span>
              <span class="pc-scope">{{ c.indName ? c.indName + '行业' : '全场' }}</span>
            </div>
            <div class="pc-benefit">
              <template v-if="c.type === 'full_reduce'"><small>满 ¥{{ trimZero(c.threshold) }}</small><b>减 ¥{{ trimZero(c.benefitAmount) }}</b></template>
              <template v-else><b>{{ rateText(c.discountRate) }}<i>折</i></b><small v-if="c.benefitAmount">最高减 ¥{{ trimZero(c.benefitAmount) }}</small></template>
            </div>
            <h3>{{ c.title }}</h3>
            <div class="pc-foot">
              <span class="pc-valid">{{ validText(c) }}</span>
              <span class="pc-go">结算自动享 <ArrowRight :size="12" :stroke-width="2.4" /></span>
            </div>
          </article>

          <!-- ============ 积分激励：金色浅底卡 ============ -->
          <article v-else class="gc" @click="goDetail(c)">
            <div class="gc-icon"><Gift :size="28" class="text-white drop-shadow" /></div>
            <div class="gc-main">
              <div class="gc-head">
                <span class="gc-type">{{ c.type === 'register' ? '注册有礼' : '消费有礼' }}</span>
                <b class="gc-points">+{{ c.rewardPoints }}<i>积分</i></b>
              </div>
              <h3>{{ c.title }}</h3>
              <p class="gc-desc">{{ c.description }}</p>
              <div class="gc-foot">
                <span class="gc-valid">{{ validText(c) }}</span>
                <!-- 注册有礼：参与活动 + 邀请好友（邀请链接/二维码从这里接入） -->
                <div v-if="c.type === 'register'" class="gc-actions">
                  <button type="button" class="gc-btn ghost" @click.stop="openInvite(c)">邀请好友</button>
                  <button type="button" class="gc-btn"
                          :disabled="c.joined || !!actingId" @click.stop="join(c)">{{ actingId === c.campaignId ? '提交中…' : (c.joined ? '已参与' : '立即参与') }}</button>
                </div>
                <span v-else class="gc-auto">支付后自动参与</span>
              </div>
            </div>
          </article>
        </template>
      </div>
      <div v-else-if="!loading" class="cp-empty">
        <div class="cp-empty-ico"><Ticket :size="48" class="text-slate-300 dark:text-slate-600 inline-block" /></div>
        <p>暂无可参与的活动</p>
        <button type="button" class="cp-pill" @click="$router.push('/mall')">先去商城逛逛</button>
      </div>
    </a-spin>

    <!-- Apple macOS 拟真悬浮底栏 Dock (真实业务快捷坞，全端触控与角标联动) -->
    <AppleDock
      :items="dockItems"
      :active-id="tab"
      :distance="130"
      :icon-size="44"
      :icon-magnification="62"
      @select="handleDockSelect"
    />

    <!--
      邀请好友（从「注册有礼」卡片进入）：
      复用个人中心同一个 InviteLinkCard —— 专属链接不可篡改、二维码与链接同源、
      支持复制/下载/重新生成/有效期与次数限制身份规则由服务端决定：
      任何角色在前台生成的邀请，被邀请人注册后都是普通用户（买家）
    -->
    <a-modal
      v-model:open="inviteOpen"
      :title="inviteTitle"
      :footer="null"
      :width="560"
      centered
      destroy-on-close
      class="invite-modal"
    >
      <p class="invite-modal-hint">
        分享专属链接或二维码，好友通过你的邀请注册后，系统自动记录邀请关系并发放「注册有礼」积分
      </p>
      <InviteLinkCard :size="168" />
    </a-modal>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, markRaw } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import {
  Sparkles,
  TicketPercent,
  Zap,
  Layers,
  Store,
  ShoppingCart,
  Package,
  CreditCard,
  ArrowUp,
  Gift,
  Ticket
} from 'lucide-vue-next'
import { campaignApi, homeApi, orderApi, creditTermApi, membershipApi } from '../api'
import { useCartStore } from '../store/cart'
import { useUserStore } from '../store/user'
import { useMembershipStore } from '../store/membership'
import { tryExposePrompt } from '../utils/vipPrompt'
import { resolveStorageUrl } from '../utils/storageUrl'

import BeamPanel from '../components/ui/BeamPanel.vue'
import Meteors from '../components/ui/Meteors.vue'
import NumberTicker from '../components/ui/NumberTicker.vue'
import AnimatedShinyText from '../components/ui/AnimatedShinyText.vue'
import AnimatedIcon from '../components/ui/AnimatedIcon.vue'
import { ArrowRight } from 'lucide-vue-next'

// 引入 21st.dev Apple UI 风格组件
import AppleDynamicIsland from '../components/ui/AppleDynamicIsland.vue'
import AppleCardsCarousel from '../components/ui/AppleCardsCarousel.vue'
import AppleDock from '../components/ui/AppleDock.vue'
import InviteLinkCard from '../components/invite/InviteLinkCard.vue'

const router = useRouter()
const cart = useCartStore()
const user = useUserStore()
const membership = useMembershipStore()

const TABS = [
  { key: 'all', label: '全部政策' },
  { key: 'coupon', label: '采购券' },
  { key: 'promo', label: '价格政策' },
  { key: 'incentive', label: '积分返利' }
]
const tab = ref('all')
const acts = ref([])
const hotProducts = ref([])
const recentOrders = ref([])
const creditOverview = ref(null)
const loading = ref(false)
const now = ref(Date.now())
let timer = null

const couponCount = computed(() => acts.value.filter(c => c.type === 'coupon' && c.canClaim).length)
const activeFlashSale = computed(() => acts.value.find(c => c.type === 'flash_sale'))
const userHasCredit = computed(() => creditOverview.value && creditOverview.value.creditStatus === 'APPROVED')
const creditLimit = computed(() => (creditOverview.value && creditOverview.value.availableLimit) || '500,000')

// ===== 企业视角汇总：企业客户关心的是"能省多少、账期多少、有多少待办"，不是"有几场大促" =====
/** 已生效的政策条数（仅统计可用的采购券与价格政策） */
const activePolicyCount = computed(() =>
  acts.value.filter(c => ['coupon', 'full_reduce', 'discount', 'flash_sale'].includes(c.type)).length)
/** 本月可节省金额：把券面额与满减额相加，作为采购预算参考口径 */
const monthSaving = computed(() => {
  let sum = 0
  for (const c of acts.value) {
    if (c.type === 'coupon' || c.type === 'full_reduce') sum += Number(c.benefitAmount) || 0
  }
  return Math.round(sum)
})
/** 账期可用额度（已授信时取真实可用额度） */
const creditAvailable = computed(() => userHasCredit.value ? creditLimit.value : '未开通')
/** 待办：可领券 + 今日未签到 */
const todoCount = computed(() => couponCount.value + (checkinState.value.signedToday ? 0 : 1))

// ========== 每日签到（会员激励）：checkinStatus 拉取本月记录，checkin 幂等签到 ==========
const CK_WEEK = ['日', '一', '二', '三', '四', '五', '六']
const checkinState = ref({ signedToday: false, streak: 0, month: [] })
const checkinLoading = ref(false)
const todayNum = new Date().getDate()
const _pad2 = (n) => String(n).padStart(2, '0')
const _ym = `${new Date().getFullYear()}-${_pad2(new Date().getMonth() + 1)}-`
// 已签日期 → 当日获得积分（date 形如 yyyy-MM-dd）
const checkinSignedMap = computed(() => {
  const m = new Map()
  for (const d of checkinState.value.month || []) m.set(String(d.date).slice(0, 10), Number(d.points) || 0)
  return m
})
const signedThisMonth = computed(() => (checkinState.value.month || []).length)
// 明日可得积分 = 10 + min(连续天数-1, 6) × 5（连签奖励每日 +5，封顶 6 天）
const nextCheckinPoints = computed(() => 10 + Math.max(0, Math.min((Number(checkinState.value.streak) || 0) - 1, 6)) * 5)
const checkinBadgeText = computed(() => checkinState.value.signedToday ? `连续 ${checkinState.value.streak} 天` : '今日未签')
const checkinNote = computed(() => `连续签到 ${checkinState.value.streak} 天 · 明日可得 ${nextCheckinPoints.value} 积分`)

// ===== 7 天积分阶梯可视化：档位与 MembershipService.checkinPointsFor 完全同口径（10 起步、每日 +5、第 7 天封顶 40） =====
const CK_LADDER = [10, 15, 20, 25, 30, 35, 40]
// 阶梯基准 = 当前连签天数（已签含今日；未签延续昨日口径，与后端 checkinStatus 一致），下一签落在第 streak+1 档
const ladderBase = computed(() => Number(checkinState.value.streak) || 0)
const ladderDone = (idx) => idx + 1 <= ladderBase.value
const ladderNext = (idx) => idx + 1 === Math.min(ladderBase.value + 1, CK_LADDER.length)
function ladderTag(idx) {
  const day = idx + 1
  if (ladderDone(idx)) return '已达成'
  if (ladderNext(idx)) return checkinState.value.signedToday ? '明日预告' : '今日可得'
  if (!checkinState.value.signedToday && day === ladderBase.value + 2 && day <= CK_LADDER.length) return '明日预告'
  return ''
}
const ladderNote = computed(() => {
  if (ladderBase.value >= CK_LADDER.length) return '连签 7 天及以上，每日固定 40 分'
  if (!checkinState.value.signedToday && ladderBase.value > 0) return '今日未签，断签将重新计天数'
  return ''
})
const checkinLead = computed(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).getDay())
const checkinDays = computed(() => new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate())
const signedPointsOf = (d) => checkinSignedMap.value.get(_ym + _pad2(d))

async function loadCheckin() {
  if (!logged()) return
  try {
    checkinState.value = (await membershipApi.checkinStatus()) || { signedToday: false, streak: 0, month: [] }
  } catch (e) { /* 签到区静默降级，不阻塞活动主流程 */ }
}

async function doCheckin() {
  if (!logged()) return requireLogin()
  if (checkinState.value.signedToday || checkinLoading.value) return
  checkinLoading.value = true
  try {
    const r = await membershipApi.checkin()
    message.success(`签到成功，+${Number(r?.points) || 0} 积分，已连续签到 ${Number(r?.streak) || 1} 天`)
    maybeVipNudge()
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    checkinLoading.value = false
    loadCheckin()
  }
}

// 入口 5（设计稿 §2，v2 收敛为单一引导面）：签到成功 toast 追加订阅引导；每日至多 1 次（按日标记）+ 会话曝光上限；
// 已订阅不推送；文案避开本页账期卡占用的「专属价 / 95 折」词面
function maybeVipNudge() {
  if (membership.hasActiveSub) return
  const KEY = 'll_vip_prompt_checkin'
  const today = new Date().toISOString().slice(0, 10)
  try { if (localStorage.getItem(KEY) === today) return } catch (e) { /* 忽略 */ }
  if (!tryExposePrompt('checkin')) return
  try { localStorage.setItem(KEY, today) } catch (e) { /* 忽略 */ }
  message.info('开通订阅解锁等级权益')
}

// ========== 1. 真实 B2B 商品画廊映射 (结合后端真实 hot 商品) ==========
const carouselProducts = computed(() => {
  if (hotProducts.value && hotProducts.value.length > 0) {
    return hotProducts.value.map(p => ({
      id: p.prodId,
      prodId: p.prodId,
      category: p.brand || p.indName || 'B2B 优质供应链',
      title: p.title,
      tagline: `现货库存 ${p.stock} 件 · 累计批发采购 ${p.sales} 单`,
      badge: p.sales > 30 ? '爆款推荐' : '现货速发',
      src: resolveStorageUrl(p.coverUrl),
      price: p.price,
      // 划线价必须来自后端字段；前端凭空 ×1.15 属于虚构原价（价格欺诈风险）
      originalPrice: p.originalPrice ?? p.marketPrice ?? null,
      sales: p.sales,
      stock: p.stock,
      content: p.description || `本商品为平台官方认证直发正品严格遵循工业与商业采购质量检测标准，支持企业大批量直采、增值税专用发票（13%）开具及 30-60 天企业信用账期月结`,
      features: [
        `现货储备：${p.stock} 件即时发货`,
        `企业采购：${p.sales} 单履约`,
        `账期支持：支持企业授信 30-60 天免息`,
        `发票保障：提供 13% 增值税专用发票`
      ],
      buttonText: '立即采购下单'
    }))
  }

  // 兜底真实 B2B 核心品类画廊数据
  return [
    {
      id: 101,
      isPlaceholder: true,
      category: '智能工业互联',
      title: '高精度工业网关与边缘采集终端',
      tagline: '毫秒级工业现场多总线协议采集，IP68 防护，低功耗稳定运行',
      badge: 'B2B 专供',
      src: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=1000&auto=format&fit=crop',
      price: '1,280',
      originalPrice: '1,580',
      sales: 128,
      stock: 450,
      content: '针对智能工厂、仓储自动化及能源监测研发的工业级数采网关，支持 Modbus、MQTT 及 OPC-UA 协议',
      features: ['IP68 严苛工业防护设计', '内置双路千兆网口与 4G/5G 模块', '支持企业信用账期 30 天免息', '原厂三年联保'],
      buttonText: '立即采购下单'
    },
    {
      id: 102,
      isPlaceholder: true,
      category: '企业生产力装备',
      title: '极速雷电 4 多屏图形工作站扩展坞',
      tagline: '单线拓展三屏 4K 60Hz 视界，航天级铝合金一体散热机身',
      badge: '大宗热销',
      src: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?q=80&w=1000&auto=format&fit=crop',
      price: '899',
      originalPrice: '1,199',
      sales: 342,
      stock: 800,
      content: '面向设计院、软件研发及数字工作室的高性能扩展核心，提供满血 40Gbps 吞吐与 100W PD 闪充',
      features: ['双雷电 4 满血高速接口', '智能温控主动导热', '支持企业对公批量采购', '开具增值税专用发票'],
      buttonText: '立即采购下单'
    },
    {
      id: 103,
      isPlaceholder: true,
      category: '商业办公生态',
      title: '人体工学自适应双电机静音升降桌',
      tagline: '德国 TÜV 认证安全气压与防撞传感器，全行程超静音双电机',
      badge: '特惠直降',
      src: 'https://images.unsplash.com/photo-1524758631624-e2822e304c36?q=80&w=1000&auto=format&fit=crop',
      price: '2,199',
      originalPrice: '2,699',
      sales: 215,
      stock: 120,
      content: '全钢架承重结构，四档智能高度记忆，专为长时间企业办公打造的健康工位解决方案',
      features: ['超静音双电机平稳驱动', '阻碍即停防夹手安全机制', '10 年官方质保上门安装', '支持企业账期批量采购'],
      buttonText: '立即采购下单'
    }
  ]
})

// ========== 2. 真实业务态势感知 (灵动岛数据绑定) ==========
const islandData = computed(() => {
  // 如果有未支付订单
  const unpaidOrder = recentOrders.value.find(o => o.status === 'PENDING_PAY')
  if (unpaidOrder) {
    return {
      title: `待支付订单 · ¥${unpaidOrder.payAmount || unpaidOrder.amount}`,
      icon: markRaw(CreditCard),
      description: `订单号 ${unpaidOrder.orderNo} · 正在锁定现货库存`,
      badge: '待支付',
      statusType: 'warning',
      progress: 80,
      progressText: '支付时效剩余 15 分钟',
      primaryText: '立即去支付',
      orderNo: unpaidOrder.orderNo
    }
  }

  // 如果有配送中订单
  const shippedOrder = recentOrders.value.find(o => o.status === 'SHIPPED')
  if (shippedOrder) {
    return {
      title: `运单极速配送中`,
      icon: markRaw(Package),
      description: `订单号 ${shippedOrder.orderNo.slice(-8)} · 承运商发货在途中`,
      badge: '配送中',
      statusType: 'info',
      progress: 65,
      progressText: '预计明日送达',
      primaryText: '查看物流轨迹',
      orderNo: shippedOrder.orderNo
    }
  }

  // 默认展示大促与购物车实时状态
  return {
    title: `活动中心 Live (${acts.value.length} 场大促)`,
    icon: markRaw(Sparkles),
    description: `当前有 ${couponCount.value} 张优惠券可领取 · ${cart.count ? '购物车待结 ' + cart.count + ' 件' : '秒杀专场进行中'}`,
    badge: 'LIVE',
    statusType: 'success',
    progress: 75,
    progressText: '年中特惠配额剩余 25%',
    primaryText: cart.count > 0 ? `去购物车结算 (${cart.count})` : '查看我的券包',
    orderNo: null
  }
})

function handleIslandAction() {
  if (islandData.value.orderNo) {
    // 路由表定义的是 /orders/:orderNo（OrderDetail.vue）；旧路径 /order/detail/... 会落到 404
    router.push('/orders/' + encodeURIComponent(islandData.value.orderNo))
  } else if (cart.count > 0) {
    router.push('/cart')
  } else {
    router.push('/activity/my')
  }
}

// ========== 3. Apple macOS Dock 真实业务快捷坞 (全量矢量图标 + Apple 官方色盘) ==========
const dockItems = computed(() => [
  { id: 'all', label: '全部活动', icon: markRaw(Sparkles), gradient: 'linear-gradient(135deg, #FF5E62 0%, #FF9966 100%)' },
  { id: 'coupon', label: '领券专区', icon: markRaw(TicketPercent), gradient: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)', badge: couponCount.value > 0 ? String(couponCount.value) : '' },
  { id: 'promo', label: '限时秒杀', icon: markRaw(Zap), gradient: 'linear-gradient(135deg, #F43F5E 0%, #BE123C 100%)' },
  { id: 'carousel', label: '爆款画廊', icon: markRaw(Layers), gradient: 'linear-gradient(135deg, #8B5CF6 0%, #6D28D9 100%)' },
  { id: 'sep1', separator: true },
  { id: 'mall', label: 'B2B商城', icon: markRaw(Store), gradient: 'linear-gradient(135deg, #3B82F6 0%, #1D4ED8 100%)' },
  { id: 'cart', label: '购物车', icon: markRaw(ShoppingCart), gradient: 'linear-gradient(135deg, #06B6D4 0%, #0891B2 100%)', badge: cart.count > 0 ? String(cart.count) : '' },
  { id: 'orders', label: '我的订单', icon: markRaw(Package), gradient: 'linear-gradient(135deg, #10B981 0%, #059669 100%)' },
  { id: 'credit', label: '企业账期', icon: markRaw(CreditCard), gradient: 'linear-gradient(135deg, #6366F1 0%, #4338CA 100%)', desktopOnly: true },
  { id: 'top', label: '回到顶部', icon: markRaw(ArrowUp), gradient: 'linear-gradient(135deg, #64748B 0%, #475569 100%)', desktopOnly: true }
])

function handleDockSelect(item) {
  if (['all', 'coupon', 'promo', 'incentive'].includes(item.id)) {
    switchTab(item.id)
    document.getElementById('activity-tabs-sec')?.scrollIntoView({ behavior: 'smooth' })
  } else if (item.id === 'carousel') {
    document.getElementById('apple-carousel-sec')?.scrollIntoView({ behavior: 'smooth' })
  } else if (item.id === 'mall') {
    router.push('/mall')
  } else if (item.id === 'cart') {
    router.push('/cart')
  } else if (item.id === 'orders') {
    router.push('/orders')
  } else if (item.id === 'credit') {
    router.push('/credit-term')
  } else if (item.id === 'top') {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

// 真实购物车加入动作（兜底展示卡不可交易：它们只是营销占位，id 不对应真实商品）
async function handleAddToCart(card) {
  if (card?.isPlaceholder) {
    message.info('该商品为展示占位，请从商城选购真实商品')
    return
  }
  try {
    await cart.add(card.id, 1)
    message.success(`已成功将【${card.title}】加入购物车`)
  } catch (e) {
    // 拦截器已处理错误提示
  }
}

function handleProductBuy(card) {
  if (card?.isPlaceholder) {
    message.info('该商品为展示占位，请从商城选购真实商品')
    return
  }
  router.push('/product/' + card.id)
}

function handleFlashSaleClick() {
  if (activeFlashSale.value) {
    goDetail(activeFlashSale.value)
  } else {
    switchTab('promo')
    document.getElementById('activity-tabs-sec')?.scrollIntoView({ behavior: 'smooth' })
  }
}

function switchTab(t) {
  if (tab.value === t) return
  tab.value = t
  load()
}

const logged = () => !!localStorage.getItem('ll_user')

// 竞态守卫：tab 快速切换时仅允许最新一次请求写入列表，过期响应直接丢弃
let loadSeq = 0

async function load() {
  const seq = ++loadSeq
  loading.value = true
  try {
    const [actList, hotList] = await Promise.all([
      campaignApi.list(tab.value).catch(() => []),
      homeApi.hot(8).catch(() => [])
    ])
    if (seq !== loadSeq) return // 已有更新的 tab 请求，本次结果作废
    acts.value = actList || []
    if (hotList && hotList.length) {
      hotProducts.value = hotList
    }
  } catch (e) {
    if (seq !== loadSeq) return
    acts.value = []
  } finally {
    if (seq === loadSeq) loading.value = false
  }

  // 若已登录，拉取用户真实进行中订单与账期状态
  if (logged()) {
    orderApi.my().then(res => {
      recentOrders.value = res || []
    }).catch(() => {})

    if (user.hasPerm('credit:view')) {
      creditTermApi.overview().then(res => {
        creditOverview.value = res
      }).catch(() => {})
    }
  }
}

function goDetail(c) {
  router.push('/activity/' + c.campaignId)
}

function requireLogin() {
  message.info('请先登录')
  router.push({ path: '/login', query: { redirect: '/activity' } })
}

// 领取/参与请求中的活动 ID：防抖守卫，请求期间按钮禁用、重复点击直接忽略
const actingId = ref(null)

// ===== 邀请好友（从「注册有礼」卡片进入）=====
const inviteOpen = ref(false)
const inviteTitle = ref('邀请好友注册')

/**
 * 打开邀请弹窗
 *
 * <p>必须登录：邀请码绑定在邀请人账号下，未登录无法生成；
 * 未登录时引导去登录并回跳活动页，避免弹出空卡片
 */
function openInvite(c) {
  if (!logged()) return requireLogin()
  inviteTitle.value = c?.title ? `邀请好友 · ${c.title}` : '邀请好友注册'
  inviteOpen.value = true
}

async function claim(c) {
  if (!logged()) return requireLogin()
  if (actingId.value) return
  actingId.value = c.campaignId
  try {
    await campaignApi.claim(c.campaignId)
    message.success('领取成功，结算时可用')
    load()
  } catch (e) {
    /* 拦截器已提示 */
  } finally { actingId.value = null }
}

async function join(c) {
  if (!logged()) return requireLogin()
  if (actingId.value) return
  actingId.value = c.campaignId
  try {
    await campaignApi.join(c.campaignId)
    message.success(`参与成功，+${c.rewardPoints} 积分已到账`)
    router.push(`/activity/${c.campaignId}/participation`)
  } catch (e) {
    /* 拦截器已提示 */
  } finally { actingId.value = null }
}

// ===== 展示口径 =====
const ACCENTS = ['blue', 'red', 'gold', 'green', 'purple']
const accent = (a) => 'ac-' + (ACCENTS.includes(a) ? a : 'blue')
const typeLabel = (t) => ({ full_reduce: '满减', discount: '折扣' }[t] || '促销')
const trimZero = (v) => { const n = Math.round(Number(v) * 100) / 100; return String(n) }
const rateText = (r) => trimZero(Number(r) * 10)
const validText = (c) => c.endTime ? `有效期至 ${fmtDate(c.endTime)}` : '长期有效'
const fmtDate = (v) => v ? String(v).slice(0, 10) : ''
const remainMs = (end) => !end ? Infinity : new Date(end).getTime() - now.value

function remainText(end) {
  const ms = remainMs(end)
  if (ms === Infinity) return '不限时'
  if (ms <= 0) return '已结束'
  const s = Math.floor(ms / 1000)
  const d = Math.floor(s / 86400)
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0')
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return d > 0 ? `${d}天 ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`
}

onMounted(() => {
  load()
  loadCheckin()
  membership.ensure()
  timer = setInterval(() => { now.value = Date.now() }, 1000)
})

onUnmounted(() => clearInterval(timer))
</script>

<style scoped>
.cp-page {
  max-width: 1120px;
  margin: 0 auto;
  padding-bottom: max(96px, calc(env(safe-area-inset-bottom) + 80px)); /* 为底部的 Apple Dock 留出呼吸空间 */
}

/* ===== Apple Cards Showcase 区域 ===== */
.apple-showcase-section {
  margin: 10px 0 32px;
}

/* ===== Apple VisionOS 空间微光专区 ===== */
.apple-glass-section {
  margin: 24px 0 36px;
  padding: 24px;
  border-radius: 28px;
  background: linear-gradient(180deg, rgba(2, 132, 199, 0.04) 0%, rgba(255, 255, 255, 0.02) 100%);
  border: 1px solid rgba(2, 132, 199, 0.12);
}

:global(.dark) .apple-glass-section {
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.5) 0%, rgba(15, 23, 42, 0.6) 100%);
  border-color: rgba(255, 255, 255, 0.08);
}

.glass-section-head {
  margin-bottom: 20px;
}

.glass-badge {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #0284c7;
  display: inline-block;
  margin-bottom: 4px;
}
:global(.dark) .glass-badge {
  color: #38bdf8;
}

.glass-section-head h2 {
  font-size: 1.5rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #0f172a;
  margin: 0 0 6px;
}
:global(.dark) .glass-section-head h2 {
  color: #f8fafc;
}

.glass-section-head p {
  font-size: 13.5px;
  color: #64748b;
  margin: 0;
}
:global(.dark) .glass-section-head p {
  color: #94a3b8;
}

.glass-cards-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
}

@media (max-width: 900px) {
  .glass-cards-grid {
    grid-template-columns: 1fr;
    gap: 14px;
  }
}

.glass-deal-item {
  height: auto;
  min-height: 200px;
}

.glass-deal-inner {
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  height: 100%;
}

.glass-deal-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.glass-deal-tag {
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #0284c7;
}
:global(.dark) .glass-deal-tag {
  color: #38bdf8;
}

.glass-deal-badge {
  font-size: 11px;
  font-weight: 600;
  background: rgba(2, 132, 199, 0.1);
  color: #0284c7;
  padding: 2px 8px;
  border-radius: 9999px;
}
.glass-deal-badge.hot {
  background: rgba(239, 68, 68, 0.12);
  color: #ef4444;
}
:global(.dark) .glass-deal-badge {
  background: rgba(56, 189, 248, 0.15);
  color: #38bdf8;
}

.glass-deal-title {
  font-size: 1.15rem;
  font-weight: 700;
  color: #0f172a;
  margin: 0 0 8px;
  line-height: 1.3;
}
:global(.dark) .glass-deal-title {
  color: #f1f5f9;
}

.glass-deal-desc {
  font-size: 12.5px;
  color: #64748b;
  margin: 0 0 16px;
  line-height: 1.5;
  flex: 1;
}
:global(.dark) .glass-deal-desc {
  color: #94a3b8;
}

.glass-deal-footer {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
}
:global(.dark) .glass-deal-footer {
  border-top-color: rgba(255, 255, 255, 0.08);
}

.glass-deal-price {
  display: flex;
  align-items: baseline;
  gap: 2px;
}

.glass-deal-price .currency {
  font-size: 13px;
  font-weight: 700;
  color: #0284c7;
}

.glass-deal-price .amount {
  font-size: 1.35rem;
  font-weight: 800;
  color: #0f172a;
}
:global(.dark) .glass-deal-price .amount {
  color: #ffffff;
}

.credit-sub {
  font-size: 11px;
  color: #94a3b8;
  margin-left: 6px;
}

.glass-deal-btn {
  background: #0284c7;
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 14px;
  border-radius: 9999px;
  border: none;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
}
.glass-deal-btn:hover {
  background: #0369a1;
  transform: scale(1.04);
}

/* ===== 每日签到卡：横跨整行，左信息 + 右本月日历 ===== */
.ck-card { grid-column: 1 / -1; min-height: 0; }
.ck-inner { flex-direction: row; align-items: center; gap: 34px; }
.ck-info { flex: 1; min-width: 0; }
.ck-note { margin-bottom: 14px; }
.ck-gift { color: #f59e0b; align-self: center; margin-right: 2px; }
.ck-cal { flex: 0 0 322px; }

/* ===== 7 天签到积分阶梯（纯前端可视化，档位同 checkinPointsFor） ===== */
.ck-ladder {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
  margin-bottom: 12px;
  max-width: 460px;
}
.ck-lstep {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 7px 0 8px;
  border-radius: 10px;
  background: rgba(15, 23, 42, .04);
  border: 1px solid transparent;
  transition: background-color .25s ease, border-color .25s ease;
}
.ck-lstep b { font-size: 11px; font-weight: 700; line-height: 1.2; color: #64748b; font-variant-numeric: tabular-nums; }
.ck-lstep small { font-size: 12.5px; font-weight: 700; line-height: 1.2; color: #334155; font-variant-numeric: tabular-nums; }
.ck-lstep i {
  font-style: normal;
  font-size: 9px;
  font-weight: 700;
  line-height: 1.4;
  color: #94a3b8;
  white-space: nowrap;
}
.ck-lstep.done { background: rgba(245, 158, 11, .14); }
.ck-lstep.done small { color: #b45309; }
.ck-lstep.next {
  background: rgba(30, 110, 184, .1);
  border-color: var(--ll-primary, #1E6EB8);
  box-shadow: 0 2px 8px rgba(30, 110, 184, .16);
}
.ck-lstep.next small { color: var(--ll-primary, #1E6EB8); }
.ck-lstep.next i { color: var(--ll-primary, #1E6EB8); }
.ck-ladder-note { margin: -6px 0 12px; font-size: 11.5px; color: #b45309; }

/* ===== 领券 tab 引流入口 ===== */
.cp-tab-entry { margin: -10px 0 20px; }
.cp-tab-entry-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: none;
  cursor: pointer;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ll-primary, #1E6EB8);
  background: rgba(30, 110, 184, .08);
  padding: 7px 14px;
  border-radius: 999px;
  transition: background-color .2s ease, transform .2s ease;
}
.cp-tab-entry-btn:hover { background: rgba(30, 110, 184, .14); transform: translateY(-1px); }
.ck-week, .ck-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.ck-week { margin-bottom: 5px; }
.ck-week span { text-align: center; font-size: 10.5px; color: #94a3b8; }
.ck-cell { position: relative; text-align: center; padding: 5px 0 6px; border-radius: 9px; }
.ck-cell b { display: block; font-size: 11.5px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; color: #334155; }
.ck-cell small { display: block; font-size: 8.5px; line-height: 1.3; font-weight: 700; color: #b45309; }
.ck-cell.signed { background: rgba(245, 158, 11, .14); }
.ck-cell.signed::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 2px;
  transform: translateX(-50%);
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: #f59e0b;
}
.ck-cell.today { box-shadow: inset 0 0 0 1.5px var(--ll-primary, #1E6EB8); }
.ck-cell.today b { color: var(--ll-primary, #1E6EB8); }
:global(.dark) .ck-week span { color: #64748b; }
:global(.dark) .ck-cell b { color: #cbd5e1; }
:global(.dark) .ck-cell.signed { background: rgba(245, 158, 11, .22); }
:global(.dark) .ck-cell small { color: #fbbf24; }

@media (max-width: 900px) {
  .ck-inner { flex-direction: column; align-items: stretch; gap: 18px; }
  .ck-cal { flex: none; width: 100%; }
  .ck-ladder { max-width: none; }
}

/* ===== Hero：Apple 营销页排版 ===== */
.cp-hero {
  position: relative;
  overflow: hidden;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  padding: 20px 4px 26px;
}
.cp-dots { color: rgba(30, 110, 184, .18); }
.cp-hero-copy, .cp-hero-side { position: relative; }
.cp-hero h1 {
  margin: 0;
  font-size: clamp(30px, 4.4vw, 46px);
  font-weight: 700;
  letter-spacing: -.028em;
  line-height: 1.08;
  color: var(--ll-ink, #1d1d1f);
}
.cp-dot { color: var(--ll-primary, #1E6EB8); }
.cp-hero p { margin: 12px 0 0; font-size: 17px; line-height: 1.5; color: var(--ll-muted, #6e6e73); }
.cp-br { display: none; }
.cp-hero-side { display: flex; align-items: center; gap: 22px; flex-shrink: 0; }
.cp-stats { display: flex; gap: 20px; }
.cp-stat { text-align: right; }
.cp-stat b {
  display: block;
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -.03em;
  font-variant-numeric: tabular-nums;
  color: var(--ll-ink, #1d1d1f);
}
.cp-stat span { font-size: 12px; color: var(--ll-muted, #6e6e73); }
.cp-hero-links { display: flex; gap: 10px; flex-wrap: wrap; }

/* 胶囊按钮：iOS 圆钮 */
.cp-pill {
  border: none;
  cursor: pointer;
  padding: 10px 20px;
  border-radius: 980px;
  font-size: 14px;
  font-weight: 500;
  background: var(--ll-primary, #1E6EB8);
  color: #fff;
  transition: transform .25s var(--ll-ease-out, ease), box-shadow .25s, background-color .25s;
}
.cp-pill:hover { transform: translateY(-1px); box-shadow: 0 6px 18px rgba(30, 110, 184, .3); }
.cp-pill:active { transform: scale(.97); }
.cp-cta { padding: 10px 22px; font-size: 14px; }
.cp-pill.plain {
  background: transparent;
  color: var(--ll-primary, #1E6EB8);
  box-shadow: inset 0 0 0 1px var(--ll-border-strong, #d2d2d7);
}

/* ===== iOS 分段控件 ===== */
.cp-seg {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: 12px;
  margin-bottom: 22px;
  background: rgba(120, 120, 128, .14);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
}
.cp-seg-item {
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 7px 18px;
  border-radius: 10px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ll-ink, #1d1d1f);
  opacity: .72;
  transition: all .25s var(--ll-ease-out, ease);
}
.cp-seg-item.on {
  background: var(--ll-card, #fff);
  opacity: 1;
  font-weight: 600;
  box-shadow: 0 3px 8px rgba(0, 0, 0, .12), 0 1px 1px rgba(0, 0, 0, .16);
}
.cp-seg-item:not(.on):hover { opacity: 1; }

.cp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 18px; }
.cp-grid > article, .cp-grid > .fk { min-width: 0; }
.tk-body { min-width: 0; }

/* ============ 券票：mask 打孔 + drop-shadow 随形 ============ */
.tk {
  position: relative;
  display: grid;
  grid-template-columns: 116px 1fr;
  border-radius: 20px;
  background: var(--ll-card, #fff);
  cursor: pointer;
  --notch: 12px;
  --cut: 104px;
  -webkit-mask: radial-gradient(var(--notch) at var(--cut) 0, transparent 98%, #000) ,
                radial-gradient(var(--notch) at var(--cut) 100%, transparent 98%, #000);
  -webkit-mask-composite: source-in;
  mask: radial-gradient(var(--notch) at var(--cut) 0, transparent 98%, #000),
        radial-gradient(var(--notch) at var(--cut) 100%, transparent 98%, #000);
  mask-composite: intersect;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .05)) drop-shadow(0 10px 24px rgba(0, 0, 0, .07));
  transition: transform .3s var(--ll-ease-out, ease), filter .3s;
}
.tk:hover { transform: translateY(-4px); filter: drop-shadow(0 2px 4px rgba(0,0,0,.06)) drop-shadow(0 18px 36px rgba(0,0,0,.12)); }
.tk-stub {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 6px;
  color: #fff;
  padding: 22px 10px;
  border-radius: 20px 0 0 20px;
}
.ac-blue .tk-stub { background: linear-gradient(160deg, #2b7fd4, #1E6EB8 55%, #16609f); }
.ac-red .tk-stub { background: linear-gradient(160deg, #f0566a, #e0354b 55%, #c22a3e); }
.ac-gold .tk-stub { background: linear-gradient(160deg, #e6a23c, #c97e12 55%, #b06e0e); }
.ac-green .tk-stub { background: linear-gradient(160deg, #22a97a, #047857 55%, #036447); }
.ac-purple .tk-stub { background: linear-gradient(160deg, #8b5cf6, #6d28d9 55%, #5b21b6); }
.tk-kind { font-size: 11px; letter-spacing: .2em; opacity: .8; }
.tk-value { display: flex; align-items: baseline; gap: 2px; line-height: 1; }
.tk-value i { font-style: normal; font-size: 15px; font-weight: 600; }
.tk-value b { font-size: 34px; font-weight: 700; letter-spacing: -.04em; font-variant-numeric: tabular-nums; }
.tk-th { font-size: 11.5px; opacity: .85; }

.tk-body {
  position: relative;
  padding: 18px 20px 16px 22px;
  display: flex;
  flex-direction: column;
  border-left: 2px dashed var(--ll-border, #e5e5ea);
}
.tk-row1 { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.tk-scope {
  font-size: 11px;
  font-weight: 600;
  color: var(--ll-primary, #1E6EB8);
  background: rgba(30, 110, 184, .08);
  padding: 3px 10px;
  border-radius: 999px;
}
.ac-red .tk-scope { color: #d6303f; background: rgba(224, 53, 75, .08); }
.ac-gold .tk-scope { color: #a56a0b; background: rgba(201, 126, 18, .1); }
.ac-green .tk-scope { color: #047857; background: rgba(4, 120, 87, .09); }
.ac-purple .tk-scope { color: #6d28d9; background: rgba(109, 40, 217, .09); }
.tk-remain { font-size: 11.5px; font-variant-numeric: tabular-nums; color: var(--ll-muted, #6e6e73); }
.tk-body h3 {
  margin: 0 0 5px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -.01em;
  color: var(--ll-ink, #1d1d1f);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tk-valid { font-size: 12px; color: var(--ll-muted, #6e6e73); }
.tk-actions { margin-top: auto; padding-top: 12px; display: flex; justify-content: flex-end; align-items: center; position: relative; }
.tk-btn {
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  padding: 8px 18px;
  border-radius: 980px;
  transition: transform .25s var(--ll-ease-out, ease), box-shadow .25s, opacity .25s;
}
.tk-btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(0, 0, 0, .18); }
.tk-btn:active:not(:disabled) { transform: scale(.96); }
.tk-btn:disabled { cursor: not-allowed; opacity: .4; }
.ac-blue .tk-btn { background: var(--ll-primary, #1E6EB8); }
.ac-red .tk-btn { background: #e0354b; }
.ac-gold .tk-btn { background: #c97e12; }
.ac-green .tk-btn { background: #047857; }
.ac-purple .tk-btn { background: #6d28d9; }
.tk-stamp {
  position: absolute;
  right: 96px;
  top: 2px;
  transform: rotate(-12deg);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .1em;
  color: #b0b0b6;
  border: 1.5px solid #b0b0b6;
  border-radius: 4px;
  padding: 1px 7px;
  opacity: .8;
}

/* ============ 限时秒杀：深色卡 + BeamPanel ============ */
.fk {
  display: block;
  grid-column: span 2;
  border: 0;
  border-radius: 22px;
  padding: 26px 28px 22px;
  cursor: pointer;
  color: #fff;
  background: linear-gradient(145deg, #232326, #151517 60%);
}
.fk :deep(.meteors) { position: absolute !important; inset: 0; border-radius: inherit; }
.fk-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #ffd9a8;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .18em;
  color: #ffd9a8;
  border: 1px solid rgba(255, 179, 64, .5);
  border-radius: 999px;
  padding: 3px 12px;
}
.fk-tag .shiny { color: #ffd9a8; font-weight: 700; letter-spacing: .18em; }
.fk-count { position: absolute; top: 22px; right: 26px; text-align: right; }
.fk-cd {
  display: block;
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -.02em;
  font-variant-numeric: tabular-nums;
  color: #fff;
}
.fk-cd-label { font-size: 11.5px; color: rgba(255, 255, 255, .55); }
.fk h3 { margin: 18px 0 8px; font-size: 21px; font-weight: 700; letter-spacing: -.02em; }
.fk-benefit { display: flex; align-items: baseline; gap: 6px; }
.fk-benefit b {
  font-size: 44px;
  font-weight: 700;
  letter-spacing: -.04em;
  line-height: 1;
  background: linear-gradient(100deg, #ffd9a8, #ffb340 45%, #ff5f6d);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.fk-benefit i { font-style: normal; font-size: 18px; font-weight: 600; color: #ffb340; }
.fk-benefit em { font-style: normal; font-size: 13px; color: rgba(255, 255, 255, .6); }
.fk-foot {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, .1);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.fk-foot > span { font-size: 12.5px; color: rgba(255, 255, 255, .6); }
.fk-btn {
  border: none;
  cursor: pointer;
  font-size: 13.5px;
  font-weight: 600;
  color: #151517;
  padding: 9px 20px;
  border-radius: 980px;
  background: linear-gradient(100deg, #ffd9a8, #ffb340);
  transition: transform .25s var(--ll-ease-out, ease), box-shadow .25s;
}
.fk-btn:hover { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(255, 179, 64, .35); }
.fk-btn:active { transform: scale(.96); }

/* ============ 满减 / 折扣白卡 ============ */
.pc {
  display: flex;
  flex-direction: column;
  border-radius: 22px;
  padding: 22px 24px 18px;
  background: var(--ll-card, #fff);
  cursor: pointer;
  box-shadow: 0 1px 1px rgba(0, 0, 0, .04), 0 8px 28px rgba(0, 0, 0, .06);
  transition: transform .3s var(--ll-ease-out, ease), box-shadow .3s;
}
.pc:hover { transform: translateY(-4px); box-shadow: 0 2px 2px rgba(0,0,0,.04), 0 16px 40px rgba(0, 0, 0, .1); }
.pc-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
.pc-type { font-size: 11.5px; font-weight: 700; letter-spacing: .12em; color: #fff; padding: 4px 12px; border-radius: 999px; }
.ac-blue .pc-type { background: var(--ll-primary, #1E6EB8); }
.ac-red .pc-type { background: #e0354b; }
.ac-gold .pc-type { background: #c97e12; }
.ac-green .pc-type { background: #047857; }
.ac-purple .pc-type { background: #6d28d9; }
.pc-scope { font-size: 12px; color: var(--ll-muted, #6e6e73); }
.pc-benefit { display: flex; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.pc-benefit b {
  font-size: 36px;
  font-weight: 700;
  letter-spacing: -.03em;
  line-height: 1;
  color: var(--ll-ink, #1d1d1f);
  font-variant-numeric: tabular-nums;
}
.pc-benefit i { font-style: normal; font-size: 16px; font-weight: 600; color: var(--ll-ink, #1d1d1f); }
.pc-benefit small { font-size: 13.5px; color: var(--ll-muted, #6e6e73); }
.pc h3 { margin: 0 0 14px; font-size: 15px; font-weight: 600; color: var(--ll-ink, #1d1d1f); }
.pc-foot {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--ll-border, #e5e5ea);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.pc-valid { font-size: 12px; color: var(--ll-muted, #6e6e73); }
.pc-go { font-size: 12.5px; font-weight: 600; color: var(--ll-primary, #1E6EB8); }

/* ============ 积分激励：暖金浅底 ============ */
.gc {
  display: flex;
  gap: 16px;
  border-radius: 22px;
  padding: 20px 22px 18px;
  cursor: pointer;
  background: linear-gradient(150deg, #fffaf0, #fff 55%);
  box-shadow: 0 1px 1px rgba(0, 0, 0, .04), 0 8px 28px rgba(0, 0, 0, .05);
  transition: transform .3s var(--ll-ease-out, ease), box-shadow .3s;
}
[data-theme='dark'] .gc { background: linear-gradient(150deg, #2a2318, #1c1c1e 55%); }
.gc:hover { transform: translateY(-4px); box-shadow: 0 2px 2px rgba(0,0,0,.04), 0 16px 40px rgba(0,0,0,.09); }
.gc-icon {
  width: 56px;
  height: 56px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  color: #7c4a03;
  border-radius: 16px;
  background: linear-gradient(160deg, #ffd98a, #f2a33c);
  box-shadow: inset 0 1px 1px rgba(255, 255, 255, .6), 0 6px 14px rgba(201, 126, 18, .28);
}
[data-theme='dark'] .gc-icon { box-shadow: inset 0 1px 1px rgba(255, 255, 255, .25), 0 6px 14px rgba(0, 0, 0, .4); }
.gc-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.gc-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.gc-type { font-size: 11px; font-weight: 700; letter-spacing: .14em; color: #a56a0b; }
[data-theme='dark'] .gc-type { color: #e6a23c; }
.gc-points { font-size: 21px; font-weight: 700; letter-spacing: -.02em; color: var(--ll-ink, #1d1d1f); }
.gc-points i { font-style: normal; font-size: 11.5px; font-weight: 600; color: var(--ll-muted, #6e6e73); margin-left: 3px; }
.gc-main h3 { margin: 0 0 4px; font-size: 15px; font-weight: 600; color: var(--ll-ink, #1d1d1f); }
.gc-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ll-muted, #6e6e73);
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.gc-foot { margin-top: auto; padding-top: 10px; display: flex; justify-content: space-between; align-items: center; }
.gc-valid { font-size: 12px; color: var(--ll-muted, #6e6e73); }
.gc-btn {
  border: none;
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  padding: 7px 16px;
  border-radius: 980px;
  background: #c97e12;
  transition: transform .25s var(--ll-ease-out, ease), box-shadow .25s;
}
.gc-btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(201, 126, 18, .3); }
.gc-btn:disabled { cursor: not-allowed; opacity: .4; }
.gc-auto { font-size: 12px; color: var(--ll-muted, #6e6e73); }

/* 注册有礼：参与 + 邀请好友 两个动作并排；窄屏自动换行不挤压 */
.gc-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.gc-btn.ghost {
  color: #a56a0b;
  background: rgba(201, 126, 18, .1);
  border: 1px solid rgba(201, 126, 18, .35);
}
.gc-btn.ghost:hover { background: rgba(201, 126, 18, .16); box-shadow: 0 6px 16px rgba(201, 126, 18, .18); }
[data-theme='dark'] .gc-btn.ghost { color: #e6a23c; border-color: rgba(230, 162, 60, .45); }

/* 邀请弹窗 */
.invite-modal-hint {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ll-muted, #6e6e73);
}

/* ===== 空态 ===== */
.cp-empty { text-align: center; padding: 72px 0 88px; }
.cp-empty-ico { display: grid; place-items: center; margin-bottom: 14px; color: var(--ll-muted, #6e6e73); }
.cp-empty p { margin: 0 0 20px; font-size: 15px; color: var(--ll-muted, #6e6e73); }

/* ===== 移动端响应式 (≤ 860px & ≤ 560px) ===== */
@media (max-width: 860px) {
  .cp-hero { flex-direction: column; align-items: flex-start; gap: 14px; padding-top: 8px; }
  .cp-br { display: inline; }
  .cp-hero-side { width: 100%; justify-content: space-between; }
  .cp-grid { grid-template-columns: 1fr 1fr; gap: 14px; }
  .fk { grid-column: span 2; }
  /* 注册有礼：窄屏让「邀请好友 / 立即参与」换行铺满，避免挤成两行窄按钮 */
  .gc-actions { width: 100%; justify-content: flex-start; }
  .apple-glass-section { padding: 18px 16px; border-radius: 20px; }
}
@media (max-width: 560px) {
  .cp-page {
    padding-left: 12px;
    padding-right: 12px;
  }
  .cp-grid { grid-template-columns: 1fr; }
  .fk { grid-column: span 1; }
  .fk-cd { font-size: 24px; }
  .cp-hero h1 { font-size: 28px; }
  .cp-seg { width: 100%; display: flex; }
  .cp-seg-item { flex: 1; padding: 7px 0; }
  .tk { grid-template-columns: 92px 1fr; }
  .tk-stub { padding: 18px 6px; }
  .tk-value b { font-size: 27px; }
  .tk-body { padding: 15px 14px 13px 16px; }
  .tk-btn { padding: 7px 14px; }
  .tk-stamp { right: 70px; }
  .ck-ladder { gap: 4px; margin-bottom: 10px; }
  .ck-lstep { padding: 5px 0 6px; border-radius: 8px; }
  .ck-lstep b { font-size: 9.5px; }
  .ck-lstep small { font-size: 11px; }
  .ck-lstep i { font-size: 8px; }
  .ck-lstep.done i { display: none; } /* 窄屏仅保留当前档标签，避免 7 列挤压溢出 */
  .ck-ladder-note { margin: 2px 0 10px; }
  .pc-head, .pc-benefit, .pc-foot,
  .gc-head, .gc-foot,
  .fk-benefit, .fk-foot,
  .tk-row1 { flex-wrap: wrap; row-gap: 6px; }
  .pc-benefit b { font-size: 30px; }
  .fk-benefit b { font-size: 34px; }
  .fk { padding: 20px 18px 18px; }
  .fk-count { position: static; text-align: left; margin-bottom: 6px; }
  .fk h3 { font-size: 18px; }

  /* 移动端专区微调 */
  .glass-deal-inner {
    padding: 18px 16px;
  }
  .glass-deal-title {
    font-size: 1.05rem;
  }
}

/* =====================================================
   企业采购视图（2026-12 改版）

   改版背景：原页面是营销页语言——大标题、胶囊按钮、3D 倾斜玻璃卡、
   "火热抢购""爆款"之类措辞，读起来像在逛消费电商；
   企业客户要的是能核对的数字和明确的主操作，所以统一换成：
   扁平面板 + 左值右按钮 + 业务口径文案。
   ===================================================== */

/* ---- 页头 ---- */
.cp-eyebrow {
  display: block;
  margin-bottom: 8px;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: .16em;
  color: var(--ll-brand-gold-strong, #80601F);
}
.cp-hero {
  align-items: flex-end;
  padding: 28px 4px 20px;
}
.cp-hero h1 {
  font-size: clamp(26px, 3.2vw, 34px);
  font-weight: 700;
  letter-spacing: -.02em;
}
.cp-hero p {
  margin-top: 10px;
  max-width: 560px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--ll-muted, #64748B);
}
.cp-hero-links { display: flex; gap: 10px; flex-wrap: wrap; }
.cp-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 10px 18px;
  border-radius: 10px;
  border: 1px solid rgba(19, 35, 58, .14);
  background: var(--ll-card, #fff);
  color: var(--ll-ink, #13233A);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color .18s ease, color .18s ease, transform .18s ease;
}
.cp-btn:hover { border-color: rgba(30, 110, 184, .5); color: var(--ll-brand-blue, #1E6EB8); transform: translateY(-1px); }
.cp-btn.primary {
  background: var(--ll-brand-blue, #1E6EB8);
  border-color: var(--ll-brand-blue, #1E6EB8);
  color: #fff;
}
.cp-btn.primary:hover { color: #fff; filter: brightness(1.05); }
.cp-btn-count {
  padding: 0 6px;
  border-radius: 99px;
  background: rgba(255, 255, 255, .22);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* ---- 汇总条 ---- */
.cp-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin: 0 0 22px;
}
.cp-sum-item {
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--ll-border, #e5e7eb);
  background: var(--ll-card, #fff);
}
.cp-sum-label {
  display: block;
  margin-bottom: 6px;
  font-size: 11.5px;
  color: var(--ll-muted, #64748B);
}
.cp-sum-value {
  display: flex;
  align-items: baseline;
  gap: 2px;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -.02em;
  font-variant-numeric: tabular-nums;
  color: var(--ll-ink, #13233A);
}
.cp-sum-value i { font-style: normal; font-size: 12px; font-weight: 600; color: var(--ll-muted, #64748B); }
.cp-sum-value.muted { font-size: 15px; font-weight: 600; color: var(--ll-muted, #64748B); }

/* ---- 采购面板 ---- */
.cp-panels {
  margin: 0 0 28px;
  padding: 22px 24px 24px;
  border-radius: 16px;
  border: 1px solid var(--ll-border, #e5e7eb);
  background: var(--ll-card, #fff);
}
.cp-panels-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}
.cp-panels-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -.01em;
  color: var(--ll-ink, #13233A);
}
.cp-panels-head p {
  margin: 0;
  max-width: 520px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ll-muted, #64748B);
}

.cp-panels-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.cp-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--ll-border, #e5e7eb);
  background: var(--ll-card-soft, #fbfcfe);
  min-width: 0;
}
.cp-panel-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.cp-panel-tag {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: .14em;
  color: var(--ll-brand-gold-strong, #80601F);
}
.cp-panel-status {
  flex-shrink: 0;
  padding: 2px 9px;
  border-radius: 99px;
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
}
.cp-panel-status.ok { background: rgba(16, 185, 129, .12); color: #047857; }
.cp-panel-status.idle { background: rgba(19, 35, 58, .06); color: var(--ll-muted, #64748B); }

.cp-panel h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -.01em;
  color: var(--ll-ink, #13233A);
}
.cp-panel-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--ll-muted, #64748B);
}
.cp-panel-kv {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 2px 0 0;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--ll-card, #fff);
  border: 1px solid var(--ll-border, #e5e7eb);
}
.cp-panel-kv dt { font-size: 10.5px; color: var(--ll-muted, #64748B); }
.cp-panel-kv dd {
  margin: 2px 0 0;
  font-size: 13px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  color: var(--ll-ink, #13233A);
}
.cp-panel-btn {
  align-self: flex-start;
  margin-top: auto;
  padding: 8px 16px;
  border-radius: 9px;
  border: 1px solid rgba(30, 110, 184, .35);
  background: transparent;
  color: var(--ll-brand-blue, #1E6EB8);
  font: inherit;
  font-size: 12.5px;
  font-weight: 650;
  cursor: pointer;
  transition: background-color .18s ease, color .18s ease;
}
.cp-panel-btn:hover { background: var(--ll-brand-blue, #1E6EB8); color: #fff; }
.cp-panel-btn:disabled { opacity: .5; cursor: not-allowed; }
.cp-panel-btn:disabled:hover { background: transparent; color: var(--ll-brand-blue, #1E6EB8); }

/* 签到面板横跨两列，内部沿用原有的阶梯与日历布局 */
.cp-panel.ck-card { grid-column: 1 / -1; }
.cp-panel.ck-card .ck-inner { display: flex; gap: 24px; align-items: flex-start; }
.cp-panel.ck-card .ck-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; }

@media (max-width: 900px) {
  .cp-summary { grid-template-columns: repeat(2, 1fr); }
  .cp-panels-grid { grid-template-columns: 1fr; }
  .cp-panel.ck-card .ck-inner { flex-direction: column; }
}
@media (max-width: 560px) {
  .cp-hero { flex-direction: column; align-items: flex-start; gap: 14px; }
  .cp-hero-links { width: 100%; }
  .cp-btn { flex: 1; justify-content: center; }
  .cp-panels { padding: 16px; }
  .cp-panel-kv { grid-template-columns: 1fr; }
}
</style>
