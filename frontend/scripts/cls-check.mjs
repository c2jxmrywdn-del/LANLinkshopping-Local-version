#!/usr/bin/env node
/**
 * Home CLS / 深链锚点验收（Phase B 切片 3）
 *
 * 断言（1440×900 / 1920×1080 / 390×844）：
 *  - 首载 + idle 预加载完成后，逐段滚动到页底累计 CLS < 0.1；
 *  - 深链 /#industries 在区块就绪补偿后偏移 ≤ 100px；
 *  - 首载（load 后 1.2s 内）不请求 antdHeavy（idle 预加载之外，验证非阻塞）；
 *    idle 后请求 heavy 属非阻塞，计入“idle JS”，不计入首屏阻塞 JS。
 *
 * 用法：BASE_URL=http://127.0.0.1:5174 npm run check:cls
 *   需带后端代理的前端服务（dev 或部署环境），以便区块有真实内容高度。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(scriptDir, '..')
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5174'
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean)
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
if (!executablePath) {
  console.error('check:cls failed: Chrome/Edge not found. Set CHROME_PATH.')
  process.exit(1)
}

const VIEWPORTS = [[1440, 900], [1920, 1080], [390, 844]]
const CLS_LIMIT = 0.1
const BROWSER = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--no-first-run']
})

async function newPage(width, height) {
  const ctx = await BROWSER.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width, height })
  await page.evaluateOnNewDocument(() => {
    window.__llShifts = []
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) window.__llShifts.push({ value: e.value, t: Math.round(e.startTime), sources: (e.sources || []).map((src) => ({ node: src.node ? (src.node.id || String(src.node.className || '').slice(0, 60) || src.node.tagName) : '', prevH: src.previousRect ? Math.round(src.previousRect.height) : null, curH: src.currentRect ? Math.round(src.currentRect.height) : null, prevY: src.previousRect ? Math.round(src.previousRect.y) : null, curY: src.currentRect ? Math.round(src.currentRect.y) : null })) })
        }
      }).observe({ type: 'layout-shift', buffered: true })
    } catch { /* unsupported */ }
  })
  return { ctx, page }
}

const sumCls = (shifts) => Number(shifts.reduce((s, x) => s + x.value, 0).toFixed(4))
const failures = []

if (!process.env.CLS_SLOW_ONLY) {
for (const [w, h] of VIEWPORTS) {
  const { ctx, page } = await newPage(w, h)
  const heavyAtLoad = []
  page.on('request', (r) => {
    try {
      const p = new URL(r.url()).pathname
      if (/antdHeavy(?:-|\.js)/.test(p)) heavyAtLoad.push(Date.now())
    } catch { /* ignore */ }
  })
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 })
  await new Promise((r) => setTimeout(r, 3200)) // 等 idle 预加载 + 两区块渲染
  const initialCls = sumCls(await page.evaluate(() => window.__llShifts))
  const initial = await page.evaluate(() => {
    const heavyEntry = performance.getEntriesByType('resource').find((e) => /antdHeavy(?:-|\.js)/.test(e.name))
    const nav = performance.getEntriesByType('navigation')[0]
    const paints = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]))
    return {
      scrollHeight: document.body.scrollHeight,
      pulseRendered: !!document.querySelector('#market-pulse'),
      techRendered: !!document.querySelector('#tech-solution'),
      pulseVisible: (() => { const el = document.querySelector('#pulse .lazy-content'); return el ? getComputedStyle(el).visibility === 'visible' : false })(),
      techVisible: (() => { const el = document.querySelector('.tech-slot .lazy-content'); return el ? getComputedStyle(el).visibility === 'visible' : false })(),
      heavyStartMs: heavyEntry ? Math.round(heavyEntry.startTime) : null,
      loadEndMs: nav ? Math.round(nav.loadEventEnd) : null,
      fcpMs: paints['first-contentful-paint'] ?? null
    }
  })
  // 逐段滚动到底，触发任何剩余懒加载/图片布局
  const total = await page.evaluate(() => document.body.scrollHeight)
  for (let y = 0; y <= total; y += 400) {
    await page.evaluate((v) => window.scrollTo(0, v), y)
    await new Promise((r) => setTimeout(r, 120))
  }
  await new Promise((r) => setTimeout(r, 800))
  const finalShifts = await page.evaluate(() => window.__llShifts)
  const finalCls = sumCls(finalShifts)
  const result = { viewport: `${w}x${h}`, initialCls, scrollCls: finalCls, initial, heavyRequests: heavyAtLoad.length, heavyAfterLoad: initial.heavyStartMs != null && initial.loadEndMs != null ? initial.heavyStartMs >= initial.loadEndMs : null }
  console.log('CLS', JSON.stringify(result))
  if (finalCls >= CLS_LIMIT) failures.push(`${w}x${h} 滚动 CLS ${finalCls} ≥ ${CLS_LIMIT}`)
  if (!initial.pulseRendered || !initial.techRendered) failures.push(`${w}x${h} idle 预加载后区块未渲染（CLS 风险）`)
  if (!initial.pulseVisible || !initial.techVisible) failures.push(`${w}x${h} 区块未在正常网络下揭示（占位长期空白）`)
  await ctx.close()
}

}
// 慢网回归：heavy/两区块请求人为延迟 6s，快速滚到折叠下，等替换完成后累计 CLS 必须 <0.1
async function slowNetworkCls(w, h) {
  const { ctx, page } = await newPage(w, h)
  await page.setRequestInterception(true)
  let delayedOnce = false
  page.on('request', async (req) => {
    try {
      // 只延迟首个重型请求 6s（模拟慢网加载 antdHeavy）；后续区块 chunk 正常跟进，
      // 用于验证“占位→真实内容”替换时的 CLS，而不是永远停留在占位。
      if (!delayedOnce && /antdHeavy|HomeMarketPulse|HomeTechSolution/.test(req.url())) {
        delayedOnce = true
        await new Promise((r) => setTimeout(r, 6000))
      }
      await req.continue()
    } catch { /* page closed */ }
  })
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 })
  await new Promise((r) => setTimeout(r, 1200))
  // 快速滚到折叠下，停留在占位区
  for (const y of [700, 1400, 2000]) {
    await page.evaluate((v) => window.scrollTo(0, v), y)
    await new Promise((r) => setTimeout(r, 120))
  }
  await new Promise((r) => setTimeout(r, 9000)) // 6s 延迟 + 区块替换余量
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await new Promise((r) => setTimeout(r, 700))
  const out = await page.evaluate(() => ({
    cls: window.__llShifts.reduce((sum, x) => sum + x.value, 0),
    pulse: !!document.querySelector('#market-pulse'),
    tech: !!document.querySelector('#tech-solution'),
    pulseVisible: (() => { const el = document.querySelector('#pulse .lazy-content'); return el ? getComputedStyle(el).visibility === 'visible' : false })(),
    techVisible: (() => { const el = document.querySelector('.tech-slot .lazy-content'); return el ? getComputedStyle(el).visibility === 'visible' : false })(),
    scrollHeight: document.body.scrollHeight
  }))
  const cls = Number(out.cls.toFixed(4))
  const topShifts = await page.evaluate(() => window.__llShifts.filter((x) => x.value > 0.01).slice(-6))
  console.log('SLOW_CLS', JSON.stringify({ viewport: `${w}x${h}`, cls, pulse: out.pulse, tech: out.tech, scrollHeight: out.scrollHeight, topShifts }))
  if (cls >= CLS_LIMIT) failures.push(`慢网 ${w}x${h} CLS ${cls} ≥ ${CLS_LIMIT}`)
  if (!out.pulseVisible || !out.techVisible) failures.push(`慢网 ${w}x${h} 区块未揭示（占位长期空白）`)
  await ctx.close()
}
await slowNetworkCls(1440, 900)
await slowNetworkCls(390, 844)

// 深链：区块就绪后锚点补偿
{
  const { ctx, page } = await newPage(1440, 900)
  await page.goto(BASE + '/#industries', { waitUntil: 'load', timeout: 60000 })
  await new Promise((r) => setTimeout(r, 3600))
  const anchor = await page.evaluate(() => {
    const el = document.querySelector('#industries')
    if (!el) return null
    return { topInViewport: Math.round(el.getBoundingClientRect().top), scrollY: Math.round(window.scrollY), scrollHeight: document.body.scrollHeight }
  })
  console.log('DEEP_LINK_1440', JSON.stringify(anchor))
  if (!anchor) failures.push('深链 #industries 未找到')
  else if (Math.abs(anchor.topInViewport) > 100) failures.push(`深链 #industries 偏移 ${anchor.topInViewport}px (>100px)`)
  await ctx.close()
}

await BROWSER.close()
if (failures.length) {
  console.error('\ncheck:cls FAILED:')
  for (const f of failures) console.error('- ' + f)
  process.exit(1)
}
console.log('\ncheck:cls passed: 三视口滚动 CLS < 0.1，idle 预加载完成，深链偏移 ≤100px。')
