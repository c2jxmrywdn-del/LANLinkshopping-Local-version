#!/usr/bin/env node
/**
 * 表格横向滚动清单（只读，不自动改代码）
 *
 * 扫描 src 目录下所有 .vue 中的 <a-table ...> 开标签，列出未声明 :scroll 的文件与行号；
 * 高频后台页（AdminProducts/MerchantReview/AdminPayments/AdminSettlement）已配置 scroll，
 * 其余长尾表由本清单交接给后续切片，避免一次性批量改动引入回归。
 *
 * 用法：npm run check:tables  （始终 exit 0，仅输出清单）
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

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

const missing = []
let total = 0
for (const file of walk(srcRoot)) {
  const source = fs.readFileSync(file, 'utf8')
  for (const match of source.matchAll(/<a-table\b[\s\S]*?>/g)) {
    total++
    if (!/:\s*scroll\s*=/.test(match[0])) {
      const line = source.slice(0, match.index).split('\n').length
      missing.push({ file: path.relative(root, file).replaceAll(path.sep, '/'), line })
    }
  }
}

console.log(`a-table total=${total} withoutScroll=${missing.length}`)
for (const item of missing) console.log(`- ${item.file}:${item.line}`)
console.log('\nnote: 本清单只读；高频后台页（AdminProducts/MerchantReview/AdminPayments/AdminSettlement）已配置 scroll。')
process.exit(0)
