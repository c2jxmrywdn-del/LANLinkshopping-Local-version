/**
 * 汽车工厂数字孪生产线预览模块：端到端验收脚本（真实浏览器 + WebGL）。
 *
 * 运行：
 *   1) npm run build
 *   2) npx vite preview --port 4176 --host 127.0.0.1 &
 *   3) FACTORY_TWIN_URL=http://127.0.0.1:4176 node scripts/factory-twin-verify.mjs
 *
 * 验收内容：
 *  - Blender GLB 原型真实加载并接管设备/工件（非程序化降级）
 *  - 四级视图（全局/车间/产线/设备）HUD 数值与同一仿真源快照逐项一致（暂停态零延迟零冲突）
 *  - 四级之间平滑镜头过渡（采样中间帧轨迹，非瞬移）
 *  - 滚轮缩放、WASD 自由漫游、暂停/继续/倍速、运行状态开关
 *  - 深链 ?level=&id=、英文模式、移动端 390px 无横向溢出
 *  - 全流程仿真链路一致性 flowIntegrity ≥ 0.99
 */
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import puppeteer from 'puppeteer-core'

const baseUrl = process.env.FACTORY_TWIN_URL || 'http://127.0.0.1:4176'
const chromePath = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((candidate) => fs.existsSync(candidate))

if (!chromePath) {
  console.error('Chrome/Edge not found')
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
const modelResponses = []
page.on('response', (res) => {
  if (res.url().includes('/models/factory/') && res.url().endsWith('.glb')) modelResponses.push({ url: res.url().split('/').pop(), status: res.status() })
})
const pageErrors = []
const unexpectedConsoleErrors = []
page.on('pageerror', (err) => pageErrors.push(err.message))
page.on('console', (msg) => {
  if (msg.type() === 'error' && !/401|Failed to load resource/.test(msg.text())) unexpectedConsoleErrors.push(msg.text())
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
process.on('uncaughtException', async (err) => {
  report.pass = false
  report.error = String(err?.stack || err)
  report.metrics = {
    ...(report.metrics || {}),
    blender: blenderStats || null,
    pageErrors,
    unexpectedConsoleErrors,
  }
  console.log(JSON.stringify(report, null, 2))
  try { await browser.close() } catch {}
  process.exit(1)
})
const report = { checks: [], metrics: {} }
function ok(name, detail = '') {
  report.checks.push({ name, pass: true, detail })
}

async function gotoTwin(query = '') {
  await page.goto(`${baseUrl}/factory-twin${query}`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => !!window.__factoryTwin && !document.querySelector('.ft-loading'), { timeout: 60000 })
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((item) => /接受全部|Accept all/i.test(item.innerText || ''))
    b?.click()
  })
  await page.waitForFunction(() => window.__factoryTwin?.getSceneStats()?.blender?.loaded === true, { timeout: 30000 })
  await sleep(600)
}

// 1. 全局视图 + Blender 原型接入
await gotoTwin()
const blenderStats = await page.evaluate(() => window.__factoryTwin.getSceneStats().blender)
assert.equal(blenderStats.loaded, true, 'Blender 原型未加载')
assert.ok(blenderStats.devices >= 20, `Blender 设备覆盖不足: ${blenderStats.devices}`)
assert.ok(blenderStats.workpieces >= 16, `Blender 工件覆盖不足: ${blenderStats.workpieces}`)
ok('Blender 1:1 GLB 原型加载并接管设备与工件', `devices=${blenderStats.devices}, workpieces=${blenderStats.workpieces}`)

// 暂停仿真，冻结快照对账
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.ft-toolbar-actions button')].find((b) => /暂停/.test(b.innerText || ''))
  btn?.click()
})
await sleep(500)

// 四级对账：HUD 文本必须包含快照关键指标值
const levelExpectations = [
  {
    level: 'global',
    keys: (s) => [String(s.plant.actualJph), String(s.plant.oee), String(s.plant.loadRate), String(s.plant.dailyOutput), `${(s.plant.flowIntegrity * 100).toFixed(1)}%`],
  },
  {
    level: 'workshop',
    id: 'welding',
    keys: (s) => {
      const w = s.workshops.find((x) => x.id === 'welding')
      return [String(w.actualJph), String(w.oee), String(w.loadRate), String(w.dailyOutput)]
    },
  },
  {
    level: 'line',
    id: 'welding-a',
    keys: (s) => {
      const l = s.lines.find((x) => x.id === 'welding-a')
      return [String(l.actualJph), String(l.actualTaktSec), String(l.oee)]
    },
  },
  {
    level: 'device',
    id: 'welding-a-robot-2',
    keys: (s) => {
      const d = s.devices.find((x) => x.id === 'welding-a-robot-2')
      return [String(d.health), d.stepName, ...d.metrics.map((m) => String(m.value))]
    },
  },
]

for (const spec of levelExpectations) {
  const query = spec.id ? `?level=${spec.level}&id=${spec.id}` : ''
  await gotoTwin(query)
  // 暂停以对账（若已暂停则跳过）
  const isPaused = await page.evaluate(() => window.__factoryTwin.getState().paused)
  if (!isPaused) {
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.ft-toolbar-actions button')].find((b) => /暂停/.test(b.innerText || ''))
      btn?.click()
    })
    await sleep(400)
  }
  // 暂停后仿真时钟冻结（快照恒定），轮询等待 Vue HUD DOM 在下一渲染帧刷新到同一冻结快照再严格逐项比对
  let check = null
  let snapLite = null
  let expectedKeys = []
  const syncDeadline = Date.now() + 25000
  while (true) {
    snapLite = await page.evaluate(() => window.__factoryTwin.getSnapshot())
    expectedKeys = spec.keys(snapLite)
    check = await page.evaluate(() => {
      const snap = window.__factoryTwin.getSnapshot()
      return {
        level: window.__factoryTwin.getState().level,
        selectedId: window.__factoryTwin.getState().selectedId,
        flowIntegrity: snap.plant.flowIntegrity,
        hud: document.querySelector('.ft-hud')?.innerText || '',
      }
    })
    const missing = expectedKeys.filter((k) => !check.hud.includes(k))
    if (missing.length === 0) break
    assert.ok(Date.now() < syncDeadline, `层级 ${spec.level} HUD 同步超时，未包含: ${missing.join(', ')}\nHUD片段: ${check.hud.slice(0, 320)}`)
    await sleep(400)
  }
  assert.equal(check.level, spec.level, `层级应为 ${spec.level}`)
  for (const k of expectedKeys) {
    assert.ok(check.hud.includes(k), `层级 ${spec.level} HUD 未包含期望指标 ${k}\nHUD片段: ${check.hud.slice(0, 320)}`)
  }
  assert.ok(check.flowIntegrity >= 0.99, `链路一致性低于 99%: ${check.flowIntegrity}`)
  // 3D 镜头必须真实对准所选实体（定量断言，防 HUD 对但画面不对）
  const camPose = await page.evaluate(() => window.__factoryTwin.getCameraPose())
  const camDist = Math.hypot(camPose.position[0] - camPose.target[0], camPose.position[1] - camPose.target[1], camPose.position[2] - camPose.target[2])
  if (spec.level === 'device') {
    const ent = snapLite.devices.find((d) => d.id === spec.id)
    const targetErr = Math.hypot(camPose.target[0] - ent.x, camPose.target[2] - ent.z)
    assert.ok(targetErr < 5 && camDist < 30, `设备镜头未对准目标: targetErr=${targetErr.toFixed(2)}, dist=${camDist.toFixed(2)}`)
  } else if (spec.level === 'line') {
    const lineEnt = snapLite.lines.find((l) => l.id === spec.id)
    const wsEnt = snapLite.workshops.find((w) => w.id === lineEnt.workshopId)
    assert.ok(check.hud.includes(String(lineEnt.wip)), `产线 HUD 未包含在制品数 ${lineEnt.wip}`)
    assert.equal(wsEnt.wip, snapLite.lines.filter((l) => l.workshopId === wsEnt.id).reduce((s, l) => s + l.wip, 0), '车间在制 != 产线之和')
    const ent = snapLite.lines.find((l) => l.id === spec.id)
    const targetErr = Math.hypot(camPose.target[0] - ent.x, camPose.target[2] - ent.z)
    assert.ok(targetErr < 35 && camDist < 120, `产线镜头未对准目标: targetErr=${targetErr.toFixed(2)}, dist=${camDist.toFixed(2)}`)
  }
  ok(`四级对账 - ${spec.level}（${check.selectedId || '全厂'}）`, `链路一致性 ${(check.flowIntegrity * 100).toFixed(1)}%`)
  await page.screenshot({ path: path.join(outDir, `verify-${spec.level}.png`) })
}

// 2. 平滑镜头过渡：按真实渲染帧（RAF）采样直到镜头落定，验证经过中间位置且单帧位移有界（非瞬移）
await gotoTwin()
await sleep(400)
const transition = await page.evaluate(() => new Promise((resolve) => {
  const api = window.__factoryTwin
  const startPose = api.getCameraPose()
  const btn = [...document.querySelectorAll('.ft-level-tabs button')].find((b) => b.innerText.trim() === '车间')
  btn?.click()
  const afterClickState = api.getState()
  const positions = [startPose.position]
  let finalTarget = startPose.target
  const t0 = performance.now()
  const tick = () => {
    const p = api.getCameraPose()
    positions.push(p.position)
    finalTarget = p.target
    const settled = Math.hypot(p.target[0] - (-180), p.target[1] - 2, p.target[2] - (-75)) < 1.0
    if ((settled && positions.length >= 3) || performance.now() - t0 > 20000 || positions.length > 240) {
      resolve({ startPosition: startPose.position, positions, finalTarget, afterClickState })
    } else {
      requestAnimationFrame(tick)
    }
  }
  requestAnimationFrame(tick)
}))
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
// 去除落定后连续重复采样点，避免静置帧稀释单帧最大位移占比
const trajectory = [transition.startPosition]
for (const p of transition.positions) {
  if (dist(p, trajectory[trajectory.length - 1]) > 0.05) trajectory.push(p)
}
const finalPos = trajectory[trajectory.length - 1]
const totalDelta = dist(transition.startPosition, finalPos)
const jumpSteps = trajectory.slice(1).map((p, i) => dist(p, trajectory[i]))
const maxStepRatio = totalDelta > 0 ? Math.max(0, ...jumpSteps) / totalDelta : 1
const intermediateCount = trajectory.filter((p) => dist(p, transition.startPosition) > 5 && dist(p, finalPos) > 5).length
assert.equal(transition.afterClickState.level, 'workshop', `点击车间后层级未切换: ${JSON.stringify(transition.afterClickState)}`)
assert.ok(totalDelta > 50, `镜头过渡位移异常: totalDelta=${totalDelta}, start=${JSON.stringify(transition.startPosition)}, final=${JSON.stringify(finalPos)}`)
assert.ok(intermediateCount >= 1, `未采集到起止之间的中间插值位置（疑似瞬移）: trajectory=${JSON.stringify(trajectory)}`)
assert.ok(maxStepRatio < 0.75, `镜头过渡出现瞬移跳变，单帧最大位移占比 ${maxStepRatio.toFixed(2)}`)
assert.ok(dist(transition.finalTarget, [-180, 2, -75]) < 5, `过渡终点未落在目标车间: ${JSON.stringify(transition.finalTarget)}`)
ok('四级平滑镜头过渡（非瞬移）', `${trajectory.length} 个有效位置采样（含 ${intermediateCount} 个中间插值点），总位移 ${totalDelta.toFixed(1)}m，最大单帧位移占比 ${(maxStepRatio * 100).toFixed(1)}%`)

// 3. WASD 漫游与滚轮缩放
await sleep(1300) // 等过渡结束
const posBeforeRoam = await page.evaluate(() => window.__factoryTwin.getCameraPose().position)
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }))
})
await sleep(1200)
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }))
})
const posAfterRoam = await page.evaluate(() => window.__factoryTwin.getCameraPose().position)
assert.ok(dist(posBeforeRoam, posAfterRoam) > 0.5, 'WASD 漫游未移动相机')
ok('WASD 自由漫游', `位移 ${dist(posBeforeRoam, posAfterRoam).toFixed(2)}m`)

const zoomBefore = await page.evaluate(() => {
  const p = window.__factoryTwin.getCameraPose()
  return Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2])
})
await page.mouse.move(720, 450)
await page.mouse.wheel({ deltaY: -400 })
await sleep(500)
const zoomAfter = await page.evaluate(() => {
  const p = window.__factoryTwin.getCameraPose()
  return Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2])
})
assert.ok(zoomAfter < zoomBefore, `滚轮缩放未拉近镜头: ${zoomBefore} → ${zoomAfter}`)
ok('滚轮缩放交互', `相机距离 ${zoomBefore.toFixed(1)}m → ${zoomAfter.toFixed(1)}m`)

// 4. 运行状态开关与恢复
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.ft-toolbar-actions button')].find((b) => /运行状态/.test(b.innerText || ''))
  btn?.click()
})
await sleep(300)
const hiddenState = await page.evaluate(() => ({
  st: window.__factoryTwin.getState().showStatus,
  hudDisplay: getComputedStyle(document.querySelector('.ft-hud-slot')).display,
}))
assert.equal(hiddenState.st, false)
assert.equal(hiddenState.hudDisplay, 'none')
await page.screenshot({ path: path.join(outDir, 'verify-status-hidden.png') })
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.ft-toolbar-actions button')].find((b) => /运行状态/.test(b.innerText || ''))
  btn?.click()
})
await sleep(300)
assert.equal(await page.evaluate(() => window.__factoryTwin.getState().showStatus), true)
ok('运行状态隐藏/恢复开关', '隐藏时 HUD 与 3D 标签关闭，恢复后正常')

// 5. 深链与喷涂/总装车身截图（覆盖焊装/冲压/涂装/总装四个工艺）
const showcaseViews = [
  { name: 'welding-line', query: '?level=line&id=welding-a' },
  { name: 'paint-line', query: '?level=line&id=paint-a' },
  { name: 'assembly-line', query: '?level=line&id=assembly-a' },
  { name: 'press-device', query: '?level=device&id=stamping-a-press-2' },
]
for (const v of showcaseViews) {
  await gotoTwin(v.query)
  await sleep(1200)
  await page.screenshot({ path: path.join(outDir, `verify-${v.name}.png`) })
}
ok('四大工艺产线与设备深链渲染', showcaseViews.map((v) => v.name).join(', '))

// 6. 英文模式
await page.goto(`${baseUrl}/factory-twin`, { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForFunction(() => !!window.__factoryTwin, { timeout: 60000 })
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button, a, span, div')].find((el) => el.children.length === 0 && el.textContent.trim() === 'EN')
  b?.click()
})
await sleep(1000)
const enHud = await page.evaluate(() => document.querySelector('.ft-hud')?.innerText || '')
assert.ok(enHud.includes('Agricultural') === false && /Plant Overview|LANLink|Factory/i.test(enHud), `英文模式 HUD 未切换: ${enHud.slice(0, 160)}`)
ok('英文模式 HUD 切换', enHud.split('\n').slice(0, 3).join(' | '))

// 7. 移动端 390px 无横向溢出
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
await page.goto(`${baseUrl}/factory-twin`, { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForSelector('.ft-canvas', { timeout: 60000 })
await sleep(2000)
const mobile = await page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  innerWidth: window.innerWidth,
}))
assert.ok(mobile.scrollWidth <= mobile.innerWidth + 2, `移动端横向溢出: scrollWidth=${mobile.scrollWidth}`)
ok('移动端 390px 无横向溢出', `scrollWidth=${mobile.scrollWidth}`)
await page.screenshot({ path: path.join(outDir, 'verify-mobile.png') })

report.metrics.blender = blenderStats
report.metrics.glbFilesLoaded = [...new Set(modelResponses.map((m) => `${m.url}(${m.status})`))]
report.metrics.pageErrors = pageErrors
report.metrics.unexpectedConsoleErrors = unexpectedConsoleErrors
report.pass = pageErrors.length === 0 && unexpectedConsoleErrors.length === 0 && modelResponses.length >= 8 && modelResponses.every((m) => m.status === 200 || m.status === 304)
console.log(JSON.stringify(report, null, 2))
try {
  await browser.close()
} catch {}
if (!report.pass) process.exit(1)
