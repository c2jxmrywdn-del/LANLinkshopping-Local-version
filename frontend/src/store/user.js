import { defineStore } from 'pinia'
import { authApi, userApi, chatApi } from '../api'
import { setAnalyticsUser, resetAnalyticsUser } from '../utils/analytics'

/** 换号登录前复位上一账号的内存态（动态 import 避免 user ↔ membership 的模块环） */
async function resetStoresBeforeLogin() {
  try {
    const { resetSessionStores } = await import('../utils/sessionCleanup')
    resetSessionStores()
  } catch (e) { /* pinia 尚未激活等极端场景忽略 */ }
}

/** 注销后统一清理（动态 import 同上） */
async function cleanupAfterLogout(uid) {
  try {
    const { cleanupSession } = await import('../utils/sessionCleanup')
    await cleanupSession(uid)
  } catch (e) { /* 清理失败不阻断注销 */ }
}

export const useUserStore = defineStore('user', {
  state: () => ({ user: null, chatUnread: 0 }),
  getters: {
    logged: (s) => !!s.user,
    // ===== 身份类型（服务端 /auth/me 实时识别返回） =====
    identity: (s) => (s.user && s.user.identity && s.user.identity.code) || 'guest',
    identityName: (s) => (s.user && s.user.identity && s.user.identity.name) || '访客',
    identityScope: (s) => (s.user && s.user.identity && s.user.identity.serviceScope) || '',
    // 是否具备指定权限（服务端权限矩阵的镜像，仅用于展示；服务端仍做强制校验）
    // admin:all 与后端 UserIdentity.has() 一致视为通配符，避免角色追加细粒度码后前端漏显示
    hasPerm: (s) => (perm) => {
      const perms = (s.user && s.user.identity && s.user.identity.permissions) || []
      return perms.includes('admin:all') || perms.includes(perm)
    },
    isVip: (s) => s.identity === 'vip',
    isMerchant: (s) => s.identity === 'merchant' || (s.user && s.user.roleCode === 'merchant'),
    isAdmin: (s) => s.identity === 'admin' || (s.user && s.user.roleCode === 'admin'),
    // API-08 阶段 2：可进入后台的运营身份（admin + 四个细分角色）
    isPlatformOperator: (s) => ['admin', 'support', 'finance', 'auditor', 'techops']
      .includes((s.user && s.user.roleCode) || ''),
    // 登录后/后台入口的默认落地菜单（无 ops:read 的角色不落到数据概览）
    adminLanding: (s) => ({
      admin: 'admin-dash',
      support: 'admin-communications',
      finance: 'admin-payments',
      auditor: 'admin-audit',
      techops: 'admin-tech-service'
    }[(s.user && s.user.roleCode) || ''] || 'admin-dash'),
    // 导航徽标 = 站内信未读 + 商家咨询 IM 未读（IM 数单独存，读站内信不会清掉它）
    unread: (s) => ((s.user && s.user.unreadCount) || 0) + (s.chatUnread || 0),
  },
  actions: {
    /**
     * 登录：密码通过后若服务端要求两步验证（require2fa），不建立会话、不写 ll_user，
     * 返回原始数据（含 loginTicket），由登录页引导输入动态码后调 login2fa
     */
    async login(payload) {
      const data = await authApi.login(payload)
      if (data && data.require2fa) return data
      // 换号登录前先复位 A 的内存态（会员/购物车/设置/资料），再写入 B；
      // 放在赋值前是为了避免 App.vue 的 logged watcher 先给 B 拉设置又被清理覆盖
      await resetStoresBeforeLogin()
      this.user = data
      localStorage.setItem('ll_user', JSON.stringify(data))
      setAnalyticsUser(data && data.userId)
      return data
    },
    /** 两步验证登录：校验动态码成功后建立会话 */
    async login2fa(loginTicket, code) {
      const data = await authApi.login2fa({ loginTicket, code })
      await resetStoresBeforeLogin()
      this.user = data
      localStorage.setItem('ll_user', JSON.stringify(this.user))
      setAnalyticsUser(this.user && this.user.userId)
    },
    async register(payload) {
      await authApi.register(payload)
    },
    async fetchMe() {
      try {
        this.user = await authApi.me()
        localStorage.setItem('ll_user', JSON.stringify(this.user))
        setAnalyticsUser(this.user && this.user.userId)
        return true
      } catch (e) {
        /*
         * 会话失效必须同时清掉内存与快照
         *
         * 原实现只把 this.user 置 null，localStorage.ll_user 原样留着；
         * 路由守卫 readUser() 在 store 为空时会回落到该快照，于是：
         *   快照说「已登录」→ 守卫放行受保护页 → 页面接口全部 401 → 踢回登录页
         *   → 用户点后退/重进该 URL，快照仍说「已登录」→ 再次放行 → 再全 401
         * 表现为「进得去但什么都加载不出来」的循环
         *
         * 注意只在「明确的未授权」时清快照：网络抖动/后端 5xx 不应把用户踢下线
         * （那会让一次短暂故障变成所有人重新登录）401 由 request.js 统一带出来
         */
        const status = e?.response?.status
        const bizCode = e?.response?.data?.code
        if (status === 401 || bizCode === 401) {
          this.user = null
          this.chatUnread = 0
          localStorage.removeItem('ll_user')
          resetAnalyticsUser()
        }
        // false = 本次校准失败（网络抖动或会话失效）；路由守卫据此允许下次导航重试一次
        return false
      }
    },
    /** 写入绝对未读数（登录后由 /auth/me 带回，或读操作后本地更新） */
    setUnread(n) {
      if (this.user) {
        this.user.unreadCount = n
        localStorage.setItem('ll_user', JSON.stringify(this.user))
      }
    },
    /** 并发拉取站内信未读与商家咨询 IM 未读，任一失败不影响另一个
     *  IM 端点按角色分流：买家 /chat/unread，商户 /merchant/center/chat/unread（管理员无 IM 渠道，403 静默） */
    async refreshUnread() {
      if (!this.user) return
      const merchantIm = this.user.roleCode === 'merchant'
      const [msg, chat] = await Promise.allSettled([
        userApi.messageUnread(),
        merchantIm ? chatApi.merchant.unread() : chatApi.unread()
      ])
      if (msg.status === 'fulfilled') this.setUnread(msg.value.count || 0)
      if (chat.status === 'fulfilled') this.chatUnread = chat.value.count || 0
    },
    async logout() {
      const uid = this.user?.userId ?? null
      try { await authApi.logout() } catch (e) {}
      this.user = null
      this.chatUnread = 0
      localStorage.removeItem('ll_user')
      resetAnalyticsUser()
      // P1-01/P1-02：注销与 401 走同一套清理（会员/购物车/设置/资料缓存/草稿）
      await cleanupAfterLogout(uid)
    }
  }
})
