/**
 * 永久品牌口径：前台只展示厂小二；ORIGINAL_BRAND 仅用于内部追溯/兼容，不再作为默认展示。
 * BRAND_MASK_ENABLED 保留为内部应急开关，默认 true（不是临时屏蔽语义）。
 */
export const BRAND_MASK_ENABLED = true
export const ORIGINAL_BRAND = 'LANLinkshopping'
export const DISPLAY_BRAND = '厂小二'
export const DISPLAY_BRAND_EN = 'Chang Xiao Er'
export const brandName = BRAND_MASK_ENABLED ? DISPLAY_BRAND : ORIGINAL_BRAND

/** 后续平台域名/回调切换的唯一预留入口；当前为空，不改变任何现有地址。 */
export const PLATFORM_SLUG = 'b2b-platform'
export const PUBLIC_BASE_URL = String(import.meta.env?.VITE_PUBLIC_BASE_URL || '').trim()