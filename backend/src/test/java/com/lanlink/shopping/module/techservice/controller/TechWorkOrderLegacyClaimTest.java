package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.module.attachment.service.AttachmentService;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderNoteService;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import com.lanlink.shopping.service.AuditService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;

/** 旧抢单路径默认关闭，接口需明确引导使用平台派单。 */
class TechWorkOrderLegacyClaimTest {

    @Test
    void legacyClaimPoolIsClosedByDefault() {
        TechWorkOrderController controller = controller(false);
        BusinessException ex = assertThrows(BusinessException.class,
                () -> controller.claimable(requestFor(7L)));
        assertEquals(403, ex.getCode());
    }

    @Test
    void legacyClaimIsClosedByDefault() {
        TechWorkOrderController controller = controller(false);
        BusinessException ex = assertThrows(BusinessException.class,
                () -> controller.claim(1L, null, requestFor(7L)));
        assertEquals(410, ex.getCode());
    }

    private static TechWorkOrderController controller(boolean legacyEnabled) {
        return new TechWorkOrderController(mock(TechWorkOrderService.class), mock(TechWorkOrderNoteService.class),
                mock(AttachmentService.class), mock(AuditService.class), legacyEnabled);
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