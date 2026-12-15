#!/usr/bin/env node
/**
 * 响应式验收（Phase B 切片 3）
 *
 * 视口：360 / 390 / 768 / 1024 / 1440
 * 页面：
 *  - 公开：/、/mall、/product/1400
 *  - 买家（演示 13900000001）：/cart、/checkout、/orders
 *  - 运营（演示 13800000000）：/admin/products、/admin/merchants、/admin/payments、/admin/settlement
 *
 * 断言：
 *  - documentElement.scrollWidth <= innerWidth + 1（无页面级横向溢出；表格自身横向滚动不算）
 *  - 0 "Failed to resolve component"、0 pageerror
 *  - 登录态页面不被重定向到 /login
 *  - ≤390 宽且有移动卡片数据时，卡片操作按钮（.ll-touch/卡片内 .ant-btn）高度 ≥44px
 *
 * 用法：BASE_URL=http://127.0.0.1:5174 npm run check:responsive
 *  需带后端代理的前端服务 + 演示数据；仅在本地/测试环境运行。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5174'
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean)
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
if (!executablePath) {
  console.error('check:responsive failed: Chrome/Edge not found. Set CHROME_PATH.')
  process.exit(1)
}

const WIDTHS = [360, 390, 768, 1024, 1440]
const PUBLIC = ['/', '/mall', '/product/1400']
const BUYER = ['/cart', '/checkout', '/orders']
const ADMIN = ['/admin/products', '/admin/merchants', '/admin/payments', '/admin/settlement']

const browser = await puppeteer.launch({ executablePath, headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--no-first-run', '--hide-scrollbars'] })
const failures = []

async function newContextWithLogin(phone, password) {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 })
  const res = await page.evaluate(async ({ phone, password }) => {
    const r = await fetch('/api/auth/login', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, password })
    })
    let body = null
    try { body = await r.json() } catch { /* ignore */ }
    return { status: r.status, body }
  }, { phone, password })
  if (res.status !== 200 || !res.body || res.body.code !== 200) {
    console.error('login failed', phone, JSON.stringify(res).slice(0, 200))
    await ctx.close()
    return null
  }
  await page.evaluate((user) => {
    try { localStorage.setItem('ll_user', JSON.stringify(user)) } catch { /* ignore */ }
  }, res.body.data)
  await page.close()
  return ctx
}

async function checkPage(ctx, label, route, width) {
  const page = await ctx.newPage()
  await page.setViewport({ width, height: width <= 390 ? 844 : 900 })
  const unresolved = []
  const pageErrors = []
  page.on('console', (m) => { if (/Failed to resolve component/i.test(m.text())) unresolved.push(m.text().slice(0, 140)) })
  page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 140)))
  let http = 'n/a'
  try {
    const resp = await page.goto(BASE + route, { waitUntil: 'load', timeout: 45000 })
    http = resp ? resp.status() : 'n/a'
  } catch (e) {
    pageErrors.push('navigation: ' + String(e.message).slice(0, 120))
  }
  await new Promise((r) => setTimeout(r, 1800))
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement
    const innerWidth = window.innerWidth
    const scrollWidth = Math.max(doc.scrollWidth, document.body ? document.body.scrollWidth : 0)
    const mobileCards = document.querySelectorAll('.cart-mobile-item, .order-card').length
    const touchTargets = [...document.querySelectorAll('.ll-touch, .cart-mobile-item .ant-btn, .cart-mobile-item .ll-touch-check, .order-card .ant-btn')]
      .filter((el) => {
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
    const smallTouches = touchTargets.filter((el) => el.getBoundingClientRect().height < 43.5).length
    return { path: location.pathname, innerWidth, scrollWidth, mobileCards, touchTargets: touchTargets.length, smallTouches }
  })
  const overflow = metrics.scrollWidth > metrics.innerWidth + 1
  const loginRedirect = route !== '/login' && metrics.path === '/login'
  const touchBad = width <= 390 && metrics.mobileCards > 0 && metrics.smallTouches > 0
  const pass = !overflow && unresolved.length === 0 && pageErrors.length === 0 && !loginRedirect && !touchBad
  if (!pass) {
    failures.push(`${label} ${route} @${width}: overflow=${overflow}(${metrics.scrollWidth}/${metrics.innerWidth}) unresolved=${unresolved.length} pageErrors=${pageErrors.length} loginRedirect=${loginRedirect} smallTouches=${metrics.smallTouches}`)
    if (unresolved.length) failures.push('  unresolved: ' + unresolved[0])
    if (pageErrors.length) failures.push('  pageerror: ' + pageErrors[0])
  }
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label.padEnd(7)} ${route.padEnd(20)} w=${String(width).padEnd(4)} scroll=${metrics.scrollWidth}/${metrics.innerWidth} cards=${metrics.mobileCards} touch=${metrics.touchTargets - metrics.smallTouches}/${metrics.touchTargets}`)
  await page.close()
}

// 公开页面（无登录）
{
  const ctx = await browser.createBrowserContext()
  for (const width of WIDTHS) for (const route of PUBLIC) await checkPage(ctx, 'public', route, width)
  await ctx.close()
}

const buyerCtx = await newContextWithLogin('13900000001', '123456')
if (!buyerCtx) {
  failures.push('演示买家登录失败（演示数据未开启？）')
} else {
  for (const width of WIDTHS) for (const route of BUYER) await checkPage(buyerCtx, 'buyer', route, width)
  await buyerCtx.close()
}

// 移动购物车卡片：拦截 /api/cart/list 注入 1 条演示数据（只读 mock，不写库）
{
  const ctx = await newContextWithLogin('13900000001', '123456')
  if (ctx) {
    const mockItem = {
      cartId: 9000001, prodId: 1400, merId: 1, title: '热轧带肋钢筋 HRB400E Φ22mm（移动卡片验证）',
      coverUrl: '/products/1400.webp', price: 3340, quantity: 2, stock: 100, subtotal: 6680, checked: 1
    }
    for (const width of [360, 390]) {
      const page = await ctx.newPage()
      await page.setViewport({ width, height: 844 })
      await page.setRequestInterception(true)
      page.on('request', async (req) => {
        try {
          if (req.url().includes('/api/cart/list')) {
            await req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 200, message: 'ok', data: [mockItem] }) })
          } else {
            await req.continue()
          }
        } catch { /* ignore */ }
      })
      await page.goto(BASE + '/cart', { waitUntil: 'load', timeout: 45000 })
      await new Promise((r) => setTimeout(r, 1800))
      const m = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.cart-mobile-item')]
        const touch = [...document.querySelectorAll('.cart-mobile-item .ant-btn, .cart-mobile-item .ll-touch-check, .cart-mobile-item .ant-input-number')]
        return {
          cards: cards.length,
          touch: touch.length,
          small: touch.filter((el) => el.getBoundingClientRect().height < 43.5).length,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          tableVisible: !!document.querySelector('.ant-table')
        }
      })
      const pass = m.cards >= 1 && m.touch > 0 && m.small === 0 && m.scrollWidth <= m.innerWidth + 1 && !m.tableVisible
      if (!pass) failures.push(`mock-cart @${width}: ${JSON.stringify(m)}`)
      console.log(`${pass ? 'PASS' : 'FAIL'} mock-cart /cart @${width} cards=${m.cards} touch=${m.touch - m.small}/${m.touch} tableVisible=${m.tableVisible}`)
      await page.close()
    }
    await ctx.close()
  }
}

const adminCtx = await newContextWithLogin('13800000000', '123456')
if (!adminCtx) {
  failures.push('演示运营登录失败（演示数据未开启？）')
} else {
  for (const width of WIDTHS) for (const route of ADMIN) await checkPage(adminCtx, 'admin', route, width)
  await adminCtx.close()
}

await browser.close()
if (failures.length) {
  console.error('\ncheck:responsive FAILED:')
  for (const f of failures) console.error('- ' + f)
  process.exit(1)
}
console.log('\ncheck:responsive passed: 5 视口 × 10 页面无横向溢出/未解析组件/pageerror；移动卡片触控 ≥44px。')
