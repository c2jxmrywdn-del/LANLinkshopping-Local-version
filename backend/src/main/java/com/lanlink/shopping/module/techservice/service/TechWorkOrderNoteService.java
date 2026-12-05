package com.lanlink.shopping.module.techservice.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrderNote;
import com.lanlink.shopping.module.techservice.event.TechSideEffectEvent;
import com.lanlink.shopping.module.techservice.mapper.TechWorkOrderNoteMapper;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * 服务工单沟通：同一条记录双方都能看到，并给对方发一条站内消息。
 */
@Service
public class TechWorkOrderNoteService {

    private final TechWorkOrderNoteMapper noteMapper;
    private final ApplicationEventPublisher eventPublisher;

    public TechWorkOrderNoteService(TechWorkOrderNoteMapper noteMapper,
                                    ApplicationEventPublisher eventPublisher) {
        this.noteMapper = noteMapper;
        this.eventPublisher = eventPublisher;
    }

    public List<TechWorkOrderNote> list(Long orderId) {
        return noteMapper.selectList(Wrappers.<TechWorkOrderNote>lambdaQuery()
                .eq(TechWorkOrderNote::getOrderId, orderId)
                .orderByAsc(TechWorkOrderNote::getNoteId));
    }

    @Transactional
    public TechWorkOrderNote add(TechWorkOrder order, Long senderId, String senderName, String content) {
        if (TechWorkOrderService.STATUS_CANCELLED.equals(order.getStatus())) {
            throw new BusinessException(400, "工单已撤回，不能再发沟通");
        }
        String text = content == null ? "" : content.trim();
        if (!StringUtils.hasText(text)) {
            throw new BusinessException(400, "请填写沟通内容");
        }
        if (text.length() > 1000) {
            throw new BusinessException(400, "沟通内容不能超过 1000 个字符");
        }
        TechWorkOrderNote note = new TechWorkOrderNote();
        note.setOrderId(order.getOrderId());
        note.setSenderUserId(senderId);
        note.setSenderName(trimName(senderName));
        note.setContent(text);
        noteMapper.insert(note);
        notifyCounterparty(order, senderId, note.getSenderName(), text);
        return note;
    }

    private void notifyCounterparty(TechWorkOrder order, Long senderId, String senderName, String text) {
        String preview = text.length() > 80 ? text.substring(0, 80) + "…" : text;
        String body = senderName + " 在工单 " + order.getOrderNo() + " 留言：" + preview;
        Set<Long> targets = new LinkedHashSet<>();
        if (order.getUserId() != null && !Objects.equals(order.getUserId(), senderId)) {
            targets.add(order.getUserId());
        }
        if (order.getAssigneeUserId() != null && !Objects.equals(order.getAssigneeUserId(), senderId)) {
            targets.add(order.getAssigneeUserId());
        }
        for (Long userId : targets) {
            try {
                eventPublisher.publishEvent(new TechSideEffectEvent(userId, "工单有新的沟通", body, order.getOrderNo()));
            } catch (RuntimeException ignored) {
                // 站内信失败不影响沟通记录本身
            }
        }
    }

    private String trimName(String senderName) {
        String name = StringUtils.hasText(senderName) ? senderName.trim() : "用户";
        return name.length() > 60 ? name.substring(0, 60) : name;
    }
}
