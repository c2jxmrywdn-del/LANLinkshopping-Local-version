package com.lanlink.shopping.config;

import com.lanlink.shopping.integration.security.PermInterceptor;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationContext;
import org.springframework.mock.web.MockServletContext;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

/**
 * API-06：历史 /uploads 静态映射边界。只挂载商品图/头像/聊天三个具名目录；
 * 证照类（licenses/tax-proofs/special-permits）绝不静态暴露。
 * 匿名可读范围另由 AuthInterceptor 精确限定为 GET /uploads/products/**（见 AuthInterceptorTest）。
 */
class WebConfigUploadsMappingTest {

    @Test
    void productImagesAreMappedButSensitiveDocumentDirsAreNot() {
        WebConfig config = new WebConfig(
                mock(SecurityRouteGuardInterceptor.class),
                mock(AuthRateLimitInterceptor.class),
                mock(AuthInterceptor.class),
                mock(PermInterceptor.class));
        ResourceHandlerRegistry registry = new ResourceHandlerRegistry(
                mock(ApplicationContext.class), new MockServletContext());

        config.addResourceHandlers(registry);

        assertTrue(registry.hasMappingForPattern("/uploads/products/**"), "商品图目录必须静态可映射");
        assertFalse(registry.hasMappingForPattern("/uploads/licenses/**"), "营业执照目录不得静态暴露");
        assertFalse(registry.hasMappingForPattern("/uploads/tax-proofs/**"), "完税证明目录不得静态暴露");
        assertFalse(registry.hasMappingForPattern("/uploads/special-permits/**"), "专项许可目录不得静态暴露");
        assertFalse(registry.hasMappingForPattern("/uploads/**"), "不得整体暴露 uploads 根目录");
    }
}
