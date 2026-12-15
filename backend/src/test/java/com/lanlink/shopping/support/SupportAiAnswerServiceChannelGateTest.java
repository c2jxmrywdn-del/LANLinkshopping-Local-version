package com.lanlink.shopping.support;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 客服外部模型计费门：普通问题只允许本地通道；复杂问题分流通过后才允许外部渠道。
 * 防止 RAG/润色降级在本地网关故障时静默改走 MiMo/DeepSeek。
 */
class SupportAiAnswerServiceChannelGateTest {

    private static final OutboundModelConfigService.ChannelConfig LOCAL =
            new OutboundModelConfigService.ChannelConfig("mimosa", "http://lanlink-ai-gateway:8090/v1", "local", "qwen2.5-7b");
    private static final OutboundModelConfigService.ChannelConfig EXTERNAL =
            new OutboundModelConfigService.ChannelConfig("mimo", "https://api.xiaomimimo.com/v1", "sk-test", "mimo-v2.6-flash");

    @Test
    @SuppressWarnings("unchecked")
    void normalQuestionFiltersExternalChannels() {
        OutboundModelConfigService config = mock(OutboundModelConfigService.class);
        when(config.activeChannels()).thenReturn(List.of(EXTERNAL, LOCAL));
        SupportAiAnswerService service = new SupportAiAnswerService(config);

        List<OutboundModelConfigService.ChannelConfig> localOnly =
                (List<OutboundModelConfigService.ChannelConfig>) ReflectionTestUtils.invokeMethod(service, "channels", false);
        List<OutboundModelConfigService.ChannelConfig> all =
                (List<OutboundModelConfigService.ChannelConfig>) ReflectionTestUtils.invokeMethod(service, "channels", true);

        assertNotNull(localOnly);
        assertEquals(1, localOnly.size());
        assertEquals("mimosa", localOnly.get(0).channel());
        assertNotNull(all);
        assertEquals(2, all.size());
        assertEquals("mimosa", all.get(0).channel(), "本地网关始终优先");
    }

    @Test
    void externalOnlyConfigurationIsUnavailableForNormalQuestion() {
        OutboundModelConfigService config = mock(OutboundModelConfigService.class);
        when(config.activeChannels()).thenReturn(List.of(EXTERNAL));
        SupportAiAnswerService service = new SupportAiAnswerService(config);

        assertTrue(service.available(true));
        assertFalse(service.available(false), "只有外部渠道时普通问题必须回退知识库，不得静默外呼");
    }
}
