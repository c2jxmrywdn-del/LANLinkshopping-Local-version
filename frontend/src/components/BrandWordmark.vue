<template>
  <div
    class="ll-wordmark brand-wordmark"
    :class="{ 'brand-wordmark--light': light }"
    :style="{ fontSize: size }"
    :aria-label="ariaLabel"
    role="img"
  >
    <span class="ll-lan">{{ maskEnabled ? '厂' : 'LAN' }}</span><span class="ll-link">{{ maskEnabled ? '小' : 'Link' }}</span><span class="ll-shopping">{{ maskEnabled ? '二' : 'shopping' }}</span>
  </div>
</template>

<script setup>
import { BRAND_MASK_ENABLED, DISPLAY_BRAND, ORIGINAL_BRAND } from '../config/brand'

defineProps({
  size: { type: String, default: 'inherit' },
  light: { type: Boolean, default: false },
  ariaLabel: { type: String, default: BRAND_MASK_ENABLED ? DISPLAY_BRAND : ORIGINAL_BRAND }
})
const maskEnabled = BRAND_MASK_ENABLED
</script>

<style scoped>
.brand-wordmark {
  display: inline-flex;
  align-items: baseline;
  margin: 0;
  font-family: inherit;
  font-weight: 700;
  letter-spacing: -0.35px;
  line-height: 1;
  white-space: nowrap;
}
.brand-wordmark .ll-lan { color: #fff; }
.brand-wordmark .ll-link { color: var(--ll-amber, #F59E0B); font-weight: 700; }
.brand-wordmark .ll-shopping { color: #fff; font-weight: 700; }
/* 浅底位置：深色底板 + 白/琥珀/白，保证对比度，不使用深色字 */
.brand-wordmark--light {
  padding: .16em .42em;
  border-radius: .22em;
  background: rgba(19, 35, 58, .95);
  box-shadow: 0 8px 20px -12px rgba(19, 35, 58, .7);
}
.brand-wordmark--light .ll-lan,
.brand-wordmark--light .ll-shopping { color: #fff; }
.brand-wordmark--light .ll-link { color: var(--ll-amber, #F59E0B); }
</style>
