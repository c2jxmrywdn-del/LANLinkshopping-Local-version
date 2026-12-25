<template>
  <TechPageShell>
    <section id="scenario-top" class="tech-hero scenario-hero">
      <div class="tech-hero-grid" aria-hidden="true"></div>
      <div class="ll-blob scenario-blob a" aria-hidden="true"></div>
      <div class="ll-blob scenario-blob b" aria-hidden="true"></div>
      <div class="ll-blob scenario-blob c" aria-hidden="true"></div>
      <div class="tech-hero-copy">
        <span class="tech-eyebrow">
          <Sparkles :size="13" :stroke-width="2.2" />
          {{ isEn ? 'SCENARIO SERVICES · LINE UPGRADE & TECH PATENT' : 'SCENARIO SERVICES · 场景服务' }}
        </span>
        <h1>{{ isEn ? 'Scenario services: one-stop matching from line upgrade to technology landing.' : '场景服务，从产线升级到技术落地的一站式对接' }}</h1>
        <p>
          {{ isEn
            ? 'For manufacturers: line upgrade and retrofit, automation and process optimization, production management/MES diagnosis, quality traceability, equipment connectivity & OEE, supply chain collaboration, carbon data/CBAM compliance coaching, plus full-process services for technical demands, achievements, experts, appraisal, hosting and transactions. The platform matches providers and experts by business type with a dedicated escort.'
            : '面向制造企业的产线升级改造、自动化与工艺优化、生产管理/MES 诊断、质量追溯、设备联网与 OEE、供应链协同、碳数据/CBAM 合规辅导，以及技术需求、成果、专家、评估、托管与交易等全流程服务；平台按业务类型匹配服务商/专家并由专人陪跑' }}
        </p>
        <div class="tech-hero-actions">
          <button type="button" class="tech-btn tech-btn-primary" @click="go('/tech/demands', { publish: 1 })">
            <Plus :size="16" :stroke-width="2.2" /> {{ isEn ? 'Post a demand' : '发布技术需求' }}
          </button>
          <button type="button" class="tech-btn tech-btn-ghost" @click="go('/tech/achievements')">
            <BadgeCheck :size="16" :stroke-width="2.2" /> {{ isEn ? 'Browse achievements' : '浏览成果与专利' }}
          </button>
          <button type="button" class="tech-btn tech-btn-ghost" @click="go('/tech/experts')">
            <Users :size="16" :stroke-width="2.2" /> {{ isEn ? 'Meet the experts' : '找专家/技术经纪人' }}
          </button>
          <button type="button" class="tech-btn tech-btn-ghost" @click="openConsult()">
            <Wrench :size="16" :stroke-width="2.2" /> {{ isEn ? 'Submit a line request' : '提交产线需求' }}
          </button>
          <button type="button" class="tech-btn tech-btn-ghost" @click="go('/factory-twin')">
            <Factory :size="16" :stroke-width="2.2" /> {{ isEn ? 'Digital twin plant' : '数字孪生产线' }}
          </button>
        </div>
        <div class="tech-hero-stats">
          <div v-for="s in heroStats" :key="s.label" class="tech-hero-stat">
            <b class="tech-num">
              <span v-if="s.prefix">{{ s.prefix }}</span>
              <NumberTicker :value="s.value" :decimal-places="s.decimal || 0" />
              <span v-if="s.suffix">{{ s.suffix }}</span>
            </b>
            <span>{{ s.label }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- ===================== 产线升级服务 ===================== -->
    <section id="line-upgrade" class="scenario-block" aria-labelledby="lu-title">
      <header class="scenario-block-head">
        <div class="scenario-block-head-copy">
          <span class="tech-eyebrow-dark">LINE UPGRADE SERVICE</span>
          <h2 id="lu-title">{{ isEn ? 'Line upgrade service' : '产线升级服务' }}</h2>
          <p>
            {{ isEn
              ? 'For line upgrades, automation, process optimization and ramp-up escort, including production management/MES and manufacturing digitalization diagnosis; the platform matches providers by business type with a dedicated escort throughout, and reviewed provider profiles and fulfillment information are available on this page.'
              : '围绕产线升级、自动化改造、工艺优化与投产陪跑，含生产管理/MES 与制造数字化诊断；平台按业务类型匹配服务商，并由专人全程陪跑；已审核服务商画像与履约信息可在本页查看。' }}
          </p>
        </div>
        <div class="scenario-block-actions">
          <a-button type="primary" @click="goWorkOrders">{{ isEn ? 'My work orders' : '我的工单' }}</a-button>
          <a-button @click="scrollToSuppliers">{{ isEn ? 'Provider directory' : '服务商目录' }}</a-button>
          <a-button @click="openConsult()">{{ isEn ? 'Submit line request' : '提交产线需求' }}</a-button>
        </div>
      </header>

      <section class="lu-types" aria-labelledby="lu-types-title">
        <div class="lu-section-head">
          <div>
            <span>BUSINESS TYPES</span>
            <h3 id="lu-types-title">{{ isEn ? 'Business types' : '业务类型' }}</h3>
          </div>
          <p class="lu-types-hint">{{ isEn ? 'Click a business type to open the request drawer with it preselected.' : '点击业务类型，直接打开需求抽屉并预选该类型' }}</p>
        </div>
        <div class="lu-type-grid">
          <button
            v-for="(item, idx) in businessTypes"
            :key="item.value"
            type="button"
            class="lu-type"
            :data-business-type="item.value"
            :data-code="item.value"
            @click="openConsult(item.value)"
          >
            <span class="lu-type-no" aria-hidden="true">{{ String(idx + 1).padStart(2, '0') }}</span>
            <span class="lu-type-main">
              <b>{{ item.label }}</b>
              <small>{{ isEn ? 'Submit request →' : '提交需求 →' }}</small>
            </span>
            <ArrowRight class="lu-type-arrow" :size="14" :stroke-width="2" aria-hidden="true" />
          </button>
        </div>
      </section>

      <!-- MANUFACTURING-SERVICES -->
      <section id="lu-diag" class="lu-diag" aria-labelledby="lu-diag-title">
        <div class="lu-section-head">
          <div>
            <span>MANUFACTURING SERVICES</span>
            <h2 id="lu-diag-title">{{ isEn ? 'Production management & manufacturing services (diagnosis first)' : '生产管理与制造服务（先做诊断）' }}</h2>
          </div>
        </div>
        <p class="lu-diag-desc">
          {{ isEn
            ? 'Technical services for small and medium manufacturers: production management/MES, scheduling, quality traceability, equipment connectivity & OEE, supply chain collaboration and carbon data/CBAM compliance coaching; the platform matches providers by business type with a dedicated escort, and scope is subject to on-site diagnosis and contract.'
            : '面向中小制造企业的生产管理/MES、计划排产、质量追溯、设备联网与 OEE、供应链协同、碳数据/CBAM 合规辅导等技术服务；平台按业务类型匹配服务商并由专人陪跑，具体范围以现场诊断与合同约定为准。' }}
        </p>
        <div class="lu-diag-grid">
          <button
            v-for="item in manufacturingTypes"
            :key="item.value"
            type="button"
            class="lu-diag-card"
            :data-business-type="item.value"
            @click="openConsult(item.value)"
          >
            <b>{{ isEn ? item.labelEn : item.label }}</b>
            <p>{{ isEn ? item.descEn : item.desc }}</p>
            <span class="lu-diag-cta">{{ isEn ? 'Diagnosis first →' : '先做诊断 →' }}</span>
          </button>
        </div>
      </section>
      <!-- /MANUFACTURING-SERVICES -->

      <HomeTechSolution ref="htsRef" embedded />
      <SupplierDirectorySection @consult="openConsult()" />
    </section>

    <!-- ===================== 技术专利服务 ===================== -->
    <section id="tech-patent" class="scenario-block" aria-labelledby="tp-title">
      <header class="scenario-block-head">
        <div class="scenario-block-head-copy">
          <span class="tech-eyebrow-dark">TECH PATENT SERVICE</span>
          <h2 id="tp-title">{{ isEn ? 'Technical patent service' : '技术专利服务' }}</h2>
          <p>
            {{ isEn
              ? 'Connect enterprise technical needs, university achievements, experts, technology brokers and qualified service institutions. One team accompanies you from diagnosis and matching to appraisal, hosting and deal execution.'
              : '连接企业技术需求、高校院所成果、专家与技术经纪人、专业服务机构，提供从诊断、匹配、鉴定、托管到交易交割的全流程陪跑' }}
          </p>
        </div>
        <div class="scenario-block-actions">
          <a-button type="primary" @click="go('/tech/demands', { publish: 1 })">{{ isEn ? 'Post a demand' : '发布技术需求' }}</a-button>
          <a-button @click="go('/tech/workspace')">{{ isEn ? 'Open workspace' : '进入交易工作台' }}</a-button>
        </div>
      </header>

      <section class="tech-section">
        <TechSectionHead
          eyebrow="ECOSYSTEM & POLICY"
          :title="isEn ? 'Policy-aligned, institution-connected' : '政策同频，机构协同'"
          :desc="isEn
            ? 'Policy references and institution profiles are shown for context. Cooperation with any institution is subject to a written agreement; platform listings do not constitute government recognition or endorsement.'
            : '政策依据与机构资料仅作背景展示；与任何机构的合作以书面协议为准，平台展示不构成政府认定或背书'"
        />
        <!-- 机构较多时滚动展示；仅 2–3 家时静态成行，避免滚动副本不足露出空白 -->
        <Marquee v-if="organizations.length > 3" :repeat="2" duration="46s" pause-on-hover gap="0.75rem">
          <div class="tech-marquee-row">
            <div v-for="org in organizations" :key="org.orgId" class="tech-logo-pill">
              <span>{{ org.logoText || org.name.slice(0, 2) }}</span>
              {{ org.name }}
              <small>{{ org.partnershipStatus === 'PARTNER' ? (isEn ? 'Partner' : '已签约') : (isEn ? 'Reference' : '拟合作/参考') }}</small>
            </div>
          </div>
        </Marquee>
        <div v-else class="tech-marquee-row tech-marquee-static">
          <div v-for="org in organizations" :key="org.orgId" class="tech-logo-pill">
            <span>{{ org.logoText || org.name.slice(0, 2) }}</span>
            {{ org.name }}
            <small>{{ org.partnershipStatus === 'PARTNER' ? (isEn ? 'Partner' : '已签约') : (isEn ? 'Reference' : '拟合作/参考') }}</small>
          </div>
        </div>
        <div class="tech-note tech-mt">
          <Landmark :size="20" :stroke-width="1.9" aria-hidden="true" />
          <div>
            <strong>{{ isEn ? 'Our role in the public service system' : '我们在公共服务体系中的角色' }}</strong>
            <span v-if="isEn">
              Government and public platforms provide policy access and traffic; we focus on transaction conversion and
              deep delivery — demand diagnosis, technology brokerage, due diligence, hosting operations and deal execution.
            </span>
            <span v-else>
              政府与公共服务平台提供政策入口与流量，我们负责交易转化与深度交付——需求诊断、技术经纪、尽职调查、
              托管运营与交易执行，避免与公共服务体系直接竞争
            </span>
          </div>
        </div>
      </section>

      <section class="tech-section">
        <TechSectionHead
          eyebrow="SERVICE MATRIX"
          :title="isEn ? 'Eight service lines, one delivery spine' : '八大服务，一条交付主线'"
          :desc="isEn
            ? 'Each line can be used independently, or combined into a full-process engagement managed by a dedicated broker.'
            : '每条服务线都可独立使用，也可由专属技术经纪人组合成一次全流程委托'"
        />
        <div class="tech-bento">
          <button
            v-for="card in serviceCards"
            :key="card.to"
            type="button"
            class="tech-bento-card"
            :class="card.span"
            @click="go(card.to)"
          >
            <span class="tech-icon-chip"><component :is="card.icon" :size="20" :stroke-width="1.9" /></span>
            <h3>{{ card.title }}</h3>
            <p>{{ card.desc }}</p>
            <span class="tech-link tech-mt">{{ isEn ? 'Explore →' : '了解服务 →' }}</span>
          </button>
        </div>
      </section>

      <!-- TECH-MANUFACTURING-SERVICES -->
      <section class="tech-section">
        <TechSectionHead
          eyebrow="MANUFACTURING & PRODUCTION MANAGEMENT"
          :title="isEn ? 'Intelligent manufacturing and production management services' : '智能制造与生产管理服务'"
          :desc="isEn
            ? 'Production management/MES, scheduling, quality traceability, equipment connectivity & OEE, supply chain collaboration and carbon data/CBAM compliance coaching for small and medium manufacturers. Start with a diagnosis; the platform matches providers by business type and assigns a dedicated escort. Scope is subject to on-site diagnosis and contract.'
            : '面向中小制造企业的生产管理/MES、计划排产、质量追溯、设备联网与 OEE、供应链协同、碳数据/CBAM 合规辅导；先做诊断，再按业务类型匹配服务商并由专人陪跑，具体范围以现场诊断与合同约定为准'"
        />
        <div class="tech-mfg-layout">
          <div class="tech-mfg-list">
            <button
              v-for="card in manufacturingCards"
              :key="card.value"
              type="button"
              class="tech-mfg-item"
              :data-business-type="card.value"
              @click="openConsult(card.value)"
            >
              <span class="tech-icon-chip"><component :is="card.icon" :size="18" :stroke-width="1.9" /></span>
              <span class="tech-mfg-item-copy">
                <b>{{ card.title }}</b>
                <small>{{ card.desc }}</small>
              </span>
              <span class="tech-mfg-item-cta">{{ isEn ? 'Book a diagnosis →' : '预约诊断 →' }}</span>
            </button>
          </div>
          <div class="tech-chain">
            <div class="tech-chain-head">
              <span class="tech-eyebrow-dark">AI SERVICE CHAIN</span>
              <h3>{{ isEn ? 'AI service chain: seven stages from diagnosis to settlement' : 'AI 服务链路：从需求诊断到计费结算的七段服务' }}</h3>
              <p>
                {{ isEn
                  ? 'Rules first, models second; AI advises and people confirm; data belongs to the enterprise; activated on demand and accepted by results.'
                  : '先规则后模型；AI 辅助决策、人工确认；数据归企业所有；按需开通、按效果验收' }}
              </p>
            </div>
            <ol class="tech-chain-steps">
              <li v-for="(step, i) in chainSteps" :key="step.value" class="tech-chain-step">
                <em>{{ String(i + 1).padStart(2, '0') }}</em>
                <b>{{ step.title }}</b>
              </li>
            </ol>
          </div>
        </div>

        <!-- 能力矩阵：AI 赋能 / 物联网制造 / 智能化管理 / 定制化服务 -->
        <div class="tech-cap-head">
          <span class="tech-eyebrow-dark">CAPABILITY MATRIX</span>
          <h3>{{ isEn ? 'Four capability groups: from AI enablement to customized service' : '四类核心能力：AI 赋能 · 物联网制造 · 智能化管理 · 定制化服务' }}</h3>
          <p>
            {{ isEn
              ? 'Covers AI scheduling, simulation and modeling, equipment connectivity and data linkage, real-time alerts and dynamic lines, lightweight and tiered configuration; click "Book a diagnosis" to submit a request with the matching business type.'
              : '覆盖 AI 计划排产与仿真建模、设备联网与数据联动、实时预警与动态产线、轻量化与分级选配；点击「预约诊断」按对应业务类型提交需求' }}
          </p>
        </div>
        <div class="tech-cap-grid" aria-label="能力矩阵">
          <article v-for="group in capabilityGroups" :key="group.key" class="tech-cap-card">
            <div class="tech-card-top">
              <span class="tech-icon-chip"><component :is="group.icon" :size="18" :stroke-width="1.9" /></span>
              <span class="tech-chip indigo">{{ group.badge }}</span>
            </div>
            <h3>{{ isEn ? group.labelEn : group.label }}</h3>
            <p>{{ isEn ? group.descEn : group.desc }}</p>
            <ul class="tech-cap-items">
              <li v-for="item in group.items" :key="item.label">
                <b>{{ isEn ? item.labelEn : item.label }}</b>
                <small>{{ isEn ? item.descEn : item.desc }}</small>
              </li>
            </ul>
            <button type="button" class="tech-link tech-cap-cta" @click="openConsult(group.businessType)">
              {{ isEn ? 'Book a diagnosis →' : '预约诊断 →' }}
            </button>
          </article>
        </div>
      </section>
      <!-- /TECH-MANUFACTURING-SERVICES -->

      <section class="tech-section">
        <TechSectionHead
          eyebrow="WHY DIFFERENT"
          :title="isEn ? 'Built around outcomes, not listings' : '不以挂牌量为目标，以真实成交为结果'"
          :desc="isEn
            ? 'The market already has enough listing platforms. The scarce capability is turning a patent into a verified, deliverable and bankable collaboration.'
            : '市场不缺信息撮合平台，缺的是把专利变成可验证、可交付、可融资合作的能力'"
        />
        <div class="tech-grid">
          <article v-for="item in differentiators" :key="item.no" class="tech-card">
            <div class="tech-card-top">
              <span class="tech-icon-chip"><component :is="item.icon" :size="20" :stroke-width="1.9" /></span>
              <span class="tech-chip indigo">{{ item.no }}</span>
            </div>
            <h3>{{ item.title }}</h3>
            <p>{{ item.desc }}</p>
          </article>
        </div>
      </section>

      <section class="tech-cta">
        <div>
          <span class="tech-eyebrow">{{ isEn ? 'START SMALL, PROVE THE DEAL' : '从小切口开始，把第一单跑通' }}</span>
          <h2>{{ isEn ? 'One patent. One need. One broker.' : '一件专利，一条需求，一位经纪人' }}</h2>
          <p>
            {{ isEn
              ? 'Pilot in intelligent manufacturing and advanced materials, then replicate the playbook to adjacent industries.'
              : '先在智能制造与新材料做透，再把方法论复制到相邻行业；用真实成交验证模式，而不是用挂牌量证明存在感' }}
          </p>
        </div>
        <div class="tech-cta-actions">
          <button type="button" class="tech-btn tech-btn-primary" @click="go('/tech/demands', { publish: 1 })">
            {{ isEn ? 'Post a demand' : '发布需求' }}
          </button>
          <button type="button" class="tech-btn tech-btn-ghost" @click="go('/tech/hosting')">
            {{ isEn ? 'Host a patent' : '申请专利托管' }}
          </button>
        </div>
      </section>

      <section class="tech-section">
        <TechSectionHead
          eyebrow="FULL-PROCESS ACCOMPANIMENT"
          :title="isEn ? 'A broker-led delivery path' : '技术经纪人主导的全流程陪跑'"
          :desc="isEn
            ? 'Every engagement is tracked as a project with milestones, deliverables and next actions in the workspace.'
            : '每一次委托都会生成带里程碑、交付物与下一步动作的项目，并在工作台持续跟踪'"
        />
        <div class="tech-process">
          <div v-for="(step, i) in processSteps" :key="step.title" class="tech-process-step">
            <em>{{ String(i + 1).padStart(2, '0') }}</em>
            <b>{{ step.title }}</b>
            <span>{{ step.desc }}</span>
          </div>
        </div>
      </section>

      <section class="tech-section">
        <TechSectionHead
          eyebrow="FEATURED EXPERTS"
          :title="isEn ? 'Invite-only experts and brokers' : '定向邀请的专家与技术经纪人'"
          :desc="isEn
            ? 'Every profile is reviewed before listing. Experts provide technical judgement; brokers own the delivery path.'
            : '专家与技术经纪人经定向邀请与资料核验后入驻；专家负责技术判断，经纪人负责交付路径'"
        >
          <template #action>
            <button type="button" class="tech-link" @click="go('/tech/experts')">
              {{ isEn ? 'View all →' : '查看全部 →' }}
            </button>
          </template>
        </TechSectionHead>
        <div v-if="loading" class="tech-grid">
          <div v-for="i in 4" :key="i" class="tech-card"><a-skeleton active :paragraph="{ rows: 4 }" /></div>
        </div>
        <div v-else class="tech-grid">
          <TechExpertCard
            v-for="expert in experts"
            :key="expert.expertId"
            :expert="expert"
            @view="go('/tech/experts', { expert: expert.expertId })"
            @consult="go('/tech/experts', { expert: expert.expertId, consult: 1 })"
          />
        </div>
      </section>

      <section class="tech-section">
        <div class="tech-split">
          <div>
            <TechSectionHead
              eyebrow="LIVE DEMANDS"
              :title="isEn ? 'Enterprise needs, translated' : '正在寻找解决方案的企业需求'"
            >
              <template #action>
                <button type="button" class="tech-link" @click="go('/tech/demands')">{{ isEn ? 'All →' : '全部 →' }}</button>
              </template>
            </TechSectionHead>
            <div v-if="!demands.length" class="tech-empty">{{ isEn ? 'No active demands yet.' : '暂无公开需求' }}</div>
            <div v-else class="tech-stack">
              <TechDemandCard
                v-for="demand in demands"
                :key="demand.demandId"
                :demand="demand"
                @view="go('/tech/demands', { id: demand.demandId })"
                @contact="go('/tech/experts', { demand: demand.demandId })"
              />
            </div>
          </div>
          <div>
            <TechSectionHead
              eyebrow="DORMANT PATENTS & ACHIEVEMENTS"
              :title="isEn ? 'Assets waiting for a route to market' : '等待被激活的成果与沉睡专利'"
            >
              <template #action>
                <button type="button" class="tech-link" @click="go('/tech/achievements')">{{ isEn ? 'All →' : '全部 →' }}</button>
              </template>
            </TechSectionHead>
            <div v-if="!achievements.length" class="tech-empty">{{ isEn ? 'No listed achievements yet.' : '暂无公开成果' }}</div>
            <div v-else class="tech-stack">
              <TechAchievementCard
                v-for="achievement in achievements"
                :key="achievement.achievementId"
                :achievement="achievement"
                @view="go('/tech/achievements', { id: achievement.achievementId })"
                @assess="go('/tech/achievements', { id: achievement.achievementId, assess: 1 })"
              />
            </div>
          </div>
        </div>
      </section>

      <section class="tech-section">
        <TechSectionHead
          eyebrow="POLICY LIBRARY"
          :title="isEn ? 'Policy is part of the product' : '把政策依据做进产品'"
          :desc="isEn
            ? 'Open licensing, dynamic patent inventory, pre-application assessment and technology-contract registration are all supported by policy.'
            : '开放许可、专利动态盘点、申请前评估与技术合同登记，都有明确的政策与标准依据'"
        >
          <template #action>
            <button type="button" class="tech-link" @click="go('/tech/policies')">{{ isEn ? 'Policy center →' : '政策专区 →' }}</button>
          </template>
        </TechSectionHead>
        <div class="tech-grid">
          <a
            v-for="policy in policies"
            :key="policy.policyId"
            class="tech-card tech-policy-card"
            :href="policy.url || undefined"
            target="_blank"
            rel="noopener noreferrer"
          >
            <div class="tech-card-top">
              <span class="tech-chip cyan">{{ policy.region }}</span>
              <span class="tech-chip">{{ policy.category }}</span>
            </div>
            <h3>{{ policy.title }}</h3>
            <p>{{ policy.summary }}</p>
            <div class="tech-card-foot">
              <span class="tech-muted">{{ policy.issuer }}</span>
              <span class="tech-link">{{ policy.highlight }} <ExternalLink :size="12" /></span>
            </div>
          </a>
        </div>
      </section>
    </section>

  </TechPageShell>
</template>

<script setup>
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Sparkles,
  Plus,
  Users,
  BadgeCheck,
  Landmark,
  ExternalLink,
  MessageSquare,
  Stethoscope,
  Handshake,
  FileCheck,
  ArchiveRestore,
  Building2,
  Cloud,
  ArrowLeftRight,
  ArrowRight,
  Target,
  Percent,
  Gauge,
  FlaskConical,
  ShieldCheck,
  Route,
  Search,
  CheckCircle,
  PackageCheck,
  TrendingUp,
  Factory,
  CalendarClock,
  ScanSearch,
  Link2,
  Leaf,
  Wrench,
  BrainCircuit,
  RadioTower,
  Radar,
  Settings2
} from 'lucide-vue-next'
import {
  LINE_UPGRADE_BUSINESS_TYPES,
  MANUFACTURING_SERVICE_TYPES,
  MANUFACTURING_CAPABILITY_GROUPS,
  normalizeBusinessTypeCode
} from '../../utils/techWorkOrder'
import {
  isScenarioJumpLocked,
  lockScenarioJump,
  scrollToScenarioAnchor,
  syncScenarioHash
} from '../../utils/scenarioNav'
import { techApi } from '../../api'
import { useTechLang } from '../../utils/techLang'
import TechPageShell from '../../components/techservice/TechPageShell.vue'
import TechSectionHead from '../../components/techservice/TechSectionHead.vue'
import TechExpertCard from '../../components/techservice/TechExpertCard.vue'
import TechDemandCard from '../../components/techservice/TechDemandCard.vue'
import TechAchievementCard from '../../components/techservice/TechAchievementCard.vue'
import HomeTechSolution from '../../components/techservice/HomeTechSolution.vue'
import SupplierDirectorySection from '../../components/techservice/SupplierDirectorySection.vue'
import NumberTicker from '../../components/ui/NumberTicker.vue'
import Marquee from '../../components/ui/Marquee.vue'

const route = useRoute()
const router = useRouter()
const { isEn } = useTechLang()

const loading = ref(true)
const overview = ref({})
const experts = computed(() => overview.value.experts || [])
const demands = computed(() => overview.value.demands || [])
const achievements = computed(() => overview.value.achievements || [])
const organizations = computed(() => overview.value.organizations || [])
const policies = computed(() => overview.value.policies || [])

const heroStats = computed(() => {
  const s = overview.value.stats || {}
  return [
    {
      label: isEn.value ? 'Experts & brokers' : '专家与技术经纪人',
      value: Number(s.experts || 0) + Number(s.brokers || 0),
      suffix: '+'
    },
    {
      label: isEn.value ? 'Active demands' : '在库技术需求',
      value: Number(s.demands || 0)
    },
    {
      label: isEn.value ? 'Achievements' : '成果与专利',
      value: Number(s.achievements || 0)
    },
    {
      label: isEn.value ? 'Deal value (¥10k)' : '累计交易额（万元）',
      value: Math.round(Number(s.dealAmount || 0) / 10000),
      prefix: '¥'
    }
  ]
})

const SERVICE_CARDS = [
  {
    icon: markRaw(MessageSquare),
    to: '/tech/exchange',
    span: 'span-6 dark', // legacy dark = 浅天蓝主推卡
    zh: '技术交流',
    en: 'Tech exchange',
    zhDesc: '专家专栏、问答与讨论，把“技术语言”翻译成企业能理解的问题与方案',
    enDesc: 'Expert columns, Q&A and discussions that translate technical language into business decisions.'
  },
  {
    icon: markRaw(Stethoscope),
    to: '/tech/experts',
    span: 'span-6 tint',
    zh: '专业技术咨询',
    en: 'Expert consultation',
    zhDesc: '一对一预约专家或技术经纪人，先判断“值不值得做”，再决定投入',
    enDesc: 'Book an expert or broker to judge feasibility before committing budget or resources.'
  },
  {
    icon: markRaw(Handshake),
    to: '/tech/demands',
    span: 'span-4',
    zh: '供需对接',
    en: 'Matchmaking',
    zhDesc: '企业需求与成果库双向匹配，AI 快筛 + 技术经纪人深谈',
    enDesc: 'Two-way matching between demands and achievements, with AI screening and broker-led deep dives.'
  },
  {
    icon: markRaw(FileCheck),
    to: '/tech/appraisal',
    span: 'span-4',
    zh: '成果鉴定',
    en: 'Appraisal',
    zhDesc: '材料辅导、机构对接与流程跟踪；评价结论由合作机构独立出具',
    enDesc: 'Material preparation, institution matching and process tracking; conclusions are issued by partner institutions.'
  },
  {
    icon: markRaw(ArchiveRestore),
    to: '/tech/hosting',
    span: 'span-4',
    zh: '沉睡专利盘活',
    en: 'Dormant patent activation',
    zhDesc: '权属与年费核查、技术画像、许可/转让方案与买家匹配',
    enDesc: 'Ownership and annuity checks, technology profiling, licensing/assignment design and buyer matching.'
  },
  {
    icon: markRaw(Building2),
    to: '/tech/hosting',
    span: 'span-4',
    zh: '机构托管',
    en: 'Agency hosting',
    zhDesc: '严选知识产权服务机构，按里程碑验收，服务过程可追踪',
    enDesc: 'Curated IP service institutions, milestone acceptance and traceable delivery.'
  },
  {
    icon: markRaw(Cloud),
    to: '/tech/hosting',
    span: 'span-4',
    zh: 'SaaS 工具托管',
    en: 'SaaS tool hosting',
    zhDesc: '专利监控、年费预警、竞品动态与 FTO 初筛，按订阅开通',
    enDesc: 'Patent monitoring, annuity alerts, competitor tracking and FTO screening on subscription.'
  },
  {
    icon: markRaw(ArrowLeftRight),
    to: '/tech/workspace',
    span: 'span-4',
    zh: '收储-托管-交易',
    en: 'Acquisition-hosting-deal',
    zhDesc: '从意向、尽调、合同到交割的全链路项目；资金监管由持牌机构办理',
    enDesc: 'Intent, due diligence, contract and closing in one project; escrow is handled by licensed institutions.'
  }
]
const serviceCards = computed(() => SERVICE_CARDS.map((c) => ({
  ...c,
  title: isEn.value ? c.en : c.zh,
  desc: isEn.value ? c.enDesc : c.zhDesc
})))

const MFG_ICONS = {
  MES_DIAGNOSIS: markRaw(Factory),
  PRODUCTION_PLANNING: markRaw(CalendarClock),
  QUALITY_TRACEABILITY: markRaw(ScanSearch),
  EQUIPMENT_OEE: markRaw(Gauge),
  SUPPLY_CHAIN_COLLAB: markRaw(Link2),
  CARBON_CBAM: markRaw(Leaf)
}
const manufacturingCards = computed(() => MANUFACTURING_SERVICE_TYPES.map((item) => ({
  value: item.value,
  icon: MFG_ICONS[item.value] || markRaw(Factory),
  title: isEn.value ? item.labelEn : item.label,
  desc: isEn.value ? item.descEn : item.desc
})))

const CHAIN_STEPS = [
  { value: 'DIAGNOSIS', zh: '需求诊断', en: 'Diagnosis' },
  { value: 'DATA', zh: '数据准备', en: 'Data preparation' },
  { value: 'MODEL', zh: '模型/知识', en: 'Models & knowledge' },
  { value: 'APPLICATION', zh: '智能应用', en: 'Intelligent apps' },
  { value: 'DELIVERY', zh: '服务交付', en: 'Service delivery' },
  { value: 'ITERATION', zh: '运营迭代', en: 'Operations & iteration' },
  { value: 'BILLING', zh: '计费结算', en: 'Billing & settlement' }
]
const chainSteps = computed(() => CHAIN_STEPS.map((s) => ({
  value: s.value,
  title: isEn.value ? s.en : s.zh
})))

const CAP_ICONS = {
  AI: markRaw(BrainCircuit),
  IOT: markRaw(RadioTower),
  MANAGEMENT: markRaw(Radar),
  CUSTOM: markRaw(Settings2)
}
const capabilityGroups = computed(() => MANUFACTURING_CAPABILITY_GROUPS.map((group) => ({
  ...group,
  icon: CAP_ICONS[group.key] || markRaw(Factory)
})))

const DIFFERENTIATORS = [
  {
    no: '01',
    icon: markRaw(Target),
    zh: '垂直行业先做透',
    en: 'Vertical depth first',
    zhDesc: '先聚焦智能制造与新材料，形成技术路线图、买家画像与成交方法论，再复制到相邻行业',
    enDesc: 'Start with intelligent manufacturing and advanced materials; build the technology map, buyer profiles and playbook before expanding.'
  },
  {
    no: '02',
    icon: markRaw(Percent),
    zh: '结果导向收费',
    en: 'Outcome-based pricing',
    zhDesc: '专利零门槛进场托管，成交后按 15–25% 分成；“不成交不收费”是获客与信任的起点',
    enDesc: 'Zero-threshold hosting; 15–25% success fee. “No deal, no fee” is the starting point for trust and acquisition.'
  },
  {
    no: '03',
    icon: markRaw(Gauge),
    zh: '国标化 AI 快筛',
    en: 'Standard-aligned AI screening',
    zhDesc: '参考 GB/T 44731-2024 与 GB/T 42748-2023 的方法框架，先做法律—技术—经济三维快筛',
    enDesc: 'A legal–technical–economic quick screen aligned with GB/T 44731-2024 and GB/T 42748-2023 methodology.'
  },
  {
    no: '04',
    icon: markRaw(FlaskConical),
    zh: '补位概念验证与中试',
    en: 'Validation & pilot gap',
    zhDesc: '不直接撮合“专利→企业”，而是牵线中试资源、共享实验室与二次开发团队，先验证再交易',
    enDesc: 'Rather than pushing patents directly to buyers, connect pilot lines, shared labs and engineering teams before a deal.'
  },
  {
    no: '05',
    icon: markRaw(ShieldCheck),
    zh: '可信交易机制',
    en: 'Trust infrastructure',
    zhDesc: '权属前置核查、交易材料存证、合同模板与持牌机构资金监管，降低交易崩单概率',
    enDesc: 'Ownership pre-checks, evidence hashing, contract templates and licensed escrow reduce deal failure.'
  }
]
const differentiators = computed(() => DIFFERENTIATORS.map((d, i) => ({
  ...d,
  title: isEn.value ? d.en : d.zh,
  desc: isEn.value ? d.enDesc : d.zhDesc,
  delay: i * 60
})))

const PROCESS = [
  {
    icon: markRaw(Search),
    zh: '需求诊断',
    en: 'Diagnosis',
    zhDesc: '把模糊需求拆成技术问题、验收指标与预算边界',
    enDesc: 'Turn a vague need into technical questions, acceptance metrics and budget boundaries.'
  },
  {
    icon: markRaw(Route),
    zh: '资源匹配',
    en: 'Matching',
    zhDesc: 'AI 快筛成果与专家，技术经纪人组织深度对接',
    enDesc: 'AI screens achievements and experts; the broker arranges deep conversations.'
  },
  {
    icon: markRaw(CheckCircle),
    zh: '尽调与方案',
    en: 'Diligence & plan',
    zhDesc: '权属、年费、许可状态与成熟度核查，形成交易/合作结构',
    enDesc: 'Verify ownership, annuities, licenses and maturity; design the deal structure.'
  },
  {
    icon: markRaw(PackageCheck),
    zh: '签约与履约',
    en: 'Contract & delivery',
    zhDesc: '合同辅导、里程碑拆解与交付物验收，过程留痕',
    enDesc: 'Contract guidance, milestone breakdown and deliverable acceptance with a full audit trail.'
  },
  {
    icon: markRaw(TrendingUp),
    zh: '验收与转化',
    en: 'Acceptance & scale',
    zhDesc: '验收、收益分配与后续融资/产业化资源对接',
    enDesc: 'Acceptance, revenue sharing and follow-on financing or industrialization resources.'
  }
]
const processSteps = computed(() => PROCESS.map((p) => ({
  title: isEn.value ? p.en : p.zh,
  desc: isEn.value ? p.enDesc : p.zhDesc
})))

// ===== 产线升级区块（原 LineUpgrade 页迁入） =====
const htsRef = ref(null)
const businessTypes = LINE_UPGRADE_BUSINESS_TYPES
const manufacturingTypes = MANUFACTURING_SERVICE_TYPES

function go(path, query) {
  router.push({ path, query })
}

function openConsult(businessType) {
  const code = normalizeBusinessTypeCode(businessType)
  if (typeof htsRef.value?.consult === 'function') {
    return htsRef.value.consult(code || undefined)
  }
  router.push({ path: '/scenario', hash: '#tech-solution' })
  return ''
}

// 从旧链接 /line-upgrade?type=CODE（重定向到 /scenario?type=CODE#line-upgrade）进入：
// 自动打开咨询抽屉并预选业务类型；未登录时 consult 跳转登录并携带完整 redirect（含 ?type=），
// 登录回来后再自动打开
function applyTypeFromQuery() {
  const code = normalizeBusinessTypeCode(route.query.type)
  if (!code) return
  const result = openConsult(code)
  if (result === 'login') return
  // 打开后移除 type，避免关闭抽屉后刷新反复弹出；保留其它 query 与 hash
  const { type, ...rest } = route.query
  if (type !== undefined) {
    router.replace({ path: route.path, query: rest, hash: route.hash })
  }
}

function goWorkOrders() {
  router.push({ name: 'tech-work-orders' })
}

function scrollToSuppliers() {
  lockScenarioJump()
  clearPendingHash()
  scrollToScenarioAnchor('suppliers')
  syncScenarioHash(router, route, 'suppliers')
}

// 深链锚点：#line-upgrade / #lu-diag / #suppliers / #tech-patent / #tech-solution
// 深链锚点：#line-upgrade / #lu-diag / #suppliers / #tech-patent / #tech-solution
const SCENARIO_ANCHOR_IDS = ['line-upgrade', 'lu-diag', 'suppliers', 'tech-patent']

// 深链落点稳定化：服务商目录 / 专家 / 需求 / 成果为异步加载，内容高度变化会把目标锚点推走；
// 待落点期间（≤4s）随布局变化自动重新对齐，用户主动滚动或点击导航后立即解除
let pendingHashId = ''
let settleDeadline = 0
let settleRaf = 0
let bodyObserver = null

function clearPendingHash() {
  pendingHashId = ''
  settleDeadline = 0
}

function settleHash() {
  if (!pendingHashId || isScenarioJumpLocked()) return
  if (Date.now() > settleDeadline) { clearPendingHash(); return }
  scrollToScenarioAnchor(pendingHashId, { smooth: false })
}

function scheduleSettle() {
  if (!pendingHashId || settleRaf) return
  settleRaf = requestAnimationFrame(() => {
    settleRaf = 0
    settleHash()
  })
}

function scrollToHash() {
  const hash = route.hash
  if (!hash || hash === '#') { clearPendingHash(); return }
  const id = hash.slice(1)
  if (id === 'scenario-top') {
    clearPendingHash()
    if (!isScenarioJumpLocked()) window.scrollTo({ top: 0, behavior: 'auto' })
    return
  }
  if (!SCENARIO_ANCHOR_IDS.includes(id) && id !== 'tech-solution') return
  if (isScenarioJumpLocked()) { clearPendingHash(); return }
  pendingHashId = id
  settleDeadline = Date.now() + 4000
  nextTick(() => {
    requestAnimationFrame(() => {
      settleHash()
    })
  })
}

function onUserScrollIntent() {
  clearPendingHash()
}

onMounted(() => {
  scrollToHash()
  nextTick(applyTypeFromQuery)
  window.addEventListener('wheel', onUserScrollIntent, { passive: true })
  window.addEventListener('touchstart', onUserScrollIntent, { passive: true })
  window.addEventListener('keydown', onUserScrollIntent)
  // 观察 #app（页面内容真实高度随异步数据变化）；body 高度固定为视口高，监听 body 不会触发
  const settleTarget = document.getElementById('app') || document.body
  if (typeof ResizeObserver === 'function' && settleTarget) {
    bodyObserver = new ResizeObserver(() => scheduleSettle())
    bodyObserver.observe(settleTarget)
  }
})
onBeforeUnmount(() => {
  clearPendingHash()
  if (settleRaf) cancelAnimationFrame(settleRaf)
  if (bodyObserver) bodyObserver.disconnect()
  window.removeEventListener('wheel', onUserScrollIntent)
  window.removeEventListener('touchstart', onUserScrollIntent)
  window.removeEventListener('keydown', onUserScrollIntent)
})
watch(() => route.query.type, (val) => {
  if (val) nextTick(applyTypeFromQuery)
})
watch(() => route.hash, scrollToHash)

onMounted(async () => {
  try {
    overview.value = await techApi.overview()
  } catch (e) {
    overview.value = {}
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
/* 大圆角渐变 + 漂移光斑：首屏保留唯一大 banner，同时收紧留白与字号 */
.scenario-hero { padding: clamp(22px, 3vw, 40px); margin-bottom: 16px; border-radius: 36px; }
.scenario-blob { z-index: 0; }
.scenario-blob.a { --blob-s: 360px; --blob-c: rgba(125, 211, 252, 0.75); left: -90px; top: -110px; animation: llBlobV 22s ease-in-out infinite alternate; }
.scenario-blob.b { --blob-s: 300px; --blob-c: rgba(165, 180, 252, 0.55); right: -70px; top: -80px; animation: llBlobC 34s -8s ease-in-out infinite alternate; }
.scenario-blob.c { --blob-s: 260px; --blob-c: rgba(200, 164, 92, 0.35); right: 18%; bottom: -120px; animation: llBlobV 28s -6s ease-in-out infinite alternate-reverse; }
@media (prefers-reduced-motion: reduce) {
  .scenario-blob { animation: none; }
}
.scenario-hero h1 { margin: 12px 0 10px; font-size: clamp(26px, 3.4vw, 40px); }
.scenario-hero .tech-hero-actions { margin-top: 18px; }
.scenario-hero .tech-hero-stats { margin-top: 20px; gap: 10px; }
.scenario-hero .tech-hero-stat { padding: 10px 14px; }
.scenario-hero .tech-hero-stat b { font-size: 22px; }
.tech-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; align-items: start; }
.tech-stack { display: flex; flex-direction: column; gap: 8px; }
.tech-policy-card { text-decoration: none; color: inherit; }
.tech-policy-card h3 { font-size: 15px; }
.tech-policy-card .tech-card-foot { margin-top: 10px; }
.tech-cta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  position: relative;
  overflow: hidden;
  margin: 28px 0 8px;
  padding: 24px 26px;
  border-radius: 28px;
  color: var(--ll-ink, #0F172A);
  background:
    radial-gradient(80% 120% at 100% 0%, rgba(125, 211, 252, 0.35) 0%, transparent 60%),
    linear-gradient(135deg, #F2F9FF 0%, #DFF1FE 48%, #C9E8FB 100%);
  border: 1px solid #C9E2F6;
  box-shadow: 0 20px 54px -28px rgba(30, 110, 184, 0.42);
}
.tech-cta h2 { margin: 8px 0 6px; font-size: clamp(20px, 2.4vw, 26px); letter-spacing: -0.02em; }
.tech-cta p { margin: 0; max-width: 620px; color: var(--ll-muted, #64748B); font-size: 13px; line-height: 1.7; }
.tech-cta-actions { display: flex; flex-wrap: wrap; gap: 8px; flex: 0 0 auto; }
button.tech-bento-card { text-align: left; font: inherit; cursor: pointer; }
button.tech-bento-card:focus-visible,
button.tech-mfg-item:focus-visible,
button.lu-diag-card:focus-visible,
button.lu-type:focus-visible {
  outline: 2px solid var(--ll-primary, #1E6EB8);
  outline-offset: 2px;
}
/* 紧凑制造服务条目（技术专利区块内，与产线升级区诊断卡去重） */
.tech-mfg-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr);
  gap: 12px;
  align-items: start;
}
.tech-mfg-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tech-mfg-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 56px;
  padding: 10px 12px;
  border: 1px solid rgba(30, 110, 184, 0.12);
  border-radius: 16px;
  background: linear-gradient(160deg, #FFFFFF 0%, #F4FAFF 100%);
  color: var(--ll-ink, #0F172A);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, background-color 0.18s ease;
}
.tech-mfg-item:hover { border-color: var(--ll-primary, #1E6EB8); background: var(--ll-card-soft, #fbfcfe); }
.tech-mfg-item .tech-icon-chip { width: 36px; height: 36px; border-radius: var(--ll-radius-sm, 8px); flex-shrink: 0; }
.tech-mfg-item-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.tech-mfg-item-copy b { font-size: 13.5px; line-height: 1.4; }
.tech-mfg-item-copy small { font-size: 12px; line-height: 1.55; color: var(--ll-muted, #64748B); }
.tech-mfg-item-cta { flex-shrink: 0; font-size: 12px; font-weight: 700; color: var(--ll-primary, #1E6EB8); white-space: nowrap; }
.tech-chain {
  margin-top: 0;
  padding: 14px 16px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  border-radius: 22px;
  background: linear-gradient(150deg, #F4FAFF 0%, #E8F4FE 60%, #F8FCFF 100%);
}
.tech-chain-head h3 { margin: 4px 0 4px; font-size: 16px; letter-spacing: -0.02em; }
.tech-chain-head p { margin: 0; color: var(--ll-muted, #64748B); font-size: 12.5px; line-height: 1.65; }
.tech-chain-steps {
  list-style: none;
  margin: 10px 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.tech-chain-step {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--ll-border, #e5e7eb);
  border-radius: var(--ll-radius-sm, 8px);
  background: var(--ll-card, #fff);
}
.tech-chain-step em {
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  color: var(--ll-primary, #1E6EB8);
  font-variant-numeric: tabular-nums;
}
.tech-chain-step b { font-size: 12.5px; line-height: 1.4; }
/* 能力矩阵：AI 赋能 / 物联网制造 / 智能化管理 / 定制化服务 */
.tech-cap-head { margin: 18px 2px 10px; }
.tech-cap-head h3 { margin: 4px 0 4px; font-size: 16px; letter-spacing: -0.02em; }
.tech-cap-head p { margin: 0; max-width: 760px; color: var(--ll-muted, #64748B); font-size: 12.5px; line-height: 1.65; }
.tech-cap-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.tech-cap-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  border-radius: 22px;
  background: linear-gradient(160deg, #FFFFFF 0%, #F4FAFF 64%, #E8F4FE 100%);
  box-shadow: 0 14px 34px -24px rgba(30, 110, 184, 0.35);
}
.tech-cap-card h3 { margin: 8px 0 4px; font-size: 15.5px; line-height: 1.35; letter-spacing: -0.02em; }
.tech-cap-card p { margin: 0; color: var(--ll-muted, #64748B); font-size: 12.5px; line-height: 1.6; }
.tech-cap-items { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.tech-cap-items li { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border: 1px solid var(--ll-border, #e5e7eb); border-radius: var(--ll-radius-sm, 8px); background: rgba(255, 255, 255, 0.72); }
.tech-cap-items b { font-size: 12.5px; line-height: 1.4; }
.tech-cap-items small { font-size: 11.5px; line-height: 1.55; color: var(--ll-muted, #64748B); }
.tech-cap-cta { align-self: flex-start; margin-top: auto; padding: 10px 0 0; border: 0; background: none; cursor: pointer; }
.tech-cap-cta:focus-visible { outline: 2px solid var(--ll-primary, #1E6EB8); outline-offset: 2px; }
/* 深色模式：AI 服务链路浅底块翻转深底，避免白底 + 浅色文字不可读（与 techservice.css 暗色覆盖一致） */
[data-theme='dark'] .tech-chain { background: linear-gradient(180deg, rgba(17, 24, 39, .92), rgba(22, 32, 46, .86)); border-color: rgba(255, 255, 255, .08); }
[data-theme='dark'] .tech-chain-step { background: #111827; border-color: rgba(255, 255, 255, .08); }
[data-theme='dark'] .tech-chain-step b { color: #e8edf5; }
[data-theme='dark'] .tech-chain-step em { color: #7DD3FC; }
[data-theme='dark'] .tech-chain-head h3 { color: #e8edf5; }
[data-theme='dark'] .tech-cap-head h3 { color: #e8edf5; }
[data-theme='dark'] .tech-cap-head p,
[data-theme='dark'] .tech-cap-card p,
[data-theme='dark'] .tech-cap-items small { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .tech-cap-card { background: linear-gradient(180deg, rgba(17, 24, 39, .92), rgba(22, 32, 46, .86)); border-color: rgba(255, 255, 255, .08); box-shadow: none; }
[data-theme='dark'] .tech-cap-card h3,
[data-theme='dark'] .tech-cap-items b { color: #e8edf5; }
[data-theme='dark'] .tech-cap-items li { background: #111827; border-color: rgba(255, 255, 255, .08); }
[data-theme='dark'] .tech-cap-cta { color: #7DD3FC; }
[data-theme='dark'] .tech-mfg-item { background: #111827; border-color: rgba(255, 255, 255, .08); color: #e8edf5; }
[data-theme='dark'] .tech-mfg-item:hover { border-color: rgba(125, 211, 252, .4); background: #111827; }
[data-theme='dark'] .tech-mfg-item-copy small { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .tech-mfg-item-cta { color: #7DD3FC; }
[data-theme='dark'] .tech-cta { background: #111827; border-color: rgba(255, 255, 255, .08); color: #e8edf5; }

/* ===== 场景服务：统一区块头部（产线升级 / 技术专利同一套浅色 header 样式） ===== */
.scenario-block { scroll-margin-top: var(--ll-scenario-anchor-offset, 188px); }
#line-upgrade { margin-top: 20px; }
#tech-patent { margin-top: 32px; }
.scenario-block-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin: 0 0 14px;
}
.scenario-block-head-copy { min-width: 0; }
.scenario-block-head h2 { margin: 5px 0 6px; font-size: clamp(22px, 2.6vw, 30px); line-height: 1.18; letter-spacing: -0.03em; }
.scenario-block-head p { margin: 0; max-width: 760px; color: var(--ll-muted, #64748B); font-size: 13.5px; line-height: 1.7; }
.scenario-block-actions { display: flex; flex-wrap: wrap; gap: 8px; flex-shrink: 0; }
.scenario-block-actions :deep(.ant-btn) { min-height: 40px; }
.scenario-block-actions :deep(.ant-btn:focus-visible) { outline: 2px solid var(--ll-primary, #1E6EB8); outline-offset: 2px; }

.lu-section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.lu-section-head span { font-size: 10px; font-weight: 700; letter-spacing: 0.14em; color: var(--ll-muted, #64748B); }
.lu-section-head h2,
.lu-section-head h3 { margin: 3px 0 0; font-size: 18px; letter-spacing: -0.02em; }
.lu-types-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--ll-muted, #64748B); }

.lu-types { margin: 0 0 12px; padding: 16px 18px; border: 1px solid rgba(30, 110, 184, 0.14); border-radius: 24px; background: linear-gradient(160deg, #FFFFFF 0%, #F4FAFF 58%, #E8F4FE 100%); box-shadow: 0 12px 34px -22px rgba(30, 110, 184, 0.34); }
.lu-type-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.lu-type {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  padding: 8px 10px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  border-radius: 16px;
  background: linear-gradient(165deg, #FFFFFF 0%, #F3FAFF 100%);
  color: var(--ll-ink, #0F172A);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease;
}
.lu-type-no {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 10px;
  background: linear-gradient(145deg, rgba(30, 110, 184, 0.16), rgba(14, 165, 233, 0.1));
  color: var(--ll-primary, #1E6EB8);
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.lu-type-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
.lu-type-main b { font-size: 13px; font-weight: 600; line-height: 1.35; }
.lu-type-main small { font-size: 11.5px; line-height: 1.3; color: var(--ll-muted, #64748B); }
.lu-type-arrow { flex-shrink: 0; color: var(--ll-muted, #64748B); transition: transform 0.18s ease, color 0.18s ease; }
.lu-type:hover { border-color: var(--ll-primary, #1E6EB8); background: var(--ll-card-soft, #fbfcfe); box-shadow: var(--ll-shadow-xs, 0 1px 2px rgba(19, 35, 58, 0.05)); }
.lu-type:hover .lu-type-main b { color: var(--ll-primary, #1E6EB8); }
.lu-type:hover .lu-type-main small { color: var(--ll-primary, #1E6EB8); }
.lu-type:hover .lu-type-arrow { color: var(--ll-primary, #1E6EB8); transform: translateX(2px); }
.lu-type:active { background: rgba(30, 110, 184, 0.08); }
[data-theme='dark'] .lu-types { background: linear-gradient(160deg, #111827 0%, #141e30 100%); border-color: rgba(255, 255, 255, .08); box-shadow: none; }
[data-theme='dark'] .lu-section-head span,
[data-theme='dark'] .lu-types-hint { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .lu-section-head h2,
[data-theme='dark'] .lu-section-head h3 { color: #e8edf5; }
[data-theme='dark'] .lu-type { background: #111827; border-color: rgba(255, 255, 255, 0.1); color: #e8edf5; }
[data-theme='dark'] .lu-type-no { background: rgba(111, 177, 228, 0.14); color: #7DD3FC; }
[data-theme='dark'] .lu-type-main small { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .lu-type:hover { border-color: rgba(125, 211, 252, 0.45); background: #111827; }
[data-theme='dark'] .lu-type:hover .lu-type-main b,
[data-theme='dark'] .lu-type:hover .lu-type-main small,
[data-theme='dark'] .lu-type:hover .lu-type-arrow { color: #7DD3FC; }

.lu-diag { position: relative; overflow: hidden; margin: 0 0 12px; padding: 16px 18px; border: 1px solid rgba(30, 110, 184, 0.14); border-radius: 24px; background: linear-gradient(150deg, #F4FAFF 0%, #E6F3FD 52%, #F7FBFF 100%); box-shadow: 0 12px 34px -24px rgba(30, 110, 184, 0.32); scroll-margin-top: var(--ll-scenario-anchor-offset, 188px); }
.lu-diag > * { position: relative; z-index: 1; }
.lu-diag::before { content: ''; position: absolute; z-index: 0; width: 300px; height: 300px; border-radius: 50%; right: -90px; top: -120px; background: radial-gradient(circle, rgba(125, 211, 252, 0.42) 0%, transparent 70%); filter: blur(28px); pointer-events: none; animation: llBlobV 24s ease-in-out infinite alternate; }
.lu-diag-desc { margin: 0 0 12px; max-width: 900px; font-size: 12.5px; line-height: 1.65; color: var(--ll-muted, #64748B); }
.lu-diag-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.lu-diag-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid rgba(30, 110, 184, 0.14);
  border-radius: 18px;
  background: linear-gradient(170deg, #FFFFFF 0%, #F5FBFF 100%);
  color: var(--ll-ink, #0F172A);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, background-color 0.18s ease, box-shadow 0.18s ease;
}
.lu-diag-card:hover { border-color: var(--ll-primary, #1E6EB8); box-shadow: var(--ll-shadow-sm, 0 2px 8px rgba(19, 35, 58, 0.07)); }
.lu-diag-card:active { background: var(--ll-card-soft, #fbfcfe); }
.lu-diag-card b { font-size: 13.5px; line-height: 1.4; }
.lu-diag-card p { margin: 0; flex: 1; font-size: 12px; line-height: 1.6; color: var(--ll-muted, #64748B); }
.lu-diag-cta { font-size: 12px; font-weight: 700; color: var(--ll-primary, #1E6EB8); }
/* 深色模式：诊断区块翻转深底，避免浅底 + 浅色文字不可读（与 techservice.css 暗色覆盖一致） */
[data-theme='dark'] .lu-diag { background: linear-gradient(180deg, rgba(17, 24, 39, .92), rgba(22, 32, 46, .86)); border-color: rgba(255, 255, 255, .08); }
[data-theme='dark'] .lu-diag-card { background: #111827; border-color: rgba(255, 255, 255, .08); color: #e8edf5; box-shadow: none; }
[data-theme='dark'] .lu-diag-card:hover { border-color: rgba(125, 211, 252, .4); box-shadow: none; }
[data-theme='dark'] .lu-diag-desc, [data-theme='dark'] .lu-diag-card p { color: var(--ll-muted, #8fa0b5); }
[data-theme='dark'] .lu-diag-cta { color: #7DD3FC; }

@media (max-width: 1000px) {
  .tech-split { grid-template-columns: 1fr; gap: 16px; }
  .tech-cta { flex-direction: column; align-items: flex-start; }
  .tech-mfg-layout { grid-template-columns: 1fr; }
  .tech-cap-grid { grid-template-columns: 1fr; }
}
@media (max-width: 900px) {
  .lu-type-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lu-diag-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .scenario-block-head { flex-direction: column; align-items: flex-start; }
}
@media (max-width: 767px) {
  .scenario-block-actions :deep(.ant-btn) { min-height: 44px; }
  .tech-cta-actions .tech-btn { flex: 1 1 auto; }
}
@media (max-width: 640px) {
  .tech-mfg-item { min-height: 60px; }
  .lu-type { min-height: 56px; }
  .tech-chain { padding: 14px 12px; border-radius: 18px; }
  .tech-chain-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tech-cap-card { padding: 12px; border-radius: 18px; }
  .lu-types { padding: 12px; }
  .lu-type-grid { grid-template-columns: 1fr; }
  .lu-section-head { flex-direction: column; align-items: flex-start; gap: 4px; }
  .lu-diag { padding: 14px 12px; }
  .lu-diag-grid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .lu-diag::before { animation: none; }
  button.tech-mfg-item,
  .lu-diag-card,
  .lu-type,
  .lu-type svg { transition: none; }
  .lu-diag-card:hover,
  .lu-type:hover,
  .lu-type:hover .lu-type-arrow { box-shadow: none; transform: none; }
}
[data-perf-tier='suspended'] .lu-type-arrow,
[data-perf-tier='reduced'] .lu-type-arrow { transition: none; }
[data-perf-tier='suspended'] .scenario-blob,
[data-perf-tier='suspended'] .lu-diag::before { animation: none !important; }
[data-perf-tier='reduced'] .scenario-blob,
[data-perf-tier='reduced'] .lu-diag::before { animation-duration: 34s; }
</style>
