import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { message } from 'ant-design-vue'
import { locale, ensureExtraDict, translateDataText } from '../i18n'
import { UI_ZH_EN_EXTRA } from '../i18n/zh-en-extra'
import i18nExtraRaw from '../i18n/zh-en-extra.js?raw'
import { LEGAL_DOCS, legalDocByKey } from '../data/legalDocs'

const MSG = '请先阅读并同意《平台用户协议》《隐私政策》和《平台AI计划》'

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

vi.mock('../components/ui/GlassFold.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ setup: () => () => h('div') }) }
})
vi.mock('../components/ui/SocialLoginButtons.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ setup: () => () => h('div') }) }
})
vi.mock('../components/ui/QrCodeScanLogin.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ setup: () => () => h('div') }) }
})
vi.mock('../components/BrandWordmark.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ setup: () => () => h('div') }) }
})

import Login from './Login.vue'

// 仓库未安装 @vue/test-utils；沿用 Register.invite.test.js 的 createApp + 轻量桩模式
const ATabsStub = defineComponent({
  props: ['activeKey'],
  emits: ['update:activeKey'],
  setup(_, { slots }) {
    return () => h('div', { class: 'a-tabs-stub' }, slots.default?.())
  }
})
const ATabPaneStub = defineComponent({
  props: ['tab'],
  setup(props, { slots }) {
    return () => h('section', { class: 'a-tab-pane-stub' }, [
      props.tab ? h('h4', props.tab) : null,
      slots.default?.()
    ])
  }
})
const AFormStub = defineComponent({
  props: ['model', 'layout'],
  emits: ['finish'],
  setup(_, { slots, emit }) {
    return () => h('form', {
      onSubmit: (event) => {
        event.preventDefault()
        emit('finish')
      }
    }, slots.default?.())
  }
})
const AFormItemStub = defineComponent({
  props: ['label', 'name', 'rules', 'validateStatus', 'help'],
  setup(props, { slots }) {
    return () => h('div', { class: 'a-form-item-stub' }, [
      props.label ? h('label', props.label) : null,
      slots.default?.()
    ])
  }
})
const AInputStub = defineComponent({
  props: {
    value: { type: String, default: '' },
    maxlength: { type: [String, Number], default: undefined },
    size: { type: String, default: undefined }
  },
  emits: ['update:value'],
  setup(props, { attrs, emit }) {
    return () => h('input', {
      ...attrs,
      value: props.value,
      maxlength: props.maxlength,
      onInput: (event) => emit('update:value', event.target.value)
    })
  }
})
const ACheckboxStub = defineComponent({
  inheritAttrs: false,
  props: { checked: { type: Boolean, default: false } },
  emits: ['update:checked'],
  setup(props, { attrs, slots, emit }) {
    // 对齐 antd-vue 4.2.6 真实 DOM：data-testid 落在原生 input 上，label 只保留 class 不重复放 data-testid
    const { 'data-testid': testId, class: labelClass } = attrs
    return () => h('label', { class: labelClass }, [
      h('input', {
        'data-testid': testId,
        type: 'checkbox',
        checked: props.checked,
        onChange: (event) => emit('update:checked', event.target.checked)
      }),
      h('span', { class: 'a-checkbox-label' }, slots.default?.())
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
      type: 'button',
      disabled: props.disabled || undefined,
      'data-loading': props.loading ? 'true' : 'false',
      onClick: (event) => {
        if (!props.disabled) emit('click', event)
      }
    }, slots.default?.())
  }
})
const AAlertStub = defineComponent({
  props: ['message', 'type', 'showIcon'],
  setup(props, { slots }) {
    return () => h('div', { class: 'a-alert-stub' }, [
      props.message ? h('span', props.message) : null,
      slots.message?.(),
      slots.default?.()
    ])
  }
})
const AModalStub = defineComponent({
  props: ['open', 'title', 'width'],
  setup(props, { attrs, slots }) {
    return () => (props.open
      ? h('div', {
          class: ['a-modal-stub', attrs.class].filter(Boolean).join(' '),
          'data-width': props.width,
          'data-width-type': typeof props.width
        }, [
          props.title ? h('h2', props.title) : null,
          slots.title?.(),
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
  return {
    host,
    vm: instance.value,
    unmount() {
      unmount()
      const idx = cleanups.indexOf(unmount)
      if (idx >= 0) cleanups.splice(idx, 1)
    }
  }
}

function checkboxInput(host) {
  return host.querySelector('input[data-testid="login-agree-checkbox"]')
}
function agreeErrorEl(host) {
  return host.querySelector('[data-testid="login-agree"] [role="alert"]')
}
function buttonByText(root, text) {
  return [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text)
}
function setInputValue(el, value) {
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  vi.clearAllMocks()
  locale.value = 'zh-CN'
  mocks.route.query = {}
  mocks.push.mockResolvedValue(undefined)
  mocks.replace.mockResolvedValue(undefined)
  mocks.login.mockResolvedValue({ token: 'tok-password' })
  mocks.login2fa.mockResolvedValue({ token: 'tok-2fa' })
  mocks.register.mockResolvedValue({ id: 1001 })
  mocks.fetchMe.mockResolvedValue({ id: 1 })
  mocks.cartLoad.mockResolvedValue(undefined)
})

afterEach(() => {
  while (cleanups.length) cleanups.pop()()
  locale.value = 'zh-CN'
})

describe('Login 协议勾选与查看', () => {
  it('1a. 默认 agree 为 false；未勾选时 submit（含空手机号）/ submit2fa / onQrConfirmed / doRegister 全部拦截在 loading 与接口调用之前', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    expect(vm.agree).toBe(false)
    expect(checkboxInput(host)).toBeTruthy()
    expect(checkboxInput(host).tagName).toBe('INPUT')
    // 对齐真实 antd-vue：data-testid 只在原生 input 上，不在 label 上重复
    expect(host.querySelector('label[data-testid="login-agree-checkbox"]')).toBeNull()
    expect(checkboxInput(host).checked).toBe(false)
    expect(agreeErrorEl(host)).toBeNull()

    // 空手机号也不能跳过协议提示（协议校验位于 form.phone 判空之前）
    vm.form.phone = ''
    vm.form.password = ''
    await vm.submit()
    expect(mocks.login).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(vm.agreeError).toBe(MSG)
    expect(agreeErrorEl(host)?.textContent).toBe(MSG)
    expect(agreeErrorEl(host).getAttribute('role')).toBe('alert')
    expect(buttonByText(host, '登录').dataset.loading).toBe('false')

    // 填写合法手机号与密码仍未勾选：submit 继续拦截
    vm.form.phone = '13900000001'
    vm.form.password = 'abc12345'
    message.warning.mockClear()
    await vm.submit()
    expect(mocks.login).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(buttonByText(host, '登录').dataset.loading).toBe('false')

    // submit2fa：twofa 尚未初始化时不抛错，直接按协议拦截
    await vm.submit2fa()
    expect(mocks.login2fa).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(vm.agreeError).toBe(MSG)

    // onQrConfirmed（扫码确认）
    message.warning.mockClear()
    await vm.onQrConfirmed()
    expect(mocks.login).not.toHaveBeenCalled()
    expect(mocks.cartLoad).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(agreeErrorEl(host).textContent).toBe(MSG)

    // doRegister：即使表单其余字段合法也在第一行拦截，不进入密码强度/验证码分支与 regLoading
    Object.assign(vm.reg, {
      phone: '13900000002',
      nickname: '采购测试员',
      code: '123456',
      password: 'abc12345',
      confirm: 'abc12345'
    })
    message.warning.mockClear()
    await vm.doRegister()
    expect(mocks.register).not.toHaveBeenCalled()
    expect(message.error).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(vm.agreeError).toBe(MSG)
    expect(agreeErrorEl(host).textContent).toBe(MSG)
    expect(buttonByText(host, '注册').dataset.loading).toBe('false')

    // 勾选后 watch 自动清除内联错误提示
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(true)
    expect(vm.agreeError).toBe('')
    expect(agreeErrorEl(host)).toBeNull()
  })

  it('1b. submit2fa 在已有 loginTicket 且填入合法 6 位验证码但未勾选时仍拦截，勾选后先保留原 6 位格式校验再放行', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    // 先勾选走通第一步登录进入 2FA 状态
    checkboxInput(host).click()
    await nextTick()
    vm.form.phone = '13900000001'
    vm.form.password = 'abc12345'
    mocks.login.mockResolvedValueOnce({ require2fa: true, loginTicket: 'TICKET-1', hint: '139****0001' })
    await vm.submit()
    await nextTick()
    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(host.querySelector('#login-2fa-code')).toBeTruthy()

    // 取消勾选 + 填入合法 6 位验证码 -> submit2fa 必须被协议拦截
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(false)
    setInputValue(host.querySelector('#login-2fa-code'), '654321')
    await nextTick()

    await vm.submit2fa()
    expect(mocks.login2fa).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith(MSG)
    expect(agreeErrorEl(host)?.textContent).toBe(MSG)
    expect(buttonByText(host, '验证并登录').dataset.loading).toBe('false')

    // 重新勾选 -> 原 6 位格式校验仍生效
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agreeError).toBe('')
    setInputValue(host.querySelector('#login-2fa-code'), '12')
    await nextTick()
    await vm.submit2fa()
    expect(mocks.login2fa).not.toHaveBeenCalled()
    expect(message.warning).toHaveBeenCalledWith('请填写 6 位动态验证码')

    // 6 位合法验证码 -> 正常调用 login2fa 并完成登录跳转
    setInputValue(host.querySelector('#login-2fa-code'), '654321')
    await nextTick()
    await vm.submit2fa()
    expect(mocks.login2fa).toHaveBeenCalledTimes(1)
    expect(mocks.login2fa).toHaveBeenCalledWith('TICKET-1', '654321')
    expect(mocks.cartLoad).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledWith('/')
  })

  it('2. 勾选协议后 submit / onQrConfirmed / doRegister 正常调用接口、加载购物车并跳转', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(true)

    vm.form.phone = '13900000001'
    vm.form.password = 'abc12345'
    await vm.submit()
    expect(mocks.login).toHaveBeenCalledTimes(1)
    expect(mocks.login).toHaveBeenCalledWith({ phone: '13900000001', password: 'abc12345' })
    expect(mocks.cartLoad).toHaveBeenCalledTimes(1)
    expect(mocks.push).toHaveBeenCalledWith('/')
    expect(message.success).toHaveBeenCalledWith('登录成功')

    // 扫码确认共用同一勾选状态
    await vm.onQrConfirmed()
    expect(mocks.login).toHaveBeenCalledTimes(2)
    expect(mocks.login).toHaveBeenLastCalledWith({ phone: '13900000001', password: '123456' })
    expect(mocks.cartLoad).toHaveBeenCalledTimes(2)

    // 内嵌注册共用同一勾选状态
    vm.tab = 'register'
    Object.assign(vm.reg, {
      phone: '13900000009',
      nickname: '新企业采购',
      code: '246810',
      password: 'abc12345',
      confirm: 'abc12345'
    })
    await vm.doRegister()
    expect(mocks.register).toHaveBeenCalledTimes(1)
    expect(mocks.register.mock.calls[0][0]).toMatchObject({
      phone: '13900000009', password: 'abc12345', nickname: '新企业采购', code: '246810'
    })
    expect(message.success).toHaveBeenCalledWith('注册成功，请登录')
    expect(vm.tab).toBe('login')
    expect(vm.form.phone).toBe('13900000009')
  })

  it('3. 点击三个协议链接分别打开对应弹窗且不切换勾选态；开关弹窗后表单与当前 Tab 完全不变', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    vm.form.phone = '13900000001'
    vm.form.password = 'abc12345'
    vm.reg.phone = '13900000009'
    vm.tab = 'scan'
    await nextTick()

    const cases = [
      ['agree-link-terms', 'terms', '平台用户协议', '协议的接受与效力'],
      ['agree-link-privacy', 'privacy', '隐私政策', '我们收集的信息'],
      ['agree-link-ai-plan', 'ai-plan', '平台AI计划', '本地优先与数据处理边界']
    ]
    const bodies = []

    for (const [testId, key, titleZh, expectedText] of cases) {
      const link = host.querySelector(`[data-testid="${testId}"]`)
      expect(link).toBeTruthy()
      expect(link.textContent).toBe(testId === 'agree-link-terms'
        ? '《平台用户协议》'
        : testId === 'agree-link-privacy' ? '《隐私政策》' : '《平台AI计划》')

      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      await nextTick()

      expect(vm.agreementOpen).toBe(true)
      expect(vm.activeAgreementKey).toBe(key)
      // 未勾选时点链接不会误勾选
      expect(vm.agree).toBe(false)
      expect(checkboxInput(host).checked).toBe(false)

      const titleEl = host.querySelector('[data-testid="agreement-modal-title"]')
      const bodyEl = host.querySelector('[data-testid="agreement-modal-body"]')
      expect(titleEl?.textContent).toBe(titleZh)
      expect(bodyEl).toBeTruthy()
      expect(bodyEl.textContent.length).toBeGreaterThan(50)
      expect(bodyEl.textContent).toContain(expectedText)
      expect(bodyEl.textContent).toContain('最后更新：')
      expect(bodyEl.querySelectorAll('h3').length).toBeGreaterThan(0)
      bodies.push(bodyEl.textContent)

      // 在弹窗打开状态下通过键盘 Enter 再触发一次另一链接，也不改变勾选态
      link.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true }))
      await nextTick()
      expect(vm.agree).toBe(false)

      // 固定底栏中的「我已阅读」按钮：与滚动 body 同级且在其后，不在 body 内部
      const closeBtn = host.querySelector('[data-testid="agreement-modal-close"]')
      expect(closeBtn).toBeTruthy()
      expect(closeBtn.textContent).toBe('我已阅读')
      expect(bodyEl.contains(closeBtn)).toBe(false)
      expect(bodyEl.nextElementSibling?.classList.contains('login-agreement-modal__foot')).toBe(true)
      expect(bodyEl.nextElementSibling?.contains(closeBtn)).toBe(true)
      // :width="720" 必须传数值 720（非字符串 '720'）
      const modalRoot = bodyEl.closest('.login-agreement-modal')
      expect(modalRoot).toBeTruthy()
      expect(modalRoot.getAttribute('data-width-type')).toBe('number')
      expect(modalRoot.getAttribute('data-width')).toBe('720')
      closeBtn.click()
      await nextTick()

      expect(vm.agreementOpen).toBe(false)
      expect(host.querySelector('[data-testid="agreement-modal-body"]')).toBeNull()
      expect(vm.form.phone).toBe('13900000001')
      expect(vm.form.password).toBe('abc12345')
      expect(vm.reg.phone).toBe('13900000009')
      expect(vm.tab).toBe('scan')
      expect(vm.agree).toBe(false)
    }

    expect(new Set(bodies).size).toBe(3)

    // 已勾选时点链接也不会取消勾选
    checkboxInput(host).click()
    await nextTick()
    expect(vm.agree).toBe(true)
    host.querySelector('[data-testid="agree-link-ai-plan"]').click()
    await nextTick()
    expect(vm.agree).toBe(true)
    expect(vm.agreementOpen).toBe(true)
    host.querySelector('[data-testid="agreement-modal-close"]').click()
    await nextTick()
    expect(vm.agree).toBe(true)
    expect(vm.tab).toBe('scan')

    // 无效 key 不打开弹窗、不覆盖当前文档
    vm.openAgreement('not-exist-key')
    await nextTick()
    expect(vm.agreementOpen).toBe(false)
    expect(vm.activeAgreementKey).toBe('ai-plan')
  })

  it('4. legalDocByKey("ai-plan") 存在且 5 节内容全部经 P/B 包装（无裸字符串被 S 静默丢弃）', () => {
    const aiDoc = legalDocByKey('ai-plan')
    expect(aiDoc).toBeTruthy()
    expect(aiDoc.title.zh).toBe('平台AI计划')
    expect(aiDoc.title.en).toBe('Platform AI Plan')
    expect(aiDoc.updated).toBe('2026-12-26')
    expect(aiDoc.sections.length).toBe(5)
    expect(LEGAL_DOCS.filter((d) => d.key === 'ai-plan').length).toBe(1)

    let bulletTotal = 0
    for (const s of aiDoc.sections) {
      expect(s.h.zh.trim().length).toBeGreaterThan(0)
      expect(s.h.en.trim().length).toBeGreaterThan(0)
      expect(s.paras.length + s.bullets.length).toBeGreaterThan(0)
      bulletTotal += s.bullets.length
      for (const p of s.paras) {
        expect(typeof p.zh).toBe('string')
        expect(p.zh.trim().length).toBeGreaterThan(0)
        expect(typeof p.en).toBe('string')
        expect(p.en.trim().length).toBeGreaterThan(0)
        expect(/[一-鿿]/.test(p.en)).toBe(false)
      }
      for (const b of s.bullets) {
        expect(typeof b.zh).toBe('string')
        expect(b.zh.trim().length).toBeGreaterThan(0)
        expect(typeof b.en).toBe('string')
        expect(b.en.trim().length).toBeGreaterThan(0)
        expect(/[一-鿿]/.test(b.en)).toBe(false)
      }
    }
    expect(bulletTotal).toBeGreaterThanOrEqual(10)
    // 核心真实 AI 能力点覆盖
    const allZh = aiDoc.sections
      .flatMap((s) => [...s.paras.map((p) => p.zh), ...s.bullets.map((b) => b.zh)])
      .join('\n')
    for (const kw of ['Qwen2.5', 'SQLBot', 'Dify', '只读沙箱', '本地优先', '人工确认', '白名单']) {
      expect(allZh).toContain(kw)
    }

    // 原有协议未受影响
    expect(legalDocByKey('terms')?.key).toBe('terms')
    expect(legalDocByKey('privacy')?.key).toBe('privacy')
  })

  it('5. 英文态弹窗标题与正文零 CJK 残留，新增词条经真实词典与翻译函数产出英文且无重复定义', async () => {
    const ok = await ensureExtraDict()
    expect(ok).toBe(true)

    // 词条键值断言
    expect(UI_ZH_EN_EXTRA['《平台用户协议》']).toBe('Platform User Agreement')
    expect(UI_ZH_EN_EXTRA['《平台AI计划》']).toBe('Platform AI Plan')
    expect(UI_ZH_EN_EXTRA['《隐私政策》']).toBe('Privacy Policy')
    expect(UI_ZH_EN_EXTRA['我已阅读并同意']).toBe('I have read and agree to the')
    expect(UI_ZH_EN_EXTRA['最后更新：']).toBe('Last updated: ')
    expect(UI_ZH_EN_EXTRA['我已阅读']).toBe('I Have Read')
    expect(UI_ZH_EN_EXTRA[MSG]).toBe('Please read and agree to the Platform User Agreement, Privacy Policy, and Platform AI Plan first')

    // 原始文件内每个新增 key 仅定义一次（杜绝重复键静默覆盖）
    for (const key of [
      '《平台用户协议》',
      '《平台AI计划》',
      MSG,
      '我已阅读'
    ]) {
      expect(i18nExtraRaw.split(`'${key}':`).length - 1, `key ${key} defined once`).toBe(1)
    }

    // 真实 _translateString 通道（translateDataText 内部即 DOM 文本节点翻译函数，仅英文态翻译）
    locale.value = 'en-US'
    const rowPieces = ['我已阅读并同意', '《平台用户协议》', '《隐私政策》', '《平台AI计划》', '我已阅读', '最后更新：']
    for (const piece of rowPieces) {
      const en = translateDataText(piece)
      expect(en).not.toBe(piece)
      expect(/[一-鿿]/.test(en)).toBe(false)
    }
    expect(translateDataText(MSG)).toBe('Please read and agree to the Platform User Agreement, Privacy Policy, and Platform AI Plan first')

    // 组件英文态：locale.value = 'en-US' 时三个文档的弹窗标题与正文均无中文残留
    const { host, vm } = mountLogin()
    await nextTick()
    locale.value = 'en-US'
    vm.openAgreement('ai-plan')
    await nextTick()
    expect(host.querySelector('[data-testid="agreement-modal-title"]').textContent).toBe('Platform AI Plan')
    expect(host.querySelector('[data-testid="agreement-modal-close"]').textContent).toBe('I Have Read')

    const expectedTitles = {
      terms: 'Platform User Agreement',
      privacy: 'Privacy Policy',
      'ai-plan': 'Platform AI Plan'
    }
    for (const key of ['terms', 'privacy', 'ai-plan']) {
      vm.openAgreement(key)
      await nextTick()
      const title = host.querySelector('[data-testid="agreement-modal-title"]').textContent
      const bodyEl = host.querySelector('[data-testid="agreement-modal-body"]')
      const closeEl = host.querySelector('[data-testid="agreement-modal-close"]')
      expect(title).toBe(expectedTitles[key])
      expect(closeEl.textContent).toBe('I Have Read')
      expect(bodyEl.contains(closeEl)).toBe(false)
      expect(bodyEl.textContent).toContain('Last updated: ')
      expect(/[一-鿿]/.test(title)).toBe(false)
      expect(/[一-鿿]/.test(bodyEl.textContent)).toBe(false)
    }
  })

  it('6. 弹窗滚动归零双保险：关闭再开与打开态切换文档均从 scrollTop=0 显示', async () => {
    const { host, vm } = mountLogin()
    await nextTick()

    vm.openAgreement('terms')
    await nextTick()
    const body1 = host.querySelector('[data-testid="agreement-modal-body"]')
    expect(body1).toBeTruthy()

    // 场景 A：滚动后关闭，再打开同一文档 -> watch(agreementOpen) + nextTick 归零
    body1.scrollTop = 461
    host.querySelector('[data-testid="agreement-modal-close"]').click()
    await nextTick()
    expect(vm.agreementOpen).toBe(false)
    vm.openAgreement('terms')
    await nextTick()
    await nextTick()
    const bodyReopen = host.querySelector('[data-testid="agreement-modal-body"]')
    expect(bodyReopen).toBeTruthy()
    expect(bodyReopen.scrollTop).toBe(0)

    // 场景 B：弹窗保持打开直接切换文档 -> :key="activeAgreementKey" 重建 body 节点，旧 scrollTop 不残留
    bodyReopen.scrollTop = 461
    vm.openAgreement('ai-plan')
    await nextTick()
    await nextTick()
    const body2 = host.querySelector('[data-testid="agreement-modal-body"]')
    expect(vm.agreementOpen).toBe(true)
    expect(vm.activeAgreementKey).toBe('ai-plan')
    expect(body2).not.toBe(bodyReopen)
    expect(body2.scrollTop).toBe(0)
  })
})
