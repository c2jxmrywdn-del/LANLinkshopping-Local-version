<template>
  <div class="plp">
    <!-- 产线预览：Three.js 场景按路由懒加载；卡片内直接复用全屏数字孪生组件 -->
    <div class="plp-stage">
      <FactoryDigitalTwin mode="card" />
    </div>
  </div>
</template>

<script setup>
import FactoryDigitalTwin from '../factory/FactoryDigitalTwin.vue'
</script>

<style scoped>
.plp { display: flex; flex-direction: column; gap: 14px; }
.plp-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 560 / 360;
  min-height: 300px;
  border-radius: 18px;
  overflow: hidden;
  background: #050b14;
}
.plp-stage :deep(.ft-shell) { height: 100%; border-radius: 18px; }

@media (max-width: 767px) {
  .plp-stage { aspect-ratio: 4 / 3; min-height: 280px; }
}
</style>
