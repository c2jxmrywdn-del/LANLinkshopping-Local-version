import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import openLicenseSource from '../techservice/TechOpenLicense.vue?raw'

const here = path.dirname(fileURLToPath(import.meta.url))
const srcRoot = path.resolve(here, '../..')
// 样式文件用 fs 直读（vitest 下 ?raw 对 CSS 返回空串）
const cssSource = fs.readFileSync(path.resolve(srcRoot, 'styles/techservice.css'), 'utf8')

describe('开放许可材料包布局', () => {
  it('bento 卡片使用 tech-bento-card + 合法 span，避免两列挤成 98px 竖条', () => {
    expect(openLicenseSource).toContain('class="tech-bento-card span-6"')
    expect(openLicenseSource).toContain('class="tech-bento-card span-6 tint"')
    // span-2 / 裸 tech-card 在 .tech-bento 的 12 列网格里没有跨列规则，会退化为单列（约 98px）
    expect(openLicenseSource).not.toContain('tech-card span-2')
    expect(openLicenseSource).not.toMatch(/<article class="tech-card(?:\s|")/)
    // 跨列规则必须覆盖所用 span
    expect(cssSource).toContain('.tech-bento-card.span-6 { grid-column: span 6; }')
  })
})
