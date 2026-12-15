#!/usr/bin/env node
/**
 * Phase B 构建产物体积门禁
 *
 * 断言（gzip）：
 *   - entry（index.html 引用的入口 chunk）≤ 180KB
 *   - SupportChat chunk ≤ 30KB
 *   - entry 内不得包含英文补充词典 zh-en-extra 的独有词条（中文首访不加载）
 *   - entry 内不得包含 Amplitude SDK 独有标识（授权后才按需加载）
 *
 * 用法：npm run build && npm run check:bundle
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const frontendRoot = path.resolve(scriptDir, '..')
const distDir = path.resolve(frontendRoot, 'dist')
const assetsDir = path.join(distDir, 'assets')
const KB = 1024

const ENTRY_LIMIT = 180 * KB
const SUPPORT_CHAT_LIMIT = 30 * KB

// 仅存在于 zh-en-extra.js 的词条（index.js 基础词典不含），用于证明 extra 未回归 entry
const EXTRA_ONLY_MARKERS = ['未分析 · 整点 50 分后自动纳入', '网络资讯暂缺（降级）']
// @amplitude/unified 的 SDK 内嵌端点；门面文件本身不含该串
const AMPLITUDE_MARKERS = ['amplitude.com']

const failures = []

if (!fs.existsSync(assetsDir)) {
  console.error('check:bundle failed: dist/assets not found. Run `npm run build` first.')
  process.exit(1)
}

const htmlPath = path.join(distDir, 'index.html')
if (!fs.existsSync(htmlPath)) {
  console.error('check:bundle failed: dist/index.html not found. Run `npm run build` first.')
  process.exit(1)
}

const html = fs.readFileSync(htmlPath, 'utf8')
const entryMatch = html.match(/<script[^>]+src="([^"]*assets\/index-[^"]+\.js)"/)
if (!entryMatch) {
  console.error('check:bundle failed: entry module script not found in dist/index.html')
  process.exit(1)
}
const entryPath = path.join(distDir, entryMatch[1].replace(/^\//, ''))
if (!fs.existsSync(entryPath)) {
  console.error('check:bundle failed: entry file missing on disk: ' + entryPath)
  process.exit(1)
}

const assetFiles = fs.readdirSync(assetsDir)
const jsFiles = assetFiles.filter((f) => f.endsWith('.js'))
const supportChatFiles = jsFiles.filter((f) => /^SupportChat-.*\.js$/.test(f))

function gzipSizeOf(file) {
  const gzPath = file + '.gz'
  if (fs.existsSync(gzPath)) return fs.statSync(gzPath).size
  return zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length
}

function statOf(file) {
  return {
    raw: fs.statSync(file).size,
    gzip: gzipSizeOf(file)
  }
}

function formatRow(name, raw, gzip, limit, pass) {
  const pad = (s, n) => String(s).padEnd(n)
  const padNum = (n, w) => String((n / KB).toFixed(1) + ' KiB').padStart(w)
  return [
    pad(name, 44),
    padNum(raw, 11),
    padNum(gzip, 11),
    limit ? padNum(limit, 11) : pad('-', 11),
    pass === undefined ? '' : pass ? 'PASS' : 'FAIL'
  ].join(' ')
}

// 定位 i18n / analytics 的按需 chunk（信息展示 + 交叉校验）
const extraChunkNames = jsFiles.filter((f) => /^zh-en-extra-.*\.js$/.test(f))
const amplitudeChunkNames = []
for (const name of jsFiles) {
  const file = path.join(assetsDir, name)
  if (file === entryPath) continue
  const source = fs.readFileSync(file, 'utf8')
  if (AMPLITUDE_MARKERS.some((m) => source.includes(m))) amplitudeChunkNames.push(name)
}

const entrySrc = fs.readFileSync(entryPath, 'utf8')
for (const marker of EXTRA_ONLY_MARKERS) {
  if (entrySrc.includes(marker)) {
    failures.push(`entry contains zh-en-extra dictionary marker "${marker}" — i18n extra must stay lazy`)
  }
}
for (const marker of AMPLITUDE_MARKERS) {
  if (entrySrc.includes(marker)) {
    failures.push(`entry contains Amplitude SDK marker "${marker}" — analytics must stay consent-lazy`)
  }
}

console.log('Bundle size gate (gzip, 1 KiB = 1024 B):')
console.log(['chunk'.padEnd(44), 'raw KiB'.padStart(11), 'gzip KiB'.padStart(11), 'limit KiB'.padStart(11), 'status'].join(' '))
const entryStat = statOf(entryPath)
const entryName = path.basename(entryPath)
const entryPass = entryStat.gzip <= ENTRY_LIMIT
if (!entryPass) failures.push(`${entryName} gzip ${(entryStat.gzip / KB).toFixed(1)}KB > ${ENTRY_LIMIT / KB}KB`)
console.log(formatRow(entryName, entryStat.raw, entryStat.gzip, ENTRY_LIMIT, entryPass))

if (!supportChatFiles.length) {
  failures.push('SupportChat chunk not found under dist/assets')
} else {
  for (const name of supportChatFiles) {
    const stat = statOf(path.join(assetsDir, name))
    const pass = stat.gzip <= SUPPORT_CHAT_LIMIT
    if (!pass) failures.push(`${name} gzip ${(stat.gzip / KB).toFixed(1)}KB > ${SUPPORT_CHAT_LIMIT / KB}KB`)
    console.log(formatRow(name, stat.raw, stat.gzip, SUPPORT_CHAT_LIMIT, pass))
  }
}

if (!extraChunkNames.length) {
  console.log('info: zh-en-extra lazy chunk not detected by marker (check dynamic import still exists)')
} else {
  for (const name of extraChunkNames) {
    const stat = statOf(path.join(assetsDir, name))
    console.log(formatRow(name, stat.raw, stat.gzip, undefined, undefined) + '  (i18n extra, lazy)')
  }
}
if (!amplitudeChunkNames.length) {
  console.log('info: Amplitude lazy chunk not detected by marker (check dynamic import still exists)')
} else {
  for (const name of amplitudeChunkNames) {
    const stat = statOf(path.join(assetsDir, name))
    console.log(formatRow(name, stat.raw, stat.gzip, undefined, undefined) + '  (analytics SDK, consent-lazy)')
  }
}
if (failures.length) {
  console.error('\ncheck:bundle FAILED:')
  for (const f of failures) console.error('- ' + f)
  process.exit(1)
}

console.log('\ncheck:bundle passed: entry ≤ ' + ENTRY_LIMIT / KB + 'KB, SupportChat ≤ ' + SUPPORT_CHAT_LIMIT / KB + 'KB, lazy markers clean.')
