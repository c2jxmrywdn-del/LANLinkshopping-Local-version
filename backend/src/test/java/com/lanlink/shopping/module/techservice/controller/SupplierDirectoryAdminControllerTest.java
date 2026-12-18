package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.module.techservice.dto.SupplierProfileRequest;
import com.lanlink.shopping.module.techservice.service.SupplierDirectoryService;
import com.lanlink.shopping.service.AuditService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.same;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SupplierDirectoryAdminControllerTest {

    @Test
    void listForcesNoStoreAndPassesFilters() {
        SupplierDirectoryService service = mock(SupplierDirectoryService.class);
        List<Map<String, Object>> data = List.of(Map.of("merId", 1L, "enterpriseName", "服务商甲"));
        when(service.adminList("精工", "AUTOMATION", "approved")).thenReturn(data);
        MockHttpServletResponse response = new MockHttpServletResponse();

        R<List<Map<String, Object>>> result = new SupplierDirectoryAdminController(service, mock(AuditService.class))
                .list("精工", "AUTOMATION", "approved", response);

        assertEquals(200, result.getCode());
        assertSame(data, result.getData());
        assertTrue(response.getHeader("Cache-Control").contains("no-store"));
        assertEquals("no-cache", response.getHeader("Pragma"));
        assertEquals("nosniff", response.getHeader("X-Content-Type-Options"));
    }

    @Test
    void updateProfileForcesNoStoreAndAuditsOperator() {
        SupplierDirectoryService service = mock(SupplierDirectoryService.class);
        AuditService audit = mock(AuditService.class);
        SupplierProfileRequest body = new SupplierProfileRequest();
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("merId", 1L);
        view.put("serviceBusinessTypes", List.of("AUTOMATION"));
        when(service.updateProfile(eq(1L), same(body))).thenReturn(view);
        MockHttpServletResponse response = new MockHttpServletResponse();
        MockHttpServletRequest request = requestFor(9L);

        R<Map<String, Object>> result = new SupplierDirectoryAdminController(service, audit)
                .updateProfile(1L, body, request, response);

        assertEquals(200, result.getCode());
        assertSame(view, result.getData());
        assertTrue(response.getHeader("Cache-Control").contains("no-store"));
        verify(audit).record(eq(9L), eq("SUPPLIER_PROFILE_UPDATE"), contains("merId=1"), same(request));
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
