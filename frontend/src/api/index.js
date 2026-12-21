import request, { fetchCsrfToken } from './request'
import { preloadManager } from '../utils/preloadManager'
import { hasCookieConsent } from '../utils/cookieConsent'

// The public assistant stays knowledge-base-only. Dialogue storage is token-scoped and redacted server-side.
export const supportApi = {
  // mediaIds：随提问提交的客服媒体编号（后端 P1 生效前会被忽略，不会报错）
  async ask(question, visitorToken, persistConversation = false, mediaIds = []) {
    const unavailable = '您好！客服暂时无法响应，请稍后重试'
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 25000)
    try {
      const response = await fetch('/api/support/ask', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ action: 'ask', question, visitorToken, persistConversation, mediaIds }),
        signal: controller.signal
      })
      const body = await response.json().catch(() => null)
      // 优先展示后端返回的真实文案（如知识库范围说明），仅在后端无应答时才用通用兜底提示
      const serverAnswer = body?.data?.answer || body?.message
      const answer = (typeof serverAnswer === 'string' && serverAnswer) ? serverAnswer : unavailable
      if (!response.ok) return { answer, unavailable: true, visitorToken }
      if (answer === unavailable) return { answer, unavailable: true, visitorToken }
      return {
        answer,
        unavailable: false,
        source: body?.data?.source,
        visitorToken: body?.data?.visitorToken || visitorToken,
        lastMessageId: Number(body?.data?.lastMessageId || 0)
      }
    } catch {
      return { answer: unavailable, unavailable: true, visitorToken }
    } finally {
      clearTimeout(timeoutId)
    }
  },

  async askStream({
    question,
    visitorToken,
    persistConversation = true,
    thinking = true,
    mediaIds = [],
    onReasoning,
    onContent,
    onMeta,
    onDone,
    onError,
    signal
  } = {}) {
    const fallback = '您好！感谢您的咨询当前客服仅能解答 LANLinkshopping 专属知识库已收录的电商相关问题'
    try {
      const response = await fetch('/api/support/ask-stream', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          action: 'ask',
          question,
          visitorToken,
          persistConversation,
          thinking,
          mediaIds
        }),
        signal
      })

      // 提取网关缓存与降级特征响应头
      const cacheStatus = response.headers.get('X-Lanlink-Cache') || ''
      const cacheSim = parseFloat(response.headers.get('X-Lanlink-Cache-Sim') || '0')
      const fallbackMode = response.headers.get('X-Lanlink-Fallback') || 'normal'
      if (onMeta) {
        onMeta({
          cacheStatus,
          similarity: cacheSim,
          fallbackMode
        })
      }

      if (!response.ok || !response.body) {
        const legacy = await this.ask(question, visitorToken, persistConversation, mediaIds)
        if (onContent) onContent(legacy.answer || fallback)
        if (onDone) onDone()
        return legacy
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''

      const processLine = (line) => {
        const trimmed = line.trim()
        if (!trimmed || trimmed.startsWith(':')) return false
        if (trimmed === 'data: [DONE]') {
          if (onDone) onDone()
          return true
        }
        if (trimmed.startsWith('data:')) {
          const rawJson = trimmed.slice(5).trim()
          try {
            const data = JSON.parse(rawJson)
            const delta = data.choices?.[0]?.delta || {}
            if (delta.reasoning_content && onReasoning) {
              onReasoning(delta.reasoning_content)
            }
            if (delta.content && onContent) {
              onContent(delta.content)
            }
            if (data.lanlink && onMeta) {
              onMeta(data.lanlink)
            }
          } catch (err) {
            console.warn('[supportStream] chunk parse warning:', err)
          }
        }
        return false
      }

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (processLine(line)) return
        }
      }

      buffer += decoder.decode()
      if (buffer.trim()) {
        const remainingLines = buffer.split(/\r?\n/)
        for (const line of remainingLines) {
          if (processLine(line)) return
        }
      }
      if (onDone) onDone()
    } catch (err) {
      if (err.name !== 'AbortError') {
        console.error('[supportStream] stream error:', err)
        if (onError) onError(err)
      }
    }
  },
  async history(visitorToken, afterMessageId = 0) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000)
    try {
      const response = await fetch('/api/support/ask', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ action: 'history', visitorToken, afterMessageId }),
        signal: controller.signal
      })
      if (!response.ok) return { messages: [], visitorToken, lastMessageId: afterMessageId }
      const body = await response.json().catch(() => null)
      return {
        messages: Array.isArray(body?.data?.messages) ? body.data.messages : [],
        visitorToken: body?.data?.visitorToken || visitorToken,
        lastMessageId: Number(body?.data?.lastMessageId || afterMessageId)
      }
    } catch {
      return { messages: [], visitorToken, lastMessageId: afterMessageId }
    } finally {
      clearTimeout(timeoutId)
    }
  }
}

// 人工客服工单：用户在「设置 → 人工客服」提交留言并查看回复；运营在工作台处理
export const supportTicketApi = {
  // 用户侧
  submit: (payload) => request.post('/support-ticket/submit', payload),
  my: () => request.get('/support-ticket/my'),
  // 运营侧
  adminList: (params) => request.get('/admin/support-ticket/list', { params }),
  adminReply: (id, reply) => request.post(`/admin/support-ticket/${encodeURIComponent(id)}/reply`, { reply }),
  adminSetStatus: (id, status) => request.post(`/admin/support-ticket/${encodeURIComponent(id)}/status`, { status })
}

// 向量知识库管理（运营后台）：统计 / 重灌 / RAG 测试台 / 逐条维护
export const kbApi = {
  stats: () => request.get('/admin/kb/stats'),
  // 向量库重灌/外部抓取/RAG 测试台：涉及 bge-m3 嵌入 + 本地 7B 推理，放宽 axios 超时，
  // 避免默认 15s 超时被误判为"系统繁忙"而弹出全屏排队遮罩
  ingest: (source) => request.post('/admin/kb/ingest', null, { params: { source }, timeout: 180000 }),
  ask: (payload) => request.post('/admin/kb/ask', payload, { timeout: 180000 }),
  // 外部资讯自动抓取（RSS → 市场资讯 → 向量库）；limit 控制单次抓取条数
  fetchExternal: (limit = 30) => request.post('/admin/kb/fetch-external', null, { params: { limit }, timeout: 180000 }),
  entries: (params) => request.get('/admin/kb/entries', { params }),
  addEntry: (payload) => request.post('/admin/kb/entry', payload),
  deleteEntry: (id) => request.delete(`/admin/kb/entry/${encodeURIComponent(id)}`),

  // ===== 多模态 RAG（RAG-Anything，独立索引，与上面文本知识库并存）=====
  //
  // 注意三点（都踩过）：
  //  1. `multimodalHealth` 用 silent：这个页面会在挂载时探测一次，
  //     服务没启用是常态（可选增强能力），不该每次进页面都弹 toast；
  //  2. 后端用 `HTTP 200 + body.code=503` 表达"rag-service 不可用"，
  //     request.js 已把业务码挂到 `err.bizCode`，页面据此判断而非看 HTTP 状态；
  //  3. 写入要过 LightRAG 的实体抽取（LLM 调用），单篇可能几十秒，
  //     超时给到 330s；查询 180s 与现有 kbApi.ask 一致
  multimodalHealth: () => request.get('/admin/kb/multimodal/health', { silent: true, timeout: 20000 }),
  multimodalIngest: (payload) => request.post('/admin/kb/multimodal/ingest', payload, { timeout: 330000 }),
  multimodalQuery: (payload) => request.post('/admin/kb/multimodal/query', payload, { timeout: 180000 })
}

export const authApi = {
  register: (d) => request.post('/auth/register', d),
  // 注册前获取短信验证码（匿名可调用；演示模式下返回 devCode 便于本地联调）
  registerCode: (d) => request.post('/auth/register-code', d),
  // 忘记密码：短信验证码 + 新密码（匿名可调用）
  resetPassword: (d) => request.post('/auth/password-reset', d),
  login: (d) => request.post('/auth/login', d),
  // 两步验证登录：登录返回 require2fa 后，用一次性票据 + 动态码完成登录
  login2fa: (d) => request.post('/auth/login/2fa', d),
  logout: () => request.post('/auth/logout'),
  // 匿名探测登录态：401 是预期结果，silent 保证不弹提示、不跳登录；
  // 真实登录失败由 /auth/login 返回，不会被这里掩盖
  me: () => request.get('/auth/me', { silent: true })
}

// ===== 社交登录（微信 / 支付宝 / Apple / Google，公开接口）=====
export const socialApi = {
  // 渠道可用性：未配置也返回，前端据此渲染品牌入口并区分「已配置 / 未配置 / 沙箱可用」
  providers: () => request.get('/auth/social/providers'),
  // 取平台授权地址（未配置时后端返回明确错误，不伪造登录）
  authorize: (provider, state) => request.get(`/auth/social/authorize/${provider}`, { params: { state } }),
  // 授权回调：平台回跳带回 code/state，前端交给后端换取身份并建立会话
  callback: (provider, code, state) => request.post(`/auth/social/callback/${provider}`, { code, state }),
  // 已登录用户绑定第三方账号（账号设置 → 第三方授权）
  bind: (provider, code, state) => request.post(`/auth/social/bind/${provider}`, { code, state }),
  // 沙箱模拟登录（用于在开发/评审/无外网密钥环境下体验 Google / Apple 登录）
  sandboxLogin: (payload) => request.post('/auth/social/sandbox-login', payload),
  // 获取当前用户已绑定的第三方账号列表
  myBindings: () => request.get('/auth/social/my-bindings'),
  // 解绑指定渠道第三方账号
  unbind: (provider) => request.post(`/auth/social/unbind/${provider}`)
}

export const homeApi = {
  // config 允许调用方传 { silent: true }（首屏预加载/埋点类调用不应弹错误 toast）
  industries: (config = {}) => preloadManager.execute('/home/industries', () => request.get('/home/industries', config), {
    ttl: 10 * 60 * 1000,
    staleTtl: 60 * 60 * 1000,
    persist: true,
    tags: ['dict', 'industry']
  }),
  hot: (limit = 8, config = {}) => preloadManager.execute(`/home/hot?limit=${limit}`, () => request.get('/home/hot', { params: { limit }, ...config }), {
    ttl: 2 * 60 * 1000,
    staleTtl: 10 * 60 * 1000,
    tags: ['home', 'hot']
  }),
  categories: (indId, config = {}) => {
    if (!indId) {
      return preloadManager.execute('/category/list', () => request.get('/category/list', config), {
        ttl: 10 * 60 * 1000,
        staleTtl: 60 * 60 * 1000,
        persist: true,
        tags: ['dict', 'category']
      })
    }
    return request.get('/category/list', { params: { indId }, ...config })
  }
}

// 平台能力目录（Phase B 前端能力开关）：公开只读，5min 新鲜 + 24h stale + IndexedDB 持久化
export const platformApi = {
  capabilities: (config = {}) => preloadManager.execute('/platform/capabilities', () => request.get('/platform/capabilities', { silent: true, timeout: 3000, ...config }), {
    ttl: 5 * 60 * 1000,
    staleTtl: 24 * 60 * 60 * 1000,
    persist: true,
    tags: ['platform', 'capability']
  })
}

export const productApi = {
  page: (params) => request.get('/product/page', { params }),
  detail: (id) => request.get(`/product/detail/${id}`),
  publish: (d) => request.post('/product/publish', d),
  // 商户端：我的商品列表（含审核状态）/ 商品主图上传
  myList: (params) => request.get('/product/my/list', { params }),
  // 商户端：商品详情回显 / 编辑（内容变更将重新送审）/ 自主上下架
  myDetail: (prodId) => request.get(`/product/my/detail/${prodId}`),
  myUpdate: (prodId, d) => request.post(`/product/my/update/${prodId}`, d),
  myStatus: (prodId, status) => request.post(`/product/my/status/${prodId}`, null, { params: { status } }),
  uploadImage: (formData) => request.post('/product/image', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000
  }),
  // AI 标题润色（out/ai-polish-design.md §3.2）：silent=true 抑制全局错误 toast，
  // 失败由 AiTitlePolish 面板失败条单一展示（request.js :79-84/:100/:106 尊重 silent）
  polishTitle: (d) => request.post('/product/ai/polish-title', d, { silent: true }),
  // 管理后台专用
  adminList: (params) => request.get('/product/admin/list', { params }),
  adminStats: () => request.get('/product/admin/stats'),
  adminDetail: (prodId) => request.get(`/product/admin/detail/${prodId}`),
  adminBatchReview: (payload) => request.post('/product/admin/batch-review', payload),
  adminAuditLogs: (prodId) => request.get(`/product/admin/audit-logs/${prodId}`),
  adminStatus: (prodId, status) => request.post(`/product/admin/status/${prodId}`, null, { params: { status } }),
  adminReview: (prodId, reviewStatus, reason) => request.post(`/product/admin/review/${prodId}`, null, { params: { reviewStatus, reason } }),
  // 自动审核：配置读取/更新、手动重跑、最近一轮结论
  adminAutoReviewConfig: () => request.get('/product/admin/review/config'),
  adminUpdateAutoReviewConfig: (payload) => request.put('/product/admin/review/config', payload),
  adminRerunAutoReview: (prodId) => request.post(`/product/admin/review/${prodId}/auto`),
  adminAutoReviewLatest: (prodId) => request.get(`/product/admin/review/${prodId}/auto`)
}

// 商户 SKU 多规格树：读/存挂在 /product/my/sku 下（与 /product/my/* 同门禁；
// 后端 SkuController 三重收口：product:publish 权限 + 已过审商户 + 商品归属校验）
export const skuApi = {
  get: (prodId) => request.get(`/product/my/sku/${prodId}`),
  save: (prodId, d) => request.post(`/product/my/sku/${prodId}/save`, d)
}

export const cartApi = {
  add: (d) => request.post('/cart/add', d),
  list: () => request.get('/cart/list'),
  updateQty: (cartId, quantity) => request.post(`/cart/quantity/${cartId}`, null, { params: { quantity } }),
  setChecked: (cartId, checked) => request.post(`/cart/checked/${cartId}`, null, { params: { checked } }),
  remove: (cartId) => request.delete(`/cart/${cartId}`)
}

export const orderApi = {
  checkout: (d) => request.post('/order/checkout', d),
  my: () => request.get('/order/my'),
  detail: (orderNo) => request.get(`/order/detail/${orderNo}`),
  // 买家确认收货（已发货 → 已完成，联动签收在途运单）
  confirmReceipt: (orderNo) => request.post(`/order/confirm/${orderNo}`),
  cancel: (orderNo) => request.post(`/order/cancel/${orderNo}`),
  // 退款申请闭环：用户提交申请（进入平台审核队列）/ 平台驳回申请（仅运营）
  // 证据 evidences：JSON 字符串 [{type,url,name}]，≥1 必填（后端 RefundEvidenceValidator 权威校验）
  applyRefund: (orderNo, reason, evidences) => request.post(`/order/refund/apply/${orderNo}`, { reason, evidences }),
  adminRejectRefund: (orderNo, reason) => request.post(`/order/admin/refund/reject/${orderNo}`, { reason }),
  // 管理后台：订单分页（交易管理，可按支付状态过滤）
  adminList: (params) => request.get('/order/admin/list', { params }),
  // 商户端：包含本商户商品的订单（明细只暴露本商户部分）
  merchantList: (params) => request.get('/order/merchant/list', { params }),
  merchantDetail: (orderNo) => request.get(`/order/merchant/detail/${orderNo}`),
  // 商户端：退款初审（通过/驳回）
  merchantApproveRefund: (orderNo) => request.post(`/order/merchant/refund/approve/${orderNo}`),
  merchantRejectRefund: (orderNo, reason) => request.post(`/order/merchant/refund/reject/${orderNo}`, { reason })
}

// ===== 支付系统（多渠道：wallet 钱包 / mock 模拟 / wechat / alipay） =====
export const paymentApi = {
  // 发起支付：{ orderNo, channel } → wallet 同步完成；mock 返回模拟令牌；wechat 返回 codeUrl；alipay 返回 form
  create: (orderNo, channel) => request.post('/payment/create', { orderNo, channel }),
  // mock 模式下"模拟支付成功"
  mockConfirm: (orderNo) => request.post('/payment/mock-confirm', null, { params: { orderNo } }),
  // 支付状态查询（未支付时对真实渠道主动对账）
  query: (orderNo) => request.get(`/payment/query/${orderNo}`),
  // 我的交易记录
  my: () => request.get('/payment/my'),
  // ⚠️ legacy：P0-C 退款出款收口后，此端点直接调出款会被守卫拦截（无平台复核凭证 403 / 凭证已用 409）
  // 管理端退款请改用下方 refundReviewApi（先平台复核通过，服务端在复核事务内出款）
  refund: (orderNo, amount, reason) => request.post('/payment/refund', { orderNo, amount, reason }),
  // 平台对公收款账户（公开只读；未配置时返回空对象）
  corporateBank: () => request.get('/payment/corporate-bank'),
  // 钱包支付能力（Apple Pay / Google Pay 是否已在该 Stripe 账户生效）
  walletCapability: () => request.get('/payment/wallet-capability', { silent: true })
}

// ===== 退款平台复核（P0-C：退款出款唯一运营入口，仅平台运营 admin:all） =====
// 两步走：商户初审（链A 由商户端完成 / 链B 由 RMA 流程推进）→ 平台复核通过（服务端原路出款）或驳回
export const refundReviewApi = {
  // 链A 普通订单（t_order.refund_status）：payload = { amount?, remark? } / { reason? }
  approveOrder: (orderNo, payload) => request.post(`/admin/refund/review/order/${orderNo}/approve`, payload || {}),
  rejectOrder: (orderNo, payload) => request.post(`/admin/refund/review/order/${orderNo}/reject`, payload || {}),
  // 链B RMA 售后单（platform_pending → 出款结案 / platform_rejected）
  approveRma: (rmaNo, payload) => request.post(`/admin/refund/review/rma/${rmaNo}/approve`, payload || {}),
  rejectRma: (rmaNo, payload) => request.post(`/admin/refund/review/rma/${rmaNo}/reject`, payload || {}),
  // 申诉重开：仅当存在引用该 RMA 的在途客服工单（OPEN/PROCESSING）
  reopenRma: (rmaNo, payload) => request.post(`/admin/refund/review/rma/${rmaNo}/reopen`, payload || {}),
  // 财务查看 RMA 详情（含退款凭证，只读）
  rmaDetail: (rmaNo) => request.get(`/admin/refund/review/rma/${rmaNo}`),
  // 双人留痕审批历史（MERCHANT 初审 + PLATFORM 复核/驳回/重开逐行）
  history: (orderNo) => request.get(`/admin/refund/review/history/${orderNo}`)
}

// ===== 钱包 =====
export const walletApi = {
  my: () => request.get('/wallet/my'),
  // 单条流水详情（按 ID 直查，不受"最近 50 条"窗口限制）
  logDetail: (id) => request.get(`/wallet/log/${id}`),
  recharge: (amount, remark) => request.post('/wallet/recharge', { amount, remark })
}

// ===== 企业账期 =====
export const creditTermApi = {
  overview: () => request.get('/credit-term/overview'),
  apply: (d) => request.post('/credit-term/apply', d),
  detail: (id) => request.get(`/credit-term/bills/${id}`),
  repayments: (id) => request.get(`/credit-term/bills/${id}/repayments`),
  repay: (id, amount, method = 'wallet', referenceNo = '') => request.post(`/credit-term/bills/${id}/repay`, { amount, method, referenceNo }),
  adjustments: () => request.get('/credit-term/adjustments'),
  applyAdjust: (d) => request.post('/credit-term/adjust', d),
  withdrawAdjust: (id) => request.post(`/credit-term/adjustments/${id}/withdraw`),
  adminAccounts: (status) => request.get('/credit-term/admin/accounts', { params: { status } }),
  review: (id, d) => request.post(`/credit-term/admin/accounts/${id}/review`, d),
  adminAdjustments: (status) => request.get('/credit-term/admin/adjustments', { params: { status } }),
  reviewAdjust: (id, d) => request.post(`/credit-term/admin/adjustments/${id}/review`, d),
  adminRepayments: (status) => request.get('/credit-term/admin/repayments', { params: { status } }),
  confirmRepayment: (id, d) => request.post(`/credit-term/admin/repayments/${id}/confirm`, d),
  calculateTrial: (d) => request.post('/credit-term/calculator/trial', d),
  paySettlement: (settlementId) => request.post(`/credit-term/settlement/${settlementId}/pay`)
}

// ===== 物流模块（运单/轨迹/服务商/模板/告警/售后/结算/拆单/全景地图） =====
export const logisticsApi = {
  // 商家整单发货（创建运单）
  ship: (d) => request.post('/logistics/ship', d),
  // 工业品多包裹拆单发货
  shipSplit: (d) => request.post('/logistics/ship/split', d),
  // 现场 e-POD 签收回单上传（买家/现场人员上传公章及实物照片）
  uploadPod: (d) => request.post('/logistics/pod/upload', d),
  // 商户 / 平台运营在线验签 e-POD
  auditPod: (waybillId, d) => request.post(`/logistics/pod/audit/${waybillId}`, d),
  // 订单全景多运单聚合查询（含包裹明细、完整轨迹与动态 GIS 地图路线）
  orderWaybills: (orderNo) => request.get(`/logistics/order-waybills/${orderNo}`),
  // 状态流转（确认签收等）
  transit: (waybillId, status, note) => request.post(`/logistics/transit/${waybillId}`, null, { params: { status, note } }),
  // 运单分页
  waybillList: (params) => request.get('/logistics/waybill/list', { params }),
  // 运单轨迹
  traces: (waybillId) => request.get(`/logistics/trace/${waybillId}`),
  // 商户端发货资料：可用物流服务商 / 运费模板（仅启用项）
  providers: () => request.get('/logistics/providers'),
  templates: (providerId) => request.get('/logistics/templates', { params: { providerId } }),
  // 轨迹同步（联调/模拟服务商推送）
  syncTrace: (waybillId, nodes) => request.post(`/logistics/trace/sync/${waybillId}`, nodes),
  // 高德图源凭据下发（后端持有 key/securityJsCode，登录端点统一代理）：silent 静默 +
  // 调用方模块级缓存（LogisticsMap / LogisticsDynamicMap 失败不缓存、允许重试）
  mapConfig: () => request.get('/logistics/map-config', { silent: true }),
  // ===== Phase 3A: AI 运力智能推荐与在途 SLA 看门狗大屏 =====
  recommendCarriers: (d) => request.post('/logistics/recommend-carriers', d),
  slaOverview: () => request.get('/logistics/dashboard/sla-overview'),
  expediteWaybill: (waybillId, note) => request.post(`/logistics/watchdog/expedite/${waybillId}`, null, { params: { note } }),
  runWatchdog: () => request.post('/logistics/watchdog/run-inspection'),
  // ===== 运营后台（/admin/logistics） =====
  adminProviders: () => request.get('/admin/logistics/provider/list'),
  saveProvider: (d) => request.post('/admin/logistics/provider/save', d),
  adminTemplates: (providerId) => request.get('/admin/logistics/template/list', { params: { providerId } }),
  saveTemplate: (d) => request.post('/admin/logistics/template/save', d),
  alerts: (params) => request.get('/admin/logistics/alert/list', { params }),
  handleAlert: (alertId, note) => request.post(`/admin/logistics/alert/handle/${alertId}`, null, { params: { note } }),
  aftersales: (params) => request.get('/admin/logistics/aftersale/list', { params }),
  createAftersale: (d) => request.post('/admin/logistics/aftersale/create', d),
  processAftersale: (aftersaleId, action, note) => request.post(`/admin/logistics/aftersale/process/${aftersaleId}`, null, { params: { action, note } }),
  settlements: (params) => request.get('/admin/logistics/settlement/list', { params }),
  settlementItems: (settlementId) => request.get(`/admin/logistics/settlement/items/${settlementId}`),
  generateSettlement: (params) => request.post('/admin/logistics/settlement/generate', null, { params }),
  reviewSettlement: (settlementId, action, note) => request.post(`/admin/logistics/settlement/review/${settlementId}`, null, { params: { action, note } }),
  // ===== Phase 3B: 对账单三单勾稽与 6% 专票核销 =====
  importRecon: (d) => request.post('/admin/logistics/recon/import', d),
  runReconMatching: (reconId) => request.post(`/admin/logistics/recon/match/${reconId}`),
  reconDetail: (reconId) => request.get(`/admin/logistics/recon/detail/${reconId}`),
  resolveReconDispute: (d) => request.post('/admin/logistics/recon/resolve-dispute', d),
  uploadInvoice: (d) => request.post('/admin/logistics/invoice/upload', d),
  verifyInvoice: (invoiceId) => request.post(`/admin/logistics/invoice/verify/${invoiceId}`),
  invoicePool: (params) => request.get('/admin/logistics/invoice/pool', { params }),
  bindInvoiceSettlement: (d) => request.post('/admin/logistics/invoice/bind-settlement', d),
  paySettlementWithCredit: (settlementId) => request.post(`/credit-term/settlement/${settlementId}/pay`)
}

// ===== 自建物流跟踪（P3）：轨迹时间轴 / 轨迹地图 / 客服异常件看板 =====
// traces 消费既有 GET /logistics/trace/{waybillId}（返回 LogisticsTrace[]，按 traceTime 升序），
// 时间轴/地图组件内部自行倒排看板两组接口后端并行实现中：silent 让页面自管提示
// （404 时界面展示"待接入"占位，避免拦截器先弹"请求的资源不存在"）
export const trackingApi = {
  traces: (waybillId) => request.get(`/logistics/trace/${waybillId}`),
  exceptions: () => request.get('/admin/logistics/exception', { silent: true }),
  createTicket: (waybillId) => request.post(`/admin/logistics/exception/${encodeURIComponent(waybillId)}/ticket`, null, { silent: true })
}

// ===== 账号中心（/user/**，非 GET 请求自动携带 CSRF 令牌，见 request.js） =====
export const userApi = {
  // 个人资料
  getProfile: () => request.get('/user/profile'),
  putProfile: (patch) => request.put('/user/profile', patch),
  // 头像上传（FormData，支持 onUploadProgress 进度回调）
  uploadAvatar: (file, onProgress) => {
    const fd = new FormData()
    fd.append('file', file)
    return request.post('/user/avatar', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // 大文件/慢网：默认 15s 会掐断上传（与聊天媒体/附件同口径）
      timeout: 120000,
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)) }
    })
  },
  // 联系方式换绑（邮箱：SMTP 配置时验证码发往邮箱不回显；未配置时回退 devCode 演示模式）
  sendPhoneCode: (phone) => request.post('/user/phone-code', { phone }),
  bindPhone: (phone, code) => request.post('/user/phone-bind', { phone, code }),
  sendEmailCode: (email) => request.post('/user/email-code', { email }),
  bindEmail: (email, code) => request.post('/user/email-bind', { email, code }),
  // 账户安全
  changePassword: (oldPassword, newPassword) => request.post('/user/password', { oldPassword, newPassword }),
  getSecurity: () => request.get('/user/security'),
  totpSetup: () => request.post('/user/2fa/setup'),
  totpEnable: (code) => request.post('/user/2fa/enable', { code }),
  totpDisable: (code) => request.post('/user/2fa/disable', { code }),
  // 系统设置
  getSettings: () => request.get('/user/settings'),
  putSettings: (patch) => request.put('/user/settings', patch),
  resetSettings: () => request.post('/user/settings/reset'),
  // 第三方授权
  thirdAuthList: () => request.get('/user/third-auth'),
  revokeThirdAuth: (id) => request.delete(`/user/third-auth/${id}`),
  // 审计：客户端侧事件上报（如 cache.clear）
  audit: (action, detail) => request.post('/user/audit', { action, detail }),
  // 消息通知中心
  messagePage: (params) => request.get('/user/message/page', { params }),
  messageUnread: () => request.get('/user/message/unread'),
  messageRead: (id) => request.post(`/user/message/read/${id}`),
  messageReadAll: () => request.post('/user/message/read-all'),
  // 收货地址簿
  addressList: () => request.get('/user/address'),
  addressAdd: (d) => request.post('/user/address', d),
  addressUpdate: (id, d) => request.put(`/user/address/${id}`, d),
  addressDelete: (id) => request.delete(`/user/address/${id}`),
  addressSetDefault: (id) => request.post(`/user/address/${id}/default`),
  // 登录安全记录
  loginLogPage: (params) => request.get('/user/login-log', { params }),
  // 习惯画像跨设备同步（analytics Cookie 授权门控在调用方 utils/habitTracker）：全程 silent，
  // 失败静默由调用方兜底（本机 Cookie 仍是权威副本，服务端副本只做合并源）
  habitGet: () => request.get('/user/habits', { silent: true }),
  habitReport: (profile) => request.post('/user/habits/report', { payload: profile }, { silent: true }),
  habitRemove: () => request.delete('/user/habits', { silent: true })
}

export const merchantApi = {
  apply: (d) => request.post('/merchant/apply', d),
  my: () => request.get('/merchant/my'),
  // 入驻申请材料上传（申请阶段，仅需登录）：kind=license 工商执照(JPG/PNG) | taxProof 纳税记录(JPG/PNG/PDF)，≤10MB
  applyUpload: (kind, file, onProgress) => {
    const fd = new FormData()
    fd.append('file', file)
    return request.post('/merchant/apply-upload', fd, {
      params: { kind },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)) }
    })
  },
  // 营业执照上传（JPG/PNG，返回 { url }）
  uploadLicense: (formData) => request.post('/merchant/license', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000
  }),
  // 已入驻商户：月度完税记录上报（带所属期，后端写入文件名以精确归属；无所属期的裸上传已移除——会归属歧义）
  submitTaxProof: (file, period, onProgress) => {
    const fd = new FormData()
    fd.append('file', file)
    return request.post('/merchant/tax-proof', fd, {
      params: { period },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)) }
    })
  },
  // 税务登记号查询近 3 个月缴纳记录（返回 { records, totalAmount }）
  taxQuery: (taxRegNo) => request.get('/merchant/tax-query', { params: { taxRegNo } }),
  // 管理后台专用
  adminList: (reviewStatus) => request.get('/merchant/admin/list', { params: { reviewStatus } }),
  adminStats: () => request.get('/merchant/admin/stats'),
  adminDetail: (merId) => request.get(`/merchant/admin/detail/${merId}`),
  adminSensitive: (merId, ticket) => request.get(`/merchant/admin/sensitive/${merId}`, { params: ticket ? { ticket } : undefined }),
  adminBatchReview: (payload) => request.post('/merchant/admin/batch-review', payload),
  adminAuditLogs: (merId) => request.get(`/merchant/admin/audit-logs/${merId}`),
  adminReview: (merId, reviewStatus, reason) => request.post(`/merchant/admin/review/${merId}`, null, { params: { reviewStatus, reason } }),
  markPlatformInvited: (merId, enabled) => request.post(`/merchant/admin/platform-invited/${merId}`, null, { params: { enabled } }),
  // 营业执照查看验证门：验证码签发与校验（校验通过换短时效单次票据，票据拼在水印图 URL 上）
  // purpose 可选：缺省 license（执照查看）；sensitive 用于敏感明文调阅，票据不可跨用途复用
  licenseCaptcha: (merId, purpose) => request.get('/merchant/admin/license-captcha',
    { params: purpose ? { merId, purpose } : { merId } }),
  licenseVerify: (payload) => request.post('/merchant/admin/license-verify', payload),
  // 商户端自助查看：merId 由服务端按登录账号解析，前端不传（防越权看他人执照）
  myLicenseCaptcha: () => request.get('/merchant/license-captcha'),
  myLicenseVerify: (payload) => request.post('/merchant/license-verify', payload)
}

// ===== 直播带货（广场/直播间/商户控制台/管理端治理；后端 /live/** 与 /admin/live/**） =====
export const liveApi = {
  // ---- 公开：观众端（白名单 /live/rooms、/live/room/**、/live/room-by-product/**） ----
  // 房间列表：status 0 预告 / 1 直播中 / 2 已结束，不传返回全部
  rooms: (status, config) => request.get('/live/rooms', { params: (status === undefined || status === null || status === '') ? {} : { status }, ...config }),
  // 房间详情（含 pinnedProduct 讲解中商品）
  room: (roomId, config) => request.get(`/live/room/${roomId}`, config),
  // 挂载商品专柜（LiveProduct[]，含 livePrice/liveStock/clickCount）
  products: (roomId) => request.get(`/live/room/${roomId}/products`),
  // 弹幕（升序，默认最近 50 条）；config 可传 { silent: true }
  comments: (roomId, limit = 50, config) => request.get(`/live/room/${roomId}/comments`, { params: { limit }, ...config }),
  // 发送弹幕（可匿名，昵称降级；msgType: chat | buy | system | gift）
  comment: (roomId, content, msgType = 'chat', config) => request.post(`/live/room/${roomId}/comment`, { content, msgType }, config),
  // 点赞：返回累计点赞数（后端从 body.count 读取，count query 兼容保留）
  like: (roomId, count = 1, config) => request.post(`/live/room/${roomId}/like`, { count }, { params: { count }, ...config }),
  // 进出直播间：join 返回当前在线数；leave 无返回（游客触发请传 { silent: true }）
  join: (roomId, config) => request.post(`/live/room/${roomId}/join`, null, config),
  leave: (roomId, config) => request.post(`/live/room/${roomId}/leave`, null, config),
  // 讲解商品点击埋点：返回含最新 livePrice 的 LiveProduct
  productClick: (roomId, prodId, config) => request.post(`/live/room/${roomId}/product/${prodId}/click`, null, config),
  // 商品直播中徽章：返回 LiveRoom | null（游客可访问，建议传 { silent: true } 吸收 401）
  roomByProduct: (prodId, config) => request.get(`/live/room-by-product/${prodId}`, config),
  // ---- 商户控制台（merchant:manage）----
  merchantCurrent: () => request.get('/live/merchant/current'),
  merchantCreate: (d) => request.post('/live/merchant/create', d),
  // 置顶讲解商品 / 开关播（后端均从 body 读取参数）
  merchantPin: (roomId, prodId) => request.post(`/live/merchant/${roomId}/pin-product`, { prodId }),
  merchantStatus: (roomId, status) => request.post(`/live/merchant/${roomId}/status`, { status }),
  // 复盘统计：{ room, products[], totalOrders, totalGmv, commentCount }
  merchantStats: (roomId, config) => request.get(`/live/merchant/${roomId}/stats`, config),
  // ---- 管理端（admin）----
  adminRooms: (status) => request.get('/admin/live/rooms', { params: (status === undefined || status === null || status === '') ? {} : { status } }),
  adminForceClose: (roomId) => request.post(`/admin/live/${roomId}/force-close`),
  // 平台审核：approved=true 通过（商户方可开播）/ false 驳回（下线并回显原因，站内通知商户）
  review: (roomId, approved, reason) => request.post(`/admin/live/${roomId}/review`, { approved, reason }),
  adminStats: (roomId) => request.get(`/admin/live/${roomId}/stats`)
}

// ===== 买家↔商家 联系商家对话（sender_role 由服务端按登录身份强制写入） =====
export const chatApi = {
  // 买家侧
  start: (merId, prodId) => request.post('/chat/session', { merId, prodId }),
  sessions: () => request.get('/chat/sessions'),
  unread: () => request.get('/chat/unread'),
  messages: (sessionId, afterId = 0) => request.get(`/chat/${sessionId}/messages`, { params: { afterId } }),
  // 发消息：body 透传两种形态——文本 { content }（传字符串时包装兼容旧签名）与
  // 媒体 { msgType: 'image'|'file'|'voice', mediaUrl, mediaName?, mediaSize?, voiceSeconds? }
  send: (sessionId, payload) => request.post(`/chat/${sessionId}/messages`, typeof payload === 'string' ? { content: payload } : payload),
  // 聊天媒体上传（kind=image/file/voice，返回 { url, name, size }）：
  // FormData + onUploadProgress 进度回调；大文件放宽到 120s（默认 15s 超时会掐断上传）
  upload: (file, kind, onProgress) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('kind', kind)
    return request.post('/chat/media', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)) }
    })
  },
  // 商户端（merchant:manage）
  merchant: {
    sessions: (page = 1, size = 20) => request.get('/merchant/center/chat/sessions', { params: { page, size } }),
    unread: () => request.get('/merchant/center/chat/unread'),
    messages: (sessionId, afterId = 0) => request.get(`/merchant/center/chat/${sessionId}/messages`, { params: { afterId } }),
    send: (sessionId, payload) => request.post(`/merchant/center/chat/${sessionId}/messages`, typeof payload === 'string' ? { content: payload } : payload),
    upload: (file, kind, onProgress) => {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('kind', kind)
      return request.post('/merchant/center/chat/media', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
        onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)) }
      })
    }
  }
}
// ===== 商户中心：工作台汇总 / 资金结算 / 店铺资料 =====
export const merchantCenterApi = {
  summary: () => request.get('/merchant/center/summary'),
  finance: () => request.get('/merchant/center/finance'),
  updateContact: (d) => request.put('/merchant/center/contact', d),
  updateBankAccount: (d) => request.put('/merchant/center/bank-account', d),
  approveRefund: (orderNo) => request.post(`/merchant/center/order/refund/approve/${orderNo}`),
  rejectRefund: (orderNo, reason) => request.post(`/merchant/center/order/refund/reject/${orderNo}`, { reason })
}

// ===== 商户结算（收益台账 / 结算批次）：商户端 3 读，merId 由后端从会话解析 =====
export const settlementApi = {
  summary: () => request.get('/merchant/settlement/summary'),
  earnings: (params) => request.get('/merchant/settlement/earnings', { params }),
  batches: (params) => request.get('/merchant/settlement/batches', { params })
}

// ===== 商户提现与财务台账：余额/申请/记录/撤回/台账，merId 由后端从会话解析 =====
export const merchantFinanceApi = {
  balance: () => request.get('/merchant/finance/balance'),
  applyWithdrawal: (d) => request.post('/merchant/finance/withdrawals', d),
  withdrawals: (params) => request.get('/merchant/finance/withdrawals', { params }),
  cancelWithdrawal: (id) => request.post(`/merchant/finance/withdrawals/${id}/cancel`),
  ledger: (params) => request.get('/merchant/finance/ledger', { params })
}

// ===== 提现审核管理端（待审列表/通过登记打款凭证/驳回解冻；凭证经 attachmentApi 上传） =====
export const adminFinanceApi = {
  page: (params) => request.get('/admin/finance/withdrawals', { params }),
  approve: (id, voucherUrl) => request.post(`/admin/finance/withdrawals/${id}/approve`, { voucherUrl }),
  reject: (id, reason) => request.post(`/admin/finance/withdrawals/${id}/reject`, { reason })
}

// ===== 商户结算管理端（对账 / 生成批次 / 审核 / 打款登记 / 佣金率） =====
// 平台只记账不对私划转（二清红线）：pay 仅登记线下对公打款凭证号，不触发任何出金
export const adminSettlementApi = {
  sync: () => request.post('/admin/settlement/sync'),
  generate: (params) => request.post('/admin/settlement/generate', null, { params }),
  list: (params) => request.get('/admin/settlement/list', { params }),
  detail: (id) => request.get(`/admin/settlement/detail/${id}`),
  approve: (id) => request.post(`/admin/settlement/${id}/approve`),
  pay: (id, payVoucher) => request.post(`/admin/settlement/${id}/pay`, { payVoucher }),
  setCommission: (merId, commissionRate) => request.put(`/admin/settlement/commission/${merId}`, { commissionRate })
}

// ===== 商户营销图（万相异步生成：提交后轮询任务状态） =====
export const marketingImageApi = {
  // body: { prompt, negativePrompt?, size?: '1024x1024'|'1280x720', pro? }
  create: (d) => request.post('/merchant/marketing-image/tasks', d),
  list: (page = 1, size = 10) => request.get('/merchant/marketing-image/tasks', { params: { page, size } }),
  detail: (taskNo) => request.get(`/merchant/marketing-image/tasks/${taskNo}`)
}

// ===== 广告流量推广（商户购买流量 → 钱包冻结 → 点击计费 → 结算退回） =====
export const adApi = {
  // 商户端：创建/支付/暂停/恢复/终止/列表/总览
  create: (d) => request.post('/ad/campaigns', d),
  pay: (campaignId) => request.post(`/ad/campaigns/${campaignId}/pay`),
  pause: (campaignId) => request.post(`/ad/campaigns/${campaignId}/pause`),
  resume: (campaignId) => request.post(`/ad/campaigns/${campaignId}/resume`),
  terminate: (campaignId) => request.post(`/ad/campaigns/${campaignId}/terminate`),
  my: () => request.get('/ad/campaigns/my'),
  stats: () => request.get('/ad/campaigns/stats'),
  // 商城侧：广告位商品（公开）
  slots: (limit = 3) => request.get('/ad/slots', { params: { limit } }),
  // 曝光/点击上报（公开；click 按 CPC 计费）
  track: (campaignId, type) => request.post('/ad/track', { campaignId, type })
}

// ===== 商户端：流量管理（经营数据统计） =====
/** 匿名遥测路径白名单：服务端已公开 traffic events，但只在公开浏览页匿名上报；
 *  登录用户在任意页面（含 /orders 的 PAY 事件）都可上报。避免在后台/账户页产生无意义请求与 401 噪音。 */
const ANON_TELEMETRY_PATHS = [
  /^\/$/, /^\/mall(?:\/|$)/, /^\/product\//, /^\/activity(?:\/|$)/, /^\/promotions(?:\/|$)/,
  /^\/about(?:\/|$)/, /^\/scenario(?:\/|$)/, /^\/tech(?:\/|$)/, /^\/login$/, /^\/register$/, /^\/help(?:\/|$)/, /^\/privacy(?:\/|$)/
]
function telemetryPathAllowed() {
  const path = typeof location !== 'undefined' ? (location.pathname || '/') : '/'
  let logged = false
  try { logged = !!JSON.parse(localStorage.getItem('ll_user') || 'null') } catch (e) { logged = false }
  return logged || ANON_TELEMETRY_PATHS.some((re) => re.test(path))
}

export const trafficApi = {
  overview: () => request.get('/merchant/traffic/overview'),
  trend: (days = 30) => request.get('/merchant/traffic/trend', { params: { days } }),
  channels: (days = 30) => request.get('/merchant/traffic/channels', { params: { days } }),
  products: (days = 30) => request.get('/merchant/traffic/products', { params: { days } }),
  sources: (days = 30) => request.get('/merchant/traffic/sources', { params: { days } }),
  conversion: (days = 30) => request.get('/merchant/traffic/conversion', { params: { days } }),
  diagnosis: (days = 30) => request.get('/merchant/traffic/diagnosis', { params: { days } }),
  // trackPage 是唯一上报入口（含 analytics 授权门控+会话+设备信息）；裸 track 已移除——绕过门控属负价值
  trackPage: (event) => {
    // 页面行为分析属于可选 Cookie 范畴；用户未同意时不创建分析会话或上报行为
    if (!hasCookieConsent('analytics')) return Promise.resolve({ skipped: true })
    if (!telemetryPathAllowed()) return Promise.resolve({ skipped: true })
    try {
      return request.post('/merchant/traffic/events',{
        ...event,
        sessionId:trafficSessionId(),
        deviceType:/Mobi|Android/i.test(navigator.userAgent)?'mobile':'pc',
        pageUrl:location.pathname
      }, { silent: true }).catch(() => ({ skipped: true }))
    } catch (e) {
      // 会话存储/设备信息读取异常：遥测旁路绝不抛错
      return Promise.resolve({ skipped: true })
    }
  },
  // P0-7 运行时错误上报（运维遥测，不做 Cookie 授权门控）：复用同一 traffic events
  // 端点，sourceType=frontend_error 由后端 TrafficService 校验后落 t_traffic_event；
  // silent 通道：失败不弹错、不跳登录，由调用方（utils/errorReport）兜底吞掉
  reportError: (report) => {
    try {
      return request.post('/merchant/traffic/events',{
        eventType:'ERROR',
        sourceType:'frontend_error',
        sessionId:trafficSessionId(),
        deviceType:/Mobi|Android/i.test(navigator.userAgent)?'mobile':'pc',
        pageUrl:report.page_path,
        message:report.message,
        stack:report.stack,
        userAgent:report.userAgent
      }, { silent: true }).catch(() => ({ skipped: true }))
    } catch (e) {
      return Promise.resolve({ skipped: true })
    }
  }
}

// 流量会话标识：行为分析与错误上报共用同一会话（便于按 sessionId 关联）；
// 未授权 analytics 的访客也会因错误上报创建会话（随机 UUID，非 PII）。
// sessionStorage 在隐私模式可能抛错：降级为内存值，遥测链绝不因此抛异常。
let memoryTrafficSessionId = ''
function trafficSessionId(){
  const key='ll_traffic_session'
  let sid=''
  try { sid=sessionStorage.getItem(key) || '' } catch (e) { sid='' }
  if(!sid){
    sid=crypto.randomUUID?.() || ('ll-' + Date.now() + '-' + Math.random().toString(36).slice(2))
    try { sessionStorage.setItem(key,sid) } catch (e) { /* 隐私模式：内存值兜底 */ }
  }
  if (!sid) {
    if (!memoryTrafficSessionId) {
      memoryTrafficSessionId = 'll-' + Date.now() + '-' + Math.random().toString(36).slice(2)
    }
    sid = memoryTrafficSessionId
  }
  return sid
}

// ===== 商品推荐（公开浏览；个性化仅在 analytics 授权下生效，否则回退热度榜） =====
export const recommendApi = {
  home: (limit = 8) => request.get('/recommendations/home', { params: { limit }, silent: true }),
  similar: (prodId, limit = 6) => request.get(`/recommendations/similar/${prodId}`, { params: { limit }, silent: true })
}

// ===== 管理后台审计（/admin/**，AuthInterceptor 已限定 admin 角色） =====
export const adminApi = {
  roles: () => request.get('/admin/roles'),
  users: (keyword) => request.get('/admin/users', { params: keyword ? { keyword } : {} }),
  assignRole: (userId, roleCode) => request.post(`/admin/users/${userId}/role`, { roleCode }),
  auditPage: (params) => request.get('/admin/audit/page', { params }),
  auditExport: (params) => request.get('/admin/audit/export', { params, responseType: 'blob' }),
  supportLearningPreview: (payload) => request.post('/admin/support-learning/preview', payload),
  communicationOverview: () => request.get('/admin/customer-communications/overview'),
  communicationConversations: (params) => request.get('/admin/customer-communications/conversations', { params }),
  communicationConversation: (id) => request.get('/admin/customer-communications/conversations/' + encodeURIComponent(id)),
  communicationReply: (id, payload) => request.post('/admin/customer-communications/conversations/' + encodeURIComponent(id) + '/messages', payload),
  communicationSetStatus: (id, status) => request.put('/admin/customer-communications/conversations/' + encodeURIComponent(id) + '/status', { status }),
  communicationSetPriority: (id, priority) => request.put('/admin/customer-communications/conversations/' + encodeURIComponent(id) + '/priority', { priority }),
  communicationAssign: (id) => request.post('/admin/customer-communications/conversations/' + encodeURIComponent(id) + '/assign'),
  communicationUnassign: (id) => request.delete('/admin/customer-communications/conversations/' + encodeURIComponent(id) + '/assign'),
  communicationCreateLearningCandidate: (id, payload) => request.post('/admin/customer-communications/conversations/' + encodeURIComponent(id) + '/learn', payload),
  communicationLearningCandidates: (params) => request.get('/admin/customer-communications/learning-candidates', { params }),
  communicationLearningCandidate: (id) => request.get('/admin/customer-communications/learning-candidates/' + encodeURIComponent(id)),
  communicationReviewLearningCandidate: (id, payload) => request.post('/admin/customer-communications/learning-candidates/' + encodeURIComponent(id) + '/review', payload),
  communicationCandidateAiSuggest: (id) => request.post('/admin/customer-communications/learning-candidates/' + encodeURIComponent(id) + '/ai-suggest'),
  marketingEmailConfig: () => request.get('/admin/marketing-email/config'),
  marketingEmailSend: (payload) => request.post('/admin/marketing-email/send', payload),
  outboundModelConfigList: () => request.get('/admin/outbound-model-config'),
  outboundModelConfigUpsert: (payload) => request.post('/admin/outbound-model-config', payload),
  outboundModelConfigToggle: (key, on) => request.post('/admin/outbound-model-config/toggle', { key, on }),
  outboundModelConfigTest: (payload) => request.post('/admin/outbound-model-config/test', payload),
  outboundModelInvoke: (payload) => request.post('/admin/outbound-model-config/invoke', payload),
  outboundModelAiSuggest: (question) => request.post('/admin/outbound-model-config/ai-suggest', { question }),
  aiApiKeysList: () => request.get('/admin/ai-api-keys'),
  aiApiKeyCreate: (payload) => request.post('/admin/ai-api-keys', payload),
  aiApiKeyDisable: (id) => request.post(`/admin/ai-api-keys/${encodeURIComponent(id)}/disable`),
  supportIntentStats: () => request.get('/support/intent/stats'),
  supportIntentAnalyze: (payload) => request.post('/support/intent/analyze', payload),
  // AI 备用链路状态（SupportController /support/fallback/status，admin:all）
  fallbackStatus: () => request.post('/support/fallback/status'),
  // 动态系统配置（AdminConfigController；set/refresh 为 query 参数而非 body）
  configList: () => request.get('/admin/config/list'),
  configSet: (cfgKey, cfgValue) => request.post('/admin/config/set', null, { params: { cfgKey, cfgValue } }),
  configRefresh: () => request.post('/admin/config/refresh'),
  // 平台经营指标看板（MetricsController /admin/metrics/overview：漏斗/分来源/交易护栏/广告四块）
  metricsOverview: (days = 14) => request.get('/admin/metrics/overview', { params: { days } })
}

// ===== 风控中心（/admin/risk/**，AdminRiskController，admin 权限） =====
// 全程 silent：风控台加载失败由页面自管空态（AdminRiskUsers），不弹全局 toast、不跳登录
export const riskApi = {
  // 用户风险分页（后端返回 Page 本体：records/total）
  users: (params) => request.get('/admin/risk/users', { params, silent: true }),
  // 单用户风控事件流水（数组）
  userEvents: (userId) => request.get(`/admin/risk/users/${userId}/events`, { silent: true }),
  // 人工复核：{ eventId, reviewedStatus } → 返回复核后风险档案 { totalScore, level }
  review: (userId, payload) => request.post(`/admin/risk/users/${userId}/review`, payload, { silent: true })
}

// ===== 营销中台：统一活动系统（领券/促销/激励/商户报名） =====
export const campaignApi = {
  // 用户端
  list: (tab) => request.get('/campaign/list', { params: tab && tab !== 'all' ? { tab } : {} }),
  detail: (id) => request.get(`/campaign/detail/${id}`),
  claim: (id) => request.post(`/campaign/${id}/claim`),
  join: (id) => request.post(`/campaign/${id}/join`),
  myCoupons: () => request.get('/campaign/my/coupons'),
  myParticipations: () => request.get('/campaign/my/participations'),
  // 结算可用券试算（金额/行业由服务端按购物车重算）
  quoteCoupons: (cartIds) => request.post('/campaign/coupons/quote', { cartIds }),
  // 结算优惠预览（只读，不下单不落状态）：促销/会员互斥取优结果回显
  // 返回 { original, promoDiscount, promoTitle, memberDiscount, source, estimateFinal }，后端不可用/无优惠时返回空则静默降级
  pricingPreview: (cartIds) => request.get('/campaign/pricing/preview', { params: { cartIds: (cartIds || []).join(',') } }),
  // 购物车满减差额提示（凑单引导，服务端按 quoteCoupons 同口径重算，不信任前端金额）
  // 返回 { gap, threshold, benefitAmount, campaignTitle } | null（无未达门槛的满减活动时为空）
  cartHint: (cartIds) => request.get('/campaign/cart-hint', { params: { cartIds: (cartIds || []).join(',') } }),
  // 领券中心：券池聚合（type=coupon，含已领数量与剩余配额）
  couponCenter: () => request.get('/campaign/coupons/center'),
  // 领券中心批量领取：循环复用单券原子领取（claimOne 条件 UPDATE + 行锁），逐券结果 { campaignId, ok, reason }，部分成功可接受
  batchClaim: (ids) => request.post('/campaign/coupons/batch-claim', { ids }),
  // 商户端（报名平台活动 + 激励领奖）
  merchantList: () => request.get('/campaign/merchant/list'),
  merchantJoin: (id) => request.post(`/campaign/merchant/${id}/join`),
  merchantClaimReward: (id) => request.post(`/campaign/merchant/${id}/claim-reward`),
  // 平台管理端（上架/下架/CRUD）
  adminPage: (params) => request.get('/admin/campaign/page', { params }),
  adminDetail: (id) => request.get(`/admin/campaign/${id}`),
  adminCreate: (data) => request.post('/admin/campaign', data),
  adminUpdate: (id, data) => request.put(`/admin/campaign/${id}`, data),
  adminToggle: (id, status) => request.post(`/admin/campaign/${id}/status`, null, { params: { status } }),
  adminDelete: (id) => request.delete(`/admin/campaign/${id}`),
  // ===== 商户自建促销（满减/折扣/秒杀，提交后进入平台审核队列）+ 平台审核 =====
  // 商户端：创建自建促销（body: title/type/description/accent/startTime/endTime/threshold?/benefitAmount?/discountRate?/prodIds）
  merchantCreate: (data) => request.post('/campaign/merchant/create', data),
  // 商户端：本商户自建促销列表（元素含 campaignId/title/type/.../status/reviewStatus/reviewNote/prodIds）
  merchantMy: () => request.get('/campaign/merchant/my'),
  // 商户端：自建促销上/下架切换（返回 { status }）
  merchantToggle: (id) => request.post(`/campaign/merchant/${id}/toggle`),
  // 平台管理端：商户促销审核分页（reviewStatus: 0 待审 / 1 通过 / 2 驳回）
  adminAuditPage: (params) => request.get('/admin/campaign/audit/page', { params }),
  // 平台管理端：审核通过/驳回（body { approved, note }）
  adminAuditReview: (id, approved, note) => request.post(`/admin/campaign/audit/${id}/review`, { approved, note }),
  // 公开：命中某商品的生效促销数组（购物车/结算比价用）
  forProduct: (prodId, config) => request.get(`/campaign/for-product/${prodId}`, config)
}

export const membershipApi = {
  my: () => request.get('/membership/my'),
  // 单条积分流水详情（按 logId 直查，不受"最近 20 条"窗口限制）
  pointLog: (logId) => request.get(`/membership/points/log/${logId}`),
  // 积分抵现试算：返回 { points 实际抵扣积分, amount 抵扣金额, maxAmount 本单上限, balance 积分余额 }
  redeemQuote: (points, orderAmount) => request.get('/membership/redeem-quote', { params: { points, orderAmount } }),
  // 会员价试算（P1-7）：{applicable, levelName, discountRate, prodPrice, saving}，按当前成长值可达档位
  pricePreview: (prodId) => request.get('/membership/price-preview', { params: { prodId } }),
  // 每日签到（重复签到由后端以业务错误提示）
  checkin: () => request.post('/membership/checkin'),
  // 签到状态（今日是否已签到 / 连续天数等）
  checkinStatus: () => request.get('/membership/checkin/status')
}

// ===== 任务激励中心（首单/分享任务；奖励积分经会员 awardPoints refNo 幂等闭环落账） =====
export const taskApi = {
  // 任务列表 + 今日进度 + 可领奖励（登录态；元素含 taskKey/title/description/points/growth/进度与完成态）
  my: () => request.get('/task/my'),
  // 任务回执上报：{ taskKey, refNo }（refNo 幂等：首单=orderNo 由事件桥自动落，分享=shareId:yyyyMMdd 前端生成）
  claim: (taskKey, refNo) => request.post('/task/claim', { taskKey, refNo })
}

// ===== 会员订阅（订阅计划 / 购买两段式 / 我的订阅 / 撤销自动续费 / 订阅订单） =====
export const subscriptionApi = {
  // 订阅计划列表：[{planId, planName, planCode, priceCents, durationDays, autoRenew, discountLabel, sort}]
  plans: () => request.get('/subscription/plans'),
  // 购买订阅（P1 两段式）：{planId, channel} → {orderNo(SUB...), channel, payInfo, mock}
  // 生效不再随下单即时完成，支付成功（回调/同步结算）后由后端驱动订阅生效/顺延
  purchase: (planId, channel) => request.post('/subscription/purchase', { planId, channel }),
  // 我的当前订阅：{subId, planId, startTime, endTime, status, autoRenew} | null
  my: () => request.get('/subscription/my'),
  // 撤销自动续费（D3）：权益保留至到期日，到期失效；历史保留可续费恢复
  cancel: () => request.post('/subscription/cancel'),
  // 我的订阅订单（购买/续费流水分页）：{records, total, page, size}
  orders: (page = 1, size = 10) => request.get('/subscription/orders', { params: { page, size } })
}

// ===== 关于我们 · 加入我们（求职 / 渠道合作） =====
export const joinApi = {
  // 提交申请：{applyType:'job'|'partner', position, companyName, contactName, phone, email, city, experience, message}
  apply: (payload) => request.post('/join/apply', payload),
  // 我的申请（含状态、审核备注）
  my: () => request.get('/join/my'),
  // 运营端列表（可按类型/状态筛选）
  adminList: (params) => request.get('/join/admin/list', { params }),
  // 运营端审核：{approved, remark}
  review: (id, payload) => request.post(`/join/admin/review/${id}`, payload)
}

// ===== 价格智能监控 / 价格情报台 =====
export const priceMonitorApi = {
  // 价格走势 + 日K + 区间高低价（days 7-90）
  trend: (prodId, days = 30) => request.get(`/price-monitor/trend/${prodId}`, { params: { days } }),
  // 首页每日行情：有调价留痕的在售商品
  marketProducts: (limit = 12) => request.get('/price-monitor/market/products', { params: { limit } }),
  // 五维价格因子看板（按商品计算：市场情绪/上游供应链/基础原材料/国际化/政治政策）
  // lang=zh|en 让后端本地化 summary / systematicAnalysis.conclusion 等文案
  factors: (prodId, lang = 'zh') => request.get(`/price-monitor/factors/${prodId}`, { params: { lang } }),
  // 规则引擎调价建议
  analysis: (prodId) => request.get(`/price-monitor/analysis/${prodId}`),
  // AI 实时分析（本地 7B 链路含模型冷加载/切换，需放宽超时；未配置外部模型时后端回退规则引擎，source=RULE；lang=en 返回英文规则文案）
  aiAnalysis: (prodId, lang = 'zh') => request.get(`/price-monitor/ai-analysis/${prodId}`, { params: { lang }, timeout: 180000 }),
  // 因果问答：{ prodId, question, lang }（本地模型推理可能 10-30s，放宽超时）
  ask: (prodId, question, lang = 'zh') => request.post('/price-monitor/ask', { prodId, question, lang }, { timeout: 180000 }),
  // 市场资讯
  news: (category, limit = 20) => request.get('/price-monitor/news', { params: { category: category || undefined, limit } }),
  liveNews: (prodId, category, limit = 8) => request.get('/price-monitor/news/live', { params: { prodId, category: category || undefined, limit } }),
  // 首页每日资讯：与商品解耦（不传 prodId），后端保证不返回空
  dailyNews: (category, limit = 8) => request.get('/price-monitor/news/daily', { params: { category: category || undefined, limit } }),
  // 商户价格总览
  merchantOverview: () => request.get('/price-monitor/merchant/overview'),
  // 管理端
  adminAnomalies: (days = 30, limit = 50) => request.get('/admin/price-monitor/anomalies', { params: { days, limit } }),
  adminBenchmarks: () => request.get('/admin/price-monitor/benchmarks'),
  // 预警订阅
  myAlerts: () => request.get('/price-monitor/my/alerts'),
  subscribe: (payload) => request.post('/price-monitor/alerts', payload),
  cancelAlert: (id) => request.delete(`/price-monitor/alerts/${id}`),
  // 商品详情回显当前用户订阅（后端 GET /price-monitor/product/{id}/alerts）
  productAlerts: (prodId, config) => request.get(`/price-monitor/product/${prodId}/alerts`, config),
  // 管理端手动刷新行业基准（POST /admin/price-monitor/refresh，返回行业数）
  refresh: () => request.post('/admin/price-monitor/refresh'),
  // ===== 自主分析快照（factor-auto 自动分析链） =====
  // 商品自主分析快照：自动分析链生成的五维因子 + 网络资讯（经有害信息过滤）；无快照时返回 data=null
  // silent 可选（默认 true）：公开页装饰性数据失败时静默不打扰浏览；需要错误提示可传 autoProfile(prodId, false)
  autoProfile: (prodId, silent = true) => request.get(`/price-monitor/auto-profile/${prodId}`, { silent }),
  // 快照索引：商品列表"已分析"徽标数据源（公开白名单，一次请求覆盖全量）
  autoProfileIndex: (silent = true) => request.get('/price-monitor/auto-profile/index', { silent }),
  // 管理端：全量重建自主分析快照（商品发布/批量导入后立即可见，无需等整点任务）
  adminRebuildFactorAuto: () => request.post('/price-monitor/admin/factor-auto/rebuild'),
  // 管理端：单商品立即重算（配合"待分析→立即分析"，成功提示"已重新分析"）
  adminRefreshFactorAuto: (prodId) => request.post(`/price-monitor/admin/factor-auto/refresh/${prodId}`)
}

// ===== 设计工具对接中台（微服务 lanlink-design-service，经网关 /api/design/**）=====
// 统一适配器模型：tool 取值 figma / canva / mock；token 经 X-Design-Token 头携带 OAuth 令牌
export const designApi = {
  // 适配器能力矩阵
  tools: () => request.get('/design/tools'),
  // OAuth 2.0 授权
  authUrl: (tool, state) => request.get(`/design/auth/${tool}/url`, { params: { state } }),
  exchangeToken: (tool, code) => request.post(`/design/auth/${tool}/token`, { code }),
  // 设计文件 / 组件 / 令牌 / 预览 / 增量同步（≤3s）
  designFile: (tool, fileKey, token) => request.get(`/design/${tool}/files/${fileKey}`, { headers: { 'X-Design-Token': token } }),
  components: (tool, fileKey, token, componentIds = []) => request.post(`/design/${tool}/files/${fileKey}/components`, { componentIds }, { headers: { 'X-Design-Token': token } }),
  tokens: (tool, fileKey, token) => request.get(`/design/${tool}/files/${fileKey}/tokens`, { headers: { 'X-Design-Token': token } }),
  preview: (tool, fileKey, token, nodeId) => request.get(`/design/${tool}/files/${fileKey}/preview`, { params: { nodeId }, headers: { 'X-Design-Token': token } }),
  sync: (tool, fileKey, token, sinceVersion) => request.get(`/design/${tool}/files/${fileKey}/sync`, { params: { sinceVersion }, headers: { 'X-Design-Token': token } }),
  // Canva 模板库 / 编辑器嵌入 / 成果回传（闭环）
  templates: (tool, token, query = {}) => request.post(`/design/${tool}/templates`, query, { headers: { 'X-Design-Token': token } }),
  embed: (tool, token, designId) => request.post(`/design/${tool}/embed`, { designId }, { headers: { 'X-Design-Token': token } }),
  callback: (tool, token, designId, exportUrl) => request.post(`/design/${tool}/callback`, { designId, exportUrl }, { headers: { 'X-Design-Token': token } }),
  // 多格式代码导出（REACT/VUE/HTML/CSS）+ 设计令牌自动映射
  exportCode: (tool, fileKey, componentId, token, format) => request.post('/design/code/export', { tool, fileKey, componentId, token, format })
}

// ===== Vercel Workflow 服务（商品批量导入等长任务）=====
// 独立 Next.js 应用（仓库内 workflow/ 子目录），基址由 VITE_WORKFLOW_URL 配置
// 该服务用浏览器原生 fetch 调用，不复用 Spring Boot 的 axios request（不同域、无 Cookie）
const WORKFLOW_BASE = import.meta.env.VITE_WORKFLOW_URL || 'http://localhost:3000'
// 导入接口鉴权（审计 P1-4）：workflow 侧 WORKFLOW_IMPORT_TOKEN 的同一值
// 本地开发写在 frontend/.env.local；生产由 nginx 反代注入 X-Import-Token，
// 此时这里保持为空即可（服务端会补头）
const WORKFLOW_IMPORT_TOKEN = import.meta.env.VITE_WORKFLOW_IMPORT_TOKEN || ''
const workflowHeaders = () => ({
  ...(WORKFLOW_IMPORT_TOKEN ? { 'X-Import-Token': WORKFLOW_IMPORT_TOKEN } : {}),
})
export const workflowApi = {
  // 启动商品批量导入工作流：payload = { format: 'json' | 'csv', data: 数组 或 CSV 文本 }
  startProductImport: async (payload) => {
    const res = await fetch(`${WORKFLOW_BASE}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...workflowHeaders() },
      body: JSON.stringify(payload),
    })
    return res.json()
  },
  // 查询工作流运行状态：{ runId, status, result?, error? }
  importStatus: async (runId) => {
    const res = await fetch(`${WORKFLOW_BASE}/api/import/${encodeURIComponent(runId)}`, {
      headers: workflowHeaders(),
    })
    return res.json()
  },
}

// ===== 语言自动识别（公开 /i18n/**，LocaleHintController）：服务端 IP 地理提示 =====
// bootstrap 早期探测（utils/localeDetect）：短超时 + silent，任何失败一律 resolve null 静默降级
export const i18nApi = {
  localeHint: (timeoutMs = 1200) => request.get('/i18n/locale-hint', { timeout: timeoutMs, silent: true })
    .catch(() => null)
}

// ===== 技术服务（技术交流 / 供需对接 / 成果鉴定 / 专利托管 / 交易陪跑）=====
// 公开浏览统一走 /tech/public/**（后端 AuthInterceptor 白名单），
// 申请与工作台走 /tech/**（登录 + CSRF，见 csrfPolicy.js）
export const techApi = {
  overview: () => request.get('/tech/public/overview'),
  experts: (params) => request.get('/tech/public/experts', { params }),
  expert: (id) => request.get(`/tech/public/experts/${id}`),
  organizations: (params) => request.get('/tech/public/organizations', { params }),
  services: (params) => request.get('/tech/public/services', { params }),
  demands: (params) => request.get('/tech/public/demands', { params }),
  demand: (id) => request.get(`/tech/public/demands/${id}`),
  achievements: (params) => request.get('/tech/public/achievements', { params }),
  achievement: (id) => request.get(`/tech/public/achievements/${id}`),
  assessment: (id) => request.get(`/tech/public/achievements/${id}/assessment`),
  policies: (params) => request.get('/tech/public/policies', { params }),
  posts: (params) => request.get('/tech/public/posts', { params }),
  post: (id) => request.get(`/tech/public/posts/${id}`),
  createDemand: (payload) => request.post('/tech/demands', payload),
  // 技术经纪人抢单（技术服务板块专用；与产线工单互不相通）
  brokerClaimable: () => request.get('/tech/demands/claimable'),
  brokerClaim: (demandId) => request.post(`/tech/demands/${demandId}/broker-claim`),
  myDemands: () => request.get('/tech/demands/my'),
  createConsultation: (payload) => request.post('/tech/consultations', payload),
  myConsultations: () => request.get('/tech/consultations/my'),
  createAppraisal: (payload) => request.post('/tech/appraisals', payload),
  myAppraisals: () => request.get('/tech/appraisals/my'),
  createHosting: (payload) => request.post('/tech/hostings', payload),
  myHostings: () => request.get('/tech/hostings/my'),
  createDeal: (payload) => request.post('/tech/deals', payload),
  myDeals: () => request.get('/tech/deals/my'),
  myAchievements: () => request.get('/tech/achievements/my'),
  projects: () => request.get('/tech/projects/my'),
  project: (id) => request.get(`/tech/projects/${id}`),
  advanceProject: (id) => request.post(`/tech/projects/${id}/advance`),
  workspace: () => request.get('/tech/workspace'),
  createPost: (payload) => request.post('/tech/posts', payload),
  myPosts: () => request.get('/tech/posts/my'),
  likePost: (id) => request.post(`/tech/posts/${id}/like`),
  // 专家 / 技术经纪人入驻申请（进入审核队列）
  applyExpert: (payload) => request.post('/tech/experts/apply', payload),
  // 业务边界清单（公开）
  compliance: () => request.get('/tech/public/compliance'),
  // P0 合同与结算
  contractTemplates: () => request.get('/tech/contracts/templates'),
  createContract: (payload) => request.post('/tech/contracts', payload),
  myContracts: () => request.get('/tech/contracts/my'),
  contractDetail: (no) => request.get(`/tech/contracts/${no}`),
  signContract: (no) => request.post(`/tech/contracts/${no}/sign`),
  createServiceFee: (no, payload) => request.post(`/tech/contracts/${no}/service-fees`, payload),
  myServiceFees: () => request.get('/tech/service-fees/my'),
  acceptProject: (projectId, payload) => request.post(`/tech/projects/${projectId}/acceptance`, payload),
  projectAcceptances: (projectId) => request.get(`/tech/projects/${projectId}/acceptances`),
  // P1 机构任务 / 履约评价
  myOrgTasks: () => request.get('/tech/org-tasks/my'),
  orgTask: (taskNo) => request.get(`/tech/org-tasks/${taskNo}`),
  submitOrgTask: (taskNo, payload) => request.post(`/tech/org-tasks/${taskNo}/submit`, payload),
  myProjectReviews: (projectId) => request.get(`/tech/projects/${projectId}/reviews`),
  createReview: (projectId, payload) => request.post(`/tech/projects/${projectId}/reviews`, payload),
  // P1 中试资源与预约
  pilotResources: (params) => request.get('/tech/public/pilot-resources', { params }),
  openLicense: () => request.get('/tech/public/open-license'),
  createPilotBooking: (payload) => request.post('/tech/pilot/bookings', payload),
  myPilotBookings: () => request.get('/tech/pilot/bookings/my')
}

// 助农产品板块：公开浏览走 /agri/public/**（无需登录）；对接申请走 /agri/**（登录 + CSRF）
export const agriApi = {
  overview: () => request.get('/agri/public/overview'),
  products: (params) => request.get('/agri/public/products', { params }),
  product: (id) => request.get(`/agri/public/products/${id}`),
  services: () => request.get('/agri/public/services'),
  policies: (params) => request.get('/agri/public/policies', { params }),
  submitConsult: (payload) => request.post('/agri/consultations', payload),
  // silent：未登录时 401 属预期，不触发请求层统一跳登录（公开页可正常浏览）
  myConsults: () => request.get('/agri/consultations/my', { silent: true }),
  consult: (id) => request.get(`/agri/consultations/${id}`)
}

// 助农产品运营后台（/admin/** 需 agri:manage 权限 + CSRF）
export const agriAdminApi = {
  consultations: (params) => request.get('/admin/agri/consultations', { params }),
  consult: (id) => request.get(`/admin/agri/consultations/${id}`),
  advance: (id, payload) => request.post(`/admin/agri/consultations/${id}/advance`, payload)
}

// 技术服务运营后台（/admin/** 需 admin 权限 + CSRF）
export const techAdminApi = {
  overview: () => request.get('/admin/tech-service/overview'),
  experts: (params) => request.get('/admin/tech-service/experts', { params }),
  inviteExpert: (payload) => request.post('/admin/tech-service/experts/invite', payload),
  reviewExpert: (id, decision, note) => request.post(`/admin/tech-service/experts/${id}/review`, { decision, note }),
  demands: (params) => request.get('/admin/tech-service/demands', { params }),
  updateDemandStatus: (id, status) => request.post(`/admin/tech-service/demands/${id}/status`, { status }),
  projects: (params) => request.get('/admin/tech-service/projects', { params }),
  project: (id) => request.get(`/admin/tech-service/projects/${id}`),
  advanceProject: (id) => request.post(`/admin/tech-service/projects/${id}/advance`),
  assignTeam: (id, payload) => request.post(`/admin/tech-service/projects/${id}/assign`, payload),
  appraisals: (params) => request.get('/admin/tech-service/appraisals', { params }),
  updateAppraisal: (id, payload) => request.post(`/admin/tech-service/appraisals/${id}/status`, payload),
  hostings: (params) => request.get('/admin/tech-service/hostings', { params }),
  updateHosting: (id, status) => request.post(`/admin/tech-service/hostings/${id}/status`, { status }),
  compliance: () => request.get('/admin/tech-service/compliance'),
  // P0 合同 / 服务费 / 资金监管 / 验收
  contracts: (params) => request.get('/admin/tech-service/contracts', { params }),
  contractDetail: (no) => request.get(`/admin/tech-service/contracts/${no}`),
  serviceFees: (params) => request.get('/admin/tech-service/service-fees', { params }),
  markServiceFeePaid: (id, payload) => request.post(`/admin/tech-service/service-fees/${id}/mark-paid`, payload),
  escrowLedger: (params) => request.get('/admin/tech-service/escrow-ledger', { params }),
  recordEscrow: (payload) => request.post('/admin/tech-service/escrow-ledger', payload),
  acceptances: (params) => request.get('/admin/tech-service/acceptances', { params }),
  // P1 机构任务 / 履约评价 / 中试资源 / 预约
  orgTasks: (params) => request.get('/admin/tech-service/org-tasks', { params }),
  createOrgTask: (payload) => request.post('/admin/tech-service/org-tasks', payload),
  reviewOrgTask: (taskNo, payload) => request.post(`/admin/tech-service/org-tasks/${taskNo}/review`, payload),
  reviews: (params) => request.get('/admin/tech-service/reviews', { params }),
  pilotResources: () => request.get('/admin/tech-service/pilot-resources'),
  upsertPilotResource: (payload) => request.post('/admin/tech-service/pilot-resources', payload),
  togglePilotResource: (id, status) => request.post(`/admin/tech-service/pilot-resources/${id}/status`, null, { params: { status } }),
  pilotBookings: (params) => request.get('/admin/tech-service/pilot-bookings', { params }),
  updatePilotBooking: (no, payload) => request.post(`/admin/tech-service/pilot-bookings/${no}/status`, payload)
}

// 业务材料附件（商户资质 + 技术服务材料）
// 出站地址一律用后端返回的中转 URL：桶是匿名只读的，前端不得拼桶域名，
// 也不得走 utils/storageUrl.js 那套归一（它的语义是"指向公开桶"，与材料中转相反）
// 上传放宽到 120s：默认 15s 会掐断大文件（与聊天媒体同一处理）
// 买家评价：读接口挂在 /product/detail/**（公开浏览），写接口走 /order/{no}/review（需登录 + CSRF）
// 订单维度评价（t_order_review 新链路）读走 /product/detail/{id}/order-reviews*，
// 写走 /order/{no}/order-review，商家侧 /merchant/order-reviews（CSRF 对 GET 天然豁免）
export const reviewApi = {
  list: (prodId, params) => request.get(`/product/detail/${prodId}/reviews`, { params }),
  summary: (prodId) => request.get(`/product/detail/${prodId}/reviews/summary`),
  submit: (orderNo, payload) => request.post(`/order/${orderNo}/review`, payload),
  reviewedItems: (orderNo) => request.get(`/order/${orderNo}/reviewed-items`),
  orderList: (prodId, params) => request.get(`/product/detail/${prodId}/order-reviews`, { params }),
  orderSummary: (prodId) => request.get(`/product/detail/${prodId}/order-reviews/summary`),
  submitOrderReview: (orderNo, payload) => request.post(`/order/${orderNo}/order-review`, payload),
  orderReviewedItems: (orderNo) => request.get(`/order/${orderNo}/order-reviewed-items`),
  merchantOrderReviews: (params) => request.get('/merchant/order-reviews', { params })
}

// RFQ 询报价（P1-9）：买家发布/我的询价/收到的报价/接受转订单；商户开放询价/报价
export const rfqApi = {
  create: (payload) => request.post('/rfq', payload),
  my: () => request.get('/rfq/my'),
  detail: (rfqNo) => request.get(`/rfq/${rfqNo}`),
  quotes: (rfqNo) => request.get(`/rfq/${rfqNo}/quotes`),
  accept: (quoteId, payload) => request.post(`/rfq/quotes/${quoteId}/accept`, payload),
  merchantOpen: () => request.get('/merchant/rfq/open'),
  merchantDetail: (rfqNo) => request.get(`/merchant/rfq/${rfqNo}`),
  submitQuote: (rfqNo, payload) => request.post(`/merchant/rfq/${rfqNo}/quote`, payload),
  // 404=尚未报价属正常态（打开报价弹窗时探测），silent 防止误报错 toast
  myQuote: (rfqNo) => request.get(`/merchant/rfq/${rfqNo}/quote`, { silent: true })
}

export const attachmentApi = {
  upload: (bizType, file, onProgress) => {
    const fd = new FormData()
    fd.append('file', file)
    return request.post('/attachment/upload', fd, {
      params: { bizType },
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
      onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100)) }
    })
  },
  // 物流单证直传（bizType 内嵌 URL query，与历史直连调用逐字一致）：不带 timeout/进度回调，
  // 维持调用方原有默认 15s 超时——与 upload 的 120s 语义不同，勿合并
  uploadCoaDoc: (fd) => request.post('/attachment/upload?bizType=logistics-coa-doc', fd, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  uploadEpodReceipt: (fd) => request.post('/attachment/upload?bizType=logistics-epod-receipt', fd, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  list: (params) => request.get('/attachment/list', { params }),
  bind: (payload) => request.post('/attachment/bind', payload),
  remove: (no) => request.delete(`/attachment/${no}`)
}

// 技术解决方案服务工单：客户提交 → 后台发布 → 专人抢单 → 对接 → 验收
export const techWorkOrderApi = {
  create: (payload) => request.post('/tech/work-orders', payload),
  mine: (params) => request.get('/tech/work-orders/mine', { params }),
  detail: (orderId) => request.get(`/tech/work-orders/${orderId}`),
  byNo: (orderNo, config) => request.get(`/tech/work-orders/by-no/${encodeURIComponent(orderNo)}`, { silent: true, ...config }),
  notes: (orderId) => request.get(`/tech/work-orders/${orderId}/notes`, { silent: true }),
  addNote: (orderId, content) => request.post(`/tech/work-orders/${orderId}/notes`, { content }),
  cancel: (orderId) => request.post(`/tech/work-orders/${orderId}/cancel`),
  claimable: () => request.get('/tech/work-orders/claimable'),
  claim: (orderId, payload) => request.post(`/tech/work-orders/${orderId}/claim`, payload),
  assigned: () => request.get('/tech/work-orders/assigned'),
  // 运营后台
  adminList: (params) => request.get('/admin/tech-service/work-orders', { params }),
  adminDetail: (orderId) => request.get(`/admin/tech-service/work-orders/${orderId}`),
  adminDispatchOptions: (params) => request.get('/admin/tech-service/work-orders/dispatch-options', { params }),
  adminDispatch: (orderId, payload) => request.post(`/admin/tech-service/work-orders/${orderId}/dispatch`, payload),
  adminAdvance: (orderId, status) => request.post(`/admin/tech-service/work-orders/${orderId}/advance`, { status }),
  publish: (orderId, payload) => request.post(`/admin/tech-service/work-orders/${orderId}/publish`, payload),
  advance: (orderId, status) => request.post(`/admin/tech-service/work-orders/${orderId}/advance`, { status })
}

// 服务商目录 2.0：已审核商户的服务画像、SLA 与履约绩效
export const supplierApi = {
  publicList: () => request.get('/public/suppliers', { silent: true }),
  adminList: (params) => request.get('/admin/suppliers', { params }),
  updateProfile: (merId, payload) => request.put(`/admin/suppliers/${merId}/profile`, payload)
}

// RMA 逆向物流退货退款与质检验货 (P2)
export const rmaApi = {
  apply: (data) => request.post('/order/rma/apply', data),
  getByOrderNo: (orderNo) => request.get(`/order/rma/order/${orderNo}`),
  getDetail: (rmaNo) => request.get(`/order/rma/detail/${rmaNo}`),
  shipBack: (rmaNo, data) => request.post(`/order/rma/ship-back/${rmaNo}`, data),
  merchantApprove: (rmaNo, data) => request.post(`/order/rma/merchant/approve/${rmaNo}`, data),
  merchantInspect: (rmaNo, data) => request.post(`/order/rma/merchant/inspect/${rmaNo}`, data),
  merchantReject: (rmaNo, reason) => request.post(`/order/rma/merchant/reject/${rmaNo}`, { reason })
}

// ===== 商户退店（申请/撤回/门禁自查/保证金台账）：merId 由后端从会话解析 =====
export const merchantExitApi = {
  status: () => request.get('/merchant/exit/status'),
  gate: () => request.get('/merchant/exit/gate'),
  request: (reason) => request.post('/merchant/exit/request', { reason }),
  withdraw: () => request.post('/merchant/exit/withdraw'),
  deposits: (params) => request.get('/merchant/exit/deposits', { params })
}

// ===== 商户退店管理端（列表/详情/审核/驳回/正式关闭/公示扫表） =====
// 保证金退还/抵扣为账面登记，不触发任何出金（二清红线）
export const adminMerchantExitApi = {
  list: (params) => request.get('/admin/merchant-exit/list', { params }),
  detail: (merId) => request.get(`/admin/merchant-exit/detail/${merId}`),
  approve: (merId) => request.post(`/admin/merchant-exit/${merId}/approve`),
  reject: (merId, reason) => request.post(`/admin/merchant-exit/${merId}/reject`, { reason }),
  close: (merId, body) => request.post(`/admin/merchant-exit/${merId}/close`, body || {}),
  runNotice: () => request.post('/admin/merchant-exit/run-notice')
}
