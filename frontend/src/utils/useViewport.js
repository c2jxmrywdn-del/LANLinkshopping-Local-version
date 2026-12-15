import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * 响应式视口断点（默认 767px，与 mobileAdapter / mobile.css 同源）。
 * 返回 reactive 的 isMobile/isDesktop，供模板 v-if 切换移动卡片与桌面表格。
 */
export function useViewport(breakpoint = 767) {
  const query = `(max-width: ${breakpoint}px)`
  const initial = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false
  const isMobile = ref(initial)
  let mq = null
  const update = (event) => {
    isMobile.value = event ? event.matches : (mq ? mq.matches : isMobile.value)
  }
  onMounted(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    mq = window.matchMedia(query)
    update()
    if (mq.addEventListener) mq.addEventListener('change', update)
    else if (mq.addListener) mq.addListener(update)
  })
  onBeforeUnmount(() => {
    if (!mq) return
    if (mq.removeEventListener) mq.removeEventListener('change', update)
    else if (mq.removeListener) mq.removeListener(update)
    mq = null
  })
  return {
    isMobile,
    isDesktop: computed(() => !isMobile.value)
  }
}
