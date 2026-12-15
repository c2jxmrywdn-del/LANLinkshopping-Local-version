package com.lanlink.shopping.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;

/** API-10：Prometheus 可选 Bearer Token；health 不受影响。 */
class PrometheusTokenInterceptorTest {

    private PrometheusTokenInterceptor interceptor(String token) {
        PrometheusTokenInterceptor i = new PrometheusTokenInterceptor();
        ReflectionTestUtils.setField(i, "token", token);
        return i;
    }

    private MockHttpServletRequest request(String path) {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setContextPath("/api");
        req.setRequestURI("/api" + path);
        return req;
    }

    @Test
    void emptyTokenKeepsCurrentBehavior() throws Exception {
        PrometheusTokenInterceptor i = interceptor("");
        assertFalse(i.tokenEnabled());
        assertTrue(i.preHandle(request("/actuator/prometheus"), new MockHttpServletResponse(), new Object()));
    }

    @Test
    void tokenConfiguredRequiresBearer() throws Exception {
        PrometheusTokenInterceptor i = interceptor("s3cret");
        MockHttpServletResponse missing = new MockHttpServletResponse();
        assertFalse(i.preHandle(request("/actuator/prometheus"), missing, new Object()));
        assertEquals(401, missing.getStatus());

        MockHttpServletRequest wrongReq = request("/actuator/prometheus");
        wrongReq.addHeader("Authorization", "Bearer wrong");
        MockHttpServletResponse wrong = new MockHttpServletResponse();
        assertFalse(i.preHandle(wrongReq, wrong, new Object()));
        assertEquals(403, wrong.getStatus());

        MockHttpServletRequest okReq = request("/actuator/prometheus");
        okReq.addHeader("Authorization", "Bearer s3cret");
        assertTrue(i.preHandle(okReq, new MockHttpServletResponse(), new Object()));
    }

    @Test
    void healthIsNeverAffected() throws Exception {
        PrometheusTokenInterceptor i = interceptor("s3cret");
        assertTrue(i.preHandle(request("/actuator/health"), new MockHttpServletResponse(), new Object()));
    }
}
