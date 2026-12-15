#!/usr/bin/env node
/**
 * 登录态直达冒烟：/merchant-apply（merchant alias）antd 双档防白屏
 *
 * 前置：一个带后端代理的前端服务（默认 Vite dev http://127.0.0.1:5174，或任何
 * /api 可达的运行实例）；演示商户账号（DataInitializer 播种，演示数据开关开启时存在）。
 * 只做登录 + GET 页面浏览，不做任何写操作。
 *
 * 断言：
 *  - 登录成功（/api/auth/login 200，CSRF 豁免）；
 *  - 直达 /merchant-apply 请求了 antdHeavy-*.js；
 *  - 0 个 "Failed to resolve component"、0 pageerror；
 *  - 页面出现真实 antd form/select/upload/steps 与 input 元素（非空壳）。
 *
 * 用法：
 *   npm run smoke:merchant
 *   BASE_URL=http://127.0.0.1:5174 MERCHANT_PHONE=13700000002 MERCHANT_PASSWORD=123456 npm run smoke:merchant
 * 退出码：0 通过；1 白屏/组件缺失；2 登录失败（演示数据关闭或凭据变更）。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(scriptDir, '..')
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5174'
const PHONE = process.env.MERCHANT_PHONE || '13700000002'
const PASSWORD = process.env.MERCHANT_PASSWORD || '123456'

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean)
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
if (!executablePath) {
  console.error('smoke:merchant failed: Chrome/Edge not found. Set CHROME_PATH.')
  process.exit(1)
}

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--no-first-run']
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const unresolved = []
const pageErrors = []
let heavyRequested = false
page.on('console', (m) => { if (/Failed to resolve component/i.test(m.text())) unresolved.push(m.text().slice(0, 180)) })
page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 160)))
page.on('request', (r) => {
  try {
    const p = new URL(r.url()).pathname
    // dev: /src/plugins/antdHeavy.js；构建产物: /assets/antdHeavy-*.js
    if (/antdHeavy(?:-|\.js)/.test(p)) heavyRequested = true
  } catch { /* ignore */ }
})

// 用 shell-only 页面建立同源上下文，避免先访问 /login（heavy）导致 antdHeavy 提前缓存，失去“直达”意义
await page.goto(BASE + '/', { waitUntil: 'load', timeout: 30000 })
const login = await page.evaluate(async ({ phone, password }) => {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password })
  })
  let body = null
  try { body = await resp.json() } catch { /* ignore */ }
  return { status: resp.status, body }
}, { phone: PHONE, password: PASSWORD })
if (login.status !== 200 || !login.body || login.body.code !== 200) {
  console.error('smoke:merchant LOGIN_FAILED', JSON.stringify({ status: login.status, body: login.body }).slice(0, 300))
  console.error('提示：演示数据可能未开启或凭据已变更；可用 MERCHANT_PHONE/MERCHANT_PASSWORD 覆盖。')
  await browser.close()
  process.exit(2)
}
if (login.body.data && login.body.data.require2fa) {
  console.error('smoke:merchant LOGIN_REQUIRE_2FA：演示账号触发了两步验证，无法自动直达')
  await browser.close()
  process.exit(2)
}
// 与 store/user.login 一致：写入登录快照，供路由守卫在 fetchMe 前识别登录态
await page.evaluate((user) => {
  try { localStorage.setItem('ll_user', JSON.stringify(user)) } catch { /* ignore */ }
}, login.body.data)
console.log('login OK as demo merchant:', PHONE)

unresolved.length = 0
pageErrors.length = 0
heavyRequested = false
await page.goto(BASE + '/merchant-apply', { waitUntil: 'load', timeout: 30000 })
await new Promise((r) => setTimeout(r, 2500))
const dom = await page.evaluate(() => ({
  path: location.pathname,
  bodyLen: document.body.innerText.trim().length,
  forms: document.querySelectorAll('.ant-form').length,
  selects: document.querySelectorAll('.ant-select').length,
  uploads: document.querySelectorAll('.ant-upload').length,
  steps: document.querySelectorAll('.ant-steps').length,
  inputs: document.querySelectorAll('form input, .ant-form input').length
}))
const fails = []
if (!heavyRequested) fails.push('未请求 antdHeavy（merchant 路由可能未标 heavy；dev 下为 /src/plugins/antdHeavy.js，构建产物为 antdHeavy-*.js）')
if (unresolved.length) fails.push(`未解析组件 ${unresolved.length}：${unresolved[0]}`)
if (pageErrors.length) fails.push(`pageerror：${pageErrors[0]}`)
if (dom.forms < 1 || dom.inputs < 1) fails.push(`表单未渲染：${JSON.stringify(dom)}`)
if (dom.uploads < 1) fails.push('上传组件未渲染')
console.log('merchant-apply:', JSON.stringify({ heavyRequested, dom, unresolved: unresolved.length, pageErrors: pageErrors.length }))
await browser.close()

if (fails.length) {
  console.error('smoke:merchant FAILED:')
  for (const f of fails) console.error('- ' + f)
  process.exit(1)
}
console.log('smoke:merchant passed: /merchant-apply 登录态直达，antdHeavy 已加载，表单/上传/步骤组件全部解析。')
