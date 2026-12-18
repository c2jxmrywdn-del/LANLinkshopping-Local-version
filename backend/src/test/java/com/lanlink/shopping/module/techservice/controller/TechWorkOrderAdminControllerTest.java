package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import com.lanlink.shopping.service.AuditService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.same;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 派单控制器：参数转交、操作人传递与审计动作。 */
class TechWorkOrderAdminControllerTest {

    @Test
    void dispatchDelegatesAndAuditsWithOperator() {
        TechWorkOrderService service = mock(TechWorkOrderService.class);
        AuditService audit = mock(AuditService.class);
        TechWorkOrder order = new TechWorkOrder();
        order.setOrderId(1L);
        order.setOrderNo("WO-1");
        order.setProviderName("服务商甲");
        order.setEscortName("陪跑乙");
        order.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        TechWorkOrderRequests.Dispatch body = dispatchRequest();
        when(service.dispatch(eq(1L), same(body), eq(9L))).thenReturn(order);
        TechWorkOrderAdminController controller = new TechWorkOrderAdminController(service, audit);
        MockHttpServletRequest request = requestFor(9L);

        R<Map<String, Object>> result = controller.dispatch(1L, body, request);

        assertEquals(200, result.getCode());
        assertEquals("WO-1", result.getData().get("orderNo"));
        verify(service).dispatch(eq(1L), same(body), eq(9L));
        verify(audit).record(eq(9L), eq("TECH_WORK_ORDER_DISPATCH"), contains("WO-1"), same(request));
    }

    @Test
    void dispatchOptionsPassesThroughSafeCollections() {
        TechWorkOrderService service = mock(TechWorkOrderService.class);
        Map<String, Object> options = new LinkedHashMap<>();
        options.put("providers", java.util.List.of(Map.of("userId", 200L, "name", "服务商甲")));
        options.put("escorts", java.util.List.of(Map.of("userId", 300L, "nickname", "陪跑乙")));
        when(service.dispatchOptions("AUTOMATION")).thenReturn(options);

        R<Map<String, Object>> result = new TechWorkOrderAdminController(service, mock(AuditService.class))
                .dispatchOptions("AUTOMATION");

        assertEquals(200, result.getCode());
        assertSame(options, result.getData());
        verify(service).dispatchOptions("AUTOMATION");
    }

    private static TechWorkOrderRequests.Dispatch dispatchRequest() {
        TechWorkOrderRequests.Dispatch request = new TechWorkOrderRequests.Dispatch();
        request.setProviderUserId(200L);
        request.setEscortUserId(300L);
        request.setDispatchNote("派单");
        return request;
    }

    private static MockHttpServletRequest requestFor(Long userId) {
        User user = new User();
        user.setUserId(userId);
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(UserContext.SESSION_KEY, user);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        return request;
    }
}
