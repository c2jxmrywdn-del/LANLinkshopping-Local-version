package com.lanlink.shopping.module.techservice;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrderNote;
import com.lanlink.shopping.module.techservice.event.TechSideEffectEvent;
import com.lanlink.shopping.module.techservice.mapper.TechWorkOrderNoteMapper;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderNoteService;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class TechWorkOrderNoteServiceTest {

    private TechWorkOrderNoteMapper mapper;
    private ApplicationEventPublisher publisher;
    private TechWorkOrderNoteService service;

    @BeforeEach
    void setUp() {
        mapper = mock(TechWorkOrderNoteMapper.class);
        publisher = mock(ApplicationEventPublisher.class);
        service = new TechWorkOrderNoteService(mapper, publisher);
        when(mapper.insert(any(TechWorkOrderNote.class))).thenReturn(1);
    }

    @Test
    @DisplayName("客户留言：写入沟通记录，并通知接单专人")
    void customerNoteNotifiesAssignee() {
        TechWorkOrder order = order();
        order.setAssigneeUserId(9L);

        TechWorkOrderNote saved = service.add(order, 100L, "张三", "现场照片已补上");

        assertEquals("现场照片已补上", saved.getContent());
        assertEquals(100L, saved.getSenderUserId());
        ArgumentCaptor<TechSideEffectEvent> event = ArgumentCaptor.forClass(TechSideEffectEvent.class);
        verify(publisher).publishEvent(event.capture());
        assertEquals(9L, event.getValue().userId());
        assertEquals(order.getOrderNo(), event.getValue().relatedNo());
    }

    @Test
    @DisplayName("尚未接单时只保存沟通，不给自己发站内信")
    void unassignedNoteDoesNotNotifySelf() {
        service.add(order(), 100L, "张三", "请尽快联系");
        verify(publisher, never()).publishEvent(any());
    }

    @Test
    @DisplayName("已撤回的工单不能再发沟通")
    void cancelledOrderRejectsNote() {
        TechWorkOrder order = order();
        order.setStatus(TechWorkOrderService.STATUS_CANCELLED);
        assertThrows(BusinessException.class, () -> service.add(order, 100L, "张三", "还有问题"));
        verify(mapper, never()).insert(any(TechWorkOrderNote.class));
    }

    private TechWorkOrder order() {
        TechWorkOrder order = new TechWorkOrder();
        order.setOrderId(1L);
        order.setOrderNo("WO20261130104900123");
        order.setUserId(100L);
        order.setStatus(TechWorkOrderService.STATUS_PUBLISHED);
        return order;
    }
}
