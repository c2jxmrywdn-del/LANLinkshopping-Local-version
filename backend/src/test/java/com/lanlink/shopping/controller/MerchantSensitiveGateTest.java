package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.common.R;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.service.LicenseViewGateService;
import com.lanlink.shopping.service.MerchantService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * API-07：敏感明文调阅的二次验证门。
 *
 * <p>无票/错票/重放/错商户一律真实 HTTP 403 且统一提示（不泄露票据状态差异、不触达查询）；
 * 正确票 200 + no-store + 真实 auditLogId。
 */
class MerchantSensitiveGateTest {

    private MerchantService merchantService;
    private LicenseViewGateService gate;
    private MerchantController controller;
    private MockHttpServletResponse response;

    @BeforeEach
    void setUp() {
        merchantService = mock(MerchantService.class);
        gate = mock(LicenseViewGateService.class);
        controller = new MerchantController(merchantService, gate);
        response = new MockHttpServletResponse();
    }

    private MockHttpServletRequest requestOf(User user) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (user != null) {
            request.getSession(true)
                    .setAttribute(com.lanlink.shopping.config.UserContext.SESSION_KEY, user);
        }
        return request;
    }

    private User admin() {
        User u = new User();
        u.setUserId(1L);
        u.setRoleId(3L);
        return u;
    }

    @Test
    void anonymousIsUnauthorizedBeforeGate() {
        R<Map<String, Object>> body = controller.adminSensitive(10L, "t", requestOf(null), response);

        assertEquals(401, response.getStatus());
        assertEquals(401, body.getCode());
        verifyNoInteractions(gate, merchantService);
    }

    @Test
    void missingOrInvalidTicketIsForbiddenAndNeverQueriesPii() {
        String[] tickets = {null, "wrong", "replayed"};
        for (String ticket : tickets) {
            doThrow(new BusinessException(403, "查看凭证无效"))
                    .when(gate).consumeTicket(1L, 10L, ticket, LicenseViewGateService.PURPOSE_SENSITIVE);

            R<Map<String, Object>> body = controller.adminSensitive(10L, ticket, requestOf(admin()), response);

            assertEquals(403, response.getStatus(), "ticket=" + ticket + " 必须真实 HTTP 403");
            assertEquals(403, body.getCode());
            assertEquals("请先完成人机验证", body.getMessage(), "必须统一提示，不泄露票据状态差异");
            assertTrue(response.getHeader("Cache-Control").contains("no-store"), "PII 响应必须禁缓存");
        }
        verifyNoInteractions(merchantService);
    }

    @Test
    void replayOrWrongMerchantOrWrongAccountAreAllUnifiedForbidden() {
        String[] reasons = {"查看凭证已被使用", "查看凭证与当前账号或商户不匹配", "查看凭证已过期"};
        for (String reason : reasons) {
            doThrow(new BusinessException(403, reason))
                    .when(gate).consumeTicket(1L, 10L, "t", LicenseViewGateService.PURPOSE_SENSITIVE);

            R<Map<String, Object>> body = controller.adminSensitive(10L, "t", requestOf(admin()), response);

            assertEquals(403, response.getStatus());
            assertEquals("请先完成人机验证", body.getMessage());
        }
        verifyNoInteractions(merchantService);
    }

    @Test
    void validTicketReturnsDataWithRealAuditLogIdAndNoStore() {
        doNothing().when(gate).consumeTicket(1L, 10L, "good-ticket", LicenseViewGateService.PURPOSE_SENSITIVE);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("merId", 10L);
        data.put("legalPerson", "张三");
        data.put("auditLogId", 777L);
        data.put("auditLogged", true);
        when(merchantService.getAdminSensitive(eq(10L), eq(1L), any())).thenReturn(data);

        R<Map<String, Object>> body = controller.adminSensitive(10L, "good-ticket", requestOf(admin()), response);

        assertEquals(200, response.getStatus());
        assertEquals(200, body.getCode());
        assertEquals(777L, body.getData().get("auditLogId"), "必须返回真实审计流水 ID");
        assertTrue(response.getHeader("Cache-Control").contains("no-store"));
        verify(gate).consumeTicket(1L, 10L, "good-ticket", LicenseViewGateService.PURPOSE_SENSITIVE);
        verify(merchantService).getAdminSensitive(eq(10L), eq(1L), any());
    }
}
