package com.lanlink.shopping.controller;

import com.lanlink.shopping.config.AuthInterceptor;
import com.lanlink.shopping.config.CsrfInterceptor;
import com.lanlink.shopping.service.AuditService;
import com.lanlink.shopping.service.IdentityService;
import com.lanlink.shopping.service.TrafficService;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * API-03：匿名埋点契约。AuthInterceptor 精确白名单 + CsrfInterceptor 豁免后，
 * 访客 VISIT 上报应拿到 200（字段白名单与限流仍由 TrafficService/限流拦截器负责）。
 */
class TrafficAnonymousEventTest {

    @Test
    void anonymousVisitEventPassesAuthAndCsrfChain() throws Exception {
        TrafficService service = mock(TrafficService.class);
        AuthInterceptor auth = new AuthInterceptor(mock(IdentityService.class), mock(AuditService.class));

        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new TrafficController(service))
                .addInterceptors(auth, new CsrfInterceptor())
                .build();

        mockMvc.perform(post("/merchant/traffic/events")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"eventType\":\"VISIT\",\"sessionId\":\"sess-anon-123456\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        verify(service).track(anyMap(), any(HttpServletRequest.class));
    }
}
