import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { locale, ensureExtraDict, translateDataText } from '../i18n'
import { legalDocByKey } from '../data/legalDocs'

/**
 * 测试工程师独立验收测试（不重复 Login.agree.test.js 的桩内直调口径）：
 * 侧重点：真实 DOM 事件链（form submit / 提交按钮 click / checkbox change 与 click / 子组件 emit）、
 * 跨步骤状态迁移（2FA 票据保持与取消勾选拦截）、登录后回跳白名单、键盘与鼠标打开弹窗的
 * 内容精确映射及与勾选态/表单态隔离、英文态完整弹窗（含日期前缀与按钮）零 CJK 并恢复中文。
 * 每个拦截断言均配同环境正对照（勾选后同一 mock 确实被调用），自证可证伪。
 */

const MSG = '请先阅读并同意《平台用户协议》《隐私政策》和《平台AI计划》'
const CJK = /[一-鿿]/

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  route: { query: {} },
  login: vi.fn(),
  login2fa: vi.fn(),
  register: vi.fn(),
  fetchMe: vi.fn(),
  cartLoad: vi.fn()
}))

vi.mock('vue-router', () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({ push: mocks.push, replace: mocks.replace })
}))
vi.mock('../store/user', () => ({
  useUserStore: () => ({
    login: mocks.login,
    login2fa: mocks.login2fa,
    register: mocks.register,
    fetchMe: mocks.fetchMe,
    registerCode: vi.fn(),
    resetPassword: vi.fn()
  })
}))
vi.mock('../store/cart', () => ({
  useCartStore: () => ({ load: mocks.cartLoad })
}))
vi.mock('ant-design-vue', () => ({
  message: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }
}))
vi.mock('../api', () => ({
  socialApi: { bind: vi.fn(), callback: vi.fn(), providers: vi.fn().mockResolvedValue({ data: [] }) }
}))
vi.mock('../utils/analytics', () => ({ trackEvent: vi.fn() }))

vi.mock('../components/ui/GlassFold.vue', () => ({
  default: defineComponent({ setup: () => () => h('div', { class: 'glass-fold-stub' }) })
}))
vi.mock('../components/ui/SocialLoginButtons.vue', () => ({
  default: defineComponent({ setup: () => () => h('div', { class: 'social-stub' }) })
}))
// 扫码组件保留真实按钮点击 -> emit('confirmed') 事件链，用于验证 @confirmed="onQrConfirmed" 绑定
vi.mock('../components/ui/QrCodeScanLogin.vue', () => ({
  default: defineComponent({
    emits: ['confirmed', 'use-password'],
    setup(_, { emit }) {
      return () => h('div', { class: 'qr-stub' }, [
        h('button', {
          type: 'button',
          class: 'qr-confirm-btn',
          onClick: () => emit('confirmed')
        }, '模拟扫码确认')
      ])
    }
  })
}))
vi.mock('../components/BrandWordmark.vue', () => ({
  default: defineComponent({ setup: () => () => h('div', { class: 'wordmark-stub' }) })
}))

import { message } from 'ant-design-vue'
import Login from './Login.vue'

// ---- Ant Design 最小行为桩（仅模拟组件契约，不代替被测逻辑） ----
const ATabsStub = defineComponent({
  props: ['activeKey'],
  emits: ['update:activeKey'],
  setup(props, { slots }) {
    return () => h('div', { class: 'a-tabs-stub', 'data-active-key': props.activeKey }, slots.default?.())
  }
})
const ATabPaneStub = defineComponent({
  props: ['tab'],
  setup(props, { slots }) {
    return () => h('section', { class: 'a-tab-pane-stub', 'data-tab-title': props.tab }, slots.default?.())
  }
})
const AFormStub = defineComponent({
  props: ['model', 'layout'],
  emits: ['finish'],
  setup(_, { slots, emit }) {
    return () => h('form', {
      class: 'a-form-stub',
      onSubmit: (event) => {
        event.preventDefault()
        emit('finish', event)
      }
    }, slots.default?.())
  }
})
const AFormItemStub = defineComponent({
  props: ['label', 'name', 'rules'],
  setup(props, { slots }) {
    return () => h('div', { class: 'a-form-item-stub' }, [
      props.label ? h('label', props.label) : null,
      slots.default?.()
    ])
  }
})
const AInputStub = defineComponent({
  inheritAttrs: false,
  props: ['value', 'maxlength', 'size', 'type'],
  emits: ['update:value'],
  setup(props, { attrs, emit }) {
    return () => h('input', {
      ...attrs,
      type: props.type || (attrs.type === 'password' ? 'password' : 'text'),
      value: props.value ?? '',
      onInput: (e) => emit('update:value', e.target.value)
    })
  }
})
const ACheckboxStub = defineComponent({
  inheritAttrs: false,
  props: { checked: { type: Boolean, default: false } },
  emits: ['update:checked'],
  setup(props, { attrs, slots, emit }) {
    return () => h('label', { ...attrs, class: 'a-checkbox-stub' }, [
      h('input', {
        type: 'checkbox',
        checked: props.checked,
        onChange: (e) => emit('update:checked', e.target.checked)
      }),
      h('span', slots.default?.())
    ])
  }
})
const AButtonStub = defineComponent({
  props: {
    type: String,
    htmlType: String,
    size: String,
    block: Boolean,
    loading: Boolean,
    disabled: Boolean
  },
  emits: ['click'],
  setup(props, { attrs, slots, emit }) {
    return () => h('button', {
      ...attrs,
      // 保留原生 submit 类型，使 button.click() 在 jsdom 中真实触发表单 submit 事件
      type: props.htmlType || 'button',
      disabled: props.disabled || undefined,
      'data-loading': props.loading ? 'true' : 'false',
      'aria-busy': props.loading ? 'true' : undefined,
      onClick: (e) => {
        if (!props.disabled) emit('click', e)
      }
    }, slots.default?.())
  }
})
const AAlertStub = defineComponent({
  props: ['message', 'type', 'showIcon'],
  setup(props, { slots }) {
    return () => h('div', { class: 'a-alert-stub' }, [props.message, slots.message?.(), slots.default?.()])
  }
})
const AModalStub = defineComponent({
  props: ['open'],
  setup(props, { slots }) {
    return () => (props.open
      ? h('div', { class: 'a-modal-stub login-agreement-modal', role: 'dialog' }, [
          h('div', { class: 'modal-title' }, slots.title?.()),
          slots.default?.()
        ])
      : null)
  }
})

const cleanups = []
function mountLogin() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const instance = ref(null)
  const app = createApp({ render: () => h(Login, { ref: instance }) })
  app.component('ATabs', ATabsStub)
  app.component('ATabPane', ATabPaneStub)
  app.component('AForm', AFormStub)
  app.component('AFormItem', AFormItemStub)
  app.component('AInput', AInputStub)
  app.component('AInputPassword', AInputStub)
  app.component('ACheckbox', ACheckboxStub)
  app.component('AButton', AButtonStub)
  app.component('AAlert', AAlertStub)
  app.component('AModal', AModalStub)
  app.mount(host)
  const unmount = () => {
    app.unmount()
    host.remove()
  }
  cleanups.push(unmount)
  return { host, vm: instance.value }
}

async function flush() {
  await new Promise((r) => setTimeout(r, 0))
  await nextTick()
}

function setInputValue(el, value) {
  expect(el, 'input element exists').toBeTruthy()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function dispatchFormSubmit(formEl) {
  expect(formEl, 'form element exists').toBeTruthy()
  formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

function checkboxInput(host) {
  // 与真实 antd-vue DOM（data-testid 落在 input 上）及轻量桩均兼容的选择器
  return host.querySelector('.login-agree input[type="checkbox"]')
}
function alertEl(host) {
  return host.querySelector('[data-testid="login-agree"] [role="alert"]')
}
function buttonByText(root, text) {
  return [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text)
}
function fillLoginCredentials(host, phone = '13900000001', password = 'Passw0rd!') {
  setInputValue(host.querySelector('#login-phone'), phone)
  setInputValue(host.querySelector('#login-password'), password)
}
function modalParts(host) {
  return {
    title: host.querySelector('[data-testid="agreement-modal-title"]'),
    body: host.querySelector('[data-testid="agreement-modal-body"]'),
    close: host.querySelector('[data-testid="agreement-modal-close"]')
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  locale.value = 'zh-CN'
  mocks.route.query = {}
  mocks.push.mockResolvedValue(undefined)
  mocks.replace.mockResolvedValue(undefined)
  mocks.login.mockResolvedValue({ token: 'tok-login' })
  mocks.login2fa.mockResolvedValue({ token: 'tok-2fa' })
  mocks.register.mockResolvedValue({ id: 9001 })
  mocks.fetchMe.mockResolvedValue({ id: 1 })
  mocks.cartLoad.mockResolvedValue(undefined)
})

afterEach(() => {
  while (cleanups.length) cleanups.pop()()
  locale.value = 'zh-CN'
  document.querySelectorAll('.a-modal-stub').forEach((el) => {
    if (!el.isConnected) el.remove()
  })
})

describe('Login 协议勾选独立验收（真实事件与状态迁移）', () => {
  it('1. 真实 <form> submit 事件与提交按钮 click 均被未勾选守卫拦截；checkbox change 勾选后错误自动清除并放行（含正反可证伪对照）', async () => {
    const { host } = mountLogin()
    await nextTick()

    const cb = checkboxInput(host)
    const submitBtn = buttonByText(host, '登录')
    expect(cb).toBeTruthy()
    expect(cb.checked).toBe(false)
    expect(submitBtn.getAttribute('type')).toBe('submit')
    expect(submitBtn.dataset.loading).toBe('false')
    expect(alertEl(host)).toBeNull()

    fillLoginCredentials(host, '13900000001', 'Passw0rd!')
    await nextTick()
    expect(host.querySelector('#login-phone').value).toBe('13900000001')
    expect(host.querySelector('#login-password').value).toBe('Passw0rd!')

    // 路径 A：原生 form submit 事件
    const formEl = host.querySelector('#login-phone').closest('form')
    dispatchFormSubmit(formEl)
    await flush()

    expect(mocks.login).not.toHaveBeenCalled()
    expect(mocks.cartLoad).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(submitBtn.dataset.loading).toBe('false')
    expect(submitBtn.getAttribute('aria-busy')).toBeNull()
    expect(alertEl(host)).toBeTruthy()
    expect(alertEl(host).textContent).toBe(MSG)
    expect(message.warning).toHaveBeenCalledWith(MSG)

    // 通过原生 input 的 change 事件勾选（非 .click()），验证 v-model:checked 链路
    cb.checked = true
    cb.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()

    expect(cb.checked).toBe(true)
    expect(alertEl(host)).toBeNull()

    // 路径 B：真实点击 html-type=submit 按钮触发原生表单提交（可证伪正对照：同一 mock 确实被调）
    submitBtn.click()
    await flush()

    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(mocks.login).toHaveBeenCalledWith({ phone: '13900000001', password: 'Passw0rd!' })
    expect(mocks.cartLoad).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledWith('/')
    expect(submitBtn.dataset.loading).toBe('false')
    expect(alertEl(host)).toBeNull()
  })

  it('1b. 勾选后后端拒绝登录时 loading 在 finally 复位为 false，不误报协议错误', async () => {
    const { host, vm } = mountLogin()
    await nextTick()
    checkboxInput(host).click()
    await nextTick()
    fillLoginCredentials(host, '13900000001', 'WrongPass123')
    await nextTick()

    mocks.login.mockRejectedValueOnce(new Error('invalid credentials'))
    await expect(vm.submit()).rejects.toThrow('invalid credentials')
    await nextTick()

    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(buttonByText(host, '登录').dataset.loading).toBe('false')
    expect(buttonByText(host, '登录').getAttribute('aria-busy')).toBeNull()
    expect(alertEl(host)).toBeNull()
    expect(message.warning).not.toHaveBeenCalledWith(MSG)
  })

  it('2. 跨步骤 2FA：勾选进入 twofa → 取消勾选后填合法 6 位码经真实 submit 仍拦截 → 重新勾选后 login2fa(TK123, code) 成功跳转', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    // 第一步先勾选（用原生 .click() 切换 checkbox）
    checkboxInput(host).click()
    await nextTick()
    expect(checkboxInput(host).checked).toBe(true)

    fillLoginCredentials(host, '13900000001', 'Passw0rd!')
    await nextTick()
    mocks.login.mockResolvedValueOnce({ require2fa: true, loginTicket: 'TK123', hint: '139****0001' })

    buttonByText(host, '登录').click()
    await flush()

    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(mocks.login2fa).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    const codeInput = host.querySelector('#login-2fa-code')
    expect(codeInput).toBeTruthy()
    expect(host.textContent).toContain('139****0001')

    // 在 2FA 页面取消勾选，填合法 6 位码后通过 2FA <form> submit 提交
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(false)
    expect(checkboxInput(host).checked).toBe(false)

    setInputValue(host.querySelector('#login-2fa-code'), '654321')
    await nextTick()
    dispatchFormSubmit(host.querySelector('#login-2fa-code').closest('form'))
    await flush()

    expect(mocks.login2fa).not.toHaveBeenCalled()
    expect(mocks.cartLoad).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(buttonByText(host, '验证并登录').dataset.loading).toBe('false')
    expect(alertEl(host)?.textContent).toBe(MSG)
    expect(message.warning).toHaveBeenCalledWith(MSG)

    // 重新勾选后 alert 自动消失，点「验证并登录」按钮放行并跳转
    checkboxInput(host).click()
    await nextTick()
    expect(alertEl(host)).toBeNull()

    buttonByText(host, '验证并登录').click()
    await flush()

    expect(mocks.login2fa).toHaveBeenCalledTimes(1)
    expect(mocks.login2fa).toHaveBeenCalledWith('TK123', '654321')
    expect(mocks.login).toHaveBeenCalledTimes(1) // 第二步没有重新走密码登录
    expect(mocks.cartLoad).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledWith('/')
  })

  it.each([
    ['内部相对路径', '/mall', '/mall'],
    ['绝对外部 URL', 'https://evil.example.com', '/'],
    ['协议相对外部 URL', '//evil.example.com', '/'],
    ['非斜杠开头伪协议', 'javascript:alert(1)', '/']
  ])('3. 登录后安全回跳：redirect=%s（%s）→ push(%s)', async (_label, redirect, expected) => {
    mocks.route.query = { redirect }
    const { host, vm } = mountLogin()
    await nextTick()

    checkboxInput(host).click()
    await nextTick()
    fillLoginCredentials(host, '13900000001', 'Passw0rd!')
    await nextTick()

    await vm.submit()

    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledWith(expected)
    if (expected === '/') {
      expect(mocks.push).not.toHaveBeenCalledWith(expect.stringContaining('evil.example.com'))
    }
  })

  it('4. 三个链接的鼠标 click 与键盘 Enter keyup 打开对应弹窗，不污染勾选态/手机号/密码/Tab；内容与 legalDocByKey 精确对应；无效 key 不打开', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    fillLoginCredentials(host, '13900000001', 'Secret#789')
    await nextTick()
    expect(vm.tab).toBe('login')
    expect(host.querySelector('.a-tabs-stub').dataset.activeKey).toBe('login')
    expect(vm.agree).toBe(false)

    const h3Texts = () => [...modalParts(host).body.querySelectorAll('h3')].map((el) => el.textContent)

    // 4.1 terms：鼠标 click，agree=false 不得被误勾
    host.querySelector('[data-testid="agree-link-terms"]').dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    )
    await nextTick()

    expect(vm.agreementOpen).toBe(true)
    expect(vm.activeAgreementKey).toBe('terms')
    let parts = modalParts(host)
    expect(parts.title.textContent).toBe('平台用户协议')
    const termsDoc = legalDocByKey('terms')
    const termsH3 = h3Texts()
    expect(termsH3.length).toBeGreaterThan(0)
    expect(termsH3).toEqual(termsDoc.sections.map((s) => s.h.zh))
    expect(parts.body.textContent).toContain(`最后更新：${termsDoc.updated}`)
    // 正文段落确实来自 terms 文档且非 privacy 文档
    for (const s of termsDoc.sections) {
      for (const p of s.paras) expect(parts.body.textContent).toContain(p.zh)
    }
    const privacySamplePara = legalDocByKey('privacy').sections.flatMap((s) => s.paras)[0].zh
    expect(termsDoc.sections.flatMap((s) => s.paras).map((p) => p.zh)).not.toContain(privacySamplePara)
    expect(parts.body.textContent).not.toContain(privacySamplePara)
    expect(vm.agree).toBe(false)
    expect(checkboxInput(host).checked).toBe(false)

    parts.close.click()
    await nextTick()
    expect(vm.agreementOpen).toBe(false)
    expect(modalParts(host).body).toBeNull()

    // 4.2 privacy：键盘 Enter（组件绑定 keyup.enter）打开
    host.querySelector('[data-testid="agree-link-privacy"]').dispatchEvent(
      new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true })
    )
    await nextTick()

    expect(vm.agreementOpen).toBe(true)
    expect(vm.activeAgreementKey).toBe('privacy')
    parts = modalParts(host)
    expect(parts.title.textContent).toBe('隐私政策')
    const privacyH3 = h3Texts()
    expect(privacyH3.length).toBeGreaterThan(0)
    expect(privacyH3).toEqual(legalDocByKey('privacy').sections.map((s) => s.h.zh))
    expect(privacyH3).not.toEqual(termsH3)
    expect(vm.agree).toBe(false)

    parts.close.click()
    await nextTick()
    expect(vm.agreementOpen).toBe(false)

    // 4.3 ai-plan：先勾选 agree=true，打开链接不得把勾选取消
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(true)

    host.querySelector('[data-testid="agree-link-ai-plan"]').dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    )
    await nextTick()

    expect(vm.agreementOpen).toBe(true)
    expect(vm.activeAgreementKey).toBe('ai-plan')
    parts = modalParts(host)
    expect(parts.title.textContent).toBe('平台AI计划')
    const aiDoc = legalDocByKey('ai-plan')
    expect(aiDoc.sections).toHaveLength(5)
    const aiH3 = h3Texts()
    expect(aiH3).toHaveLength(5)
    expect(aiH3).toEqual(aiDoc.sections.map((s) => s.h.zh))
    expect(aiH3).not.toEqual(termsH3)
    expect(aiH3).not.toEqual(privacyH3)
    expect(new Set([termsH3, privacyH3, aiH3].map((a) => JSON.stringify(a))).size).toBe(3)
    for (const s of aiDoc.sections) {
      for (const p of s.paras) expect(parts.body.textContent).toContain(p.zh)
      for (const b of s.bullets) expect(parts.body.textContent).toContain(b.zh)
    }
    expect(vm.agree).toBe(true)
    expect(checkboxInput(host).checked).toBe(true)

    parts.close.click()
    await nextTick()

    // 关闭后手机号、密码 input.value、Tab、勾选状态全部原样保留
    expect(vm.agreementOpen).toBe(false)
    expect(host.querySelector('#login-phone').value).toBe('13900000001')
    expect(host.querySelector('#login-password').value).toBe('Secret#789')
    expect(vm.form.phone).toBe('13900000001')
    expect(vm.form.password).toBe('Secret#789')
    expect(vm.tab).toBe('login')
    expect(host.querySelector('.a-tabs-stub').dataset.activeKey).toBe('login')
    expect(vm.agree).toBe(true)
    expect(checkboxInput(host).checked).toBe(true)

    // 无效 key：关闭态不打开；打开态不覆盖当前文档 key
    vm.openAgreement('not-exist')
    await nextTick()
    expect(vm.agreementOpen).toBe(false)
    expect(vm.activeAgreementKey).toBe('ai-plan')

    vm.openAgreement('terms')
    await nextTick()
    expect(vm.agreementOpen).toBe(true)
    vm.openAgreement('not-exist')
    await nextTick()
    expect(vm.agreementOpen).toBe(true)
    expect(vm.activeAgreementKey).toBe('terms')
    modalParts(host).close.click()
    await nextTick()
    expect(vm.agreementOpen).toBe(false)
  })

  it('5. i18n：en-US 下三个弹窗标题、正文（含 Last updated 与关闭按钮）零 CJK，切回 zh-CN 完整恢复中文', async () => {
    expect(await ensureExtraDict()).toBe(true)
    const { host, vm } = mountLogin()
    await nextTick()

    const zhTitles = { terms: '平台用户协议', privacy: '隐私政策', 'ai-plan': '平台AI计划' }
    const enTitles = { terms: 'Platform User Agreement', privacy: 'Privacy Policy', 'ai-plan': 'Platform AI Plan' }

    // 初始中文态基线（证明节点确实含中文文本而非空）
    for (const key of ['terms', 'privacy', 'ai-plan']) {
      vm.openAgreement(key)
      await nextTick()
      const { title, body, close } = modalParts(host)
      expect(title.textContent).toBe(zhTitles[key])
      expect(title.hasAttribute('data-no-translate')).toBe(true)
      expect(body.hasAttribute('data-no-translate')).toBe(true)
      expect(body.textContent).toContain('最后更新：')
      expect(CJK.test(body.textContent)).toBe(true)
      expect(close.textContent).toBe('我已阅读')
    }

    // 切换英文态：直接原地更新（langKey 响应 locale.value），逐一核验标题/body/按钮零 CJK
    locale.value = 'en-US'
    await nextTick()
    expect(translateDataText('《平台用户协议》')).toBe('Platform User Agreement')
    expect(translateDataText('《隐私政策》')).toBe('Privacy Policy')
    expect(translateDataText('《平台AI计划》')).toBe('Platform AI Plan')
    expect(CJK.test(translateDataText('我已阅读并同意'))).toBe(false)

    for (const key of ['terms', 'privacy', 'ai-plan']) {
      vm.openAgreement(key)
      await nextTick()
      const { title, body, close } = modalParts(host)
      expect(title.textContent).toBe(enTitles[key])
      expect(CJK.test(title.textContent)).toBe(false)
      expect(body.textContent).toContain('Last updated: ')
      expect(body.textContent).not.toContain('最后更新')
      expect(CJK.test(body.textContent)).toBe(false)
      expect(close.textContent).toBe('I Have Read')
      expect(CJK.test(close.textContent)).toBe(false)
    }

    // 恢复 zh-CN 后回到中文
    locale.value = 'zh-CN'
    await nextTick()
    for (const key of ['terms', 'privacy', 'ai-plan']) {
      vm.openAgreement(key)
      await nextTick()
      const { title, body, close } = modalParts(host)
      expect(title.textContent).toBe(zhTitles[key])
      expect(body.textContent).toContain('最后更新：')
      expect(CJK.test(body.textContent)).toBe(true)
      expect(close.textContent).toBe('我已阅读')
    }
    modalParts(host).close.click()
    await nextTick()
  })

  it('6. 内嵌注册表单 submit 与扫码组件 confirmed 事件共用勾选守卫，且拦截早于字段二次校验与 regLoading（含放行对照）', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    // 通过页内「注册」链接真实点击切 Tab
    const regTabLink = [...host.querySelectorAll('a')].find((a) => a.textContent.trim() === '注册')
    regTabLink.click()
    await nextTick()
    expect(vm.tab).toBe('register')
    expect(host.querySelector('.a-tabs-stub').dataset.activeKey).toBe('register')
    expect(host.querySelector('[data-testid="login-agree"]')).toBeTruthy()

    // 填全合法注册字段，唯独不勾选协议
    setInputValue(host.querySelector('#register-phone'), '13900000009')
    setInputValue(host.querySelector('#register-nickname'), '独立验收员')
    setInputValue(host.querySelector('#register-code'), '246810')
    setInputValue(host.querySelector('#register-password'), 'abc12345')
    setInputValue(host.querySelector('#register-confirm'), 'abc12345')
    await nextTick()

    dispatchFormSubmit(host.querySelector('#register-phone').closest('form'))
    await flush()

    expect(mocks.register).not.toHaveBeenCalled()
    expect(message.error).not.toHaveBeenCalled() // 未进入密码/验证码二次校验分支
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(alertEl(host)?.textContent).toBe(MSG)
    expect(buttonByText(host, '注册').dataset.loading).toBe('false')
    expect(vm.tab).toBe('register')

    // 勾选后同一表单事件放行注册（正对照），并回到 login Tab
    checkboxInput(host).click()
    await nextTick()
    expect(alertEl(host)).toBeNull()

    dispatchFormSubmit(host.querySelector('#register-phone').closest('form'))
    await flush()

    expect(mocks.register).toHaveBeenCalledTimes(1)
    expect(mocks.register).toHaveBeenCalledWith({
      phone: '13900000009', password: 'abc12345', nickname: '独立验收员', code: '246810'
    })
    expect(vm.tab).toBe('login')

    // 扫码 Tab：取消勾选 → 真实点击子组件确认按钮 emit('confirmed') → 拦截；再勾选 → 用演示账号登录成功
    vm.tab = 'scan'
    await nextTick()
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(false)
    mocks.login.mockClear()

    host.querySelector('.qr-confirm-btn').click()
    await flush()

    expect(mocks.login).not.toHaveBeenCalled()
    expect(alertEl(host)?.textContent).toBe(MSG)
    expect(mocks.push).not.toHaveBeenCalled()

    checkboxInput(host).click()
    await nextTick()
    expect(alertEl(host)).toBeNull()

    host.querySelector('.qr-confirm-btn').click()
    await flush()

    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(mocks.login).toHaveBeenCalledWith({ phone: '13900000001', password: '123456' })
    expect(mocks.push).toHaveBeenCalledWith('/')
  })
})
