import { BRAND_MASK_ENABLED, DISPLAY_BRAND, ORIGINAL_BRAND } from '../config/brand'

/**
 * 可见文本品牌屏蔽。仅处理展示字符串，不修改 URL、代码标识或存储 key。
 * 大小写敏感；额外覆盖历史页面里已经存在的全大写/驼峰展示变体。
 */
const DISPLAY_REPLACEMENTS = [
  [/\bLANLinkShopping\b/g, DISPLAY_BRAND],
  [/\bLANLinkshopping\b/g, DISPLAY_BRAND],
  [/\bLANLINKSHOPPING\b/g, DISPLAY_BRAND],
  [/\bLANLINK SHOPPING\b/g, DISPLAY_BRAND],
  [/\bLANLINK\b/g, DISPLAY_BRAND],
  [/\bLANLink\b/g, DISPLAY_BRAND]
]

export function maskBrandText(text, enabled = BRAND_MASK_ENABLED) {
  if (!enabled || text === null || text === undefined) return text
  let value = String(text)
  // URL 原样保留（域名/路径/协议大小写都不改）
  const urls = []
  value = value.replace(/[a-z][\w+.-]*:\/\/[^\s<>"']+/gi, (url) => {
    const token = `\u0000URL${urls.length}\u0000`
    urls.push(url)
    return token
  })
  for (const [pattern, replacement] of DISPLAY_REPLACEMENTS) value = value.replace(pattern, replacement)
  return value.replace(/\u0000URL(\d+)\u0000/g, (_, index) => urls[Number(index)] || '')
}

export function restoreBrandText(text) {
  if (text === null || text === undefined) return text
  return String(text)
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE'])
const SKIP_SELECTOR = '.ll-wordmark, [data-no-translate]'

function shouldSkip(parent) {
  if (!parent) return true
  if (SKIP_TAGS.has(parent.tagName)) return true
  try {
    return !!parent.closest(SKIP_SELECTOR)
  } catch (e) {
    return false
  }
}

let observer = null
let installed = false
let scanning = false

function maskTextNode(node) {
  if (!node || !node.nodeValue || shouldSkip(node.parentElement)) return false
  const next = maskBrandText(node.nodeValue)
  if (next === node.nodeValue) return false
  node.nodeValue = next
  return true
}

function scan(root) {
  if (!root || scanning) return
  scanning = true
  try {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node) {
      maskTextNode(node)
      node = walker.nextNode()
    }
  } finally {
    scanning = false
  }
}

/** 安装永久品牌口径的 DOM 文本归一；应急开关关闭时不注册观察器。 */
export function installBrandMask() {
  if (!BRAND_MASK_ENABLED || installed || typeof document === 'undefined') return false
  installed = true
  scan(document.body)
  if (typeof MutationObserver === 'undefined') return true
  observer = new MutationObserver((mutations) => {
    if (scanning) return
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        maskTextNode(mutation.target)
      } else {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === 3) maskTextNode(node)
          else if (node.nodeType === 1) scan(node)
        })
      }
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  return true
}

export function uninstallBrandMask() {
  if (observer) observer.disconnect()
  observer = null
  installed = false
}


export function restoreStaticBrand() {
  if (BRAND_MASK_ENABLED || typeof document === 'undefined') return
  const replace = (value) => String(value || '').replaceAll(DISPLAY_BRAND, ORIGINAL_BRAND)
  if (document.title) document.title = replace(document.title)
  for (const selector of ['meta[name="description"]', 'meta[name="keywords"]', 'meta[property="og:site_name"]', 'meta[property="og:title"]', 'meta[property="og:description"]']) {
    const el = document.head.querySelector(selector)
    if (el) el.setAttribute('content', replace(el.getAttribute('content') || ''))
  }
}

export const BRAND_MASK_SKIP_SELECTOR = SKIP_SELECTOR
export { BRAND_MASK_ENABLED, DISPLAY_BRAND, ORIGINAL_BRAND }