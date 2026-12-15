<template>
  <div class="wrap">
    <a-card title="确认订单" class="left">
      <!-- E3：关键初始化汇总错误态（地址/汇总/支付方式）。局部 catch 只做降级，
           全站 500 时必须给用户可见反馈并禁止提交，避免“表单可点但数据全空”。 -->
      <a-alert v-if="loadFailed" type="error" show-icon class="checkout-load-error"
               :message="loadError || '结算信息加载失败'"
               description="请检查网络后重试；加载完成前无法提交订单">
        <template #action><a-button size="small" :loading="initLoading" @click="initCheckout">重试</a-button></template>
      </a-alert>
      <!-- 收货地址选择：来自个人中心，默认地址自动带入 -->
      <div class="addr-section" v-if="addrList.length">
        <div class="addr-title">收货地址 <span class="addr-sub">来自个人中心</span></div>
        <div class="addr-grid">
          <div v-for="a in addrList" :key="a.id"
               class="addr-card" :class="{ active: selectedAddrId === a.id }"
               @click="pickAddr(a)">
            <div class="addr-head">
              <span class="addr-name">{{ a.receiver }}</span>
              <span class="addr-phone">{{ a.phone }}</span>
              <a-tag v-if="a.isDefault === 1" color="red" class="addr-dtag">默认</a-tag>
            </div>
            <div class="addr-line">{{ a.region ? a.region + ' ' : '' }}{{ a.detail }}</div>
          </div>
        </div>
      </div>
      <a-alert v-else-if="addrLoaded" type="info" show-icon class="addr-empty"
               message="还没有收货地址"
               description="可前往个人中心 → 收货地址 添加，或在下方直接填写" />

      <a-form :model="form" layout="vertical" @finish="submit">
        <a-form-item label="收货人" :rules="[{ required: true }]"><a-input v-model:value="form.receiver" /></a-form-item>
        <a-form-item label="联系电话" :rules="[{ required: true }]"><a-input v-model:value="form.phone" /></a-form-item>
        <a-form-item label="收货地址" :rules="[{ required: true }]"><a-textarea v-model:value="form.address" :rows="2" /></a-form-item>
        <a-form-item label="支付方式">
          <PaymentMethodSelector
            v-model="form.payType"
            :wallet-balance="walletBalance"
            :credit-status="creditStatus"
            :credit-available="creditAvailable"
            :payable-total="payableTotal"
            :wallet-ready="walletReady"
          />

          <!-- 国际信用卡/借记卡（Stripe）：卡号在「立即支付」后由 Stripe Elements 采集，
               下单前不渲染任何卡输入框（publishableKey 由 /payment/create 返回，页面提前无 key） -->
          <div v-if="form.payType === 'stripe'" class="stripe-embed-box mt-3">
            <a-alert
              type="info"
              show-icon
              message="银行卡信息在点击「立即支付」后录入"
              description="卡号 / 有效期 / 安全码由 Stripe Elements 在加密 iframe 内采集，平台服务器不接触原始卡数据"
            />
          </div>

          <!-- 钱包渠道（Apple Pay / Google Pay）：clientSecret 下单后才产生，表单阶段先给预期说明 -->
          <div v-else-if="form.payType === 'apple_pay' || form.payType === 'google_pay'" class="stripe-embed-box mt-3">
            <a-alert
              type="info"
              show-icon
              :message="`提交订单后将唤起 ${form.payType === 'apple_pay' ? 'Apple Pay' : 'Google Pay'} 原生钱包确认`"
              description="钱包认证由 Stripe 在加密环境内托管（免密免卡号），平台不接触生物识别数据"
            />
          </div>

          <!-- 对公转账银行电汇提示 -->
          <div v-else-if="form.payType === 'corporate'" class="corporate-embed-box mt-3">
            <MerchantCorporateBankCard />
          </div>

          <!-- 企业账期授信横幅 -->
          <div v-else-if="form.payType === 'term' && creditStatus !== 'ACTIVE'" class="wallet-warn mt-3">
            当前没有生效的企业账期，可前往 <a @click="$router.push('/credit-term')">账期管理</a> 申请授信
          </div>
          <div v-else-if="form.payType === 'term' && termUnavailable" class="wallet-warn mt-3">
            当前账期可用额度不足，本单需 ¥{{ payableTotal }}，可前往 <a @click="$router.push('/credit-term')">账期管理</a> 查看额度
          </div>
          <div v-else-if="form.payType === 'term'" class="credit-checkout-banner mt-3">
            <div class="credit-banner-desc">
              <ShieldCheck :size="14" class="text-emerald-600 mr-1 flex-shrink-0" aria-hidden="true" />
              <span>7~15 天合规短融 · 享 3 天免息宽限 · 平台零征信留存</span>
            </div>
            <button
              type="button"
              class="credit-calc-btn"
              @click="showCalcDrawer = true"
            >
              <Calculator :size="14" class="mr-1" aria-hidden="true" />
              <span>测算利息小票</span>
              <ArrowRight :size="13" class="ml-1" aria-hidden="true" />
            </button>
          </div>
          <div v-if="form.payType === 'balance' && walletInsufficient" class="wallet-warn mt-3">
            钱包余额不足，可在支付前前往 <a @click="$router.push('/wallet')">我的钱包</a> 充值
          </div>
        </a-form-item>
        <a-form-item label="备注"><a-input v-model:value="form.remark" /></a-form-item>
        <!-- 发票需求（P1-5）：随单登记抬头/税号/内容，快照落订单表，规则前后端同契约 -->
        <InvoiceRequestForm v-model="invoiceRequest" class="invoice-form" />
        <div class="checkout-submit-bar">
          <a-button type="primary" html-type="submit" size="large" block :loading="loading" :disabled="quoting || loadFailed">提交订单</a-button>
        </div>
      </a-form>
    </a-card>
    <a-card title="订单商品" class="right">
      <div v-for="i in cart.checkedItems" :key="i.cartId" class="row">
        <span>{{ i.title }} × {{ i.quantity }}</span><span>¥{{ i.subtotal }}</span>
      </div>
      <a-divider />
      <!-- 优惠券（活动系统）：服务端按购物车试算，选中后随下单核销 -->
      <div class="coupon-box" v-if="coupons.length">
        <div class="coupon-head">
          <span class="coupon-title">
            <Ticket :size="15" class="coupon-ico" aria-hidden="true" />
            <span>优惠券</span>
          </span>
          <span class="coupon-count">{{ usableCoupons.length }} 张可用</span>
        </div>
        <div class="coupon-list">
          <label v-for="cp in coupons" :key="cp.couponId"
                 class="coupon-opt" :class="{ on: selectedCouponId === cp.couponId, off: !cp.applicable }">
            <input type="radio" name="coupon" class="opt-radio" :value="cp.couponId"
                   :disabled="!cp.applicable" v-model="selectedCouponId" @change="onPickCoupon" />
            <span class="opt-face">
              <template v-if="cp.discountRate"><b>{{ rateText(cp.discountRate) }}</b><i>折</i></template>
              <template v-else><i>¥</i><b>{{ trimZero(cp.benefitAmount) }}</b></template>
            </span>
            <span class="opt-main">
              <span class="opt-name">
                <a-tag v-if="cp.scope === 'prod'" class="opt-stag" color="red">店铺券</a-tag>{{ cp.title }}
              </span>
              <span class="opt-sub" :title="couponSubText(cp)">{{ couponSubText(cp) }}</span>
            </span>
            <span class="opt-side">
              <template v-if="cp.applicable"><i class="opt-benefit">-¥{{ trimZero(cp.benefit) }}</i></template>
              <template v-else><i class="opt-unable">{{ unableReason(cp) }}</i></template>
            </span>
          </label>
          <label class="coupon-opt none" :class="{ on: !selectedCouponId }">
            <input type="radio" name="coupon" class="opt-radio" :value="null" v-model="selectedCouponId" @change="onPickCoupon" />
            <span class="opt-main"><span class="opt-name">不使用优惠券</span></span>
          </label>
        </div>
      </div>
      <div class="row coupon-deduct" v-if="couponBenefit > 0">
        <span>券抵扣</span><b class="deduct">-￥{{ couponBenefit }}</b>
      </div>
      <!-- 积分抵现（会员系统）：余额实时试算，合计联动 -->
      <div class="points-box" v-if="pointsLoaded">
        <div class="points-head">
          <a-checkbox v-model:checked="usePoints">积分抵现</a-checkbox>
          <span class="points-balance">可用 <b>{{ memberPoints }}</b> 积分</span>
        </div>
        <template v-if="usePoints">
          <div class="points-input" v-if="memberPoints > 0">
            <a-input-number v-model:value="pointsInput" :min="0" :max="memberPoints"
                            :step="pointsStep" :precision="0" style="width: 100%"
                            placeholder="输入使用的积分数" />
            <a-button size="small" @click="useAllPoints">全部</a-button>
          </div>
          <div class="points-hint">
            {{ pointsHint }}
            <span v-if="user.isVip" class="points-vip">VIP 消费享 ×{{ rule.vipEarnMultiplier }} 积分</span>
          </div>
        </template>
        <div class="points-hint" v-else>{{ rule.redeemPointsPerYuan }} 积分抵 1 元（最小抵扣 1 元），单笔最多抵应付金额的 {{ rule.redeemMaxPercent }}%</div>
      </div>
      <div class="row points-deduct" v-if="redeemAmount > 0">
        <span>积分抵扣（{{ quotePoints }} 积分）</span><b class="deduct">-¥{{ redeemAmount }}</b>
      </div>
      <div class="row total"><span>实付金额</span><b>¥{{ payableTotal }}</b></div>
      <!-- 优惠明细条（结算可感知闭环）：促销/会员互斥取优结果由服务端只读预览回显（/campaign/pricing/preview），
           已计入实付合计；券与积分抵扣在其基础上叠加，最终金额以下单结算为准 -->
      <div class="promo-break" v-if="promoLoaded && (promoDiscount > 0 || memberDiscount > 0)">
        <div class="promo-line" v-if="promoSource === 'member'">
          <span>{{ memberPromoText }}</span>
          <b class="promo-amt">-¥{{ trimZero(memberDiscount) }}</b>
        </div>
        <div class="promo-line" v-else-if="promoDiscount > 0">
          <span>{{ promoAppliedText }}</span>
          <b class="promo-amt">-¥{{ trimZero(promoDiscount) }}</b>
        </div>
        <div class="promo-rule">促销与会员折扣取更优，不叠加；优惠券在此基础上使用</div>
      </div>
      <!-- 入口 3（设计稿 §2）：promo-break 互斥明细区下方的订阅引导行；不拦截支付主流程、不弹窗；
           已有 member 明细行时（promoSource==='member'）不展示；× 关闭 7 天冷却 + 会话曝光上限
           门槛 ¥10,000 为设计稿 D5 暂定值，运营配置位待拍板；P1 接 /membership/price-preview 升级「本单立省 ¥X」 -->
      <VipPromoEntry v-if="promoLoaded && memberDiscount === 0 && Number(payableTotal) >= 10000" slot-key="checkout" variant="row">
        <router-link to="/membership">开通会员订阅，解锁等级折扣</router-link>
      </VipPromoEntry>
      <div class="row pay-note" v-if="couponBenefit > 0 || redeemAmount > 0">
        <span>促销/会员折扣以结算结果为准，券抵扣已按试算计入</span>
      </div>
    </a-card>

    <!-- 21st.dev 移动端抽屉：试算账期利息 -->
    <SmoothMobileDrawer
      v-model:open="showCalcDrawer"
      title="企业账期利息试算小票"
      max-height="90vh"
    >
      <CreditInterestCalculator
        :initial-amount="Number(payableTotal) || 10000"
        :initial-term="creditAccount?.termDays || 7"
      />
    </SmoothMobileDrawer>

    <!-- Stripe 安全支付弹窗：下单成功后创建 PaymentIntent 才拿到 clientSecret/publishableKey，
         卡控件在此弹窗内挂载（Elements iframe），确认时调 stripe.confirmCardPayment（含 3DS） -->
    <a-modal
      v-model:open="stripePayOpen"
      title="Stripe 安全支付"
      :width="480"
      :mask-closable="false"
      :confirm-loading="stripePaying"
      :ok-button-props="{ disabled: !stripeCardComplete }"
      ok-text="确认支付"
      cancel-text="稍后支付"
      destroy-on-close
      @ok="confirmStripePay"
      @cancel="cancelStripePay"
    >
      <div class="stripe-pay-body">
        <p class="stripe-pay-amount">本单应付 <b>¥{{ stripePayAmount }}</b></p>
        <StripeCardElement
          ref="stripeCardRef"
          :publishable-key="stripePublishableKey"
          :disabled="stripePaying"
          @change="onStripeCardChange"
        />
      </div>
    </a-modal>

    <!-- 钱包支付弹窗（Apple Pay / Google Pay）：Stripe Express Checkout 原生按钮，
         钱包认证在 Stripe 跨域 iframe 内完成，不复用卡号确认弹窗 -->
    <a-modal
      v-model:open="walletPayOpen"
      :title="walletPayTitle"
      :width="480"
      :mask-closable="false"
      :footer="null"
      destroy-on-close
      @cancel="cancelWalletPay"
    >
      <div class="stripe-pay-body">
        <p class="stripe-pay-amount">本单应付 <b>¥{{ walletPayAmount }}</b></p>
        <StripeExpressCheckout
          :publishable-key="walletPublishableKey"
          :client-secret="walletClientSecret"
          :channel="walletPayChannel"
          :disabled="walletPaying"
          @processing="walletPaying = true"
          @succeeded="onWalletSucceeded"
          @failed="onWalletFailed"
        />
      </div>
    </a-modal>
  </div>
</template>

<script setup>
import { reactive, ref, computed, onMounted, watch, h, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { message, Modal } from 'ant-design-vue'
import { ArrowRight, Calculator, ShieldCheck, Ticket } from 'lucide-vue-next'
import { orderApi, paymentApi, userApi, membershipApi, walletApi, creditTermApi, campaignApi } from '../api'
import { validateCheckoutForm, validateInvoiceRequest } from '../utils/validationRules'
import { trackEvent } from '../utils/analytics'
import { submitPayForm } from '../utils/payForm'
import { buildPayQrPayload, renderQrToDataUrl } from '../utils/qrCode'
import { useCartStore } from '../store/cart'
import { useUserStore } from '../store/user'
import SmoothMobileDrawer from '../components/ui/SmoothMobileDrawer.vue'
import VipPromoEntry from '../components/membership/VipPromoEntry.vue'
import CreditInterestCalculator from '../components/credit/CreditInterestCalculator.vue'
import PaymentMethodSelector from '../components/payment/PaymentMethodSelector.vue'
import MerchantCorporateBankCard from '../components/payment/MerchantCorporateBankCard.vue'
import StripeCardElement from '../components/payment/StripeCardElement.vue'
import StripeExpressCheckout from '../components/payment/StripeExpressCheckout.vue'
import { loadStripeOnce } from '../utils/stripeLoader'
import { describeStripePaymentResult } from '../components/payment/stripeConfirm'
import { waitForOrderPaid } from '../utils/waitForOrderPaid'
import InvoiceRequestForm from '../components/order/InvoiceRequestForm.vue'

const router = useRouter()
const cart = useCartStore()
const user = useUserStore()
const loading = ref(false)
// E3：关键初始化汇总态（全站 500 时页面必须有可见错误 + 禁止提交）
const initLoading = ref(false)
const loadFailed = ref(false)
const loadError = ref('')
const form = reactive({ receiver: '', phone: '', address: '', remark: '', payType: 'corporate' })
// 发票需求（P1-5）：勾选「需要开发票」后填写，submit 时随 checkout 请求携带
const invoiceRequest = ref(null)
// 幂等键（防重复下单）：submit 首次生成、成功后重置、失败重试保留同一 key
const idempotentKey = ref('')

/**
 * 微信扫码支付：用后端返回的 codeUrl 渲染二维码
 * 只展示真实码；渠道未配置时调用方已给出提示，这里不做假码兜底
 */
async function showWechatQr(codeUrl, orderNo) {
  const src = await renderQrToDataUrl(buildPayQrPayload({ codeUrl, orderNo }))
  Modal.info({
    title: '请使用微信扫码支付',
    width: 320,
    content: h('div', { style: 'text-align:center' }, [
      h('img', { src, alt: '微信支付二维码', style: 'width:220px;height:220px' }),
      h('p', { style: 'margin-top:8px;color:#64748b;font-size:12px' }, `订单号 ${orderNo}`)
    ])
  })
}

// ===== Stripe 银行卡支付（Elements + PaymentIntent 真实确认链） =====
// 链路：下单 → POST /payment/create(channel=stripe) 拿 clientSecret/publishableKey
// → loadStripe(单例) → stripe.confirmCardPayment(clientSecret, {payment_method:{card}})
// → 成功后才提示成功；3DS/银行拒绝/未配置均给出可行动错误，不再把"预授权已创建"当成功
const stripePayOpen = ref(false)
const stripePaying = ref(false)
// 钱包渠道（Apple Pay / Google Pay）：Express Checkout 原生按钮链路状态
const walletPayOpen = ref(false)
const walletPaying = ref(false)
const walletPayChannel = ref('')
const walletPublishableKey = ref('')
const walletClientSecret = ref('')
const walletPayOrderNo = ref('')
const walletPayAmount = ref(0)
const walletPayTitle = computed(() => (walletPayChannel.value === 'apple_pay' ? 'Apple Pay 极速支付' : 'Google Pay 极速支付'))
const stripeCardComplete = ref(false)
const stripeCardRef = ref(null)
const stripePublishableKey = ref('')
const stripeClientSecret = ref('')
const stripePayOrderNo = ref('')
const stripePayAmount = ref(0)

function onStripeCardChange(state) {
  stripeCardComplete.value = !!state?.complete
}

/**
 * 创建 PaymentIntent 后打开卡支付弹窗：只做"校验 + 打开"，不在这里扣款
 * @param {string} orderNo
 * @param {number|string} totalAmount 展示用金额（真实金额以服务端 PaymentIntent 为准）
 * @param {{clientSecret?:string, publishableKey?:string}} payInfo 后端 payInfo
 */
async function openStripePay(orderNo, totalAmount, payInfo) {
  const clientSecret = String(payInfo?.clientSecret || '').trim()
  const publishableKey = String(payInfo?.publishableKey || '').trim()
  // 后端已配置但前端拿不到这两个值：属于配置/契约问题，直接给可行动指引，绝不"假装成功"
  if (!clientSecret) {
    throw new Error('Stripe 预下单未返回 clientSecret：请确认后端已配置 STRIPE_SECRET_KEY，且 LANLINK_PAYMENT_MOCK=false')
  }
  if (!publishableKey) {
    throw new Error('Stripe 支付公钥未配置：请在后端 .env 填写 VITE_STRIPE_PUBLISHABLE_KEY（或 STRIPE_PUBLISHABLE_KEY），重启后端后重试')
  }
  stripePayOrderNo.value = orderNo
  stripePayAmount.value = Number(totalAmount || 0).toFixed(2)
  stripeClientSecret.value = clientSecret
  stripePublishableKey.value = publishableKey
  stripeCardComplete.value = false
  stripePayOpen.value = true
  await nextTick()
  // 预热卡控件（失败时错误在组件内展示，确认按钮保持禁用）
  try {
    await stripeCardRef.value?.ensureCardElement()
  } catch (e) {
    /* 组件内已展示 loadError；此处不重复弹错 */
  }
}

// 轮询逻辑已收口到 utils/waitForOrderPaid.js，与 MyOrders / OrderDetail 共用同一语义

async function confirmStripePay() {
  if (stripePaying.value) return
  stripePaying.value = true
  try {
    const cardRef = stripeCardRef.value
    if (!cardRef) throw new Error('Stripe 卡控件未就绪，请关闭后重试')
    // 与卡控件共用同一 Stripe 单例（loader 缓存），避免重复注入 Stripe.js
    const stripe = await loadStripeOnce(stripePublishableKey.value)
    const card = await cardRef.ensureCardElement()
    const { error, paymentIntent } = await stripe.confirmCardPayment(stripeClientSecret.value, {
      payment_method: {
        card,
        billing_details: {
          name: form.receiver || undefined,
          phone: form.phone || undefined
        }
      }
    })
    // 卡被拒 / 3DS 失败 / 参数错误：Stripe 返回结构化 error，原样展示可行动信息
    if (error) throw new Error(error.message || '银行卡支付失败，请更换卡或稍后重试')
    const status = paymentIntent?.status
    if (status === 'processing') {
      stripePayOpen.value = false
      message.info('银行正在处理支付，请稍后在「我的订单」查看结果')
      router.push('/orders')
      return
    }
    if (status !== 'succeeded') {
      // confirmCardPayment 默认已自动处理 next_action（3DS 弹窗/跳转）；
      // 仍停留在 requires_action 说明该动作无法在弹窗内完成，按未完成处理，不提示成功
      throw new Error(`支付未完成（状态：${status || 'unknown'}），请稍后在我的订单确认或重新支付`)
    }
    trackEvent('payment_success', { order_no: stripePayOrderNo.value, channel: 'stripe' })
    const paid = await waitForOrderPaid(stripePayOrderNo.value, (no) => paymentApi.query(no))
    stripePayOpen.value = false
    if (paid) {
      message.success('Stripe 支付成功')
    } else {
      // 扣款成功但平台未结算：最常见原因是后端 STRIPE_WEBHOOK_SECRET 未配置或 webhook 未送达
      message.warning('银行已扣款，但订单状态同步有延迟，请稍后在「我的订单」查看；长时间未更新请联系客服')
    }
    router.push('/orders')
  } catch (e) {
    message.error(e?.message || 'Stripe 支付失败，请重试')
  } finally {
    stripePaying.value = false
  }
}

function cancelStripePay() {
  // 订单已创建，取消支付只是离开当前弹窗；后续可在「我的订单」继续支付
  stripePayOpen.value = false
  router.push('/orders')
}

/**
 * 钱包渠道（Apple Pay / Google Pay）：与 MyOrders/OrderDetail 同口径的两段式——
 * 先预下单拿 clientSecret，再在弹窗内挂 Express Checkout 原生按钮，
 * 真正扣款由用户点钱包按钮触发，结果走 onWalletSucceeded / onWalletFailed
 */
async function openWalletPay(orderNo, totalAmount, payInfo, channel) {
  const clientSecret = String(payInfo?.clientSecret || '').trim()
  const publishableKey = String(payInfo?.publishableKey || '').trim()
  if (!clientSecret) {
    throw new Error('Stripe 预下单未返回 clientSecret：请确认后端已配置 STRIPE_SECRET_KEY，且 LANLINK_PAYMENT_MOCK=false')
  }
  if (!publishableKey) {
    throw new Error('Stripe 支付公钥未配置：请在后端 .env 填写 VITE_STRIPE_PUBLISHABLE_KEY（或 STRIPE_PUBLISHABLE_KEY），重启后端后重试')
  }
  walletPayOrderNo.value = orderNo
  walletPayAmount.value = Number(totalAmount || 0).toFixed(2)
  walletPayChannel.value = channel
  walletPublishableKey.value = publishableKey
  walletClientSecret.value = clientSecret
  walletPaying.value = false
  walletPayOpen.value = true
}

/**
 * 与卡支付同一口径：Stripe 侧 succeeded 只是渠道确认，平台订单是否已结算
 * 仍以 webhook 为准，因此先等服务端 payStatus=1 再给成功提示
 */
async function onWalletSucceeded(status) {
  try {
    const result = describeStripePaymentResult(status)
    if (result.ok) {
      const paid = await waitForOrderPaid(walletPayOrderNo.value, (no) => paymentApi.query(no))
      walletPayOpen.value = false
      if (paid) {
        trackEvent('payment_success', { order_no: walletPayOrderNo.value, channel: walletPayChannel.value })
        message.success(result.message)
      } else {
        message.warning('钱包已扣款，但订单状态同步有延迟，请稍后在「我的订单」查看；长时间未更新请联系客服')
      }
      router.push('/orders')
    } else if (result.processing) {
      message.info(result.message)
      walletPayOpen.value = false
      router.push('/orders')
    } else {
      message.error(result.message)
    }
  } finally {
    walletPaying.value = false
  }
}

/** 钱包支付失败/取消：空字符串表示用户主动取消，不打扰 */
function onWalletFailed(msg) {
  walletPaying.value = false
  if (msg) message.error(msg)
}

function cancelWalletPay() {
  // 订单已创建，取消支付只是离开弹窗；后续可在「我的订单」继续支付
  walletPayOpen.value = false
  router.push('/orders')
}

// ===== 个人中心地址联动：默认地址自动带入，点击卡片一键填充 =====
const addrList = ref([])
const addrLoaded = ref(false)
const selectedAddrId = ref(null)

// ===== 积分抵现（会员系统）：余额加载 + 防抖试算 + 合计联动 =====
// 规则：1000 积分 = 1 元，抵扣最小单位 1 元（不足 1000 积分的零头不参与抵扣）
const pointsLoaded = ref(false)
const memberPoints = ref(0)
const rule = ref({ pointsPerYuanEarn: 1, redeemPointsPerYuan: 1000, redeemMaxPercent: 10, vipEarnMultiplier: 2 })
const usePoints = ref(false)
const pointsInput = ref(null)
const quotePoints = ref(0)   // 试算返回的实际抵扣积分（归整到 1000 整数倍）
const redeemAmount = ref(0)  // 试算返回的抵扣金额（元，整元）
const maxPoints = ref(0)     // 本单可抵扣的最大积分（上限金额 × 1000）
const quoting = ref(false)   // 试算进行中：禁用提交按钮，防止试算未完成就按旧口径实扣
let quoteTimer = null

// ===== 优惠券（活动系统）：服务端按购物车试算可用性/优惠额，选中后随下单核销 =====
const coupons = ref([])
const selectedCouponId = ref(null)
const usableCoupons = computed(() => coupons.value.filter(c => c.applicable))
const selectedCoupon = computed(() => coupons.value.find(c => c.couponId === selectedCouponId.value) || null)
const couponBenefit = computed(() => {
  const cp = selectedCoupon.value
  return cp && cp.applicable ? Number(cp.benefit) || 0 : 0
})
// ===== 优惠预览（可感知闭环）：促销/会员互斥取优只读预览，与下单结算共用 PricingFacade.quote 同一实现 =====
const promoPreview = ref(null)
const promoLoaded = ref(false)
const promoDiscount = computed(() => Number(promoPreview.value?.promoDiscount) || 0)
const memberDiscount = computed(() => Number(promoPreview.value?.memberDiscount) || 0)
const promoTitle = computed(() => promoPreview.value?.promoTitle || '')
const promoSource = computed(() => promoPreview.value?.source || '')
// 明细文案：promotion → 「已参与「活动名」活动，已减」/无标题兜底「已参与活动，已减」；member → 「会员等级折扣，已减」
const promoAppliedText = computed(() => promoTitle.value ? `已参与「${promoTitle.value}」活动，已减` : '已参与活动，已减')
const memberPromoText = computed(() => '会员等级折扣，已减')
// 结算基准：预览可用时取 estimateFinal（已减促销/会员），否则退回购物车原额（与旧行为一致）
const settleBase = computed(() => {
  if (promoPreview.value && Number(promoPreview.value.estimateFinal) >= 0) return Number(promoPreview.value.estimateFinal)
  return cart.total
})
const trimZero = (v) => Number(v) % 1 === 0 ? String(Number(v)) : String(v)
const rateText = (r) => trimZero(Number(r) * 10)
// 副标题在窄卡片里单行省略（CSS ellipsis），完整文案挂到 title 供悬停查看
const couponSubText = (cp) =>
  `${cp.threshold > 0 ? `满¥${trimZero(cp.threshold)}可用` : '无门槛'}${cp.indName ? ' · ' + cp.indName : ''}`
const unableReason = (cp) => {
  if (cp.applicable) return ''
  if (cp.threshold > 0 && cart.total < Number(cp.threshold)) return '未满门槛'
  // 店铺券（scope=prod）：给出可辨识原因；后端 quoteCoupons 若带商户名则精确提示
  if (cp.scope === 'prod') return cp.merName ? `限 ${cp.merName}` : '仅限指定店铺商品可用'
  return '不适用本单'
}
function onPickCoupon() { /* 选中态由 v-model 维护，此处仅做触达反馈占位 */ }

// 应付合计 = 结算基准（促销/会员取优后，预览可用时含优惠） - 券抵扣 - 积分抵扣（最终金额以后端结算为准）
const payableTotal = computed(() => Math.max(0, settleBase.value - couponBenefit.value - redeemAmount.value).toFixed(2))

// 积分输入步进：按 1 元 = 1000 积分整元调整
const pointsStep = computed(() => rule.value.redeemPointsPerYuan || 1000)

const pointsHint = computed(() => {
  const per = rule.value.redeemPointsPerYuan
  if (redeemAmount.value > 0) {
    return `已抵扣 ¥${redeemAmount.value}（${quotePoints.value} 积分），${per} 积分 = 1 元，单笔上限 ${rule.value.redeemMaxPercent}%`
  }
  if (memberPoints.value > 0 && memberPoints.value < per) {
    return `积分不足 ${per} 分（1 元）暂不可抵扣，差 ${per - memberPoints.value} 积分`
  }
  return `${per} 积分 = 1 元（最小抵扣 1 元，不足 ${per} 分的零头不抵扣），单笔最多抵应付金额的 ${rule.value.redeemMaxPercent}%`
})

function useAllPoints() {
  // 全部 = 取余额与本单上限的较小值（后端试算仍会归整到 1000 整数倍）
  if (memberPoints.value > 0) {
    pointsInput.value = maxPoints.value > 0 ? Math.min(memberPoints.value, maxPoints.value) : memberPoints.value
  }
}

// 输入/选券变化后 400ms 防抖试算，避免频繁请求（券抵扣计入试算口径，故 couponBenefit 一并监听）
// settleBase 来自促销预览：预览晚到时必须重算，否则试算基数仍是旧值
watch([pointsInput, usePoints, couponBenefit, settleBase], () => {
  clearTimeout(quoteTimer)
  if (!usePoints.value || !pointsInput.value || pointsInput.value <= 0) {
    quotePoints.value = 0
    redeemAmount.value = 0
    return
  }
  quoteTimer = setTimeout(runQuote, 400)
})

// 试算超时兜底：请求层虽有 25s 中断，但试算卡死不能阻塞下单入口那么久
const QUOTE_TIMEOUT = 8000
function quoteWithTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('积分试算超时')), ms))
  ])
}

async function runQuote() {
  if (!settleBase.value || !pointsInput.value) return
  quoting.value = true
  try {
    // 与后端口径对齐：后端以「促销/会员取优后的应付」为基数再扣券
    // （OrderService → MembershipService.redeemPoints 的 orderAmount）
    // 历史实现用 cart.total - 券，漏掉促销/会员折扣，导致页面抵扣与实付和后端不一致
    const q = await quoteWithTimeout(
      membershipApi.redeemQuote(pointsInput.value, Math.max(0, settleBase.value - couponBenefit.value)),
      QUOTE_TIMEOUT
    )
    quotePoints.value = q?.points || 0
    redeemAmount.value = Number(q?.amount) || 0
    maxPoints.value = q?.maxPoints || 0
  } catch (e) {
    // 试算失败/超时：抵扣归零并关闭积分抵用，用户重新输入才会再次试算——杜绝试算未成功仍按输入实扣
    quotePoints.value = 0
    redeemAmount.value = 0
    maxPoints.value = 0
    usePoints.value = false
    pointsInput.value = 0
  } finally {
    quoting.value = false
  }
}

// ===== 企业钱包余额展示（payType=balance 时联动提示） =====
// 余额校验基准与应付合计同口径：促销/会员取优 + 券抵扣与积分抵扣均计入
const walletLoaded = ref(false)
const walletBalance = ref(0)
// 钱包渠道（Apple Pay/Google Pay）能力：与我的订单/订单详情同源探测，未就绪时收银台置灰钱包渠道
const walletReady = ref(false)
const walletInsufficient = computed(() => walletBalance.value < (settleBase.value - couponBenefit.value - redeemAmount.value))
const creditLoaded = ref(false)
const creditStatus = ref('NOT_APPLIED')
const creditAvailable = ref(0)
const creditAccount = ref(null)
const showCalcDrawer = ref(false)
const termUnavailable = computed(() => creditStatus.value !== 'ACTIVE' || creditAvailable.value < (settleBase.value - couponBenefit.value - redeemAmount.value))

async function initCheckout() {
  initLoading.value = true
  loadFailed.value = false
  loadError.value = ''
  const failures = []
  try {
    // 优惠券试算（活动系统）：按当前勾选商品由服务端重算金额/行业后返回可用券
    try {
      const cs = await campaignApi.quoteCoupons(cart.checkedItems.map(i => i.cartId))
      coupons.value = cs || []
      // 默认选中可用且优惠最大的一张
      const best = usableCoupons.value.reduce((a, b) => (Number(b.benefit) > Number(a?.benefit || 0) ? b : a), null)
      if (best && Number(best.benefit) > 0) selectedCouponId.value = best.couponId
    } catch (e) { coupons.value = [] }
    // 优惠预览（可感知闭环）：促销/会员互斥取优只读预览；失败计入汇总（金额汇总不可信）
    try {
      promoPreview.value = await campaignApi.pricingPreview(cart.checkedItems.map(i => i.cartId)) || null
    } catch (e) { promoPreview.value = null; failures.push('金额汇总') }
    finally { promoLoaded.value = true }
    try {
      addrList.value = (await userApi.addressList()) || []
    } catch (e) {
      /* 拦截器已提示；未登录等场景保持手工填写 */
      failures.push('收货地址')
    } finally {
      addrLoaded.value = true
    }
    const def = addrList.value.find(a => a.isDefault === 1) || addrList.value[0]
    if (def) applyAddr(def)
    // 加载会员积分余额与规则（失败不阻塞结算流程；非关键项不计入汇总）
    try {
      const m = await membershipApi.my()
      memberPoints.value = m?.card?.points || 0
      if (m?.rule) rule.value = m.rule
    } catch (e) { /* 未登录或接口异常时隐藏积分区块 */ }
    finally { pointsLoaded.value = true }
    // 加载钱包余额（企业钱包支付提示；余额展示失败不阻塞下单）
    try {
      const w = await walletApi.my()
      walletBalance.value = Number(w?.balance || 0)
    } catch (e) { walletBalance.value = 0 }
    finally { walletLoaded.value = true }
    // 钱包渠道能力探测：失败按"不可用"处理，同时计入支付方式汇总（无法确认渠道可用性）
    try {
      const cap = await paymentApi.walletCapability()
      walletReady.value = !!cap?.walletReady
    } catch (e) { walletReady.value = false; failures.push('支付方式') }
    // 加载账期额度（账期支付方式实时校验）
    try {
      const c = await creditTermApi.overview()
      creditStatus.value = c?.status || 'NOT_APPLIED'
      creditAvailable.value = Number(c?.account?.availableLimit || 0)
      creditAccount.value = c?.account || null
    } catch (e) {
      creditStatus.value = 'NOT_APPLIED'; creditAvailable.value = 0; creditAccount.value = null
      failures.push('账期支付方式')
    }
    finally { creditLoaded.value = true }
  } finally {
    if (failures.length) {
      loadFailed.value = true
      loadError.value = '结算初始化失败：' + failures.join('、') + ' 未能加载'
    }
    initLoading.value = false
  }
}
onMounted(initCheckout)

function applyAddr(a) {
  selectedAddrId.value = a.id
  form.receiver = a.receiver
  form.phone = a.phone
  form.address = (a.region ? a.region + ' ' : '') + a.detail
}

function pickAddr(a) {
  applyAddr(a)
  message.success(`已选用 ${a.receiver} 的地址`, 2)
}

async function submit() {
  // E3：关键初始化未完成时禁止下单（按钮已 disabled，这里兜底回车/程序化提交）
  if (loadFailed.value) { message.warning('结算信息未加载完成，请先重试'); return }
  if (!cart.checkedItems.length) { message.warning('没有勾选的商品'); return }
  // L3 形式校验：规则与后端 CheckoutDTO 注解同契约（validationRules.js），金额/价格由后端权威重算
  const check = validateCheckoutForm(form)
  if (!check.ok) { message.warning(check.msg); return }
  // 发票需求校验（P1-5）：与后端 applyInvoiceSnapshot 同规则，非法形状不发起请求
  const inv = invoiceRequest.value
  const invCheck = validateInvoiceRequest(inv)
  if (!invCheck.ok) { message.warning(invCheck.msg); return }
  loading.value = true
  try {
    // 幂等键：同一结算动作（含失败重试）复用同一 key，服务端据此拦截重复下单
    if (!idempotentKey.value) idempotentKey.value = window.crypto?.randomUUID?.() || ('ck-' + Date.now() + '-' + Math.random().toString(36).slice(2))
    trackEvent('checkout_start', { item_count: cart.checkedItems.length, pay_type: form.payType })
    const order = await orderApi.checkout({
      cartIds: cart.checkedItems.map(i => i.cartId),
      receiver: form.receiver, phone: form.phone, address: form.address,
      remark: form.remark, payType: form.payType,
      // 积分抵现：勾选且输入有效时携带（后端按实际应付金额同口径校验）
      usePoints: usePoints.value && pointsInput.value > 0 ? pointsInput.value : null,
      // 优惠券：服务端校验归属/门槛/有效期并核销（金额不信任前端）
      couponId: selectedCouponId.value || null,
      // 直播归因：从直播间讲解卡进入并下单时携带直播间 ID（供直播复盘统计成交），异常安全
      liveRoomId: (() => { try { const a = JSON.parse(sessionStorage.getItem('ll_live_attr') || 'null'); return (a && a.liveId) || null } catch (e) { return null } })(),
      // 发票需求（P1-5）：不勾选时传 null，后端落 invoice_needed=0
      invoice: inv && inv.needed ? {
        needed: true,
        titleType: inv.titleType,
        title: (inv.title || '').trim(),
        taxNo: inv.titleType === 'company' ? (inv.taxNo || '').trim() : null,
        contentType: inv.contentType,
        category: inv.contentType === 'category' ? (inv.category || '').trim() : null,
        detail: inv.contentType === 'detail' ? (inv.detail || '').trim() : null
      } : null,
      idempotentKey: idempotentKey.value
    })
    idempotentKey.value = '' // 下单成功，重置幂等键，允许下一次新结算
    invoiceRequest.value = null // 下单成功，发票表单复位
    sessionStorage.removeItem('ll_live_attr') // 本单已归因，清除直播来源标记
    selectedCouponId.value = null
    coupons.value = []
    await cart.load()
    if (form.payType === 'term') {
      Modal.info({
        title: '账期订单已创建',
        content: `订单号 ${order.orderNo}，本次占用授信 ¥${order.totalAmount}账单已进入账期中心，请按到期日完成还款`,
        okText: '查看账期账单',
        onOk: () => router.push('/credit-term/bills')
      })
    } else {
      Modal.confirm({
        title: '下单成功',
        content: `订单号 ${order.orderNo}，应付 ¥${order.totalAmount}是否立即支付？`,
        okText: '立即支付', cancelText: '稍后支付',
        onOk: async () => {
          try {
            if (form.payType === 'balance') {
              const vo = await paymentApi.create(order.orderNo, 'wallet')
              if (!vo?.payInfo?.paid) throw new Error('钱包支付未确认')
              trackEvent('payment_success', { order_no: order.orderNo, channel: 'wallet' })
              message.success('钱包支付成功')
            } else if (form.payType === 'apple_pay' || form.payType === 'google_pay') {
              /*
               * 钱包渠道：与 MyOrders/OrderDetail 同款 Express Checkout 链路——
               * 预下单拿 clientSecret 后弹窗挂原生钱包按钮，不复用卡号确认弹窗
               */
              const vo = await paymentApi.create(order.orderNo, 'stripe')
              if (vo?.mock) {
                await paymentApi.mockConfirm(order.orderNo)
                trackEvent('payment_success', { order_no: order.orderNo, channel: form.payType })
                message.success('钱包支付成功（模拟环境）')
              } else {
                await openWalletPay(order.orderNo, order.totalAmount, vo?.payInfo, form.payType)
                return // 支付结果由钱包弹窗处理，成功后自行跳转「我的订单」
              }
            } else if (form.payType === 'stripe') {
              const vo = await paymentApi.create(order.orderNo, 'stripe')
              if (vo?.mock) {
                // 后端显式返回 mock 标记（LANLINK_PAYMENT_MOCK=true / 未配密钥的开发环境）才允许模拟确认；
                // 真实模式下不会走到这里，绝不再出现"预授权已创建"被当成支付成功
                await paymentApi.mockConfirm(order.orderNo)
                trackEvent('payment_success', { order_no: order.orderNo, channel: 'stripe' })
                message.success('Stripe 支付成功（模拟环境）')
              } else {
                // 真实链路：弹窗内用 Stripe Elements 采集卡信息 → confirmCardPayment（含 3DS）
                await openStripePay(order.orderNo, order.totalAmount, vo?.payInfo)
                return // 支付结果由弹窗处理，成功后自行跳转「我的订单」
              }
            } else if (form.payType === 'alipay') {
              const vo = await paymentApi.create(order.orderNo, 'alipay')
              if (vo?.mock) {
                await paymentApi.mockConfirm(order.orderNo)
                trackEvent('payment_success', { order_no: order.orderNo, channel: 'alipay' })
                message.success('支付宝支付成功（模拟环境）')
              } else if (vo?.payInfo?.form) {
                submitPayForm(vo.payInfo.form)
                return
              }
            } else if (form.payType === 'wechat') {
              const vo = await paymentApi.create(order.orderNo, 'wechat')
              if (vo?.mock) {
                await paymentApi.mockConfirm(order.orderNo)
                trackEvent('payment_success', { order_no: order.orderNo, channel: 'wechat' })
                message.success('微信支付成功（模拟环境）')
              } else if (vo?.payInfo?.codeUrl) {
                // 二维码串在 payInfo.codeUrl（后端 PayCreateVO 契约）；渲染后由用户扫码
                await showWechatQr(vo.payInfo.codeUrl, order.orderNo)
              } else {
                message.warning('微信支付通道未配置，请选择其他支付方式')
              }
            } else if (form.payType === 'corporate') {
              message.info(`对公订单已创建，请汇款并备注订单号 ${order.orderNo}`)
            } else {
              const vo = await paymentApi.create(order.orderNo, 'mock')
              if (vo?.mock) await paymentApi.mockConfirm(order.orderNo)
              trackEvent('payment_success', { order_no: order.orderNo, channel: 'mock' })
              message.success('支付成功')
            }
            router.push('/orders')
          } catch (e) {
            message.error(e?.message || '支付处理失败')
          }
        },
        onCancel: () => router.push('/orders')
      })
    }
  } catch (e) {
    // 校验被拦截（幂等重复/价格篡改/库存不足等）由后端返回业务错误，拦截器已提示
    message.error(e?.message || '下单失败，请稍后重试')
  } finally { loading.value = false }
}
</script>

<style scoped>
.wrap { display: flex; gap: 24px; align-items: flex-start; }
.checkout-load-error { margin-bottom: 16px; }
.left { flex: 1; border-radius: var(--ll-radius-xl, 18px); } .right { width: 360px; border-radius: var(--ll-radius-xl, 18px); }
.row { display: flex; justify-content: space-between; padding: 6px 0; }
.total b { color: var(--ll-price, #e4393c); font-size: 20px; letter-spacing: -.02em; }
/* 地址选择区 */
.addr-section { margin-bottom: 20px; }
.addr-title { font-weight: 600; margin-bottom: 10px; }
.addr-sub { font-size: 12px; font-weight: 400; color: var(--ll-muted, #64748b); margin-left: 8px; }
.addr-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
.addr-card { border: 1.5px solid var(--ll-border, #e5e7eb); border-radius: var(--ll-radius-md, 10px); padding: 10px 12px; cursor: pointer;
             transition: border-color .2s ease, box-shadow .2s ease, background-color .2s ease, transform .2s var(--ll-ease-out, ease); }
.addr-card:hover { border-color: var(--ll-skyblue-border, #5b8fb5); transform: translateY(-1px); }
.addr-card.active { border-color: var(--ll-primary, #1e6eb8); background: rgba(30, 110, 184, .06);
                    box-shadow: 0 0 0 1px var(--ll-primary, #1e6eb8) inset; }
.addr-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.addr-name { font-weight: 600; }
.addr-phone { color: var(--ll-muted, #64748b); font-size: 13px; }
.addr-dtag { margin-left: auto; margin-right: 0; }
.addr-line { font-size: 13px; color: var(--ll-gray, #4b5563); }
.addr-empty { margin-bottom: 16px; }
/* 积分抵现 */
.points-box { background: rgba(30, 110, 184, .04); border: 1px dashed rgba(30, 110, 184, .25);
              border-radius: 10px; padding: 10px 12px; margin-bottom: 12px; }
.points-head { display: flex; justify-content: space-between; align-items: center; }
.points-balance { font-size: 12px; color: var(--ll-muted, #64748b); }
.points-balance b { color: var(--ll-primary, #1e6eb8); }
.points-input { display: flex; gap: 8px; margin-top: 8px; }
.points-hint { font-size: 12px; color: var(--ll-muted, #64748b); margin-top: 6px; line-height: 1.6; }
.points-vip { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 8px;
              background: rgba(180, 83, 9, .1); color: #b45309; font-weight: 600; }
.points-deduct { color: var(--ll-gray, #4b5563); font-size: 13px; }
.points-deduct .deduct { color: #10b981; font-size: 15px; }
/* 优惠券选择：mini 票券 */
.coupon-box { background: rgba(155, 45, 32, .04); border: 1px dashed rgba(155, 45, 32, .22);
              border-radius: 14px; padding: 12px 14px; margin-bottom: 12px; }
.coupon-head { display: flex; justify-content: space-between; align-items: center;
               gap: 8px 12px; margin-bottom: 10px; }
/* 项目没有 Tailwind：图标原来挂 inline-block/mr-1.5/align-middle 全是无效类，
   文字紧贴图标改用 flex 基线对齐 + gap 显式控距 */
.coupon-title { display: inline-flex; align-items: center; gap: 6px;
                font-weight: 600; font-size: 13px; line-height: 1.4;
                color: var(--ll-ink, #0f172a); white-space: nowrap; }
.coupon-ico { flex-shrink: 0; color: #f59e0b; }
.coupon-count { flex-shrink: 0; font-size: 12px; line-height: 1.4;
                color: var(--ll-muted, #64748b); white-space: nowrap; }
.coupon-list { display: flex; flex-direction: column; gap: 7px; }
.coupon-opt { display: flex; align-items: center; gap: 10px; padding: 9px 12px 9px 9px; border-radius: 12px;
              border: 1.5px solid var(--ll-border, #e5e7eb); cursor: pointer;
              transition: border-color .2s, background-color .2s, transform .2s; }
.coupon-opt:hover:not(.off) { border-color: var(--ll-skyblue-border, #5b8fb5); transform: translateY(-1px); }
.coupon-opt.on { border-color: #9b2d20; background: rgba(155, 45, 32, .05);
                 box-shadow: 0 2px 10px rgba(155, 45, 32, .1); }
.coupon-opt.off { opacity: .55; cursor: not-allowed; background: var(--ll-soft, rgba(15, 23, 42, .03)); }
.opt-radio { position: absolute; opacity: 0; pointer-events: none; }
/* mini 票券面值块 */
.opt-face { display: flex; align-items: baseline; justify-content: center; gap: 1px; flex-shrink: 0;
            width: 74px; padding: 10px 4px; border-radius: 9px; color: #fff;
            background: linear-gradient(150deg, #f0566a, #c22a3e); }
.opt-face b { font-size: 19px; font-weight: 700; letter-spacing: -.02em; font-variant-numeric: tabular-nums; line-height: 1; }
.opt-face i { font-style: normal; font-size: 11px; font-weight: 600; }
.opt-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.opt-name { font-size: 13px; font-weight: 500; color: var(--ll-ink, #0f172a); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.opt-stag { margin-right: 6px; font-size: 10px; line-height: 16px; padding: 0 5px; border-radius: 4px; }
/* 副标题原来会换行成两行，把右侧状态挤到边缘这里单行省略，
   完整文案仍可通过 title 属性查看（模板已补） */
.opt-sub { font-size: 11.5px; line-height: 1.5; color: var(--ll-muted, #64748b);
           overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.opt-side { flex-shrink: 0; margin-left: 4px; text-align: right; }
.opt-benefit { font-style: normal; color: #10b981; font-weight: 700; font-size: 14px; }
.opt-unable { display: inline-block; font-style: normal; color: var(--ll-muted, #64748b);
              font-size: 11.5px; line-height: 1.4; white-space: nowrap; }
.coupon-opt.none { padding-left: 12px; }
.coupon-opt.none .opt-name { color: var(--ll-muted, #64748b); }
.coupon-deduct { color: var(--ll-gray, #4b5563); font-size: 13px; }
.coupon-deduct .deduct { color: #10b981; font-size: 15px; }
/* 优惠明细条（结算可感知闭环）：浅青底 + 细描边，与积分/券区块同语系 */
.promo-break { border: 1px dashed rgba(16, 185, 129, .35); background: rgba(16, 185, 129, .05);
               border-radius: 10px; padding: 9px 12px; margin-bottom: 12px; }
.promo-line { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.promo-line > span { font-size: 12.5px; color: var(--ll-gray, #4b5563); min-width: 0; }
.promo-amt { color: #10b981; font-size: 15px; font-weight: 700; white-space: nowrap; }
.promo-rule { margin-top: 5px; font-size: 11.5px; color: var(--ll-muted, #64748b); line-height: 1.6; }
.pay-note { font-size: 11.5px; color: var(--ll-muted, #64748b); }
/* 企业钱包余额提示 */
.wallet-tip { font-size: 12px; color: var(--ll-muted, #64748b); }
.wallet-warn { margin-top: 12px; font-size: 12px; color: #b45309; }
.wallet-warn a { color: var(--ll-primary, #1e6eb8); cursor: pointer; }
/* 支付方式网格下方按渠道展开的说明/表单容器
 *
 * 项目没有 Tailwind，模板里那串 `mt-3` 是无效类，历史上完全靠
 * Ant Design 表单项自身的行距撑着，导致「对公转账」选中后
 * 收款账户卡片直接贴在支付方式网格下面这里给容器补真实上边距，
 * 模板里的 mt-3 保留不动（无害），间距由本规则统一负责
 */
.stripe-embed-box,
.corporate-embed-box {
  margin-top: 16px;
}
/* 企业账期支付提示横幅与 44px 触控试算按钮 */
.credit-checkout-banner {
  margin-top: 12px;
  background: #f0f9ff;
  border: 1px solid #bae6fd;
  border-radius: 8px;
  padding: 8px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.credit-banner-desc {
  display: flex;
  align-items: center;
  font-size: 12px;
  color: #0369a1;
  font-weight: 500;
}
.credit-calc-btn {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 6px 14px;
  background: #ffffff;
  border: 1px solid #7dd3fc;
  border-radius: 6px;
  color: #0284c7;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 160ms ease;
  touch-action: manipulation;
}
.credit-calc-btn:hover {
  background: #0284c7;
  color: #ffffff;
}
@media (max-width: 640px) {
  .credit-checkout-banner {
    flex-direction: column;
    align-items: stretch;
  }
  .credit-calc-btn {
    width: 100%;
    justify-content: center;
  }
}
/* Stripe 卡支付弹窗（元素由 StripeCardElement 自带样式） */
.stripe-pay-body { display: flex; flex-direction: column; gap: 12px; }
.stripe-pay-amount {
  margin: 0;
  font-size: 13px;
  color: var(--ll-muted, #64748b);
  text-align: right;
}
.stripe-pay-amount b { font-size: 17px; color: var(--ll-price, #e4393c); letter-spacing: -0.02em; }

/* 响应式：平板/手机改为单列，订单商品卡自适应宽度 */
@media (max-width: 900px) {
  .wrap { flex-direction: column; }
  .right { width: 100%; }
}

/* Phase B 切片 3：移动端提交订单 sticky 栏（safe-area 由 styles/mobile.css 统一处理） */
.checkout-submit-bar .ant-btn { min-height: 46px; }
@media (max-width: 767px) {
  .checkout-submit-bar { position: sticky; bottom: 0; z-index: 30; background: var(--ll-card, #fff); padding-top: 10px; }
}
</style>
