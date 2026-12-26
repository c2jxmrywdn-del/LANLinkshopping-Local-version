<template>
  <main class="auth">
    <!-- 动态背景：折叠玻璃 WebGL 着色器（GradFlow "Glass Fold"，speed=1 / noise=0.1 / scale=1） -->
    <div class="auth__bg" aria-hidden="true">
      <GlassFold class="auth__shader" :speed="1" :noise="0.1" :scale="1" />
      <span class="auth__bg-scrim"></span>
    </div>

    <!-- 左：品牌叙事栏（21st.dev 分栏范式；窄屏隐藏，保证移动端表单优先） -->
    <section class="auth__brand">
      <div class="auth__brand-inner">
        <!-- 品牌字标与首页同一套：LAN / shopping 白，Link 琥珀不要改成单色 -->
        <BrandWordmark class="auth__logo" size="clamp(28px, 3.2vw, 40px)" />
        <div class="auth__positioning">厂小二 · 聚合型B2B综合服务平台</div>
        <h1 class="auth__claim">聚合 · 连接 · 一体多元解决方案</h1>
        <p class="auth__desc">面向 B2B 供应链与场景化服务的一体化综合平台，覆盖商品、订单、钱包、账期、会员、物流全链路、场景化服务</p>
        <ul class="auth__points">
          <li><span>01</span>全行业采购供给</li>
          <li><span>02</span>企业钱包与账期</li>
          <li><span>03</span>会员权益与活动</li>
        </ul>
        <p class="auth__note">演示平台 · 数据仅用于功能验证</p>
      </div>
    </section>

    <!-- 右：登录 / 注册面板 -->
    <section class="auth__panel">
      <div class="auth__card">
        <!-- 社交优先：品牌入口置顶 + 分隔线 + 账号表单回退 -->
        <SocialLoginButtons :show-hint="true" @login-success="afterLoginSuccess" />
        <div class="auth__divider"><i aria-hidden="true"></i><span>或使用账号登录</span><i aria-hidden="true"></i></div>

        <!-- 协议同意区：置于 a-tabs 公共上方，登录/扫码/内嵌注册共用；链接独立成节点便于整词英译 -->
        <div class="login-agree" data-testid="login-agree">
          <a-checkbox v-model:checked="agree" class="login-agree__checkbox" data-testid="login-agree-checkbox">我已阅读并同意</a-checkbox>
          <span class="login-agree__links">
            <a class="login-agree__link" data-testid="agree-link-terms" role="button" tabindex="0"
               @click.prevent.stop="openAgreement('terms')" @keyup.enter.prevent.stop="openAgreement('terms')">《平台用户协议》</a>
            <a class="login-agree__link" data-testid="agree-link-privacy" role="button" tabindex="0"
               @click.prevent.stop="openAgreement('privacy')" @keyup.enter.prevent.stop="openAgreement('privacy')">《隐私政策》</a>
            <a class="login-agree__link" data-testid="agree-link-ai-plan" role="button" tabindex="0"
               @click.prevent.stop="openAgreement('ai-plan')" @keyup.enter.prevent.stop="openAgreement('ai-plan')">《平台AI计划》</a>
          </span>
          <div v-if="agreeError" class="login-agree__error" role="alert">{{ agreeError }}</div>
        </div>

        <a-tabs v-model:activeKey="tab" centered>
          <!-- ===== 登录 ===== -->
          <a-tab-pane key="login" tab="登录">
            <!-- 第一步：手机号 + 密码 -->
            <a-form v-if="!twofa" :model="form" layout="vertical" @finish="submit">
              <a-form-item label="手机号" :rules="[{ required: true, message: '请输入手机号' }]">
                <a-input id="login-phone" name="phone" autocomplete="username"
                         v-model:value="form.phone" placeholder="请输入已注册的手机号" size="large" />
              </a-form-item>
              <a-form-item label="密码" :rules="[{ required: true, message: '请输入密码' }]">
                <a-input-password id="login-password" name="password" autocomplete="current-password"
                                  v-model:value="form.password" placeholder="请输入注册时设置的密码" size="large" />
              </a-form-item>
              <!-- 忘记密码入口：密码框下方、登录按钮上方 -->
              <div class="forgot-row">
                <a class="forgot-link" role="button" tabindex="0"
                   @click="openForgot" @keyup.enter="openForgot">忘记密码？</a>
              </div>
              <a-button type="primary" html-type="submit" block size="large" :loading="loading">登录</a-button>
              <div class="tip">首次使用？请 <a @click="tab = 'register'">注册</a> 创建账号</div>

              <!-- 演示账号快捷填入 -->
              <div class="demo-fill notranslate" translate="no">
                <div class="demo-fill__label">演示账号（密码均为 123456）：</div>
                <div class="demo-fill__btns">
                  <a-button size="small" @click="fillDemo('buyer')">采购方 (13900000001)</a-button>
                  <a-button size="small" @click="fillDemo('merchant')">商户 (13700000002)</a-button>
                  <a-button size="small" @click="fillDemo('admin')">平台运营 (13800000000)</a-button>
                </div>
                <!-- 平台业务类型账号：登录页只列账号类型，角色标签在登录后由页头显示 -->
                <div class="demo-fill__label demo-fill__label--sub">平台业务账号（服务方，密码均为 123456）：</div>
                <div class="demo-fill__btns">
                  <a-button size="small" @click="fillDemo('expert')">平台专家 (13900000003)</a-button>
                  <a-button size="small" @click="fillDemo('broker')">技术经纪人 (13900000004)</a-button>
                  <a-button size="small" @click="fillDemo('staff')">业务专员 (13900000005)</a-button>
                </div>
              </div>
            </a-form>

            <!-- 第二步：两步验证动态码 -->
            <a-form v-else :model="twofa" layout="vertical" @finish="submit2fa">
              <a-alert type="info" show-icon class="twofa-tip">
                <template #message>该账号已开启两步验证，请输入验证器 App 上的动态验证码（绑定手机 {{ twofa.hint }}）</template>
              </a-alert>
              <a-form-item label="动态验证码" :rules="[{ required: true, pattern: /^\d{6}$/, message: '请填写 6 位动态验证码' }]">
                <a-input id="login-2fa-code" name="twofaCode" autocomplete="one-time-code"
                         v-model:value="twofa.code" placeholder="6 位数字" size="large" :maxlength="6" autofocus />
              </a-form-item>
              <a-button type="primary" html-type="submit" block size="large" :loading="loading">验证并登录</a-button>
              <div class="tip"><a @click="reset2fa">返回重新登录</a></div>
            </a-form>
          </a-tab-pane>

          <!-- ===== 扫码登录 ===== -->
          <a-tab-pane key="scan" tab="扫码登录">
            <QrCodeScanLogin
              :app-name="brandName"
              device-name="本机浏览器"
              welcome-message="欢迎回来"
              @confirmed="onQrConfirmed"
              @use-password="tab = 'login'"
            />
            <div class="tip">本地未接入扫码换票后端，演示确认后以平台演示账号登录</div>
          </a-tab-pane>

          <!-- ===== 注册 ===== -->
          <a-tab-pane key="register" tab="注册">
            <!-- 邀请落地提示：链接带 ?invite= 时自动切到注册 tab 并说明身份归属 -->
            <a-alert v-if="inviteFromLink"
                     type="info" show-icon class="invite-hint"
                     :message="`你正在通过邀请链接注册，注册后获得普通用户身份（邀请码 ${inviteFromLink}）`" />
            <a-form :model="reg" layout="vertical" @finish="doRegister">
              <a-form-item label="手机号" :rules="[{ required: true, message: '请输入手机号' }, { pattern: /^1[3-9]\d{9}$/, message: '手机号格式不正确' }]">
                <a-input id="register-phone" name="phone" autocomplete="tel"
                         v-model:value="reg.phone" size="large" placeholder="11 位手机号" />
              </a-form-item>
              <a-form-item label="邮箱（选填）" :rules="reg.email ? [{ type: 'email', message: '邮箱格式不正确' }] : []">
                <a-input id="register-email" name="email" autocomplete="email"
                         v-model:value="reg.email" size="large" placeholder="name@example.com" />
              </a-form-item>
              <a-form-item label="昵称" name="nickname" :rules="[{ required: true, whitespace: true, message: '请输入昵称' }, { max: 32, message: '昵称不能超过 32 字' }]">
                <a-input id="register-nickname" name="nickname" autocomplete="nickname"
                         v-model:value="reg.nickname" size="large" :maxlength="32" />
              </a-form-item>
              <a-form-item label="验证码" :rules="[{ required: true, message: '请输入验证码' }]">
                <div class="code-row">
                  <a-input id="register-code" name="verifyCode" autocomplete="one-time-code"
                           v-model:value="reg.code" size="large" placeholder="6 位验证码" :maxlength="6" />
                  <a-button size="large" :disabled="cd > 0" @click="sendCode">{{ cd > 0 ? cd + 's' : '获取验证码' }}</a-button>
                </div>
              </a-form-item>
              <a-form-item label="密码" :rules="[{ required: true, message: '请输入密码' }]">
                <a-input-password id="register-password" name="password" autocomplete="new-password"
                                  v-model:value="reg.password" size="large" placeholder="至少 8 位，含字母与数字" />
                <div class="strength">
                  <span class="bars"><i :class="['bar', strength >= 1 ? 'on s1' : '']"></i><i :class="['bar', strength >= 2 ? 'on s2' : '']"></i><i :class="['bar', strength >= 3 ? 'on s3' : '']"></i></span>
                  <em>{{ strengthText }}</em>
                </div>
              </a-form-item>
              <a-form-item label="确认密码" :rules="[{ required: true, message: '请再次输入密码' }]">
                <a-input-password id="register-confirm" name="confirmPassword" autocomplete="new-password"
                                  v-model:value="reg.confirm" size="large" />
              </a-form-item>
              <a-button type="primary" html-type="submit" block size="large" :loading="regLoading">注册</a-button>
              <div class="tip">已有账号？请 <a @click="tab = 'login'">登录</a></div>
            </a-form>
          </a-tab-pane>
        </a-tabs>
      </div>
    </section>

    <!-- ===== 忘记密码模态框（居中，响应式） ===== -->
    <a-modal v-model:open="forgotOpen" title="重置密码" centered :mask-closable="false"
             :width="420">
      <a-form :model="forgot" layout="vertical" class="forgot-form">
        <a-form-item label="用户账号 / 邮箱"
                     :validate-status="forgotErr.account ? 'error' : ''" :help="forgotErr.account">
          <a-input id="forgot-account" name="account" autocomplete="username"
                   v-model:value="forgot.account" size="large" allow-clear
                   placeholder="请输入注册手机号或邮箱" @blur="checkForgotAccount" />
        </a-form-item>
        <a-form-item label="验证码"
                     :validate-status="forgotErr.code ? 'error' : ''" :help="forgotErr.code">
          <div class="code-row">
            <a-input id="forgot-code" name="verifyCode" autocomplete="one-time-code"
                     v-model:value="forgot.code" size="large" :maxlength="6" allow-clear
                     placeholder="6 位验证码" @blur="checkForgotCode" />
            <a-button size="large" :disabled="forgotCd > 0"
                      @click="sendForgotCode">
              {{ forgotCd > 0 ? forgotCd + 's 后重发' : '获取验证码' }}
            </a-button>
          </div>
        </a-form-item>
        <a-form-item label="新密码"
                     :validate-status="forgotErr.password ? 'error' : ''" :help="forgotErr.password">
          <a-input-password id="forgot-password" name="newPassword" autocomplete="new-password"
                            v-model:value="forgot.password" size="large"
                            placeholder="8-20 位，含大小写字母、数字与特殊字符" />
        </a-form-item>
      </a-form>
      <template #footer>
        <a-button @click="closeForgot">关闭</a-button>
        <a-button type="primary" :loading="forgotLoading" @click="submitForgot">重置密码</a-button>
      </template>
    </a-modal>

    <!-- ===== 协议查看弹窗（页内打开，不丢表单与当前 Tab；正文自带中英切换故标记 data-no-translate） ===== -->
    <a-modal v-model:open="agreementOpen" centered :width="720" :footer="null" class="login-agreement-modal">
      <template #title><span data-testid="agreement-modal-title" data-no-translate>{{ activeAgreementTitle }}</span></template>
      <div class="login-agreement-modal__wrap" data-no-translate>
        <div ref="agreementBodyRef" :key="activeAgreementKey" class="login-agreement-modal__body" data-testid="agreement-modal-body" data-no-translate data-keep-fullstop>
          <template v-if="activeAgreementDoc">
            <!-- data-no-translate 跳过 DOM 词典翻译，标签随 langKey 自译，中文态文本仍为「最后更新：」 -->
            <p class="login-agreement-modal__updated"><span>{{ langKey === 'en' ? 'Last updated: ' : '最后更新：' }}</span>{{ activeAgreementDoc.updated }}</p>
            <template v-for="(s, i) in activeAgreementDoc.sections" :key="'s' + i">
              <h3>{{ s.h[langKey] }}</h3>
              <p v-for="(p, j) in s.paras" :key="'p' + i + '-' + j">{{ p[langKey] }}</p>
              <ul v-if="s.bullets && s.bullets.length">
                <li v-for="(b, k) in s.bullets" :key="'b' + i + '-' + k">{{ b[langKey] }}</li>
              </ul>
            </template>
          </template>
        </div>
        <!-- 固定底栏：与滚动正文同级且在其后，首屏直接可见；仍在默认插槽内以兼容 :footer="null" -->
        <div class="login-agreement-modal__foot">
          <a-button type="primary" data-testid="agreement-modal-close" @click="agreementOpen = false">{{ langKey === 'zh' ? '我已阅读' : 'I Have Read' }}</a-button>
        </div>
      </div>
    </a-modal>
  </main>
</template>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { message } from 'ant-design-vue'
import { useUserStore } from '../store/user'
import { useCartStore } from '../store/cart'
import { locale } from '../i18n'
import { legalDocByKey } from '../data/legalDocs'
import QrCodeScanLogin from '../components/ui/QrCodeScanLogin.vue'
import SocialLoginButtons from '../components/ui/SocialLoginButtons.vue'
import GlassFold from '../components/ui/GlassFold.vue'
import BrandWordmark from '../components/BrandWordmark.vue'
import { brandName } from '../config/brand'
import { socialApi } from '../api'
import { trackEvent } from '../utils/analytics'

const router = useRouter(); const route = useRoute()
const user = useUserStore(); const cart = useCartStore()
const tab = ref('login')
const loading = ref(false)
const regLoading = ref(false)
const form = reactive({ phone: '', password: '' })
const reg = reactive({ phone: '', email: '', nickname: '', code: '', password: '', confirm: '' })
/** 邀请链接带来的邀请码（?invite=INVxxx）；为空表示自然注册 */
const inviteFromLink = computed(() => String(route.query.invite || '').trim())

// 演示账号快捷填入配置
const DEMO_CREDENTIALS = {
  buyer: { phone: '13900000001', password: '123456' },
  merchant: { phone: '13700000002', password: '123456' },
  admin: { phone: '13800000000', password: '123456' },
  // 平台业务类型账号（服务方）
  expert: { phone: '13900000003', password: '123456' },
  broker: { phone: '13900000004', password: '123456' },
  staff: { phone: '13900000005', password: '123456' }
}
function fillDemo(role) {
  const cred = DEMO_CREDENTIALS[role]
  if (cred) {
    form.phone = cred.phone
    form.password = cred.password
    message.info(`已填入演示账号：${cred.phone}`)
  }
}

// 两步验证步骤状态：{ loginTicket, hint, code }
const twofa = ref(null)
function reset2fa() { twofa.value = null; loading.value = false }

// 密码强度：长度 / 字母+数字 / 特殊符号 计分
const strength = computed(() => {
  const p = reg.password || ''
  let s = 0
  if (p.length >= 8) s++
  if (/[a-zA-Z]/.test(p) && /\d/.test(p)) s++
  if (/[^a-zA-Z0-9]/.test(p)) s++
  return p ? s : 0
})
const strengthText = computed(() => ['', '弱', '中', '强'][strength.value] || '')

// 验证码：走后端 /auth/register-code 真实下发（演示模式下后端回显 devCode）
const cd = ref(0)
let timer = null
async function sendCode() {
  if (!/^1[3-9]\d{9}$/.test(reg.phone)) { message.warning('请先填写正确的手机号'); return }
  if (cd.value > 0) return
  try {
    const res = await user.registerCode({ phone: reg.phone })
    if (res?.devCode) message.info(`演示验证码：${res.devCode}`)
    else message.success('验证码已发送，请查收')
    cd.value = 60
    timer = setInterval(() => { cd.value--; if (cd.value <= 0) clearInterval(timer) }, 1000)
  } catch { /* 拦截器已提示（限流/发送失败） */ }
}

function safeInternalPath(value) {
  const text = Array.isArray(value) ? value[0] : value
  if (typeof text !== 'string' || !text.startsWith('/') || text.startsWith('//') || text.includes('://')) return ''
  return text
}

async function afterLoginSuccess(next, method = 'password') {
  // 登录已建会话：购物车加载是弱依赖，失败不阻断成功提示与跳转（拦截器已负责 toast）
  await cart.load().catch(() => {})
  trackEvent('login', { method })
  message.success('登录成功')
  // 必须等导航结束社交回跳的 finally 如果紧接着 replace 回 /login，会把这次跳转盖掉
  await router.push(safeInternalPath(next) || safeInternalPath(route.query.redirect) || '/')
}

// ===== 登录/注册协议同意（默认不勾选，不替用户默认同意） =====
const agree = ref(false)
const agreeError = ref('')
const agreementOpen = ref(false)
const agreementBodyRef = ref(null)
const activeAgreementKey = ref('terms')
const langKey = computed(() => (locale.value === 'en-US' ? 'en' : 'zh'))
const activeAgreementDoc = computed(() => legalDocByKey(activeAgreementKey.value))
const activeAgreementTitle = computed(() => {
  const m = {
    terms: { zh: '平台用户协议', en: 'Platform User Agreement' },
    privacy: { zh: '隐私政策', en: 'Privacy Policy' },
    'ai-plan': { zh: '平台AI计划', en: 'Platform AI Plan' }
  }
  return (m[activeAgreementKey.value] || m.terms)[langKey.value]
})

watch(agree, (v) => { if (v) agreeError.value = '' })
// 打开弹窗时滚动归零（切文档另由 body 的 :key="activeAgreementKey" 强制重建节点兜底）
watch(agreementOpen, (open) => {
  if (open) nextTick(() => { if (agreementBodyRef.value) agreementBodyRef.value.scrollTop = 0 })
})

function openAgreement(key) {
  if (!legalDocByKey(key)) return
  activeAgreementKey.value = key
  agreementOpen.value = true
}

function ensureAgreementAccepted() {
  if (agree.value) {
    agreeError.value = ''
    return true
  }
  const msg = '请先阅读并同意《平台用户协议》《隐私政策》和《平台AI计划》'
  agreeError.value = msg
  message.warning(msg)
  return false
}

async function submit() {
  if (!ensureAgreementAccepted()) return
  if (!form.phone) return
  loading.value = true
  try {
    const res = await user.login({ phone: form.phone, password: form.password })
    if (res && res.require2fa) {
      // 两步验证第二步：暂不建立会话
      twofa.value = { loginTicket: res.loginTicket, hint: res.hint || form.phone, code: '' }
      return
    }
    await afterLoginSuccess()
  } finally { loading.value = false }
}

async function submit2fa() {
  if (!ensureAgreementAccepted()) return
  if (!/^\d{6}$/.test(twofa.value.code)) { message.warning('请填写 6 位动态验证码'); return }
  loading.value = true
  try {
    await user.login2fa(twofa.value.loginTicket, twofa.value.code)
    await afterLoginSuccess()
  } finally {
    loading.value = false
    reset2fa()
  }
}

// ===== 扫码登录（演示链路：本地未接扫码换票后端，确认后以演示账号完成真实登录）=====
const DEMO_PHONE = '13900000001'
const DEMO_PASSWORD = '123456'
async function onQrConfirmed() {
  if (!ensureAgreementAccepted()) return
  loading.value = true
  try {
    const res = await user.login({ phone: DEMO_PHONE, password: DEMO_PASSWORD })
    if (res && res.require2fa) {
      twofa.value = { loginTicket: res.loginTicket, hint: res.hint || DEMO_PHONE, code: '' }
      return
    }
    await afterLoginSuccess()
  } catch (e) { /* 拦截器已提示 */ }
  finally { loading.value = false }
}

async function doRegister() {
  if (!ensureAgreementAccepted()) return
  if (strength.value < 2) { message.warning('密码强度不足，至少 8 位且含字母与数字'); return }
  if (reg.password !== reg.confirm) { message.error('两次输入的密码不一致'); return }
  if (!/^\d{6}$/.test(reg.code || '')) { message.error('请输入 6 位验证码'); return }
  regLoading.value = true
  try {
    // 验证码由后端校验（前端不再持有随机码）；roleCode 已废弃，服务端固定 buyer
    // inviteCode：从邀请链接 /register?invite=INVxxx 带入，后端据此绑定邀请关系
    // 注意：无论邀请码来自哪种角色，注册接口只会分配买家身份；商户身份必须走入驻审核
    const inviteCode = String(route.query.invite || '').trim() || undefined
    await user.register({
      phone: reg.phone, password: reg.password, nickname: reg.nickname, code: reg.code,
      ...(inviteCode ? { inviteCode } : {})
    })
    trackEvent('signup', { role: 'buyer' })
    message.success('注册成功，请登录')
    form.phone = reg.phone; form.password = reg.password
    tab.value = 'login'
  } finally { regLoading.value = false }
}

// ===== 忘记密码：手机号 + 短信验证码 + 新密码（真实链路 /auth/password-reset）=====
const forgotOpen = ref(false)
const forgotLoading = ref(false)
const forgot = reactive({ account: '', code: '', password: '' })
const forgotErr = reactive({ account: '', code: '', password: '' })
const forgotCd = ref(0)
let forgotTimer = null

const isPhoneAccount = (v) => /^1[3-9]\d{9}$/.test(v)
const isEmailAccount = (v) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(v)

function openForgot() {
  forgotOpen.value = true
}
function closeForgot() {
  forgotOpen.value = false
  // 关闭后清空表单与校验状态，避免影响登录表单
  forgot.account = ''; forgot.code = ''; forgot.password = ''
  forgotErr.account = ''; forgotErr.code = ''; forgotErr.password = ''
  if (forgotTimer) { clearInterval(forgotTimer); forgotTimer = null }
  forgotCd.value = 0
}

function checkForgotAccount() {
  const v = (forgot.account || '').trim()
  if (!v) { forgotErr.account = '请输入用户账号或邮箱'; return false }
  if (!isPhoneAccount(v) && !isEmailAccount(v)) {
    forgotErr.account = '请输入正确的手机号或邮箱格式'; return false
  }
  forgotErr.account = ''
  return true
}

function checkForgotCode() {
  const v = (forgot.code || '').trim()
  if (!v) { forgotErr.code = '请输入验证码'; return false }
  if (!/^\d{6}$/.test(v)) { forgotErr.code = '请输入 6 位数字验证码'; return false }
  forgotErr.code = ''
  return true
}

async function sendForgotCode() {
  if (!checkForgotAccount()) return
  if (forgotCd.value > 0) return
  const phone = (forgot.account || '').trim()
  if (!/^1[3-9]\d{9}$/.test(phone)) {
    // 当前重置链路只支持手机号；邮箱重置需要独立的邮件模板与令牌，暂不伪造
    forgotErr.account = '请填写注册手机号（邮箱重置暂未开放）'
    return
  }
  try {
    const res = await user.registerCode({ phone })
    if (res?.devCode) message.info(`演示验证码：${res.devCode}`)
    else message.success('验证码已发送，请查收')
    forgotCd.value = 60
    forgotTimer = setInterval(() => {
      forgotCd.value--
      if (forgotCd.value <= 0) { clearInterval(forgotTimer); forgotTimer = null }
    }, 1000)
  } catch { /* 拦截器已提示 */ }
}

async function submitForgot() {
  const okAccount = checkForgotAccount()
  const okCode = checkForgotCode()
  if (!okAccount || !okCode) return
  const phone = (forgot.account || '').trim()
  if (!/^1[3-9]\d{9}$/.test(phone)) { forgotErr.account = '请填写注册手机号'; return }
  if (!/^\d{6}$/.test((forgot.code || '').trim())) { forgotErr.code = '请输入 6 位验证码'; return }
  // 与后端 UserService.resetPasswordByPhone 同一强度规则，先在本地给出可读提示
  if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,20}$/.test(forgot.password || '')) {
    forgotErr.password = '需 8-20 位，含大小写字母、数字与特殊字符'
    return
  }
  forgotErr.password = ''
  forgotLoading.value = true
  try {
    await user.resetPassword({ phone, code: forgot.code.trim(), password: forgot.password })
    message.success('密码已重置，请用新密码登录')
    form.phone = phone
    form.password = ''
    closeForgot()
  } finally { forgotLoading.value = false }
}

// ===== 社交登录回跳：平台把 code/state 回跳到本页，这里交给后端换取身份并建立会话 =====
const SOCIAL_PROVIDER_KEY = 'll_social_provider'

/** 清掉回跳带的临时查询参数，避免刷新时重复换取（code 一次性） */
function cleanSocialQuery() {
  const rest = { ...route.query }
  delete rest.code; delete rest.state; delete rest.error; delete rest.error_description
  router.replace({ path: '/login', query: rest })
}

async function handleSocialCallback() {
  if (route.query.error) {
    message.warning(route.query.error === 'user_cancelled_authorize' ? '已取消 Apple 登录' : '社交登录已取消或授权失败')
    clearSocialHandoff()
    cleanSocialQuery()
    return
  }
  const code = route.query.code
  const state = route.query.state
  if (!code || !state) return

  let provider = null
  let intent = 'login'
  try {
    provider = sessionStorage.getItem(SOCIAL_PROVIDER_KEY)
    intent = sessionStorage.getItem('ll_social_intent') || 'login'
  } catch (e) { /* 隐私模式忽略 */ }
  if (!provider) {
    message.warning('无法确定授权渠道，请重新发起社交登录')
    cleanSocialQuery()
    return
  }

  loading.value = true
  // 成功离开登录页之后不能再 replace 回 /login，否则刚建立的会话会被自己弹回登录表单
  let leftLogin = false
  try {
    if (intent === 'bind') {
      await socialApi.bind(provider, String(code), String(state))
      message.success('Apple 账号已绑定，下次可直接使用 Apple 登录')
      clearSocialHandoff()
      leftLogin = true
      await router.replace('/me/settings')
      return
    }
    await socialApi.callback(provider, String(code), String(state))
    const next = readSocialRedirect()
    clearSocialHandoff()
    // 后端已建立会话：同步前端用户态后走统一登录后处理
    await user.fetchMe()
    await afterLoginSuccess(next, provider)
    leftLogin = true
  } catch (e) {
    // 未绑定时后端返回可执行指引，由请求拦截器提示
  } finally {
    loading.value = false
    if (!leftLogin) cleanSocialQuery()
  }
}

function readSocialRedirect() {
  try { return sessionStorage.getItem('ll_social_redirect') || '' } catch (e) { return '' }
}

function clearSocialHandoff() {
  try {
    sessionStorage.removeItem(SOCIAL_PROVIDER_KEY)
    sessionStorage.removeItem('ll_social_intent')
    sessionStorage.removeItem('ll_social_redirect')
  } catch (e) { /* 忽略 */ }
}

onMounted(() => {
  // 邀请链接落地：直接切到注册 tab，避免用户停在登录框
  if (inviteFromLink.value) tab.value = 'register'
  handleSocialCallback()
})

defineExpose({
  submit, submit2fa, onQrConfirmed, doRegister, openAgreement,
  agree, form, reg, tab, agreementOpen, activeAgreementKey, agreeError
})
</script>

<style scoped>
/* ============ 分栏布局：动态着色器背景 + 左品牌叙事 + 右账号面板 ============ */
.auth {
  position: relative; display: grid; grid-template-columns: 1.05fr .95fr;
  min-height: 100vh; overflow: hidden;
  /* 无 WebGL 时的兜底底色（与着色器背景色一致，避免白屏） */
  background: var(--ll-brand-base-deep, #0B1220);
}
.auth__bg { position: absolute; inset: 0; z-index: 0; }
.auth__shader { position: absolute; inset: 0; }
/* 左侧压暗保证白字对比度，向右渐隐让着色器充分显现 */
.auth__bg-scrim {
  position: absolute; inset: 0;
  background: linear-gradient(105deg,
    rgba(6, 8, 30, .72) 0%,
    rgba(6, 8, 30, .62) 34%,
    rgba(6, 8, 30, .30) 58%,
    rgba(6, 8, 30, .12) 78%,
    rgba(6, 8, 30, .18) 100%);
}
.auth__brand {
  position: relative; z-index: 1;
  display: flex; align-items: center; overflow: hidden; color: #fff;
}
.auth__brand-inner { max-width: 560px; padding: 56px 52px; }
.auth__logo { display: inline-flex; }
.auth__positioning { margin-top: 14px; color: rgba(255,255,255,.72); font-size: 12px; font-weight: 600; letter-spacing: .04em; }
.auth__claim { margin: 18px 0 12px; font-size: 30px; line-height: 1.28; color: #fff; }
.auth__desc { max-width: 46ch; margin: 0; font-size: 14px; line-height: 1.8; color: rgba(255, 255, 255, .72); }
.auth__points { display: grid; gap: 12px; margin: 26px 0 0; padding: 0; list-style: none; }
.auth__points li { display: flex; align-items: center; gap: 10px; font-size: 13px; color: rgba(255, 255, 255, .78); }
.auth__points span {
  padding: 4px 6px; border: 1px solid rgba(246, 211, 138, .45); border-radius: 6px;
  font: 800 11px/1 system-ui, sans-serif; letter-spacing: .1em; color: var(--ll-brand-gold-soft, #F6D38A);
}
.auth__note { margin: 30px 0 0; font-size: 11px; letter-spacing: .06em; color: rgba(255, 255, 255, .7); }

.auth__panel {
  position: relative; z-index: 1;
  display: flex; align-items: center; justify-content: center; padding: 40px 24px;
  /* 浅色面板留住表单可读性；留 10% 透度让着色器隐约透出
     刻意不用 backdrop-filter：大面积逐帧重模糊会明显拖累这个常驻动画背景 */
  background: rgba(247, 249, 252, .90);
  border-left: 1px solid rgba(255, 255, 255, .20);
}
.auth__card {
  width: 420px; max-width: 100%; padding: 24px 22px 18px;
  border: 1px solid var(--ll-border, #e5e7eb); border-radius: var(--ll-radius-xl, 18px);
  background: var(--ll-card, #fff); box-shadow: var(--ll-shadow-lg);
  animation: ll-fade-slide .35s var(--ll-ease-out, cubic-bezier(.22, 1, .36, 1));
}
.auth__divider { display: flex; align-items: center; gap: 10px; margin: 18px 0 4px; font-size: 11px; color: var(--ll-muted, #64748b); }
.auth__divider i { flex: 1; height: 1px; background: var(--ll-border, #e5e7eb); }

.tip { text-align: center; margin-top: 12px; color: var(--ll-gray2); }

.demo-fill {
  margin-top: 16px;
  padding: 12px 10px;
  background: #f8fafc;
  border: 1px dashed var(--ll-border, #cbd5e1);
  border-radius: 8px;
  text-align: center;
}
.demo-fill__label {
  font-size: 12px;
  color: var(--ll-muted, #64748b);
  margin-bottom: 8px;
}
.demo-fill__btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
}
.demo-fill__btns :deep(.ant-btn) {
  font-size: 12px;
  border-radius: 4px;
}
.demo-fill__label--sub { margin-top: 10px; }

/* 忘记密码入口：密码框下方、登录按钮上方，右对齐贴近常见习惯 */
.forgot-row { display: flex; justify-content: flex-end; margin: -4px 0 12px; }
.forgot-link {
  font-size: 13px; color: var(--ll-primary, #1e6eb8); cursor: pointer;
  transition: color .2s ease, opacity .2s ease;
}
.forgot-link:hover { color: var(--ll-primary-hover, #155a9c); text-decoration: underline; }
.forgot-link:focus-visible { outline: 2px solid var(--ll-primary, #1e6eb8); outline-offset: 2px; border-radius: 2px; }

/* 协议同意区：位于分隔线与 Tabs 之间，与 forgot-row 同一视觉语言 */
.login-agree {
  display: flex; flex-wrap: wrap; align-items: center;
  gap: 2px 6px; margin: 4px 0 10px; font-size: 12.5px; line-height: 1.6;
  color: var(--ll-text, #334155);
}
.login-agree :deep(.ant-checkbox-wrapper) { font-size: 12.5px; color: var(--ll-text, #334155); }
.login-agree__links { display: inline-flex; flex-wrap: wrap; gap: 2px 8px; }
.login-agree__link {
  color: var(--ll-primary, #1e6eb8); cursor: pointer; text-decoration: none;
  transition: color .2s ease;
}
.login-agree__link:hover { color: var(--ll-primary-hover, #155a9c); text-decoration: underline; }
.login-agree__link:focus-visible {
  outline: 2px solid var(--ll-primary, #1e6eb8); outline-offset: 2px; border-radius: 2px;
}
.login-agree__error { flex-basis: 100%; color: #dc2626; font-size: 12px; margin-top: 2px; }

/* 协议查看弹窗正文：限高滚动、窄屏不横向溢出 */
.login-agreement-modal__body {
  max-height: 52vh; overflow-y: auto; overflow-x: hidden;
  padding-right: 8px; color: var(--ll-text, #334155); line-height: 1.75; word-break: break-word;
}
.login-agreement-modal__updated { margin: 0 0 14px; color: var(--ll-muted, #64748b); font-size: 12.5px; }
.login-agreement-modal__body h3 { margin: 16px 0 8px; font-size: 15px; color: var(--ll-text-strong, #0f172a); }
.login-agreement-modal__body p { margin: 0 0 8px; font-size: 13.5px; }
.login-agreement-modal__body ul { margin: 0 0 10px; padding-left: 20px; }
.login-agreement-modal__body li { margin-bottom: 6px; font-size: 13.5px; }
.login-agreement-modal__foot {
  display: flex; justify-content: flex-end; padding-top: 12px; margin-top: 8px;
  border-top: 1px solid var(--ll-border, #f0f0f0);
}

/* 忘记密码模态框 */
.forgot-form { margin-top: 8px; }
.twofa-tip { margin-bottom: 16px; }
.code-row { display: flex; gap: 8px; }
.invite-hint { margin-bottom: 12px; }
.code-row :deep(.ant-input-affix-wrapper), .code-row :deep(.ant-input) { flex: 1; }
.strength { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.strength .bars { display: inline-flex; gap: 4px; }
.strength .bar { width: 34px; height: 5px; border-radius: 3px; background: var(--ll-border, #e5e7eb); transition: background-color .25s ease; }
.strength .bar.on.s1 { background: #ef4444; }
.strength .bar.on.s2 { background: #f59e0b; }
.strength .bar.on.s3 { background: #10b981; }
.strength em { font-style: normal; font-size: 12px; color: var(--ll-gray2); }

/* 窄屏：隐藏品牌栏，表单优先；账号面板占满 */
@media (max-width: 900px) {
  .auth { grid-template-columns: 1fr; }
  .auth__brand { display: none; }
  .auth__panel { padding: 24px 16px; min-height: 100vh; }
}
@media (max-width: 480px) {
  .auth__card { width: 100%; }
  .strength .bar { width: 26px; }
  /* 移动端：忘记密码链接居中显示更易点击 */
  .forgot-row { justify-content: center; }
  /* 移动端模态框贴边留白 */
  :deep(.ant-modal) { margin: 12px; max-width: calc(100vw - 24px); }
}
@media (prefers-reduced-motion: reduce) {
  .auth__card { animation: none; }
}
</style>
