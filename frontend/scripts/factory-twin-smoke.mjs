import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const baseUrl = process.env.FACTORY_TWIN_URL || 'http://127.0.0.1:5174/factory-twin'
const chromePath = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((candidate) => fs.existsSync(candidate))

if (!chromePath) {
  console.error('Chrome/Edge not found; set CHROME_PATH')
  process.exit(1)
}

const outDir = process.env.FACTORY_TWIN_SHOTS || path.resolve('factory-twin-shots')
fs.mkdirSync(outDir, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1440,900',
  ],
})

const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
const errors = []
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
})
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))

await page.goto(baseUrl, { waitUntil: 'networkidle2', timeout: 90000 })
await page.waitForSelector('.ft-shell', { timeout: 30000 })
await page.waitForSelector('.ft-canvas', { timeout: 45000 })
await page.evaluate(() => {
  const button = [...document.querySelectorAll('button')]
    .find((item) => /接受全部|Accept all/i.test(item.innerText || ''))
  button?.click()
})
await new Promise((resolve) => setTimeout(resolve, 6000))

const globalState = await page.evaluate(() => ({
  title: document.title,
  canvas: !!document.querySelector('.ft-canvas'),
  loading: !!document.querySelector('.ft-loading'),
  webglError: !!document.querySelector('.ft-fallback'),
  hudText: document.querySelector('.ft-hud')?.innerText?.slice(0, 600) || '',
  toolbarText: document.querySelector('.ft-toolbar')?.innerText?.replace(/\s+/g, ' ').trim() || '',
  stats: document.querySelector('.ft-side-status')?.innerText?.replace(/\s+/g, ' ').trim() || '',
}))

await page.screenshot({ path: path.join(outDir, 'factory-twin-global.png'), fullPage: false })

let statusToggleState = null
const statusButton = await page.evaluateHandle(() => [...document.querySelectorAll('.ft-toolbar-actions button')]
  .find((item) => /运行状态|Status/.test(item.innerText || '')))
if (statusButton && statusButton.asElement()) {
  await statusButton.asElement().click()
  await new Promise((resolve) => setTimeout(resolve, 350))
  statusToggleState = await page.evaluate(() => ({
    hudDisplay: getComputedStyle(document.querySelector('.ft-hud-slot')).display,
    sideDisplay: getComputedStyle(document.querySelector('.ft-side-status')).display,
    visibleLabels: [...document.querySelectorAll('.ft-label')]
      .filter((el) => getComputedStyle(el).display !== 'none').length,
  }))
  await statusButton.asElement().click()
  await new Promise((resolve) => setTimeout(resolve, 350))
}

const workshopButton = await page.$('.ft-workshop-card')
if (workshopButton) {
  await workshopButton.click()
  await new Promise((resolve) => setTimeout(resolve, 1800))
  await page.screenshot({ path: path.join(outDir, 'factory-twin-workshop.png'), fullPage: false })
}

const lineButton = await page.$('.ft-line-card')
if (lineButton) {
  await lineButton.click()
  await new Promise((resolve) => setTimeout(resolve, 1800))
  await page.screenshot({ path: path.join(outDir, 'factory-twin-line.png'), fullPage: false })
}

const deviceButton = await page.$('.ft-device-row')
if (deviceButton) {
  await deviceButton.click()
  await new Promise((resolve) => setTimeout(resolve, 1800))
  await page.screenshot({ path: path.join(outDir, 'factory-twin-device.png'), fullPage: false })
}

const finalState = await page.evaluate(() => ({
  breadcrumb: document.querySelector('.ft-breadcrumb')?.innerText?.replace(/\s+/g, ' ').trim() || '',
  hudTitle: document.querySelector('.ft-hud h2')?.innerText || '',
  bodyHasThink: document.body.innerText.includes('[think]'),
  deviceRows: document.querySelectorAll('.ft-device-row').length,
  lineCards: document.querySelectorAll('.ft-line-card').length,
  workshopCards: document.querySelectorAll('.ft-workshop-card').length,
  canvasSize: (() => {
    const canvas = document.querySelector('.ft-canvas')
    return canvas ? { width: canvas.width, height: canvas.height } : null
  })(),
}))

let scenarioState = null
if (process.env.FACTORY_TWIN_CHECK_SCENARIO !== '0') {
  const scenarioUrl = new URL('/scenario', baseUrl).toString()
  await page.goto(scenarioUrl, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForSelector('.hts-preview', { timeout: 30000 })
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('button')]
      .find((item) => /接受全部|Accept all/i.test(item.innerText || ''))
    button?.click()
  })
  await new Promise((resolve) => setTimeout(resolve, 4500))
  await page.evaluate(() => {
    document.querySelector('.hts-preview')?.scrollIntoView({ block: 'center' })
  })
  await new Promise((resolve) => setTimeout(resolve, 1200))
  scenarioState = await page.evaluate(() => ({
    hasTwinShell: !!document.querySelector('.hts-preview .ft-shell'),
    hasTwinCanvas: !!document.querySelector('.hts-preview .ft-canvas'),
    oldCssStage: !!document.querySelector('.plp-mod, .plp-stack, .plp-world'),
    badge: document.querySelector('.hts-demo-badge')?.innerText || '',
    previewText: document.querySelector('.hts-preview')?.innerText?.replace(/\s+/g, ' ').slice(0, 260) || '',
  }))
  await page.screenshot({ path: path.join(outDir, 'scenario-preview.png'), fullPage: false })
}

let deepLinkState = null
if (process.env.FACTORY_TWIN_CHECK_DEEPLINK !== '0') {
  const deepUrl = new URL('/factory-twin?level=line&id=stamping-a', baseUrl).toString()
  await page.goto(deepUrl, { waitUntil: 'networkidle2', timeout: 90000 })
  await page.waitForSelector('.ft-canvas', { timeout: 45000 })
  await new Promise((resolve) => setTimeout(resolve, 3000))
  deepLinkState = await page.evaluate(() => ({
    breadcrumb: document.querySelector('.ft-breadcrumb')?.innerText?.replace(/\s+/g, ' ').trim() || '',
    hudTitle: document.querySelector('.ft-hud h2')?.innerText || '',
    activeTab: document.querySelector('.ft-level-tabs button.active')?.innerText || '',
  }))
}

console.log(JSON.stringify({ globalState, statusToggleState, finalState, scenarioState, deepLinkState, errors }, null, 2))
await browser.close()
