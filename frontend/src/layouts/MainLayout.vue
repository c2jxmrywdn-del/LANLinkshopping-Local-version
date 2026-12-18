<template>
  <a-layout style="min-height: 100vh">
    <a-layout-header class="header" :class="{ 'is-scrolled': scrolled }">
      <div class="header-inner">
        <div class="logo" @click="$router.push('/')">
          <BrandWordmark class="logo-text" />
          <span class="logo-sub">聚合型B2B综合服务平台</span>
        </div>
        <div class="nav-shell" ref="navShell" @mouseleave="scheduleCloseMallMenu">
          <a-menu
            v-model:selectedKeys="selectedKeys"
            mode="horizontal"
            class="nav"
            theme="dark"
            :ellipsis="false"
            @click="onNav"
          >
            <a-menu-item key="home" class="nav-home" @mouseenter="openHomePanel" v-prefetch="'home'">首页<i class="mall-caret" :class="{ 'is-open': homePanelOpen }" aria-hidden="true"><AppleIcon name="chevrondown" :size="11" /></i></a-menu-item>
            <a-menu-item key="mall" class="nav-mall" @mouseenter="openMallMenu" v-prefetch="'mall'">商城<i class="mall-caret" :class="{ 'is-open': mallMenuOpen }" aria-hidden="true"><AppleIcon name="chevrondown" :size="11" /></i></a-menu-item>
            <a-menu-item key="activity" v-prefetch="'activity'">活动</a-menu-item>
            <a-menu-item v-if="caps.moduleEnabled('techservice')" key="tech" v-prefetch="'tech'">技术专利服务</a-menu-item>
            <a-menu-item v-if="caps.moduleEnabled('techservice')" key="line-upgrade" v-prefetch="'line-upgrade'">产线升级服务</a-menu-item>
            <a-menu-item v-if="caps.moduleEnabled('live')" key="live">直播</a-menu-item>
            <a-menu-item v-if="user.logged && caps.moduleEnabled('rfq')" key="rfq" v-prefetch="'rfq'">询价</a-menu-item>
            <a-menu-item v-if="user.hasPerm('credit:view') && caps.moduleEnabled('credit-term')" key="credit-term">账期</a-menu-item>
            <a-menu-item v-if="user.hasPerm('order:view')" key="orders">我的订单</a-menu-item>
            <a-menu-item v-if="user.isPlatformOperator" key="admin">运营后台</a-menu-item>
            <a-menu-item v-else-if="user.logged && !user.isMerchant" key="merchant">商户入驻</a-menu-item>
            <a-menu-item v-else-if="user.hasPerm('merchant:manage') || user.hasPerm('product:publish')" key="merchant/center" v-prefetch="'merchant-center'">商户中心</a-menu-item>
            <a-menu-item key="about">关于我们</a-menu-item>
          </a-menu>

          <HomeNavPanel
            v-show="homePanelOpen"
            :close="closeHomePanel"
            @mouseenter="openHomePanel"
            @mouseleave="scheduleCloseMallMenu"
          />

          <IndustryCategoryMenu
            v-show="mallMenuOpen"
            :visible="mallMenuOpen"
            :selected-industry-id="route.query.indId || 0"
            @select-all="openMallAll"
            @select-industry="openMallIndustry"
            @select-category="openMallCategory"
            @quick="handleMallQuick"
            @mouseenter="openMallMenu"
            @mouseleave="scheduleCloseMallMenu"
          />

          <span class="nav-indicator" :style="indicatorStyle" aria-hidden="true"></span>
        </div>
        <div class="right">
          <LanguageSwitcher variant="dark" />
          <a-badge v-if="user.logged" :count="user.unread" :overflow-count="99">
            <a-button type="text" class="ll-tap nav-action" style="color:#fff" @pointerdown="onTap" @click.stop="goMessages"><Bell class="nav-action-icon" :size="15" :stroke-width="1.75" /><span class="nav-action-label">消息</span></a-button>
          </a-badge>
          <a-badge :count="cart.count" :overflow-count="99" :class="{ 'll-badge-bounce': cartBounce }">
            <a-button type="text" class="ll-tap nav-action" style="color:#fff" @pointerdown="onTap" @click.stop="goCart"><ShoppingCart class="nav-action-icon" :size="15" :stroke-width="1.75" /><span class="nav-action-label">购物车</span></a-button>
          </a-badge>
          <template v-if="user.logged">
            <a-dropdown>
              <a class="ll-ripple-host ll-tap user-trigger" style="color:#fff" @pointerdown="onTap">
                <UserAvatar
                  :src="user.user.avatar || ''"
                  :name="user.user.nickname"
                  :gender="user.user.gender"
                  :role="user.isAdmin ? 'admin' : user.isMerchant ? 'merchant' : 'user'"
                  :size="28"
                  :ring="false"
                  class="header-avatar"
                />
                <span v-if="user.isVip" class="id-badge id-vip" title="VIP 用户">VIP</span>
                <span v-else-if="user.isAdmin" class="id-badge id-admin" title="平台管理员">ADMIN</span>
                <span v-else-if="user.isMerchant" class="id-badge id-merchant" title="入驻商户">商户</span>
                <!-- 平台业务账号：登录后显示身份标签，登录页不展示标签 -->
                <span v-if="platformRole" class="id-badge" :class="'id-' + platformRole.key" :title="platformRole.label">{{ platformRole.label }}</span>
                <span class="header-user-name">{{ user.user.nickname }} <AppleIcon name="chevrondown" :size="11" /></span>
              </a>
              <template #overlay>
                <a-menu>
                  <a-menu-item disabled>
                    <div class="id-scope">当前身份：<b>{{ user.identityName }}</b><br/>{{ user.identityScope }}</div>
                  </a-menu-item>
                  <a-menu-divider />
                  <a-menu-item @click="$router.push('/wallet')"><Wallet :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 我的钱包</a-menu-item><a-menu-item v-if="user.hasPerm('credit:view')" @click="$router.push('/credit-term')"><CreditCard :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 企业账期</a-menu-item>
                  <a-menu-item v-if="!user.isAdmin && (user.hasPerm('merchant:manage') || user.hasPerm('product:publish'))" @click="$router.push('/merchant/center')"><Store :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 商户中心</a-menu-item>
                  <a-menu-item @click="$router.push('/price-monitor')"><LineChart :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 价格情报台</a-menu-item>
                  <a-menu-item @click="$router.push('/activity')"><Target :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 活动中心</a-menu-item>
                  <a-menu-item @click="$router.push('/coupons')"><Ticket :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 领券中心</a-menu-item>
                  <a-menu-item @click="$router.push('/tasks')"><ListChecks :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 任务中心</a-menu-item>
                  <a-menu-item @click="$router.push('/venue')"><Flame :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 大促会场</a-menu-item>
                  <a-menu-item v-if="caps.moduleEnabled('membership')" @click="$router.push('/membership')"><Crown :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 会员中心</a-menu-item>
                  <a-menu-item @click="$router.push('/me')"><UserRound :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 个人资料</a-menu-item><a-menu-item @click="$router.push('/me/messages')"><MessageSquare :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 消息中心</a-menu-item><a-menu-item @click="$router.push('/me/address')"><MapPin :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 收货地址</a-menu-item><a-menu-item @click="$router.push('/me/login-log')"><ShieldCheck :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 登录安全</a-menu-item><a-menu-item @click="$router.push('/me/settings')"><Settings :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 账户设置</a-menu-item>
                  <a-menu-item @click="doLogout"><LogOut :size="14" :stroke-width="2.2" style="vertical-align:-2px;margin-right:6px" /> 退出登录</a-menu-item>
                </a-menu>
              </template>
            </a-dropdown>
          </template>
          <template v-else>
            <!-- 深色顶栏上使用白字白边（WCAG 对比度达标） -->
            <a-button type="primary" ghost style="color:#fff;border-color:#fff" @click="$router.push('/login')">登录 / 注册</a-button>
          </template>
        </div>
      </div>
    </a-layout-header>
    <a-layout-content class="content">
      <main><router-view /></main>
    </a-layout-content>
    <a-layout-footer class="footer" @click="secretTap">
      <div class="footer-inner">
        <div class="footer-brand">
          <BrandWordmark class="footer-wordmark" light />
          <p>让每一次连接，都产生价值</p>
          <small>聚合型B2B综合服务平台</small>
        </div>
        <div class="footer-links">
          <button type="button" @click.stop="$router.push('/mall')">商城</button>
          <button type="button" @click.stop="$router.push('/tech')">技术专利服务</button>
          <button type="button" @click.stop="$router.push('/line-upgrade')">产线升级服务</button>
          <button type="button" @click.stop="$router.push('/about')">关于我们</button>
          <button type="button" @click.stop="$router.push({ path: '/about', hash: '#contact' })">联系我们</button>
          <button type="button" @click.stop="$router.push({ name: 'legal-doc', params: { docKey: 'terms' } })">用户服务协议</button>
          <button type="button" @click.stop="$router.push({ name: 'legal-doc', params: { docKey: 'privacy' } })">隐私政策</button>
          <button type="button" @click.stop="$router.push({ name: 'legal-doc', params: { docKey: 'cookies' } })">Cookie 政策</button>
          <button type="button" @click.stop="$router.push({ name: 'legal-doc', params: { docKey: 'platform' } })">平台说明</button>
          <button type="button" @click.stop="$router.push({ name: 'legal-doc', params: { docKey: 'disclaimer' } })">免责声明</button>
          <button type="button" @click.stop="$router.push({ name: 'legal-doc', params: { docKey: 'tech-service' } })">技术服务规则</button>
          <button type="button" @click.stop="$router.push({ name: 'privacy-cookies' })">隐私与 Cookie</button>
        </div>
        <AuthorCard variant="compact" />
      </div>
      <!-- 平台合规公示区（P0-1，《电子商务法》第 15 条营业执照公示 + ICP 备案号展示）：
           三个展示位结构先行，真实证照号待用户提供/拍板后填入（当前渲染占位文案）
           语言切换由全局 DOM 翻译词典（i18n/zh-en-extra.js）覆盖 -->
      <div class="footer-compliance" aria-label="平台主体信息与资质公示">
        <span class="footer-compliance-item" data-compliance="business-license">
          <span class="footer-compliance-label">营业执照公示</span>
          <span class="footer-compliance-value">统一社会信用代码：待公示</span>
        </span>
        <span class="footer-compliance-item" data-compliance="icp">
          <span class="footer-compliance-label">ICP 备案</span>
          <!-- 备案号渲染占位；主体归属（公司/个人）待拍板⑦-9 后回填真实号并链 beian.miit.gov.cn -->
          <span class="footer-compliance-value">备案号：待公示</span>
        </span>
        <span class="footer-compliance-item" data-compliance="qualification">
          <span class="footer-compliance-label">平台资质</span>
          <span class="footer-compliance-value">增值电信业务经营许可：待公示</span>
        </span>
      </div>
    </a-layout-footer>
    <SupportChat />
    <BackToTop />
  </a-layout>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch, defineAsyncComponent, defineComponent, h } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useUserStore } from '../store/user'
import { useCapabilityStore } from '../store/capability'
import { useCartStore } from '../store/cart'
import { tapFeedback } from '../utils/feedback'
import IndustryCategoryMenu from '../components/IndustryCategoryMenu.vue'
import HomeNavPanel from '../components/home/HomeNavPanel.vue'
import AppleIcon from '../components/ui/AppleIcon.vue'
import AuthorCard from '../components/AuthorCard.vue'
import UserAvatar from '../components/ui/UserAvatar.vue'
import BrandWordmark from '../components/BrandWordmark.vue'
import SupportLauncherFallback from '../components/SupportLauncherFallback.vue'
import BackToTop from '../components/BackToTop.vue'
import LanguageSwitcher from '../components/LanguageSwitcher.vue'
import { recordVisit } from '../utils/habitTracker'
import { Bell, ShoppingCart, Wallet, Target, LineChart, Ticket, ListChecks, Flame, Crown, CreditCard, Store, UserRound, MessageSquare, MapPin, ShieldCheck, Settings, LogOut } from 'lucide-vue-next'

// 客服聊天为异步组件：从主包（entry）拆出独立 chunk，进入主布局后按需加载。
// 200ms 内加载完成则不闪 loading；10s 超时或 chunk 加载失败走 error 兜底；
// onError 自动重试一次，仍失败则放弃并 console.warn；error 兜底点击重试时通过
// key 重建异步组件实例重新拉取（Vue 3.5 的 errorComponent 只注入 error，不注入 retry，
// key 重建同时覆盖「超时但 loader 尚未 reject」的场景）。模板用法保持 <SupportChat /> 不变。
const supportChatReloadTick = ref(0)
const SupportChatFallbackLoading = defineComponent({
  name: 'SupportChatFallbackLoading',
  setup: () => () => h(SupportLauncherFallback, { state: 'loading' })
})
const SupportChatFallbackError = defineComponent({
  name: 'SupportChatFallbackError',
  // Vue 会向 errorComponent 注入 error；显式声明避免其作为 attrs 落到 DOM 按钮上
  props: { error: { default: null } },
  setup: () => () => h(SupportLauncherFallback, {
    state: 'error',
    onRetry: () => { supportChatReloadTick.value++ }
  })
})
const SupportChatImpl = defineAsyncComponent({
  loader: () => import('../components/SupportChat.vue'),
  delay: 200,
  timeout: 10000,
  loadingComponent: SupportChatFallbackLoading,
  errorComponent: SupportChatFallbackError,
  onError(error, retry, fail, attempts) {
    if (attempts <= 1) {
      retry()
    } else {
      console.warn('[SupportChat] 异步加载失败，已停止自动重试', error)
      fail()
    }
  }
})
const SupportChat = defineComponent({
  name: 'SupportChatAsyncHost',
  setup: () => () => h(SupportChatImpl, { key: supportChatReloadTick.value })
})

const router = useRouter()
const route = useRoute()

// 用户习惯收集（分析类 Cookie 授权门控在 tracker 内部）：30 分钟窗口内的路由切换只记 1 次访问
watch(() => route.path, () => { try { recordVisit() } catch (e) { /* 收集永不影响浏览 */ } }, { immediate: true })
const user = useUserStore()
const caps = useCapabilityStore()

/**
 * 平台业务账号标签：登录后才在页头显示，用于标明账号类型的人员
 * 平台专家 / 技术经纪人 / 业务专员三类；其他身份返回 null 不渲染
 */
const platformRole = computed(() => {
  const code = user.identity
  if (code === 'platform_expert') return { key: 'expert', label: '平台专家' }
  if (code === 'tech_broker') return { key: 'broker', label: '技术经纪人' }
  if (code === 'business_staff') return { key: 'staff', label: '业务专员' }
  return null
})
const cart = useCartStore()

const NAV_PATHS = [
  { key: 'home', match: (p) => p === '/' },
  { key: 'mall', match: (p) => p === '/mall' || p.startsWith('/product') },
  { key: 'activity', match: (p) => p.startsWith('/activity') || p.startsWith('/promotions') },
  { key: 'live', match: (p) => p.startsWith('/live') },
  { key: 'tech', match: (p) => p === '/tech' || p.startsWith('/tech/') },
  { key: 'line-upgrade', match: (p) => p === '/line-upgrade' || p.startsWith('/line-upgrade/') },
  { key: 'credit-term', match: (p) => p.startsWith('/credit-term') },
  { key: 'orders', match: (p) => p.startsWith('/orders') },
  { key: 'merchant/center', match: (p) => p.startsWith('/merchant/center') || p.startsWith('/merchant/products') || p.startsWith('/merchant/traffic') },
  { key: 'merchant', match: (p) => p === '/merchant' },
  { key: 'about', match: (p) => p === '/about' },
]
const selectedKeys = computed(() => {
  const hit = NAV_PATHS.find((n) => n.match(route.path))
  return hit ? [hit.key] : []
})

const mallMenuOpen = ref(false)
const homePanelOpen = ref(false)
let mallCloseTimer = null

// 站内消息未读数轻量轮询：登录态下每 60s 刷新一次角标（路由切换已有 afterEach 即时刷新）；
// refreshUnread 内部静默失败，轮询仅是兜底，不影响页面功能卸载时清理定时器
let unreadPollTimer = null
function startUnreadPolling() {
  if (unreadPollTimer || !user.logged) return
  unreadPollTimer = setInterval(() => user.refreshUnread(), 60000)
}
function stopUnreadPolling() {
  if (unreadPollTimer) { clearInterval(unreadPollTimer); unreadPollTimer = null }
}

function openMallMenu() {
  if (mallCloseTimer) {
    clearTimeout(mallCloseTimer)
    mallCloseTimer = null
  }
  homePanelOpen.value = false
  mallMenuOpen.value = true
}

/** 首页二级分栏：悬停「首页」弹出（与商城分栏同一套悬停/容错/外点关闭逻辑，互斥展开） */
function openHomePanel() {
  if (mallCloseTimer) {
    clearTimeout(mallCloseTimer)
    mallCloseTimer = null
  }
  mallMenuOpen.value = false
  homePanelOpen.value = true
}

function closeHomePanel() {
  homePanelOpen.value = false
}

function scheduleCloseMallMenu() {
  if (mallCloseTimer) clearTimeout(mallCloseTimer)
  // 140ms 容错：既能在鼠标划出商城区域后自动收起，也不会因指针短暂掠过间隙而误关
  mallCloseTimer = window.setTimeout(() => {
    mallMenuOpen.value = false
    homePanelOpen.value = false
  }, 140)
}

function closeMallMenu() {
  if (mallCloseTimer) {
    clearTimeout(mallCloseTimer)
    mallCloseTimer = null
  }
  mallMenuOpen.value = false
  homePanelOpen.value = false
}

function openMallAll() {
  mallMenuOpen.value = false
  router.push({ name: 'mall' })
}

function openMallIndustry(industry) {
  mallMenuOpen.value = false
  router.push({ name: 'mall', query: { indId: industry.indId } })
}

function openMallCategory(category) {
  mallMenuOpen.value = false
  router.push({
    name: 'mall',
    query: {
      indId: category.industryId || category.indId,
      catId: category.catId
    }
  })
}

function handleMallQuick(action) {
  mallMenuOpen.value = false
  if (action === 'sales') router.push({ name: 'mall', query: { sort: 'sales' } })
  else if (action === 'promotions') router.push({ name: 'activity' })
  else router.push({ name: 'mall' })
}

// 自定义滑动位置指示条：JS 定位到选中项下方，随路由/窗口尺寸平滑移动
const navShell = ref(null)
const indicatorStyle = ref({ left: '0px', width: '0px', opacity: 0 })
function updateIndicator() {
  const shell = navShell.value
  if (!shell) return
  const sel = shell.querySelector('.ant-menu-item-selected')
  if (!sel) { indicatorStyle.value = { ...indicatorStyle.value, opacity: 0 }; return }
  const sRect = shell.getBoundingClientRect()
  const iRect = sel.getBoundingClientRect()
  indicatorStyle.value = { left: `${iRect.left - sRect.left}px`, width: `${iRect.width}px`, opacity: 1 }
}
watch(selectedKeys, () => nextTick(updateIndicator))

// 商城/首页弹层收起策略：鼠标离开导航/面板、点击页面空白、按 Esc、切换路由都会自动收起
function onDocumentPointerDown(e) {
  if (!mallMenuOpen.value && !homePanelOpen.value) return
  if (navShell.value && navShell.value.contains(e.target)) return
  closeMallMenu()
}
function onDocumentKeydown(e) {
  if (e.key === 'Escape') closeMallMenu()
}
watch(() => route.fullPath, () => closeMallMenu())

onMounted(async () => {
  // 顺序很关键：/auth/me 是异步的，先 await 再判断登录态
  // 原来写成「if(!user.user) user.fetchMe(); if(user.logged){cart.load()…}」——
  // 首次加载时 user 还是 null，cart.load() 永远不执行，头部数量角标与购物车页一起空着
  if (!user.user) {
    await user.fetchMe()
  }
  if (user.logged) {
    // 购物车角标是弱依赖：/cart/list 失败不能让首页产生未处理 rejection；
    // 错误提示由请求拦截器统一负责，这里只吞掉 Promise（与 Cart.vue 同口径）
    cart.load().catch(() => {})
    startUnreadPolling()
  }
  nextTick(updateIndicator)
  window.addEventListener('resize', updateIndicator)
  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeydown)
  onScroll()
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateIndicator)
  window.removeEventListener('scroll', onScroll)
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown)
  if (mallCloseTimer) clearTimeout(mallCloseTimer)
  stopUnreadPolling()
  // 购物车弹跳反馈定时器：卸载时清理，避免回调持有组件实例导致内存泄漏
  clearTimeout(bounceTimer)
})

// 顶栏滚动状态：下滑后加深投影，强化层级感（rAF 节流）
const scrolled = ref(false)
let scrollTicking = false
function onScroll() {
  if (scrollTicking) return
  scrollTicking = true
  requestAnimationFrame(() => {
    scrolled.value = window.scrollY > 8
    scrollTicking = false
  })
}

// 购物车数量增加时徽标弹跳反馈（减少动效偏好下由 CSS 兜底关闭）
const cartBounce = ref(false)
let bounceTimer = null
watch(() => cart.count, (next, prev) => {
  if (next <= prev) return
  cartBounce.value = false
  // 强制重启动画：先移除类名，下一帧再加回
  requestAnimationFrame(() => {
    cartBounce.value = true
    clearTimeout(bounceTimer)
    bounceTimer = setTimeout(() => { cartBounce.value = false }, 600)
  })
})

function goMessages() {
  if (!user.logged) return router.push({ name: 'login', query: { redirect: '/me/messages' } })
  router.push({ name: 'account-messages' })
}
function goCart() {
  if (!user.logged) return router.push({ name: 'login', query: { redirect: '/cart' } })
  router.push({ name: 'cart' })
}

function onNav({ key }) {
  closeMallMenu()
  if (key === 'home') router.push('/')
  else if (key === 'admin') router.push({ name: user.adminLanding })
  else router.push('/' + key)
}

// 导航模块触达反馈：150ms 缩放+高亮 + 移动端震动（消息/购物车/我的）
function onTap(e) {
  tapFeedback(e.currentTarget)
}
async function doLogout() {
  // user.logout 内部统一清理 membership/cart/settings/profile（含 IndexedDB settings 缓存）
  await user.logout()
  router.push('/login')
}

// 隐形管理入口：连续点击页脚 10 次（2.5 秒内）且当前为平台运营才进入后台
// 对普通用户完全无提示——非管理员点了没有任何反应
let taps = 0
let lastTap = 0
function secretTap() {
  const now = Date.now()
  if (now - lastTap > 2500) taps = 0
  lastTap = now
  taps++
  if (taps >= 10) {
    taps = 0
    if (user.isPlatformOperator) router.push({ name: user.adminLanding })
  }
}
</script>

<style scoped>
.header { background: var(--ll-navy); padding: 0; position: sticky; top: 0; z-index: 100; transition: box-shadow 0.25s ease; }
.header.is-scrolled { box-shadow: 0 6px 24px rgba(8, 15, 30, 0.28); }
.header-inner { max-width: 1400px; margin: 0 auto; padding: 0 20px; display: flex; align-items: center; height: 64px; }
.logo { display: flex; align-items: center; color: #fff; font-size: 21px; font-weight: 700; cursor: pointer; margin-right: 24px; white-space: nowrap; }
/* 顶栏副标题：玻璃小胶囊（金色菱形 + 细描边 + 内高光）；文本节点保持「聚合型B2B综合服务平台」原样以兼容 i18n DOM 词典 */
.logo-sub { position: relative; display: inline-flex; align-items: center; gap: 6px; margin-left: 12px; padding: 4px 10px 4px 8px; border: 1px solid rgba(255,255,255,.16); border-radius: 999px; background: linear-gradient(180deg, rgba(255,255,255,.12), rgba(255,255,255,.05)); box-shadow: inset 0 1px 0 rgba(255,255,255,.14), 0 4px 12px rgba(8,15,30,.22); color: rgba(255,255,255,.88); font-size: 11px; font-weight: 600; letter-spacing: .05em; line-height: 1.2; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
.logo-sub::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 1.5px; transform: rotate(45deg); background: linear-gradient(135deg, var(--ll-brand-gold-soft, #F6D38A), var(--ll-amber, #F59E0B)); box-shadow: 0 0 8px rgba(245,158,11,.55); }
.nav-shell { position: relative; flex: 1; min-width: 0; overflow: visible; }
.nav { background: transparent; border-bottom: none; }
/* 导航交互态：未选中柔白，选中文字用亮青 --ll-cyan（可读性更佳）+ 指示条 --ll-accent-gradient 天蓝→青，与后台激活色同源 */
.header :deep(.ant-menu-horizontal) { background: transparent; border-bottom: none; }
.header :deep(.ant-menu-horizontal .ant-menu-item) { color: rgba(255, 255, 255, 0.72); transition: color 0.25s ease; }
.header :deep(.ant-menu-horizontal .ant-menu-item:hover) { color: #fff; }
.header :deep(.ant-menu-horizontal .ant-menu-item-selected) { color: var(--ll-cyan, #22D3EE); font-weight: 600; }
/* 自定义滑动位置指示条：JS 定位到选中项下方，0.28s 平滑移动 */
.nav-indicator {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 0;
  height: 3px;
  background: var(--ll-accent-gradient);
  border-radius: 3px 3px 0 0;
  pointer-events: none;
  transition: left 0.28s cubic-bezier(0.4, 0, 0.2, 1), width 0.28s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s ease;
}
/* 商城主入口的展开指示箭头：比纯文字更显眼，面板展开时翻转 */
.nav-mall .mall-caret {
  display: inline-block;
  margin-left: 5px;
  font-size: 9px;
  font-style: normal;
  line-height: 1;
  vertical-align: 1px;
  opacity: .72;
  transition: transform .2s ease, opacity .2s ease;
}
.nav-mall:hover .mall-caret { opacity: 1; }
.nav-mall .mall-caret.is-open { opacity: 1; transform: rotate(180deg); }
.right { display: flex; align-items: center; gap: 16px; }
/* 顶栏「消息 / 购物车」：图标与文字同一基线、固定 6px 间距 */
.nav-action.ant-btn { display: inline-flex; align-items: center; gap: 6px; }
.nav-action-icon { display: block; flex-shrink: 0; }
.user-trigger { display: inline-flex; align-items: center; gap: 7px; }
.header-avatar { vertical-align: middle; }
.header-user-name { white-space: nowrap; }
/* 身份徽章 */
.id-badge { display: inline-block; font-size: 11px; font-weight: 700; line-height: 1;
            padding: 3px 6px; border-radius: 4px; margin-right: 6px; vertical-align: 1px; }
.id-vip { background: #b45309; color: #fff; }       /* 琥珀：VIP */
.id-admin { background: #1e6eb8; color: #fff; }     /* 天蓝：管理员 */
.id-merchant { background: #0f766e; color: #fff; }  /* 青绿：商户 */
/* 平台业务账号：三类各一色，与登录页演示账号的语义一致（登录后才显示） */
.id-expert { background: rgba(200, 164, 92, .22); color: #F6D38A; border: 1px solid rgba(200, 164, 92, .45); }
.id-broker { background: rgba(34, 211, 238, .18); color: #A5F3FC; border: 1px solid rgba(34, 211, 238, .40); }
.id-staff { background: rgba(16, 185, 129, .18); color: #6EE7B7; border: 1px solid rgba(16, 185, 129, .40); }
.id-scope { font-size: 12px; color: var(--ll-gray, #4b5563); line-height: 1.6; white-space: normal; }
.id-scope b { color: var(--ll-ink, #0f172a); }
.content { max-width: 1200px; margin: 0 auto; width: 100%; padding: 24px 16px; }
.footer{padding:0 16px!important;color:var(--ll-muted,#4b5563)!important;background:var(--ll-page);border-top:1px solid var(--ll-border,#D9D3C7)}.footer-inner{max-width:1200px;margin:0 auto;min-height:150px;padding:30px 0 24px;display:grid;grid-template-columns:1.4fr .7fr 1.4fr;gap:30px;align-items:center}.footer-brand{border-left:3px solid var(--ll-amber);padding-left:16px}.footer-wordmark{font-size:24px;line-height:1}.footer-wordmark .ll-lan{color:var(--ll-ink)}.footer-wordmark .ll-link{color:var(--ll-amber-strong)}.footer-wordmark .ll-shopping{color:var(--ll-ink)}.footer-brand p{margin:9px 0 4px;color:var(--ll-ink);font-size:13px;font-weight:700}.footer-brand small{color:var(--ll-muted,#7B8492);font-size:10.5px;letter-spacing:.13em}.footer-links{display:flex;justify-content:center;gap:8px;flex-wrap:wrap}.footer-links button{border:0;background:transparent;color:var(--ll-muted,#667085);cursor:pointer;font:inherit;font-size:12px;padding:7px 9px;border-radius:8px;transition:.2s ease}.footer-links button:hover{color:var(--ll-ink);background:rgba(200,164,92,.12)}.footer-meta{text-align:right;color:var(--ll-muted,#667085);font-size:11px;line-height:1.8}.footer-meta span{color:#98A2B3}
/* 平台合规公示区（P0-1）：三展示位横排，窄屏换行；全部取令牌色，无新增硬编码色值 */
.footer-compliance{max-width:1200px;margin:0 auto;padding:14px 0 6px;border-top:1px dashed var(--ll-border,#D9D3C7);display:flex;flex-wrap:wrap;gap:8px 26px;color:var(--ll-muted,#667085);font-size:11px;line-height:1.7}
.footer-compliance-item{display:inline-flex;align-items:baseline;gap:6px;white-space:nowrap}
.footer-compliance-label{color:var(--ll-ink,#0f172a);font-weight:600}
.footer-compliance-value{color:var(--ll-muted,#7B8492)}

/* 宽屏：顶栏不再跟随 1200px 内容区居中，改为贴近浏览器左右边缘，让品牌与导航整体左移 */
@media (min-width: 1400px) {
  .header-inner { max-width: none; padding-inline: clamp(24px, 5.5vw, 120px); }
}

/* 响应式：平板/移动端收紧间距与字号，导航色变与滑动指示条在各尺寸均生效 */
@media (max-width: 991px) {
  .logo { margin-right: 16px; }
  .header-inner { gap: 8px; }
  /* 平板 768–991：头部改为两行（品牌/操作 + 导航横向滑动），避免桌面单行导航在 768 横向溢出 */
  .header { height: auto; }
  .header-inner { flex-wrap: wrap; height: auto; padding: 6px 12px; }
  .nav-shell { flex-basis: 100%; order: 3; overflow-x: auto; scrollbar-width: none; margin-inline: -12px; padding-inline: 12px; }
  .nav-shell::-webkit-scrollbar { display: none; }
  .nav { white-space: nowrap; }
}
@media (max-width: 767px) {
  /* 移动端：头部两行布局——品牌+操作区在上，导航独占一行可横向滑动（防 flex 压缩塌缩为 0） */
  .header { height: auto; }
  .header-inner { flex-wrap: wrap; height: auto; padding: 6px 10px; }
  .nav-shell { flex-basis: 100%; order: 3; overflow-x: auto; scrollbar-width: none; margin-inline: -10px; padding-inline: 10px; }
  .nav-shell::-webkit-scrollbar { display: none; }
  .nav { white-space: nowrap; }
  .logo { margin-right: 10px; }
  .logo-text, .logo-sub { display: none; }
  .header :deep(.ant-menu-horizontal .ant-menu-item) { font-size: 13px; padding-inline: 10px; }
  .right { gap: 6px; margin-left: auto; }
  /* 窄屏只保留图标，避免消息/购物车/用户名把顶栏挤爆 */
  .nav-action-label { display: none; }
  .header-user-name { display: none; }
  .id-badge { display: none; }
  .content { padding: 16px 10px 28px; }
  .footer-inner{grid-template-columns:1fr;gap:18px;padding:22px 0 18px}.footer-links{justify-content:flex-start}.footer-meta{text-align:left;grid-column:auto}
  .footer-compliance{flex-direction:column;gap:4px}
}
</style>
