package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.service.MarketingEmailService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 营销邮件配置端点：support:manage 由类级注解保护，配置响应禁缓存且不含密钥。 */
class MarketingEmailControllerTest {

    @Test
    void configIsNoStoreAndReturnsOnlySafeFields() {
        MarketingEmailService service = mock(MarketingEmailService.class);
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("configured", true);
        config.put("unsubscribeUrl", "https://example.com/api/marketing-email/unsubscribe");
        config.put("maxRecipients", 20);
        when(service.config()).thenReturn(config);
        MarketingEmailController controller = new MarketingEmailController(service);
        MockHttpServletResponse response = new MockHttpServletResponse();

        R<Map<String, Object>> result = controller.config(response);

        assertEquals(200, result.getCode());
        assertEquals(config, result.getData());
        assertNull(response.getHeader("Set-Cookie"));
        assertTrue(response.getHeader("Cache-Control").contains("no-store"));
        assertTrue(response.getHeader("Cache-Control").contains("no-cache"));
        assertTrue(response.getHeader("Cache-Control").contains("must-revalidate"));
        assertEquals("no-cache", response.getHeader("Pragma"));
    }
}
