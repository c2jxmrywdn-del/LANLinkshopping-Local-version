package com.lanlink.shopping.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.common.R;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Prometheus 指标端点的来源限制 + 可选 Bearer Token 防护（API-10）。
 *
 * <p>仅作用于 {@code /actuator/prometheus}（应用 context-path=/api 下的
 * {@code /api/actuator/prometheus}）。health/readiness 不受影响。
 *
 * <p>为什么是 Filter 而不是 HandlerInterceptor：{@code /api/actuator/prometheus} 由 Spring Boot
 * Actuator 自己的 {@code WebMvcEndpointHandlerMapping}（order=-100）处理，WebConfig 注册的
 * MVC 拦截器不会进入它的执行链（实测拦截器注册后无 token 仍返回 200）。Filter 在
 * DispatcherServlet 之前执行，对所有 handler mapping 生效。
 *
 * <p>行为：
 * <ul>
 *   <li>只允许本机/容器内网直连抓取；带代理转发头（X-Forwarded-For / Forwarded）或非私网来源 401；</li>
 *   <li>{@code lanlink.metrics.token}（或 {@code PROMETHEUS_TOKEN}）为空：仅保留来源限制，
 *       启动时 WARN，提醒生产环境设置 token；</li>
 *   <li>非空：必须携带 {@code Authorization: Bearer <token>}；缺失 401，错误 403。</li>
 * </ul>
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
public class PrometheusTokenFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(PrometheusTokenFilter.class);
    private static final String PATH = "/actuator/prometheus";
    private static final String BEARER = "Bearer ";
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${lanlink.metrics.token:${PROMETHEUS_TOKEN:}}")
    private String token = "";

    @PostConstruct
    void warnIfTokenMissing() {
        if (token == null || token.isBlank()) {
            log.warn("[metrics-auth] PROMETHEUS_TOKEN 未配置：/actuator/prometheus 仅依赖回环/内网与 nginx 限制；"
                    + "生产环境建议设置 lanlink.metrics.token 或 PROMETHEUS_TOKEN");
        } else {
            log.info("[metrics-auth] /actuator/prometheus 已启用 Bearer Token 防护");
        }
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !PATH.equals(stripContextPath(request));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        // 来源限制：只信 TCP 对端地址；带代理转发头说明来自反向代理/PaaS 边缘，直接拒绝
        if (request.getHeader("X-Forwarded-For") != null
                || request.getHeader("Forwarded") != null
                || !isPrivateOrLoopback(request.getRemoteAddr())) {
            write(response, 401, "指标端点仅允许本机或内网直连抓取");
            return;
        }
        if (token != null && !token.isBlank()) {
            String header = request.getHeader("Authorization");
            if (header == null || !header.startsWith(BEARER)) {
                write(response, 401, "指标端点需要 Bearer Token");
                return;
            }
            String presented = header.substring(BEARER.length()).trim();
            if (!MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),
                    presented.getBytes(StandardCharsets.UTF_8))) {
                write(response, 403, "指标端点 Token 无效");
                return;
            }
        }
        chain.doFilter(request, response);
    }

    private static String stripContextPath(HttpServletRequest request) {
        String uri = request.getRequestURI();
        String context = request.getContextPath();
        if (uri != null && context != null && !context.isEmpty() && uri.startsWith(context)) {
            return uri.substring(context.length());
        }
        return uri == null ? "" : uri;
    }

    /** 本机/内网来源判定（Prometheus 抓取白名单）；非法/空地址一律拒绝。 */
    private static boolean isPrivateOrLoopback(String remoteAddr) {
        if (remoteAddr == null || remoteAddr.isBlank()) return false;
        try {
            InetAddress address = InetAddress.getByName(remoteAddr);
            if (address.isLoopbackAddress() || address.isSiteLocalAddress() || address.isLinkLocalAddress()
                    || address.isAnyLocalAddress()) {
                return true;
            }
            // IPv6 唯一本地地址 fc00::/7（isSiteLocalAddress 只覆盖 fe80 链路本地与 IPv4 私网）
            return address instanceof Inet6Address
                    && (address.getAddress()[0] & 0xFE) == 0xFC;
        } catch (Exception e) {
            return false;
        }
    }

    private void write(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.setHeader("Cache-Control", "no-store");
        response.getWriter().write(objectMapper.writeValueAsString(R.fail(status, message)));
    }

    /** 测试/启动诊断：当前是否启用 Token。 */
    boolean tokenEnabled() {
        return token != null && !token.isBlank();
    }
}
