<template>
  <!-- 首页英雄区右侧视觉：B2B 业务中枢 Bento 面板（纯装饰，不拦截交互，不抢标题层级） -->
  <div class="hero-bento" aria-hidden="true">
    <div class="hb-grid">
      <article class="hb-card hb-main">
        <div class="hb-main-head">
          <span class="hb-brand"><Sparkles :size="12" :stroke-width="2.2" /><span>厂小二 · B2B 业务中枢</span></span>
          <span class="hb-live"><i></i>LIVE</span>
        </div>
        <div class="hb-net">
          <svg class="hb-wires" viewBox="0 0 360 104" preserveAspectRatio="none" focusable="false">
            <path class="hb-wire w1" d="M180 52 C144 34 100 18 54 18" />
            <path class="hb-wire w2" d="M180 52 C216 34 260 18 306 18" />
            <path class="hb-wire w3" d="M180 52 C144 70 100 86 54 86" />
            <path class="hb-wire w4" d="M180 52 C216 70 260 86 306 86" />
            <path class="hb-wire w5" d="M180 52 L180 94" />
          </svg>
          <span class="hb-node n-tl">服务商</span>
          <span class="hb-node n-tr">商城</span>
          <span class="hb-node n-bl">技术专利</span>
          <span class="hb-node n-br">产线升级</span>
          <span class="hb-node n-bc">客服</span>
          <span class="hb-hub"><b>厂小二</b></span>
        </div>
        <div class="hb-steps-line">审核 · 匹配 · 派单 · 陪跑</div>
      </article>

      <article class="hb-card hb-flowcard">
        <div class="hb-card-head">
          <span class="hb-card-title"><Factory :size="12" :stroke-width="2.2" /><span>产线升级</span></span>
          <span class="hb-mini">全流程陪跑</span>
        </div>
        <ol class="hb-flow">
          <li class="is-done">需求提交</li>
          <li class="is-active">平台匹配</li>
          <li>专人陪跑</li>
          <li>验收投产</li>
        </ol>
      </article>

      <article class="hb-card hb-order">
        <div class="hb-card-head">
          <span class="hb-card-title"><ShoppingBag :size="12" :stroke-width="2.2" /><span>商城交易</span></span>
        </div>
        <div class="hb-doc">
          <div class="hb-doc-row"><i class="hb-swatch sw-a"></i><span class="hb-doc-name">钢铁冶金</span><em>批量采购</em></div>
          <div class="hb-doc-row"><i class="hb-swatch sw-b"></i><span class="hb-doc-name">机械装备</span><em class="is-amber">询价中</em></div>
        </div>
        <div class="hb-chips"><span>询价</span><span>下单</span><span>履约</span></div>
      </article>

      <article class="hb-card hb-tech">
        <div class="hb-card-head">
          <span class="hb-card-title"><Wrench :size="12" :stroke-width="2.2" /><span>技术服务</span></span>
        </div>
        <div class="hb-tags"><span>技术专利服务</span><span>成果评估</span><span>产线诊断</span><span>智能中枢</span></div>
        <div class="hb-ai"><span class="hb-ai-ico"><Bot :size="11" :stroke-width="2.2" /></span><span>AI 客服</span><i class="hb-ai-dot"></i></div>
      </article>
    </div>
  </div>
</template>

<script setup>
import { Sparkles, Factory, ShoppingBag, Wrench, Bot } from 'lucide-vue-next'
</script>

<style scoped>
.hero-bento { width: 100%; pointer-events: none; user-select: none; }
.hb-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  animation: hbRise .9s .15s cubic-bezier(.22, 1, .36, 1) both;
}
.hb-card {
  position: relative;
  min-width: 0;
  overflow: hidden;
  padding: 11px 12px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, .2);
  background: linear-gradient(158deg, rgba(255, 255, 255, .16), rgba(255, 255, 255, .055) 46%, rgba(9, 18, 34, .34));
  box-shadow: 0 16px 36px rgba(4, 10, 22, .38), inset 0 1px 0 rgba(255, 255, 255, .24), inset 0 -1px 0 rgba(255, 255, 255, .04);
  backdrop-filter: blur(12px) saturate(140%);
  -webkit-backdrop-filter: blur(12px) saturate(140%);
  color: #fff;
  animation: hbFloat 7.5s ease-in-out infinite;
}
/* 顶部 1px 金蓝高光线 + 角落柔光 */
.hb-card::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(246, 211, 138, .62), rgba(125, 211, 252, .52), transparent);
  opacity: .75;
  pointer-events: none;
}
.hb-card::after {
  content: "";
  position: absolute;
  width: 150px;
  height: 150px;
  right: -64px;
  bottom: -84px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(30, 110, 184, .34), transparent 68%);
  pointer-events: none;
}
.hb-main { grid-column: 1 / -1; }
.hb-main::after { right: -40px; top: -74px; bottom: auto; background: radial-gradient(circle, rgba(245, 158, 11, .24), transparent 68%); }
.hb-flowcard { grid-column: 1 / -1; animation-delay: .9s; }
.hb-order { animation-delay: 1.5s; }
.hb-tech { animation-delay: 2.1s; }

.hb-main-head, .hb-card-head {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.hb-brand, .hb-card-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .02em;
  line-height: 1.2;
  white-space: nowrap;
}
.hb-brand { color: var(--ll-brand-gold-soft, #F6D38A); }
.hb-card-title { color: #fff; }
.hb-brand svg { flex: none; color: var(--ll-amber, #F59E0B); }
.hb-card-title svg { flex: none; color: #7DD3FC; }
.hb-live {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 8px;
  font-weight: 800;
  letter-spacing: .14em;
  color: #A7F3D0;
}
.hb-live i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #34D399;
  box-shadow: 0 0 8px rgba(52, 211, 153, .8);
  animation: hbBlink 2.2s ease-in-out infinite;
}
.hb-mini {
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 8.5px;
  font-weight: 600;
  letter-spacing: .06em;
  color: rgba(246, 211, 138, .88);
  background: rgba(245, 158, 11, .14);
  border: 1px solid rgba(245, 158, 11, .28);
  white-space: nowrap;
}

/* 主卡：服务商网络 */
.hb-net { position: relative; height: 104px; margin-top: 6px; }
.hb-wires { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.hb-wire {
  fill: none;
  stroke: rgba(125, 211, 252, .55);
  stroke-width: 1.3;
  stroke-linecap: round;
  stroke-dasharray: 2 8;
  animation: hbWire 2.8s linear infinite;
}
.hb-wire.w2, .hb-wire.w4 { stroke: rgba(246, 211, 138, .55); animation-delay: -1.4s; }
.hb-wire.w3 { animation-delay: -.7s; }
.hb-wire.w5 { animation-delay: -2.1s; }
.hb-node {
  position: absolute;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: .02em;
  color: rgba(255, 255, 255, .94);
  white-space: nowrap;
  background: rgba(11, 22, 40, .74);
  border: 1px solid rgba(255, 255, 255, .22);
  box-shadow: 0 4px 12px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .14);
}
.hb-node::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #7DD3FC;
  box-shadow: 0 0 8px rgba(125, 211, 252, .85);
  animation: hbBlink 2.6s ease-in-out infinite;
}
.hb-node.n-tr::before, .hb-node.n-br::before {
  background: #F6D38A;
  box-shadow: 0 0 8px rgba(245, 158, 11, .85);
  animation-delay: -1.3s;
}
.n-tl { left: 0; top: 2px; }
.n-tr { right: 0; top: 2px; }
.n-bl { left: 0; bottom: 2px; }
.n-br { right: 0; bottom: 2px; }
.n-bc { left: 50%; bottom: 0; transform: translateX(-50%); }
.hb-hub {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 2;
  width: 48px;
  height: 48px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #F6D38A 0%, #F59E0B 52%, #C8A45C 100%);
  color: #13233A;
  box-shadow: 0 10px 24px rgba(245, 158, 11, .4), inset 0 1px 0 rgba(255, 255, 255, .65);
}
.hb-hub b { font-size: 10px; font-weight: 800; letter-spacing: -.02em; }
.hb-hub::after {
  content: "";
  position: absolute;
  inset: -6px;
  border-radius: 20px;
  border: 1px solid rgba(246, 211, 138, .55);
  pointer-events: none;
  animation: hbPulse 3s ease-out infinite;
}
.hb-steps-line {
  position: relative;
  z-index: 1;
  margin-top: 4px;
  padding-top: 7px;
  border-top: 1px dashed rgba(255, 255, 255, .14);
  text-align: center;
  font-size: 9px;
  font-weight: 600;
  letter-spacing: .12em;
  color: rgba(246, 211, 138, .82);
  white-space: nowrap;
}

/* 产线升级流程卡 */
.hb-flow { position: relative; z-index: 1; display: flex; align-items: stretch; gap: 6px; margin: 8px 0 0; padding: 0; list-style: none; }
.hb-flow li {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 5px 3px;
  border-radius: 999px;
  text-align: center;
  font-size: 9px;
  font-weight: 600;
  line-height: 1.15;
  color: rgba(255, 255, 255, .78);
  background: rgba(255, 255, 255, .07);
  border: 1px solid rgba(255, 255, 255, .14);
  /* 英文态标签更长：允许在胶囊内折行，避免被卡片 overflow:hidden 裁切 */
  white-space: normal;
  word-break: break-word;
}
.hb-flow li.is-done { color: #BAE6FD; border-color: rgba(125, 211, 252, .35); background: rgba(30, 110, 184, .22); }
.hb-flow li.is-active {
  color: #13233A;
  font-weight: 800;
  border-color: rgba(246, 211, 138, .7);
  background: linear-gradient(120deg, #F6D38A, #F59E0B);
  box-shadow: 0 4px 12px rgba(245, 158, 11, .35);
}
.hb-flow li:not(:last-child)::after {
  content: "";
  position: absolute;
  right: -5px;
  top: 50%;
  width: 4px;
  height: 1px;
  background: rgba(255, 255, 255, .3);
}

/* 商城交易迷你单 */
.hb-doc { position: relative; z-index: 1; display: grid; gap: 5px; margin-top: 8px; }
.hb-doc-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  border-radius: 8px;
  background: rgba(8, 16, 30, .42);
  border: 1px solid rgba(255, 255, 255, .1);
  font-size: 9px;
  color: rgba(255, 255, 255, .88);
  white-space: nowrap;
}
.hb-swatch { flex: none; width: 10px; height: 10px; border-radius: 3px; }
.sw-a { background: linear-gradient(135deg, #7DD3FC, #1E6EB8); }
.sw-b { background: linear-gradient(135deg, #F6D38A, #C8A45C); }
.hb-doc-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.hb-doc-row em { margin-left: auto; font-style: normal; font-size: 8px; color: rgba(255, 255, 255, .58); }
.hb-doc-row em.is-amber { color: #F6D38A; font-weight: 700; }
.hb-chips { position: relative; z-index: 1; display: flex; gap: 4px; margin-top: 7px; }
.hb-chips span {
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 8.5px;
  font-weight: 600;
  color: rgba(186, 230, 253, .92);
  background: rgba(30, 110, 184, .22);
  border: 1px solid rgba(125, 211, 252, .24);
  white-space: nowrap;
}

/* 技术服务标签 + AI 客服气泡 */
.hb-tags { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.hb-tags span {
  padding: 2px 6px;
  border-radius: 6px;
  font-size: 8.5px;
  font-weight: 600;
  color: rgba(255, 255, 255, .84);
  background: rgba(255, 255, 255, .08);
  border: 1px solid rgba(255, 255, 255, .13);
  white-space: nowrap;
}
.hb-tags span:first-child { color: #F6D38A; border-color: rgba(245, 158, 11, .32); background: rgba(245, 158, 11, .14); }
.hb-ai {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 8px;
  padding: 3px 8px 3px 4px;
  border-radius: 999px;
  background: rgba(8, 16, 30, .5);
  border: 1px solid rgba(125, 211, 252, .26);
  font-size: 9px;
  font-weight: 600;
  color: #E0F2FE;
  white-space: nowrap;
}
.hb-ai-ico {
  width: 17px;
  height: 17px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, rgba(125, 211, 252, .35), rgba(30, 110, 184, .5));
  color: #E0F2FE;
}
.hb-ai-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #34D399;
  box-shadow: 0 0 8px rgba(52, 211, 153, .85);
  animation: hbBlink 2.4s ease-in-out infinite;
}

@keyframes hbFloat {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
@keyframes hbRise {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: none; }
}
@keyframes hbWire { to { stroke-dashoffset: -20; } }
@keyframes hbBlink {
  0%, 100% { opacity: .55; transform: scale(.85); }
  50% { opacity: 1; transform: scale(1.15); }
}
@keyframes hbPulse {
  0% { transform: scale(.92); opacity: .8; }
  70%, 100% { transform: scale(1.16); opacity: 0; }
}

/* 减少动效 / 低性能档：停掉全部装饰动画（含伪元素），保持静态构图 */
@media (prefers-reduced-motion: reduce) {
  .hero-bento, .hero-bento *, .hero-bento *::before, .hero-bento *::after { animation: none !important; }
}
[data-perf-tier="reduced"] .hero-bento,
[data-perf-tier="reduced"] .hero-bento *,
[data-perf-tier="reduced"] .hero-bento *::before,
[data-perf-tier="reduced"] .hero-bento *::after,
[data-perf-tier="suspended"] .hero-bento,
[data-perf-tier="suspended"] .hero-bento *,
[data-perf-tier="suspended"] .hero-bento *::before,
[data-perf-tier="suspended"] .hero-bento *::after { animation: none !important; }
</style>
