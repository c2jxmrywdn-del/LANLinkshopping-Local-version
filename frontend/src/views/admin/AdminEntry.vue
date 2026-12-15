<script setup>
/**
 * 后台根入口：按当前运营身份落到各自默认页面。
 * 不再让所有运营角色静态 redirect 到需要 ops:read 的数据概览。
 */
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useUserStore } from '../../store/user'

const router = useRouter()
const user = useUserStore()

onMounted(() => {
  router.replace({ name: user.adminLanding }).catch(() => {})
})
</script>

<template>
  <div class="admin-entry" aria-live="polite">正在进入运营后台…</div>
</template>

<style scoped>
.admin-entry {
  padding: 48px 16px;
  color: var(--ll-gray, #667085);
  font-size: 14px;
  text-align: center;
}
</style>
