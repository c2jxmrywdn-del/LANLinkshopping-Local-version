package com.lanlink.shopping.module.techservice.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.module.attachment.service.AttachmentBizType;
import com.lanlink.shopping.module.attachment.service.AttachmentService;
import com.lanlink.shopping.module.techservice.domain.TechNoGenerator;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.event.TechSideEffectEvent;
import com.lanlink.shopping.module.techservice.mapper.TechWorkOrderMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * 技术解决方案服务工单：提交 → 后台发布 → 专人抢单 → 对接 → 验收。
 *
 * <p>抢单的并发安全：用「带状态条件的 UPDATE」做 CAS——
 * {@code UPDATE ... SET assignee=? WHERE order_id=? AND status='PUBLISHED'}。
 * 影响行数为 0 说明已被别人抢先或状态已变，直接回滚并报错，不加锁也不靠先查后写。
 */
@Service
public class TechWorkOrderService {

    private static final Logger log = LoggerFactory.getLogger(TechWorkOrderService.class);

    public static final String STATUS_SUBMITTED = "SUBMITTED";
    public static final String STATUS_PUBLISHED = "PUBLISHED";
    public static final String STATUS_CLAIMED = "CLAIMED";
    public static final String STATUS_IN_PROGRESS = "IN_PROGRESS";
    public static final String STATUS_ACCEPTED = "ACCEPTED";
    public static final String STATUS_CANCELLED = "CANCELLED";

    /** 允许客户选择的对接方式；写入前过滤非法值，避免把任意字符串落库 */
    private static final Set<String> ALLOWED_CHANNELS = Set.of("PHONE", "EMAIL", "MESSAGE");

    private final TechWorkOrderMapper workOrderMapper;
    private final AttachmentService attachments;
    private final ApplicationEventPublisher eventPublisher;

    public TechWorkOrderService(TechWorkOrderMapper workOrderMapper,
                                AttachmentService attachments,
                                ApplicationEventPublisher eventPublisher) {
        this.workOrderMapper = workOrderMapper;
        this.attachments = attachments;
        this.eventPublisher = eventPublisher;
    }

    /** 客户提交工单。附件在此之前已通过 /attachment/upload 上传，这里只做绑定。 */
    @Transactional
    public TechWorkOrder create(TechWorkOrderRequests.Create req, Long userId) {
        TechWorkOrder order = new TechWorkOrder();
        order.setOrderNo(TechNoGenerator.next("WO"));
        order.setUserId(userId);
        order.setCompanyName(req.getCompanyName().trim());
        order.setContactName(req.getContactName().trim());
        order.setContactPhone(req.getContactPhone().trim());
        order.setContactEmail(StringUtils.hasText(req.getContactEmail()) ? req.getContactEmail().trim() : null);
        order.setAddress(req.getAddress().trim());
        order.setDemand(req.getDemand().trim());
        order.setBudget(req.getBudget());
        order.setStatus(STATUS_SUBMITTED);
        order.setContactChannels(normalizeChannels(req.getContactChannels()));
        workOrderMapper.insert(order);

        // 绑定附件：单号必须属于当前用户，绑定后归属落到工单
        if (req.getAttachmentNos() != null && !req.getAttachmentNos().isEmpty()) {
            for (String no : new LinkedHashSet<>(req.getAttachmentNos())) {
                if (!StringUtils.hasText(no)) {
                    continue;
                }
                attachments.bind(no, AttachmentBizType.TECH_WORK_ORDER, order.getOrderId(), userId, false);
            }
        }

        notify(userId, "工单已提交", "您的服务工单 " + order.getOrderNo() + " 已提交，平台审核发布后将有专人对接",
                order.getOrderNo());
        return order;
    }

    /** 后台发布：工单进入抢单池。 */
    @Transactional
    public TechWorkOrder publish(Long orderId, TechWorkOrderRequests.Publish req, Long adminId) {
        TechWorkOrder order = require(orderId);
        if (!STATUS_SUBMITTED.equals(order.getStatus())) {
            throw new BusinessException(400, "只有待发布的工单可以发布，当前状态：" + statusLabel(order.getStatus()));
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_PUBLISHED);
        patch.setPublishNote(StringUtils.hasText(req.getPublishNote()) ? req.getPublishNote().trim() : null);
        patch.setPublishedBy(adminId);
        patch.setPublishedAt(LocalDateTime.now());
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .eq(TechWorkOrder::getStatus, STATUS_SUBMITTED));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        notify(order.getUserId(), "工单已发布", "您的服务工单 " + order.getOrderNo()
                + " 已进入对接池，专人接单后会通过您选择的方式联系您", order.getOrderNo());
        return require(orderId);
    }

    /** 专人抢单：同一工单只允许一人成功。 */
    @Transactional
    public TechWorkOrder claim(Long orderId, TechWorkOrderRequests.Claim req) {
        TechWorkOrder order = require(orderId);
        if (!STATUS_PUBLISHED.equals(order.getStatus())) {
            throw new BusinessException(409, "该工单已被接单或尚未发布，当前状态：" + statusLabel(order.getStatus()));
        }
        // 防自接自单：工单提交者不能接自己的单
        if (Objects.equals(order.getUserId(), req.getAssigneeUserId())) {
            throw new BusinessException(403, "不能接自己提交的工单");
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_CLAIMED);
        patch.setAssigneeUserId(req.getAssigneeUserId());
        patch.setAssigneeName(req.getAssigneeName().trim());
        patch.setClaimedAt(LocalDateTime.now());
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .eq(TechWorkOrder::getStatus, STATUS_PUBLISHED));
        if (updated == 0) {
            // 并发下另一个专人抢先，CAS 失败
            throw new BusinessException(409, "手慢了，该工单已被其他专人接单");
        }
        notify(order.getUserId(), "专人已接单", "您的服务工单 " + order.getOrderNo() + " 已由 "
                + req.getAssigneeName().trim() + " 接单，将按您选择的方式与您联系", order.getOrderNo());
        notify(req.getAssigneeUserId(), "接单成功", "您已接下服务工单 " + order.getOrderNo()
                + "，请联系客户 " + order.getContactName() + "（" + maskPhone(order.getContactPhone()) + "）", order.getOrderNo());
        return require(orderId);
    }

    /** 推进状态：CLAIMED → IN_PROGRESS → ACCEPTED。 */
    @Transactional
    public TechWorkOrder advance(Long orderId, String targetStatus) {
        TechWorkOrder order = require(orderId);
        String current = order.getStatus();
        boolean allowed = (STATUS_CLAIMED.equals(current) && STATUS_IN_PROGRESS.equals(targetStatus))
                || (STATUS_IN_PROGRESS.equals(current) && STATUS_ACCEPTED.equals(targetStatus));
        if (!allowed) {
            throw new BusinessException(400, "状态不允许从 " + statusLabel(current) + " 变更为 " + statusLabel(targetStatus));
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(targetStatus);
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .eq(TechWorkOrder::getStatus, current));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        if (STATUS_ACCEPTED.equals(targetStatus)) {
            notify(order.getUserId(), "服务已完成", "服务工单 " + order.getOrderNo()
                    + " 已确认完成如需继续跟进，可提交新的工单", order.getOrderNo());
        }
        return require(orderId);
    }

    /** 客户撤回：仅在未被接单前允许。 */
    @Transactional
    public TechWorkOrder cancel(Long orderId, Long userId) {
        TechWorkOrder order = require(orderId);
        if (!Objects.equals(order.getUserId(), userId)) {
            throw new BusinessException(403, "只能撤回自己的工单");
        }
        if (!STATUS_SUBMITTED.equals(order.getStatus()) && !STATUS_PUBLISHED.equals(order.getStatus())) {
            throw new BusinessException(400, "工单已被接单，无法撤回，请联系对接专人");
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_CANCELLED);
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .in(TechWorkOrder::getStatus, STATUS_SUBMITTED, STATUS_PUBLISHED));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        return require(orderId);
    }

    public TechWorkOrder require(Long orderId) {
        TechWorkOrder order = workOrderMapper.selectById(orderId);
        if (order == null) {
            throw new BusinessException(404, "工单不存在");
        }
        return order;
    }

    /** 按工单号读取。工单号是消息和成功页上用户能看到的编号。 */
    public TechWorkOrder requireByNo(String orderNo) {
        TechWorkOrder order = workOrderMapper.selectOne(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getOrderNo, orderNo));
        if (order == null) {
            throw new BusinessException(404, "工单不存在");
        }
        return order;
    }

    /** 我的工单列表（按状态过滤，可选）。 */
    public List<TechWorkOrder> listMine(Long userId, String status) {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getUserId, userId)
                .eq(StringUtils.hasText(status), TechWorkOrder::getStatus, status)
                .orderByDesc(TechWorkOrder::getCreateTime));
    }

    /** 抢单池：后台发布且尚未被接的工单。 */
    public List<TechWorkOrder> listClaimable() {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getStatus, STATUS_PUBLISHED)
                .orderByDesc(TechWorkOrder::getPublishedAt));
    }

    public List<TechWorkOrder> listByAssignee(Long assigneeUserId) {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getAssigneeUserId, assigneeUserId)
                .orderByDesc(TechWorkOrder::getClaimedAt));
    }

    /** 运营后台全量列表。 */
    public List<TechWorkOrder> listAll(String status) {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(StringUtils.hasText(status), TechWorkOrder::getStatus, status)
                .orderByDesc(TechWorkOrder::getCreateTime));
    }

    /** 读取单个工单并做归属校验：所有者、接单人、管理员可见。 */
    public TechWorkOrder requireVisible(Long orderId, Long userId, boolean admin) {
        TechWorkOrder order = require(orderId);
        boolean owner = Objects.equals(order.getUserId(), userId);
        boolean assignee = Objects.equals(order.getAssigneeUserId(), userId);
        if (!owner && !assignee && !admin) {
            throw new BusinessException(403, "无权查看该工单");
        }
        return order;
    }

    private String normalizeChannels(List<String> channels) {
        if (channels == null || channels.isEmpty()) {
            return "MESSAGE";
        }
        LinkedHashSet<String> picked = new LinkedHashSet<>();
        for (String ch : channels) {
            if (StringUtils.hasText(ch) && ALLOWED_CHANNELS.contains(ch.trim().toUpperCase())) {
                picked.add(ch.trim().toUpperCase());
            }
        }
        return picked.isEmpty() ? "MESSAGE" : String.join(",", picked);
    }

    private void notify(Long userId, String title, String content, String relatedNo) {
        if (userId == null) {
            return;
        }
        try {
            eventPublisher.publishEvent(new TechSideEffectEvent(userId, title, content, relatedNo));
        } catch (RuntimeException e) {
            // 通知失败不回滚主流程：工单状态已经正确落库
            log.warn("[work-order] 站内消息发送失败 userId={} relatedNo={}", userId, relatedNo, e);
        }
    }

    private String maskPhone(String phone) {
        if (phone == null || phone.length() < 7) {
            return phone;
        }
        return phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4);
    }

    public static String statusLabel(String status) {
        if (status == null) {
            return "未知";
        }
        return switch (status) {
            case STATUS_SUBMITTED -> "已提交";
            case STATUS_PUBLISHED -> "待接单";
            case STATUS_CLAIMED -> "已接单";
            case STATUS_IN_PROGRESS -> "对接中";
            case STATUS_ACCEPTED -> "已完成";
            case STATUS_CANCELLED -> "已撤回";
            default -> status;
        };
    }
}
