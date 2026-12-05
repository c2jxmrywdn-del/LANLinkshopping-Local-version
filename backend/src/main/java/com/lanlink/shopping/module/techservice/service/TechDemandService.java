package com.lanlink.shopping.module.techservice.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.module.techservice.domain.TechNoGenerator;
import com.lanlink.shopping.module.techservice.dto.TechDemandCreateRequest;
import com.lanlink.shopping.module.techservice.entity.TechDemand;
import com.lanlink.shopping.module.techservice.event.TechSideEffectEvent;
import com.lanlink.shopping.module.techservice.mapper.TechDemandMapper;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

/**
 * 技术需求聚合：发布需求、状态流转与我的需求。
 *
 * <p>跨聚合编排（需求 → 陪跑项目）在此完成；站内消息改为事务提交后的事件，事务内不写消息表。
 */
@Service
public class TechDemandService {

    private static final Set<String> DEMAND_STATUSES = Set.of("MATCHING", "IN_PROGRESS", "CLOSED");

    /**
     * 需求状态迁移白名单：MATCHING → IN_PROGRESS → CLOSED 单向推进。
     * 允许从 IN_PROGRESS 回到 MATCHING（重新匹配），但 CLOSED 为终态，不可回退。
     */
    private static final java.util.Map<String, Set<String>> DEMAND_TRANSITIONS = java.util.Map.of(
            "MATCHING", Set.of("IN_PROGRESS", "CLOSED"),
            "IN_PROGRESS", Set.of("MATCHING", "CLOSED"),
            "CLOSED", Set.of());

    private final TechDemandMapper demandMapper;
    private final TechProjectService projectService;
    private final TechComplianceGuard complianceGuard;
    private final ApplicationEventPublisher eventPublisher;

    public TechDemandService(TechDemandMapper demandMapper,
                             TechProjectService projectService,
                             TechComplianceGuard complianceGuard,
                             ApplicationEventPublisher eventPublisher) {
        this.demandMapper = demandMapper;
        this.projectService = projectService;
        this.complianceGuard = complianceGuard;
        this.eventPublisher = eventPublisher;
    }

    @Transactional
    public TechDemand createDemand(Long userId, TechDemandCreateRequest req) {
        if (req.getBudgetMin() != null && req.getBudgetMax() != null
                && req.getBudgetMin().compareTo(req.getBudgetMax()) > 0) {
            throw new BusinessException(400, "预算下限不能高于预算上限");
        }
        complianceGuard.validate("需求标题", req.getTitle());
        complianceGuard.validate("需求描述", req.getDescription());
        complianceGuard.validate("预期成果", req.getExpectedOutcome());

        TechDemand demand = new TechDemand();
        demand.setDemandNo(TechNoGenerator.next("TD"));
        demand.setUserId(userId);
        demand.setTitle(req.getTitle().trim());
        demand.setIndustry(req.getIndustry().trim());
        demand.setTechField(req.getTechField().trim());
        demand.setDescription(req.getDescription().trim());
        demand.setPainPoints(req.getPainPoints());
        demand.setExpectedOutcome(req.getExpectedOutcome());
        demand.setBudgetMin(req.getBudgetMin());
        demand.setBudgetMax(req.getBudgetMax());
        demand.setDeadline(req.getDeadline());
        demand.setAnonymous(Boolean.TRUE.equals(req.getAnonymous()) ? 1 : 0);
        demand.setStatus("MATCHING");
        demand.setViewCount(0);
        demand.setMatchCount(1);
        demandMapper.insert(demand);

        var project = projectService.createProject(userId, "MATCH", demand.getTitle(), "INTAKE",
                "技术经纪人将在 1 个工作日内完成需求诊断",
                req.getBudgetMax() == null ? BigDecimal.ZERO : req.getBudgetMax(), BigDecimal.ZERO,
                "DEMAND", demand.getDemandId(), null, null,
                new String[]{"需求诊断", "资源匹配", "对接洽谈", "签约转化"});

        eventPublisher.publishEvent(new TechSideEffectEvent(userId, "技术需求已发布",
                "需求「" + demand.getTitle() + "」已进入匹配队列，陪跑项目 " + project.getProjectNo()
                        + " 已创建，技术经纪人将在 1 个工作日内联系您", demand.getDemandNo()));
        return demand;
    }

    /**
     * 技术经纪人抢单（技术服务板块）。
     *
     * <p>与产线工单是两条独立链路：这里只允许技术经纪人（或运营兜底）接手
     * 「匹配中」的技术需求，把需求转入对接中，并记录接单人。
     * 并发安全用带状态条件的 UPDATE 做 CAS：影响 0 行 = 已被别人抢走。
     */
    @Transactional
    public TechDemand claimAsBroker(Long demandId, Long brokerUserId, String brokerName) {
        TechDemand demand = demandMapper.selectById(demandId);
        if (demand == null) {
            throw new BusinessException(404, "需求不存在");
        }
        if (!"MATCHING".equals(demand.getStatus())) {
            throw new BusinessException(409, "该需求已进入对接，无法抢单");
        }
        if (demand.getBrokerUserId() != null) {
            throw new BusinessException(409, "该需求已被其他技术经纪人接下");
        }
        if (demand.getUserId() != null && demand.getUserId().equals(brokerUserId)) {
            throw new BusinessException(403, "不能接自己发布的需求");
        }
        TechDemand patch = new TechDemand();
        patch.setBrokerUserId(brokerUserId);
        patch.setBrokerName(brokerName);
        patch.setClaimedAt(java.time.LocalDateTime.now());
        patch.setStatus("IN_PROGRESS");
        int updated = demandMapper.update(patch,
                Wrappers.<TechDemand>lambdaUpdate()
                        .eq(TechDemand::getDemandId, demandId)
                        .eq(TechDemand::getStatus, "MATCHING")
                        .isNull(TechDemand::getBrokerUserId));
        if (updated == 0) {
            throw new BusinessException(409, "手慢了，该需求已被其他经纪人接单");
        }
        if (demand.getUserId() != null) {
            try {
                eventPublisher.publishEvent(new TechSideEffectEvent(demand.getUserId(),
                        "需求已被接单",
                        "您的技术需求「" + demand.getTitle() + "」已由 " + brokerName + " 接单，将尽快与您对接",
                        demand.getDemandNo()));
            } catch (RuntimeException ignored) {
                // 通知失败不影响抢单结果
            }
        }
        return demandMapper.selectById(demandId);
    }

    public List<TechDemand> myDemands(Long userId) {
        return demandMapper.selectList(Wrappers.<TechDemand>lambdaQuery()
                .eq(TechDemand::getUserId, userId).orderByDesc(TechDemand::getCreateTime));
    }

    /** 运营侧需求状态流转 */
    @Transactional
    public TechDemand updateStatus(Long demandId, String status) {
        if (!DEMAND_STATUSES.contains(status)) {
            throw new BusinessException(400, "需求状态不合法");
        }
        TechDemand demand = demandMapper.selectById(demandId);
        if (demand == null) {
            throw new BusinessException(404, "需求不存在");
        }
        com.lanlink.shopping.module.techservice.support.TechStatusGuard
                .require(DEMAND_TRANSITIONS, demand.getStatus(), status, "需求");
        demand.setStatus(status);
        demandMapper.updateById(demand);
        return demand;
    }
}
