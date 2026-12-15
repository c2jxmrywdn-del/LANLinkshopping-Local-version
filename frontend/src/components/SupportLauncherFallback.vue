<template>
  <button
    type="button"
    class="ll-support-fallback"
    :class="isLoading ? 'is-loading' : 'is-error'"
    :disabled="isLoading"
    :aria-disabled="isLoading ? 'true' : 'false'"
    :aria-label="label"
    :title="label"
    @click="onClick"
  >
    <span v-if="isLoading" class="ll-support-fallback-spinner" aria-hidden="true"></span>
    <span class="ll-support-fallback-text">{{ label }}</span>
  </button>
</template>

<script setup>
/**
 * 客服异步组件的轻量兜底（Phase A+ P2）。
 *
 * <p>SupportChat 已改为 defineAsyncComponent 按需加载：加载中的 200ms+ 窗口与加载失败
 * 都需要一个可见入口，避免用户以为客服消失。本组件只做两态提示：
 *  - loading：品牌色浮动按钮 + 旋转指示，不可点击（避免重复触发加载）；
 *  - error：可点击，emit('retry') 交由异步组件的 retry 重新拉取 chunk。
 *
 * <p>定位固定右下角、z-index 与客服主组件同级（1200），聊天组件加载完成后本组件随之卸载。
 */
import { computed } from 'vue'

const props = defineProps({
  state: {
    type: String,
    default: 'loading',
    validator: (v) => v === 'loading' || v === 'error'
  }
})

const emit = defineEmits(['retry'])

const isLoading = computed(() => props.state === 'loading')
const label = computed(() => (isLoading.value ? '客服加载中…' : '客服暂时不可用，点击重试'))

function onClick() {
  if (isLoading.value) return
  emit('retry')
}
</script>

<style scoped>
.ll-support-fallback {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 1200;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: min(320px, calc(100vw - 32px));
  padding: 11px 16px;
  border: 0;
  border-radius: 999px;
  background: #1e6eb8;
  color: #fff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.2;
  box-shadow: 0 10px 28px rgba(19, 35, 58, 0.24);
  transition: background 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
}
.ll-support-fallback.is-error {
  cursor: pointer;
}
.ll-support-fallback.is-error:hover {
  background: #1f3864;
  transform: translateY(-1px);
}
.ll-support-fallback.is-loading {
  cursor: progress;
  opacity: 0.88;
}
.ll-support-fallback-spinner {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  animation: ll-support-fallback-spin 0.8s linear infinite;
}
@keyframes ll-support-fallback-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ll-support-fallback {
    transition: none;
  }
  .ll-support-fallback-spinner {
    animation-duration: 2.4s;
  }
}
</style>
