#!/usr/bin/env node
/**
 * antd 双档使用扫描（只读白屏防护门禁）
 *
 * 校验：
 *  1) 所有 .vue 模板里的 <a-*> 标签，必须能在 plugins/antdShell.js 或 plugins/antdHeavy.js
 *     的注册表中找到对应 PascalCase 注册名（缺失 = 运行期 Failed to resolve component = 白屏/空块）；
 *  2) shell 与 heavy 不得重复注册同一符号；
 *  3) router 中每个命名路由必须登记进 router/uiTiers.js 的 HEAVY_ROUTE_NAMES（新增路由强制人工分级）。
 *
 * 输出：组件 → 分档 → 使用次数/文件数（+ 示例文件），以及本地/命令式 import 清单（无需全局注册）。
 * 用法：npm run antd:scan
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(scriptDir, '..')
const srcRoot = path.join(root, 'src')

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.name.endsWith('.vue')) out.push(full)
  }
  return out
}

function readRegistryKeys(file, anchor) {
  const source = fs.readFileSync(file, 'utf8')
  const start = source.indexOf(anchor)
  if (start < 0) throw new Error(`registry block not found in ${file}: ${anchor}`)
  const end = source.indexOf('\n})', start)
  const block = source.slice(start, end < 0 ? undefined : end)
  const keys = [...block.matchAll(/^\s*(A[A-Za-z0-9]+)\s*:/gm)].map((m) => m[1])
  if (!keys.length) throw new Error(`no component keys parsed from ${file}`)
  return new Set(keys)
}

const shellKeys = readRegistryKeys(path.join(srcRoot, 'plugins/antdShell.js'), 'ANTD_SHELL_REGISTRY = Object.freeze({')
const heavyKeys = readRegistryKeys(path.join(srcRoot, 'plugins/antdHeavy.js'), 'ANTD_HEAVY_REGISTRY = Object.freeze({')

const failures = []
const overlap = [...shellKeys].filter((k) => heavyKeys.has(k))
if (overlap.length) failures.push('shell/heavy 重复注册: ' + overlap.join(', '))

/** a-form-item -> AFormItem */
function tagToComponent(tag) {
  return 'A' + tag.replace(/^a-/, '').split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('')
}

/** AFormItem -> a-form-item（用于缺失提示） */
function componentToTag(comp) {
  return 'a-' + comp.replace(/^A/, '').replace(/([A-Z])/g, (m) => '-' + m.toLowerCase()).replace(/^-/, '')
}

const files = walk(srcRoot)
const usage = new Map() // component -> Set(files)
const directImports = new Map() // file -> Set(names)
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8')
  for (const m of source.matchAll(/<a-([a-z0-9-]+)/g)) {
    const comp = tagToComponent('a-' + m[1])
    if (!usage.has(comp)) usage.set(comp, new Set())
    usage.get(comp).add(path.relative(root, file).replaceAll(path.sep, '/'))
  }
  const imp = source.match(/import\s*\{([^}]+)\}\s*from\s*['"]ant-design-vue['"]/)
  if (imp) {
    const names = imp[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)
    if (!directImports.has(path.relative(root, file).replaceAll(path.sep, '/'))) {
      directImports.set(path.relative(root, file).replaceAll(path.sep, '/'), new Set())
    }
    names.forEach((n) => directImports.get(path.relative(root, file).replaceAll(path.sep, '/')).add(n))
  }
}

const rows = []
for (const [comp, usedBy] of [...usage.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const tier = shellKeys.has(comp) ? 'shell' : heavyKeys.has(comp) ? 'heavy' : 'MISSING'
  if (tier === 'MISSING') failures.push(`未注册的组件 <${componentToTag(comp)}>（${comp}），使用文件: ${[...usedBy].slice(0, 3).join(', ')}`)
  rows.push({ comp, tier, count: usedBy.size, sample: [...usedBy].slice(0, 2).join(', ') })
}

// ===== 路由档位校验 =====
// 静态闭包只沿 import 语句；defineAsyncComponent(() => import(...)) / import() 视为延迟加载，
// 不计入该路由首屏（如 Home 折叠下的 HomeMarketPulse/HomeTechSolution）。
const fileTags = new Map()
const staticEdges = new Map()
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8')
  fileTags.set(file, new Set([...source.matchAll(/<a-([a-z0-9-]+)/g)].map((m) => tagToComponent('a-' + m[1]))))
  const edges = []
  for (const m of source.matchAll(/^\s*import\s+(?:[^'"\n]*?\s+from\s+)?['"](\.[^'"]+?\.vue)['"]/gm)) {
    let target = path.resolve(path.dirname(file), m[1])
    if (!fs.existsSync(target) && fs.existsSync(target + '.vue')) target += '.vue'
    if (fs.existsSync(target)) edges.push(target)
  }
  staticEdges.set(file, edges)
}

function closureTags(entry) {
  const seen = new Set()
  const stack = [entry]
  const tags = new Set()
  while (stack.length) {
    const file = stack.pop()
    if (seen.has(file)) continue
    seen.add(file)
    for (const t of fileTags.get(file) || []) tags.add(t)
    for (const e of staticEdges.get(file) || []) stack.push(e)
  }
  return tags
}

// ===== 路由解析（括号感知；不依赖 path/name 相邻，支持 alias/跨行/字段任意顺序） =====
function findArrayEnd(source, start) {
  let depth = 0
  let quote = null
  let esc = false
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      if (esc) { esc = false; continue }
      if (ch === '\\') { esc = true; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '[') depth++
    else if (ch === ']') { depth--; if (depth === 0) return i }
  }
  return -1
}

function topLevelProps(objectSource) {
  const body = objectSource.slice(1, -1)
  const parts = []
  let depth = 0
  let quote = null
  let esc = false
  let last = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quote) {
      if (esc) { esc = false; continue }
      if (ch === '\\') { esc = true; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if ('{[('.includes(ch)) depth++
    else if ('}])'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) { parts.push(body.slice(last, i)); last = i + 1 }
  }
  parts.push(body.slice(last))
  const props = {}
  for (const segment of parts) {
    const m = segment.match(/^\s*([A-Za-z_$][\w$]*)\s*:\s*([\s\S]*?)\s*$/)
    if (m) props[m[1]] = m[2]
  }
  return props
}

function extractRoutes(routerSource) {
  const routesStart = routerSource.indexOf('const routes')
  const arrayStart = routerSource.indexOf('[', routesStart)
  const arrayEnd = findArrayEnd(routerSource, arrayStart)
  if (routesStart < 0 || arrayStart < 0 || arrayEnd < 0) return []
  const section = routerSource.slice(arrayStart, arrayEnd + 1)
  const stack = []
  const objects = []
  let quote = null
  let esc = false
  for (let i = 0; i < section.length; i++) {
    const ch = section[i]
    if (quote) {
      if (esc) { esc = false; continue }
      if (ch === '\\') { esc = true; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '{') stack.push(i)
    else if (ch === '}') {
      const start = stack.pop()
      if (start != null) objects.push(section.slice(start, i + 1))
    }
  }
  const unquote = (v) => (v || '').replace(/^['"]|['"]$/g, '')
  const routes = []
  for (const objectSource of objects) {
    const props = topLevelProps(objectSource)
    // redirect:{name:'x'} / meta 等嵌套对象没有顶层 path，排除
    if (props.path === undefined || props.name === undefined) continue
    const componentMatch = (props.component || '').match(/import\('([^']+)'\)/)
    routes.push({
      name: unquote(props.name),
      path: unquote(props.path),
      alias: unquote(props.alias),
      componentImport: componentMatch ? componentMatch[1] : null,
      redirect: props.redirect !== undefined
    })
  }
  return routes
}

const EXPECTED_ROUTE_COUNT = 124
const routerFile = path.join(srcRoot, 'router/index.js')
const routerSource = fs.readFileSync(routerFile, 'utf8')
const parsedRoutes = extractRoutes(routerSource)
const routeNames = new Set(parsedRoutes.map((r) => r.name))
if (routeNames.size !== parsedRoutes.length) {
  const dup = parsedRoutes.map((r) => r.name).filter((n, i, all) => all.indexOf(n) !== i)
  failures.push('路由名称重复，无法唯一分级: ' + [...new Set(dup)].join(', '))
}
const routerDir = path.dirname(routerFile)
const routeEntries = new Map()
const redirectOnly = new Set()
for (const r of parsedRoutes) {
  if (r.componentImport) routeEntries.set(r.name, path.resolve(routerDir, r.componentImport))
  else if (r.redirect) redirectOnly.add(r.name)
  else failures.push(`路由 ${r.name} 既无 component 也无 redirect（解析异常）`)
}
const aliases = parsedRoutes.filter((r) => r.alias)
const rawNameCount = new Set([...routerSource.matchAll(/\bname:'([^']+)'/g)].map((m) => m[1])).size
if (routeNames.size !== rawNameCount) {
  failures.push(`路由提取不完整：解析 ${routeNames.size} 个命名路由，router 中唯一 name 有 ${rawNameCount} 个`)
}
if (routeNames.size !== EXPECTED_ROUTE_COUNT) {
  failures.push(`命名路由数应为 ${EXPECTED_ROUTE_COUNT}（实际 ${routeNames.size}）；新增/删除路由需同步更新本常量与 uiTiers 双名单`)
}

const tierSource = fs.readFileSync(path.join(srcRoot, 'router/uiTiers.js'), 'utf8')
const heavyStart = tierSource.indexOf('HEAVY_ROUTE_NAMES')
const heavyListBlock = tierSource.slice(heavyStart, tierSource.indexOf('])', heavyStart))
const heavyRouteNames = new Set([...heavyListBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]))
const shellStart = tierSource.indexOf('SHELL_ONLY_ROUTE_NAMES')
const shellListBlock = tierSource.slice(shellStart, tierSource.indexOf('])', shellStart))
const shellOnlyRouteNames = new Set([...shellListBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]))

const shellOnlyRoutes = []
const expectedHeavy = new Set()
for (const name of routeNames) {
  const entry = routeEntries.get(name)
  if (!entry) {
    // 无组件的 redirect 路由（如 admin-home）按 shell-only 处理
    if (redirectOnly.has(name)) {
      shellOnlyRoutes.push(name + ' (redirect)')
      continue
    }
    failures.push(`路由 ${name} 的组件无法静态解析（不是 redirect），请检查 router/index.js 格式`)
    continue
  }
  if (!fs.existsSync(entry)) {
    failures.push(`路由 ${name} 的组件文件不存在: ${path.relative(root, entry)}`)
    continue
  }
  const extra = [...closureTags(entry)].filter((t) => !shellKeys.has(t))
  if (extra.length) expectedHeavy.add(name)
  else shellOnlyRoutes.push(name)
}

const missingHeavy = [...expectedHeavy].filter((n) => !heavyRouteNames.has(n))
const extraHeavy = [...heavyRouteNames].filter((n) => routeNames.has(n) && !expectedHeavy.has(n))
if (missingHeavy.length) failures.push('实际使用重型组件但未标记 heavy（有白屏风险）: ' + missingHeavy.join(', '))
if (extraHeavy.length) failures.push('标记为 heavy 但静态闭包仅用 shell 组件（过度标记）: ' + extraHeavy.join(', '))

// alias 路由：alias 指向的组件若使用重型组件，路由本身必须 heavy（merchant -> /merchant-apply 即此类）
for (const r of aliases) {
  if (expectedHeavy.has(r.name) && !heavyRouteNames.has(r.name)) {
    failures.push(`alias ${r.alias} (${r.name}) 的组件使用重型组件但路由未标 heavy`)
  }
}
// merchant 显式回归（P1 白屏）：路由 heavy + alias + MerchantApply 重型组件
const merchantRoute = parsedRoutes.find((r) => r.name === 'merchant')
if (!merchantRoute) {
  failures.push('merchant 路由缺失（P1 回归）')
} else {
  if (merchantRoute.alias !== '/merchant-apply') {
    failures.push(`merchant alias 应为 /merchant-apply（实际 ${merchantRoute.alias || '无'}）`)
  }
  if (!/MerchantApply\.vue$/.test(merchantRoute.componentImport || '')) {
    failures.push(`merchant 组件应为 MerchantApply.vue（实际 ${merchantRoute.componentImport || '无'}）`)
  }
  if (!heavyRouteNames.has('merchant')) {
    failures.push('merchant 必须标记 heavy（登录态直达 /merchant-apply 白屏回归）')
  }
  if (merchantRoute.componentImport) {
    const merchantTags = closureTags(path.resolve(routerDir, merchantRoute.componentImport))
    const required = ['AForm', 'ASelect', 'AUpload', 'ASteps']
    const missing = required.filter((t) => !merchantTags.has(t))
    if (missing.length) failures.push('merchant 路由组件 MerchantApply.vue 未使用预期重型组件: ' + missing.join(', '))
  }
}

// 父级布局 heavy 守卫：MerchantCenterLayout/AdminLayout 使用重型组件，
// 其 path 必须登记在 HEAVY_LAYOUT_PATHS，避免 shell-only 子路由漏装 heavy。
try {
  const uiTiersModule = await import(pathToFileURL(path.join(srcRoot, 'router/uiTiers.js')).href)
  const heavyLayouts = uiTiersModule.HEAVY_LAYOUT_PATHS || new Set()
  for (const layoutPath of ['/admin', 'merchant/center']) {
    if (!heavyLayouts.has(layoutPath)) failures.push(`父布局 ${layoutPath} 未登记 HEAVY_LAYOUT_PATHS（子路由 shell-only 时会白屏）`)
  }
  const merchantLayout = path.join(srcRoot, 'layouts/MerchantCenterLayout.vue')
  if (!fs.existsSync(merchantLayout)) {
    failures.push('MerchantCenterLayout.vue 不存在')
  } else {
    const layoutHeavy = [...closureTags(merchantLayout)].filter((t) => !shellKeys.has(t))
    if (!layoutHeavy.length) failures.push('MerchantCenterLayout.vue 静态闭包未使用重型组件，需复核父布局 heavy 必要性')
    else console.log('parent layout heavy: merchant/center tags=' + layoutHeavy.join(','))
  }
} catch (e) {
  failures.push('父布局 heavy 校验失败: ' + e.message)
}

// 双名单不得包含 router 中不存在的路由、不得重叠
// 双名单不得包含 router 中不存在的路由、不得重叠
const strayTierNames = [...heavyRouteNames, ...shellOnlyRouteNames].filter((n) => !routeNames.has(n))
if (strayTierNames.length) failures.push('双名单包含 router 中不存在的路由: ' + strayTierNames.join(', '))
const overlapTiers = [...heavyRouteNames].filter((n) => shellOnlyRouteNames.has(n))
if (overlapTiers.length) failures.push('heavy 与 shell-only 名单重叠: ' + overlapTiers.join(', '))

// 双名单精确比对：新增命名路由必须在 heavy 或 shell-only 名单显式登记，不能“默认算 shell”
const computedShellOnly = new Set(shellOnlyRoutes.map((n) => n.replace(' (redirect)', '')))
const untiered = [...routeNames].filter((n) => !heavyRouteNames.has(n) && !shellOnlyRouteNames.has(n))
if (untiered.length) failures.push('命名路由未显式分级（heavy/shell-only 均未登记）: ' + untiered.join(', '))
const shellMissing = [...computedShellOnly].filter((n) => !shellOnlyRouteNames.has(n))
const shellExtra = [...shellOnlyRouteNames].filter((n) => routeNames.has(n) && !computedShellOnly.has(n))
if (shellMissing.length) failures.push('SHELL_ONLY_ROUTE_NAMES 缺少实际 shell-only 路由: ' + shellMissing.join(', '))
if (shellExtra.length) failures.push('SHELL_ONLY_ROUTE_NAMES 包含实际重型路由: ' + shellExtra.join(', '))
if (!shellOnlyRoutes.some((n) => n === 'home')) failures.push('home 必须为 shell-only（公开买家首屏目标）')
if (shellOnlyRoutes.length < 5) failures.push(`shell-only 路由过少（${shellOnlyRoutes.length}），疑似“全部 heavy”回归`)
if (heavyRouteNames.size >= routeNames.size) failures.push(`heavy 路由数 ${heavyRouteNames.size} 未显著小于总路由 ${routeNames.size}`)

console.log('antd component tier scan (source: src/**/*.vue)')
console.log(['component'.padEnd(22), 'tier'.padEnd(7), 'files'.padStart(5), ' sample'].join(''))
for (const r of rows) {
  console.log([r.comp.padEnd(22), r.tier.padEnd(7), String(r.count).padStart(5), ' ' + r.sample].join(''))
}
console.log(`\nshell=${shellKeys.size} heavy=${heavyKeys.size} used=${usage.size} routes=${routeNames.size} (expected ${EXPECTED_ROUTE_COUNT})`)
console.log('aliases: ' + (aliases.length ? aliases.map((a) => `${a.name}->${a.alias}`).join(', ') : 'none'))
if (merchantRoute) console.log(`merchant: tier=${heavyRouteNames.has('merchant') ? 'heavy' : 'MISSING'} alias=${merchantRoute.alias || 'none'} component=${merchantRoute.componentImport || 'none'}`)
console.log(`route tiers: shell-only=${shellOnlyRoutes.length} heavy=${heavyRouteNames.size}`)
console.log('shell-only routes: ' + [...shellOnlyRoutes].sort().join(', '))
if (directImports.size) {
  console.log('\n本地/命令式 ant-design-vue import（无需全局注册）:')
  for (const [file, names] of [...directImports.entries()].slice(0, 15)) {
    console.log('- ' + file + ' -> ' + [...names].join(', '))
  }
  if (directImports.size > 15) console.log(`- ... 其余 ${directImports.size - 15} 个文件`)
}

// 动态 :is 字符串拼 antd 组件的风险提示（当前仓库应为 0）
const dynamic = files.filter((f) => /:is\s*=\s*["']a-/.test(fs.readFileSync(f, 'utf8')))
if (dynamic.length) failures.push('发现动态 :is="a-..." 组件名，扫描无法静态保证: ' + dynamic.slice(0, 3).map((f) => path.relative(root, f)).join(', '))

if (failures.length) {
  console.error('\nantd:scan FAILED:')
  for (const f of failures) console.error('- ' + f)
  process.exit(1)
}
console.log('\nantd:scan passed: every <a-*> tag is registered in shell or heavy; all named routes are tiered.')
