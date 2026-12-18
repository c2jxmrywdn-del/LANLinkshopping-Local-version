package com.lanlink.shopping.config;

import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.service.AuditService;
import com.lanlink.shopping.service.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.web.method.HandlerMethod;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AuthInterceptorTest {

    private IdentityService identityService;
    private AuditService auditService;
    private AuthInterceptor interceptor;
    private HttpServletRequest request;
    private HttpServletResponse response;

    @BeforeEach
    void setUp() {
        identityService = mock(IdentityService.class);
        auditService = mock(AuditService.class);
        interceptor = new AuthInterceptor(identityService, auditService);
        request = mock(HttpServletRequest.class);
        response = mock(HttpServletResponse.class);
        when(request.getContextPath()).thenReturn("/api");
    }

    @Test
    void actuatorHealthEndpointsArePublicWithoutResolvingUserIdentity() throws Exception {
        for (String uri : List.of(
                "/api/actuator/health",
                "/api/actuator/health/liveness",
                "/api/actuator/health/readiness")) {
            when(request.getRequestURI()).thenReturn(uri);

            assertTrue(interceptor.preHandle(request, response, new Object()),
                    "健康探针应允许未登录请求：" + uri);
        }

        verifyNoInteractions(identityService, auditService, response);
    }

    @Test
    @DisplayName("匿名客服 SSE、公开遥测、商品历史图 GET 放行且不解析身份")
    void anonymousSupportStreamTelemetryAndProductImagesArePublic() throws Exception {
        when(request.getMethod()).thenReturn("POST");
        when(request.getRequestURI()).thenReturn("/api/support/ask-stream");
        assertTrue(interceptor.preHandle(request, response, new Object()), "SSE 客服应与 /support/ask 同权放行");

        when(request.getRequestURI()).thenReturn("/api/merchant/traffic/events");
        assertTrue(interceptor.preHandle(request, response, new Object()), "匿名流量埋点应放行（靠限流防刷）");

        when(request.getMethod()).thenReturn("GET");
        when(request.getRequestURI()).thenReturn("/api/uploads/products/1001.webp");
        assertTrue(interceptor.preHandle(request, response, new Object()), "商品图历史相对路径应匿名可读");

        when(request.getRequestURI()).thenReturn("/api/uploads/licenses/9_1.jpg");
        StringWriter body = new StringWriter();
        when(response.getWriter()).thenReturn(new PrintWriter(body, true));
        assertFalse(interceptor.preHandle(request, response, new Object()), "证照目录不得匿名读取");
    }

    @Test
    @DisplayName("Prometheus 指标只对私网/本机抓取放行，公网来源 401")
    void prometheusIsRestrictedToPrivateSources() throws Exception {
        when(request.getMethod()).thenReturn("GET");
        when(request.getRequestURI()).thenReturn("/api/actuator/prometheus");
        when(request.getRemoteAddr()).thenReturn("172.19.0.5");
        assertTrue(interceptor.preHandle(request, response, new Object()), "容器内网抓取应放行");

        when(request.getRemoteAddr()).thenReturn("203.0.113.9");
        StringWriter body = new StringWriter();
        when(response.getWriter()).thenReturn(new PrintWriter(body, true));
        assertFalse(interceptor.preHandle(request, response, new Object()), "公网来源不得读取指标");
        verify(response).setStatus(401);

        // PaaS 反向代理可能把 TCP 对端伪装成内网地址：带代理转发头一律拒绝
        when(request.getRemoteAddr()).thenReturn("172.19.0.5");
        when(request.getHeader("X-Forwarded-For")).thenReturn("203.0.113.9");
        assertFalse(interceptor.preHandle(request, response, new Object()), "代理转发来源不得读取指标");
    }

    @Test
    @DisplayName("公开服务商目录匿名可读")
    void publicSupplierDirectoryIsAnonymous() throws Exception {
        when(request.getMethod()).thenReturn("GET");
        when(request.getRequestURI()).thenReturn("/api/public/suppliers");

        assertTrue(interceptor.preHandle(request, response, new Object()),
                "服务商目录公开只读，不得要求登录");
        verify(identityService).identify(request);
    }

    @Test
    @DisplayName("未登录访问受保护端点：拒绝（preHandle=false）且响应为真实 HTTP 401，body 保持 R 结构")
    void unauthenticatedRequestIsRejectedWithRealHttpStatus401() throws Exception {
        when(request.getRequestURI()).thenReturn("/api/logistics/waybill/list");
        StringWriter body = new StringWriter();
        when(response.getWriter()).thenReturn(new PrintWriter(body, true));

        boolean proceed = interceptor.preHandle(request, response, new Object());

        assertFalse(proceed, "未登录请求应被拒绝");
        verify(response).setStatus(401);
        verify(response).setContentType("application/json;charset=UTF-8");
        assertTrue(body.toString().contains("\"code\":401"), "body 仍应携带业务码 401：" + body);
    }

    @Test
    @DisplayName("登录用户越权访问 /admin/**：真实 HTTP 403 + ACCESS_DENIED 审计")
    void adminAreaDeniedForNonAdminWithRealHttpStatus403() throws Exception {
        when(request.getRequestURI()).thenReturn("/api/admin/logistics/metrics");
        HttpSession session = mock(HttpSession.class);
        User buyer = new User();
        buyer.setUserId(9L);
        buyer.setRoleId(1L); // 非运营
        when(request.getSession(false)).thenReturn(session);
        when(session.getAttribute(UserContext.SESSION_KEY)).thenReturn(buyer);
        StringWriter body = new StringWriter();
        when(response.getWriter()).thenReturn(new PrintWriter(body, true));

        boolean proceed = interceptor.preHandle(request, response, new Object());

        assertFalse(proceed, "越权请求应被拒绝");
        verify(response).setStatus(403);
        verify(auditService).record(eq(9L), eq("ACCESS_DENIED"), anyString(), eq(request));
    }

    @Test
    @DisplayName("细分运营角色只放行细粒度注解端点，admin:all/无注解端点仍拒绝")
    void independentOperatorOnlyEntersFineGrainedAdminEndpoints() throws Exception {
        when(request.getRequestURI()).thenReturn("/api/admin/customer-communications/overview");
        HttpSession session = mock(HttpSession.class);
        User support = new User();
        support.setUserId(30L);
        support.setRoleId(7L);
        when(request.getSession(false)).thenReturn(session);
        when(session.getAttribute(UserContext.SESSION_KEY)).thenReturn(support);
        when(identityService.identify(request)).thenReturn(com.lanlink.shopping.common.UserIdentity.SUPPORT);
        when(response.getWriter()).thenReturn(new PrintWriter(new StringWriter(), true));

        HandlerMethod fine = new HandlerMethod(new OpsEndpoints(), OpsEndpoints.class.getMethod("supportOnly"));
        assertTrue(interceptor.preHandle(request, response, fine), "support:manage 端点应放行细分客服角色");

        HandlerMethod adminOnly = new HandlerMethod(new OpsEndpoints(), OpsEndpoints.class.getMethod("adminOnly"));
        assertFalse(interceptor.preHandle(request, response, adminOnly), "admin:all 端点不得放行细分角色");

        HandlerMethod open = new HandlerMethod(new OpsEndpoints(), OpsEndpoints.class.getMethod("open"));
        assertFalse(interceptor.preHandle(request, response, open), "未注解 admin 端点不得放行细分角色");
    }

    static class OpsEndpoints {
        @com.lanlink.shopping.integration.security.RequirePerm("support:manage")
        public void supportOnly() {}

        @com.lanlink.shopping.integration.security.RequirePerm("admin:all")
        public void adminOnly() {}

        public void open() {}
    }

    @Test
    @DisplayName("白名单回调前缀保持匿名放行（W1 判据①：渠道推送无登录态可达）")
    void logisticsCallbackPrefixRemainsWhitelisted() throws Exception {
        when(request.getRequestURI()).thenReturn("/api/logistics/callback/mock/dev-callback-token");

        assertTrue(interceptor.preHandle(request, response, new Object()),
                "/logistics/callback/ 前缀应公开放行");
        verify(response, org.mockito.Mockito.never()).setStatus(org.mockito.ArgumentMatchers.anyInt());
    }

    @Test
    @DisplayName("403/越权写出的 body 含 message，供前端错误分支展示（contains 匹配防 JSON 键序耦合）")
    void rejectionBodyCarriesServerMessage() throws Exception {
        when(request.getRequestURI()).thenReturn("/api/logistics/waybill/list");
        StringWriter body = new StringWriter();
        when(response.getWriter()).thenReturn(new PrintWriter(body, true));

        interceptor.preHandle(request, response, new Object());

        verify(response).setStatus(401);
        verify(response).setContentType(contains("json"));
        assertTrue(body.toString().contains("请先登录"));
    }
}
