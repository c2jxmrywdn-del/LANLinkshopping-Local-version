package com.lanlink.shopping.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.module.aikb.KnowledgeRagService;
import com.lanlink.shopping.support.orchestrator.SupportMcpAnswerService;
import com.lanlink.shopping.support.orchestrator.SupportMediaGroundingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * API-01：匿名 /support/ask-stream 的访问边界。
 *
 * <p>AuthInterceptor 负责放行匿名到达控制器；控制器必须继续 fail-closed：
 * 无代理密钥/平台 Key 时返回真实 403，与 /support/ask 一致；带可信代理密钥时进入流式链路。
 * 修复前匿名请求在拦截器层 401，前端只能回退到非流式 ask。
 */
class SupportAskStreamAccessTest {

    private SupportAnswerService answers;
    private SupportRequestGuard guard;
    private SupportAiAnswerService supportAi;
    private SupportMediaGroundingService mediaGrounding;
    private SupportMcpAnswerService mcpAnswer;
    private SupportController controller;
    private MockHttpServletRequest request;
    private MockHttpServletResponse response;

    @BeforeEach
    void setUp() {
        answers = mock(SupportAnswerService.class);
        guard = mock(SupportRequestGuard.class);
        supportAi = mock(SupportAiAnswerService.class);
        mediaGrounding = mock(SupportMediaGroundingService.class);
        mcpAnswer = mock(SupportMcpAnswerService.class);
        controller = new SupportController(
                answers, guard, new ObjectMapper(),
                mock(CustomerCommunicationService.class),
                mock(SupportFallbackService.class),
                mock(IntentUnderstandingService.class),
                supportAi,
                mock(KnowledgeRagService.class),
                mcpAnswer,
                mediaGrounding);
        request = new MockHttpServletRequest("POST", "/support/ask-stream");
        response = new MockHttpServletResponse();
        when(answers.fallback()).thenReturn("fallback-text");
    }

    @Test
    @DisplayName("无代理密钥：403 fail-closed，不触达 AI/接地链路")
    void anonymousRequestWithoutProxySecretIsForbidden() throws Exception {
        when(guard.authorizedChannel(request)).thenReturn(SupportRequestGuard.ProxyChannel.NONE);

        SseEmitter emitter = controller.askStream("{}", request, response);

        assertNotNull(emitter);
        assertEquals(403, response.getStatus(), "未授权必须返回真实 HTTP 403（与 /support/ask 一致）");
        verifyNoInteractions(supportAi, mediaGrounding, mcpAnswer);
    }

    @Test
    @DisplayName("携带可信代理密钥：进入流式链路（SSE 200），不再 403")
    void trustedProxySecretEntersStreamingPath() throws Exception {
        when(guard.authorizedChannel(request)).thenReturn(SupportRequestGuard.ProxyChannel.PROXY_SECRET);
        when(guard.allowRequest(anyString())).thenReturn(true);
        request.setContentType("application/json");
        // 301 字符触发控制器内既有兜底分支：仍是 SSE 流式响应，但不触发 AI/媒体接地
        String body = "{\"question\":\"" + "x".repeat(301) + "\"}";
        request.setContent(body.getBytes(StandardCharsets.UTF_8));

        SseEmitter emitter = controller.askStream(body, request, response);

        assertNotNull(emitter);
        assertNotEquals(403, response.getStatus(), "可信代理通道不得被 403 拦截");
        verify(guard).allowRequest("127.0.0.1");
        verifyNoInteractions(supportAi, mediaGrounding, mcpAnswer);
    }
}
