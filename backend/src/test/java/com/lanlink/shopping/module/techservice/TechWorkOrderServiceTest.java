package com.lanlink.shopping.module.techservice;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.module.attachment.service.AttachmentService;
import com.lanlink.shopping.module.techservice.domain.TechNoGenerator;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.mapper.TechWorkOrderMapper;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 服务工单状态机回归锁。
 *
 * <p>重点锁三件事：抢单必须走带状态条件的 CAS（并发下只允许一人成功）、
 * 提交人不能接自己的单、被接单后客户不能再撤回。
 */
class TechWorkOrderServiceTest {

    private TechWorkOrderMapper mapper;
    private AttachmentService attachments;
    private ApplicationEventPublisher publisher;
    private TechWorkOrderService service;

    @BeforeEach
    void setUp() {
        mapper = mock(TechWorkOrderMapper.class);
        attachments = mock(AttachmentService.class);
        publisher = mock(ApplicationEventPublisher.class);
        service = new TechWorkOrderService(mapper, attachments, publisher);
    }

    private TechWorkOrder publishedOrder() {
        TechWorkOrder order = new TechWorkOrder();
        order.setOrderId(1L);
        order.setOrderNo(TechNoGenerator.next("WO"));
        order.setUserId(100L);
        order.setCompanyName("测试公司");
        order.setContactName("张三");
        order.setContactPhone("13900000001");
        order.setAddress("重庆市渝北区测试路 1 号");
        order.setDemand("产线节拍偏低");
        order.setBudget(new BigDecimal("500000"));
        order.setStatus(TechWorkOrderService.STATUS_PUBLISHED);
        return order;
    }

    @Test
    @DisplayName("提交工单：状态为 SUBMITTED，对接方式规范化为大写并去重")
    void createNormalizesStatusAndChannels() {
        when(mapper.insert(any(TechWorkOrder.class))).thenReturn(1);

        TechWorkOrderRequests.Create req = new TechWorkOrderRequests.Create();
        req.setCompanyName("  重庆建工采购有限公司  ");
        req.setContactName("张三");
        req.setContactPhone("13900000001");
        req.setAddress("重庆市渝北区测试路 1 号");
        req.setDemand("产线节拍偏低，希望做自动化改造");
        req.setContactChannels(List.of("phone", "MESSAGE", "PHONE", "unknown"));

        service.create(req, 100L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).insert(captor.capture());
        TechWorkOrder saved = captor.getValue();
        assertEquals(TechWorkOrderService.STATUS_SUBMITTED, saved.getStatus());
        assertEquals("重庆建工采购有限公司", saved.getCompanyName(), "首尾空格应被裁掉");
        assertEquals("PHONE,MESSAGE", saved.getContactChannels(), "非法值被丢弃，且按传入顺序去重");
    }

    @Test
    @DisplayName("未传对接方式时默认 MESSAGE，避免落库为空")
    void createDefaultsToPlatformMessage() {
        when(mapper.insert(any(TechWorkOrder.class))).thenReturn(1);

        TechWorkOrderRequests.Create req = new TechWorkOrderRequests.Create();
        req.setCompanyName("测试公司");
        req.setContactName("张三");
        req.setContactPhone("13900000001");
        req.setAddress("重庆市渝北区测试路 1 号");
        req.setDemand("产线节拍偏低");

        service.create(req, 100L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).insert(captor.capture());
        assertEquals("MESSAGE", captor.getValue().getContactChannels());
    }

    @Test
    @DisplayName("抢单：带状态条件的 UPDATE 返回 1 行才算成功，并写入接单人与时间")
    void claimSucceedsWhenCasMatches() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        TechWorkOrderRequests.Claim req = new TechWorkOrderRequests.Claim();
        req.setAssigneeUserId(200L);
        req.setAssigneeName("李工程师");

        service.claim(1L, req);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals(TechWorkOrderService.STATUS_CLAIMED, captor.getValue().getStatus());
        assertEquals(200L, captor.getValue().getAssigneeUserId());
        assertEquals("李工程师", captor.getValue().getAssigneeName());
        assertTrue(captor.getValue().getClaimedAt() != null);
    }

    @Test
    @DisplayName("抢单：CAS 影响 0 行说明被抢先，必须抛 409 而不是当成成功")
    void claimFailsWhenSomeoneElseWon() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(0);

        TechWorkOrderRequests.Claim req = new TechWorkOrderRequests.Claim();
        req.setAssigneeUserId(200L);
        req.setAssigneeName("李工程师");

        BusinessException ex = assertThrows(BusinessException.class, () -> service.claim(1L, req));
        assertEquals(409, ex.getCode());
        assertTrue(ex.getMessage().contains("已被其他专人接单"));
    }

    @Test
    @DisplayName("抢单：工单提交人不能接自己的单")
    void claimRejectsSelfOrder() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());

        TechWorkOrderRequests.Claim req = new TechWorkOrderRequests.Claim();
        req.setAssigneeUserId(100L);
        req.setAssigneeName("本人");

        BusinessException ex = assertThrows(BusinessException.class, () -> service.claim(1L, req));
        assertEquals(403, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("发布：非 SUBMITTED 状态不能重复发布")
    void publishRejectsWrongStatus() {
        TechWorkOrder claimed = publishedOrder();
        claimed.setStatus(TechWorkOrderService.STATUS_CLAIMED);
        when(mapper.selectById(1L)).thenReturn(claimed);

        TechWorkOrderRequests.Publish req = new TechWorkOrderRequests.Publish();
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.publish(1L, req, 9L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("撤回：已被接单的工单不能由客户撤回")
    void cancelRejectsClaimedOrder() {
        TechWorkOrder claimed = publishedOrder();
        claimed.setStatus(TechWorkOrderService.STATUS_CLAIMED);
        when(mapper.selectById(1L)).thenReturn(claimed);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.cancel(1L, 100L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("撤回：非工单所有者一律 403")
    void cancelRejectsNonOwner() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());

        BusinessException ex = assertThrows(BusinessException.class, () -> service.cancel(1L, 999L));
        assertEquals(403, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("推进：只允许 CLAIMED→IN_PROGRESS 与 IN_PROGRESS→ACCEPTED")
    void advanceOnlyAllowsAdjacentSteps() {
        TechWorkOrder claimed = publishedOrder();
        claimed.setStatus(TechWorkOrderService.STATUS_CLAIMED);
        when(mapper.selectById(1L)).thenReturn(claimed);

        BusinessException skipped = assertThrows(BusinessException.class,
                () -> service.advance(1L, TechWorkOrderService.STATUS_ACCEPTED));
        assertEquals(400, skipped.getCode(), "不允许从 CLAIMED 直接跳到 ACCEPTED");
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("查看：非所有者、非接单人、非管理员一律 403")
    void requireVisibleRejectsStranger() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.requireVisible(1L, 999L, false));
        assertEquals(403, ex.getCode());
    }

    @Test
    @DisplayName("查看：所有者与接单人可见，管理员亦可见")
    void requireVisibleAllowsOwnerAssigneeAndAdmin() {
        TechWorkOrder order = publishedOrder();
        order.setAssigneeUserId(200L);
        when(mapper.selectById(1L)).thenReturn(order);

        assertEquals(order, service.requireVisible(1L, 100L, false));
        assertEquals(order, service.requireVisible(1L, 200L, false));
        assertEquals(order, service.requireVisible(1L, 999L, true));
    }
}
