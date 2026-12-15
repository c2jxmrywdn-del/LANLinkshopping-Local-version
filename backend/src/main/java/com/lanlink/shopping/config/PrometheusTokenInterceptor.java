package com.lanlink.shopping.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.common.R;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Prometheus 指标端点的可选 Bearer Token 防护（API-10 最小加固）。
 *
 * <p>仅作用于 {@code /actuator/prometheus}（应用 context-path=/api 下的
 * {@code /api/actuator/prometheus}）。health/readiness 不受影响。
 *
 * <p>行为：
 * <ul>
 *   <li>{@code lanlink.metrics.token}（或 {@code PROMETHEUS_TOKEN}）为空：保持现状，
 *       启动时 WARN，提醒生产环境依赖回环/内网与 nginx 403 限制；</li>
 *   <li>非空：必须携带 {@code Authorization: Bearer <token>}；缺失 401，错误 403。</li>
 * </ul>
 * 不迁移 management port，避免影响现有 Docker healthcheck。
 */
@Component
public class PrometheusTokenInterceptor implements HandlerInterceptor {

    private static final Logger log = LoggerFactory.getLogger(PrometheusTokenInterceptor.class);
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
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        String uri = request.getRequestURI().replace(request.getContextPath(), "");
        if (!PATH.equals(uri)) return true;
        if (token == null || token.isBlank()) return true;

        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith(BEARER)) {
            write(response, 401, "指标端点需要 Bearer Token");
            return false;
        }
        String presented = header.substring(BEARER.length()).trim();
        if (!MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),
                presented.getBytes(StandardCharsets.UTF_8))) {
            write(response, 403, "指标端点 Token 无效");
            return false;
        }
        return true;
    }

    private void write(HttpServletResponse response, int status, String message) throws Exception {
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
