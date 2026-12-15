package com.lanlink.shopping.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.common.R;
import com.lanlink.shopping.module.aikb.KnowledgeRagService;
import com.lanlink.shopping.support.orchestrator.SupportComplexityRouter;
import com.lanlink.shopping.support.orchestrator.SupportMcpAnswerService;
import com.lanlink.shopping.support.orchestrator.SupportMediaGroundingService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * 智能客服编排：Tier-3 复杂问题必须把「本站 RAG + 外部模型推荐」交给 AI 网关 MCP 链路，
 * 并在回答出站前做统一约束。
 */
class SupportControllerExternalRoutingTest {

    private SupportAnswerService answers;
    private SupportRequestGuard guard;
    private SupportAiAnswerService supportAi;
    private KnowledgeRagService rag;
    private SupportMcpAnswerService mcpAnswer;
    private SupportMediaGroundingService mediaGrounding;
    private IntentUnderstandingService intents;
    private SupportController controller;

    @BeforeEach
    void setUp() {
        answers = mock(SupportAnswerService.class);
        guard = mock(SupportRequestGuard.class);
        supportAi = mock(SupportAiAnswerService.class);
        rag = mock(KnowledgeRagService.class);
        mcpAnswer = mock(SupportMcpAnswerService.class);
        mediaGrounding = mock(SupportMediaGroundingService.class);
        intents = mock(IntentUnderstandingService.class);
        controller = new SupportController(
                answers, guard, new ObjectMapper(),
                mock(CustomerCommunicationService.class),
                mock(SupportFallbackService.class),
                intents, supportAi, rag, mcpAnswer, mediaGrounding);
        when(answers.fallback()).thenReturn("fallback");
        when(answers.answer(anyString())).thenReturn("KB answer");
        when(answers.matchedEntryId(anyString())).thenReturn("");
        when(answers.eligibleForAiModel(anyString())).thenReturn(true);
        when(guard.authorizedChannel(any())).thenReturn(SupportRequestGuard.ProxyChannel.PROXY_SECRET);
        when(guard.allowRequest(anyString())).thenReturn(true);
        when(mediaGrounding.build(any(), anyString()))
                .thenReturn(new SupportMediaGroundingService.Grounding("", false));
        when(rag.buildContext(anyString(), anyInt(), anyDouble(), anyBoolean()))
                .thenReturn(new KnowledgeRagService.RagContext("RAG-DATA", 1, 0.5));
        when(intents.analyzeFast(anyString()))
                .thenReturn(new IntentUnderstandingService.Result(Map.of()));
        when(mcpAnswer.answer(anyString(), anyString(), anyString(), any()))
                .thenReturn(Optional.of(new SupportMcpAnswerService.Answer(
                        "已按平台资料完成对比。 [T1]", "external:mimo", "[]")));
    }

    @Test
    void complexQuestionRoutesRagAndDecisionToGatewayMcp() throws Exception {
        String question = "对比一下这两款商品的区别，哪款更划算";
        String body = "{\"question\":\"" + question + "\"}";
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/support/ask");
        request.setContentType("application/json");
        request.setContent(body.getBytes(StandardCharsets.UTF_8));

        ResponseEntity<R<Map<String, Object>>> response =
                controller.ask(body, request, new MockHttpServletResponse());

        assertEquals(200, response.getStatusCode().value());
        assertNotNull(response.getBody());
        assertEquals("已按平台资料完成对比。", response.getBody().getData().get("answer"),
                "输出约束必须清掉工具引用编号");

        ArgumentCaptor<String> grounding = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SupportComplexityRouter.ComplexityDecision> decision =
                ArgumentCaptor.forClass(SupportComplexityRouter.ComplexityDecision.class);
        verify(mcpAnswer).answer(eq(question), eq(""), grounding.capture(), decision.capture());
        assertTrue(grounding.getValue().contains("RAG-DATA"), "MCP/外部模型必须携带本站 RAG 资料");
        assertTrue(decision.getValue().isComplexDiverted());
        assertEquals("mimo-v2.6-flash", decision.getValue().recommendedModel());
    }
}
