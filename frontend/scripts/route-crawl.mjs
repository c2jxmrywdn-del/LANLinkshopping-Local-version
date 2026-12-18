#!/usr/bin/env node
/**
 * 全公开路由白屏 + 首屏体积回归（antd 双档专项，2b）
 *
 * 断言：
 *  1) console 无 "Failed to resolve component" / "Failed to resolve directive"；
 *  2) 无 uncaught pageerror；正文非空（排除整页白屏）；
 *  3) shell-only 路由首次加载（不滚动）不得请求 antdHeavy-*.js；
 *  4) Home 首屏定义口径 JS（entry + antdShell + vue-vendor + Home route chunk）gzip ≤ 300 KiB；
 *     同时记录每条路由的“实际全部 JS 请求”gzip（含 SupportChat/heavy 等），便于如实披露。
 *
 * 登录态路由（cart/orders/admin/merchant…）无法匿名遍历：由 scripts/antd-usage-scan.mjs
 * 的静态组件闭包 + 路由分级兜底覆盖（报告中标注）。
 *
 * 用法：
 *   npm run build && npm run route:crawl
 *   CRAWL_BASE_URL=http://127.0.0.1:5174 CHROME_PATH=... npm run route:crawl   # 复用已在跑的服务
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(scriptDir, '..')
const PORT = 4176
const EXTERNAL_BASE = process.env.CRAWL_BASE_URL || ''
const BASE = EXTERNAL_BASE || `http://127.0.0.1:${PORT}`
const KB = 1024

const { HEAVY_ROUTE_NAMES } = await import(pathToFileURL(path.join(root, 'src/router/uiTiers.js')).href)
const heavySet = new Set(HEAVY_ROUTE_NAMES)

// ===== 静态防回归（P1）：merchant 路由（alias /merchant-apply）必须 heavy，MerchantApply 必须使用重型组件 =====
const staticFailures = []
const routerSource = fs.readFileSync(path.join(root, 'src/router/index.js'), 'utf8')
const merchantApplySource = fs.readFileSync(path.join(root, 'src/views/MerchantApply.vue'), 'utf8')
if (!heavySet.has('merchant')) staticFailures.push('merchant 路由未标记 heavy（登录态直达 /merchant-apply 会白屏）')
if (!/alias:\s*'\/merchant-apply'/.test(routerSource)) staticFailures.push('router 缺少 /merchant-apply alias')
for (const tag of ['<a-form', '<a-select', '<a-upload', '<a-steps']) {
  if (!merchantApplySource.includes(tag)) staticFailures.push(`MerchantApply.vue 缺少重型组件 ${tag}`)
}
if (staticFailures.length) {
  console.error('route:crawl static check FAILED:')
  for (const f of staticFailures) console.error('- ' + f)
  process.exit(1)
}
console.log('static: merchant heavy + MerchantApply heavy tags + /merchant-apply alias OK')

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean)
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
if (!executablePath) {
  console.error('route:crawl failed: Chrome/Edge not found. Set CHROME_PATH.')
  process.exit(1)
}

// name 必须与 router 命名一致；chunk 用于定义口径的首屏 JS 统计
const ROUTES = [
  { path: '/', name: 'home', chunk: /^Home-/, measure: true },
  { path: '/mall', name: 'mall', chunk: /^Mall-/, measure: true },
  { path: '/product/1400', name: 'product', chunk: /^ProductDetail-/, measure: true },
  { path: '/login', name: 'login', chunk: /^Login-/, measure: true },
  { path: '/register', name: 'register', chunk: /^Register-/, measure: false },
  { path: '/about', name: 'about', chunk: /^AboutUs-/, measure: false },
  { path: '/privacy/cookies', name: 'privacy-cookies', chunk: /^PrivacyCenter-/, measure: false },
  { path: '/legal/terms', name: 'legal-doc', chunk: /^LegalCenter-/, measure: false },
  { path: '/tech', name: 'tech', chunk: /^TechService-/, measure: false },
  { path: '/line-upgrade', name: 'line-upgrade', chunk: /^LineUpgrade-/, measure: false },
  { path: '/suppliers', name: 'suppliers', chunk: /^Suppliers-/, measure: false },
  { path: '/tech/experts', name: 'tech-experts', chunk: /^TechExperts-/, measure: false },
  { path: '/activity', name: 'activity', chunk: /^ActivityCenter-/, measure: false },
  { path: '/definitely-not-a-route', name: 'not-found', chunk: /^NotFound-/, measure: false }
]

const distAssets = path.join(root, 'dist/assets')
let entryName = null
if (!EXTERNAL_BASE) {
  const htmlPath = path.join(root, 'dist/index.html')
  if (!fs.existsSync(htmlPath)) {
    console.error('route:crawl failed: dist/index.html not found. Run `npm run build` first.')
    process.exit(1)
  }
  const html = fs.readFileSync(htmlPath, 'utf8')
  const m = html.match(/<script[^>]+src="[^"]*assets\/(index-[^"]+\.js)"/)
  if (!m) {
    console.error('route:crawl failed: entry script not found in dist/index.html')
    process.exit(1)
  }
  entryName = m[1]
}

function assetGzipBytes(pathname) {
  if (EXTERNAL_BASE) return null
  const name = path.basename(pathname || '')
  const raw = path.join(distAssets, name)
  if (!fs.existsSync(raw)) return null
  const gz = raw + '.gz'
  return fs.existsSync(gz) ? fs.statSync(gz).size : fs.statSync(raw).size
}

const k = (bytes) => (bytes == null ? null : Number((bytes / KB).toFixed(1)))

let preview = null

async function waitForHttp(url, timeoutMs = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url)
      if (r.ok) return true
    } catch {
      // not ready
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  return false
}

async function ensureServer() {
  if (EXTERNAL_BASE) {
    if (!(await waitForHttp(BASE, 5000))) {
      console.error(`route:crawl failed: CRAWL_BASE_URL not reachable: ${BASE}`)
      process.exit(1)
    }
    return
  }
  const viteBin = path.join(root, 'node_modules/vite/bin/vite.js')
  preview = spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort'], {
    cwd: root,
    stdio: 'ignore'
  })
  const ok = await waitForHttp(BASE)
  if (!ok) {
    console.error('route:crawl failed: vite preview did not become ready')
    preview.kill()
    process.exit(1)
  }
}

function cleanup() {
  if (preview && !preview.killed) preview.kill()
}

process.on('exit', cleanup)
process.on('SIGINT', () => { cleanup(); process.exit(130) })

await ensureServer()

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--no-first-run']
})

const failures = []
console.log(`route crawl -> ${BASE}`)
for (const route of ROUTES) {
  // 每条路由独立 Incognito context：避免浏览器缓存吞掉首载请求，影响网络断言
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  await page.setViewport({ width: 1440, height: 900 })
  const jsAssets = []
  const unresolved = []
  const pageErrors = []
  page.on('console', (msg) => {
    const text = msg.text()
    if (/Failed to resolve (component|directive)/i.test(text)) unresolved.push(text.slice(0, 180))
  })
  page.on('pageerror', (err) => pageErrors.push(String(err && err.message ? err.message : err).slice(0, 180)))
  page.on('request', (req) => {
    try {
      const u = new URL(req.url())
      if (u.pathname.startsWith('/assets/') && u.pathname.endsWith('.js')) jsAssets.push(u.pathname)
    } catch { /* ignore */ }
  })
  let httpStatus = 'n/a'
  try {
    const resp = await page.goto(BASE + route.path, { waitUntil: 'load', timeout: 30000 })
    httpStatus = resp ? resp.status() : 'n/a'
  } catch (e) {
    pageErrors.push('navigation: ' + String(e.message).slice(0, 160))
  }
  // 不滚动：只统计首次加载（Home 的两个重型区块在 80px rootMargin 外）
  await new Promise((r) => setTimeout(r, 2000))
  const pageMetrics = await page.evaluate(() => {
    const body = document.body && document.body.innerText ? document.body.innerText.trim().length : 0
    const heavyEntry = performance.getEntriesByType('resource').find((e) => /antdHeavy(?:-|\.js)/.test(e.name))
    const nav = performance.getEntriesByType('navigation')[0]
    return {
      body,
      heavyStartMs: heavyEntry ? Math.round(heavyEntry.startTime) : null,
      loadEndMs: nav ? Math.round(nav.loadEventEnd) : null
    }
  })
  const bodyLength = pageMetrics.body
  const assets = [...new Set(jsAssets)]
  const heavyRequested = assets.some((p) => /\/antdHeavy-/.test(p))
  const isShellOnly = !heavySet.has(route.name)
  // 切片 3 起 Home 在 mount 后 idle 预加载 heavy 以消除 CLS：
  // “shell-only 首载不得请求 heavy”按【阻塞口径】判定——load 事件前发起的请求才算阻塞；
  // load 之后由 requestIdleCallback 触发的 heavy 属非阻塞 idle JS（不计入 defined 首屏 JS）。
  const blockingHeavy = heavyRequested && (
    pageMetrics.heavyStartMs == null || pageMetrics.loadEndMs == null
      ? true
      : pageMetrics.heavyStartMs < pageMetrics.loadEndMs
  )
  if (isShellOnly && blockingHeavy) {
    failures.push(`${route.path} (${route.name}) 为 shell-only，但在 load 前（阻塞阶段）请求了 antdHeavy`)
  }

  let sizeInfo = null
  if (route.measure && !EXTERNAL_BASE) {
    const shell = assets.find((p) => /\/antdShell-/.test(p))
    const vendor = assets.find((p) => /\/vue-vendor-/.test(p))
    const routeChunk = assets.find((p) => route.chunk && route.chunk.test(path.basename(p)))
    const entryBytes = assetGzipBytes('/assets/' + entryName)
    const shellBytes = shell ? assetGzipBytes(shell) : null
    const vendorBytes = vendor ? assetGzipBytes(vendor) : null
    const routeBytes = routeChunk ? assetGzipBytes(routeChunk) : null
    const defined = (entryBytes || 0) + (shellBytes || 0) + (vendorBytes || 0) + (routeBytes || 0)
    const actual = assets.reduce((sum, p) => sum + (assetGzipBytes(p) || 0), 0)
    sizeInfo = { entry: k(entryBytes), shell: k(shellBytes), vendor: k(vendorBytes), route: k(routeBytes), defined: k(defined), actual: k(actual), routeChunk: routeChunk ? path.basename(routeChunk) : null }
    if (route.name === 'home' && defined > 300 * KB) {
      failures.push(`Home 首屏定义口径 JS ${k(defined)} KiB > 300 KiB`)
    }
  }

  const pass = unresolved.length === 0 && pageErrors.length === 0 && bodyLength > 20 && !(isShellOnly && blockingHeavy) && (!sizeInfo || route.name !== 'home' || sizeInfo.defined <= 300)
  if (!pass) {
    failures.push(`${route.path}: unresolved=${unresolved.length} pageErrors=${pageErrors.length} bodyLen=${bodyLength} heavy=${heavyRequested} blockingHeavy=${blockingHeavy}`)
    if (unresolved.length) failures.push(`  unresolved sample: ${unresolved[0]}`)
    if (pageErrors.length) failures.push(`  pageerror: ${pageErrors[0]}`)
  }
  const heavyState = heavyRequested ? (blockingHeavy ? 'Y-blocking' : 'Y-idle') : 'N'
  const sizeText = sizeInfo
    ? ` tier=${isShellOnly ? 'shell' : 'heavy'} heavyReq=${heavyState} defined=${sizeInfo.defined}KiB(entry=${sizeInfo.entry},shell=${sizeInfo.shell},vendor=${sizeInfo.vendor},route=${sizeInfo.route}) actualAll=${sizeInfo.actual}KiB`
    : ` tier=${isShellOnly ? 'shell' : 'heavy'} heavyReq=${heavyState}`
  console.log(`${pass ? 'PASS' : 'FAIL'} ${route.path.padEnd(26)} http=${httpStatus} body=${bodyLength} unresolved=${unresolved.length} pageErrors=${pageErrors.length}${sizeText}`)
  await context.close()
}

await browser.close()
cleanup()

if (failures.length) {
  console.error('\nroute:crawl FAILED:')
  for (const f of failures) console.error('- ' + f)
  process.exit(1)
}
console.log('\nroute:crawl passed: 0 unresolved component, 0 pageerror, shell-only 无阻塞 heavy（load 后 idle 预加载允许）, Home defined JS ≤ 300 KiB.')
console.log('note: actualAll 含 SupportChat/懒加载图标等真实首载 JS；登录态路由由 antd-usage-scan 静态覆盖。')
