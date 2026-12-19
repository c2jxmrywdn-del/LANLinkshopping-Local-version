package com.lanlink.shopping.config;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

/** API-10：/actuator/prometheus 的来源限制 + 可选 Bearer Token（Filter 版，覆盖 Actuator 自有 handler mapping）。 */
class PrometheusTokenFilterTest {

    private PrometheusTokenFilter filter(String token) {
        PrometheusTokenFilter f = new PrometheusTokenFilter();
        ReflectionTestUtils.setField(f, "token", token);
        return f;
    }

    private MockHttpServletRequest request(String path, String remoteAddr) {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setContextPath("/api");
        req.setRequestURI("/api" + path);
        req.setRemoteAddr(remoteAddr);
        return req;
    }

    private boolean passes(PrometheusTokenFilter f, MockHttpServletRequest req, MockHttpServletResponse res) throws Exception {
        AtomicBoolean passed = new AtomicBoolean(false);
        FilterChain chain = (r, s) -> passed.set(true);
        f.doFilter(req, res, chain);
        return passed.get();
    }

    @Test
    void publicSourceRejectedEvenWhenTokenEmpty() throws Exception {
        PrometheusTokenFilter f = filter("");
        MockHttpServletResponse res = new MockHttpServletResponse();
        assertFalse(passes(f, request("/actuator/prometheus", "203.0.113.9"), res));
        assertEquals(401, res.getStatus());

        MockHttpServletRequest xff = request("/actuator/prometheus", "172.19.0.5");
        xff.addHeader("X-Forwarded-For", "203.0.113.9");
        assertFalse(passes(f, xff, new MockHttpServletResponse()), "带代理转发头不得读取指标");
    }

    @Test
    void privateSourcePassesWhenTokenEmpty() throws Exception {
        PrometheusTokenFilter f = filter("");
        MockHttpServletResponse res = new MockHttpServletResponse();
        assertTrue(passes(f, request("/actuator/prometheus", "172.19.0.5"), res));
        assertTrue(passes(f, request("/actuator/prometheus", "127.0.0.1"), new MockHttpServletResponse()));
    }

    @Test
    void tokenConfiguredRequiresBearer() throws Exception {
        PrometheusTokenFilter f = filter("s3cret");
        MockHttpServletResponse missing = new MockHttpServletResponse();
        assertFalse(passes(f, request("/actuator/prometheus", "172.19.0.5"), missing));
        assertEquals(401, missing.getStatus());

        MockHttpServletRequest wrongReq = request("/actuator/prometheus", "172.19.0.5");
        wrongReq.addHeader("Authorization", "Bearer wrong");
        MockHttpServletResponse wrong = new MockHttpServletResponse();
        assertFalse(passes(f, wrongReq, wrong));
        assertEquals(403, wrong.getStatus());

        MockHttpServletRequest okReq = request("/actuator/prometheus", "172.19.0.5");
        okReq.addHeader("Authorization", "Bearer s3cret");
        assertTrue(passes(f, okReq, new MockHttpServletResponse()));
    }

    @Test
    void healthAndOtherPathsAreNotFiltered() throws Exception {
        PrometheusTokenFilter f = filter("s3cret");
        assertTrue(passes(f, request("/actuator/health", "203.0.113.9"), new MockHttpServletResponse()));
        assertTrue(passes(f, request("/product/page", "203.0.113.9"), new MockHttpServletResponse()));
    }
}
