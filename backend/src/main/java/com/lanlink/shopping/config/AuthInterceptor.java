package com.lanlink.shopping.config;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.common.UserIdentity;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.service.AuditService;
import com.lanlink.shopping.service.IdentityService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.integration.security.RequirePerm;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import java.net.Inet6Address;
import java.net.InetAddress;

/**
 * 登录 + RBAC 拦截器（同时承担用户身份识别与越权审计）。
 * 规则:
 *  - 白名单(注册/登录/公开浏览)直接放行
 *  - 每次请求实时识别用户身份（GUEST/BUYER/VIP/MERCHANT/ADMIN），写入 request attribute
 *  - /admin/** 需平台运营(role_id=3)，越权访问记录 ACCESS_DENIED 审计日志
 *  - 其余需登录
 */
@Component
public class AuthInterceptor implements HandlerInterceptor {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final IdentityService identityService;
    private final AuditService auditService;

    public AuthInterceptor(IdentityService identityService, AuditService auditService) {
        this.identityService = identityService;
        this.auditService = auditService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        String uri = request.getRequestURI().replace(request.getContextPath(), "");

        // Support requests are authenticated by the server-side proxy before any identity/database lookup.
        if (uri.equals("/support/ask")) return true;
        // 流式客服与 /support/ask 同一代理密钥/限流通道；漏放行会让匿名访客的 SSE 永远 401，
        // 前端只能回退到非流式 ask（功能静默降级）。
        if (uri.equals("/support/ask-stream")) return true;
        // 客服媒体（预签名/确认/状态/中转）：匿名访客可用，鉴权由 SupportRequestGuard 的代理密钥 +
        // 限流 + visitorToken 归属校验完成，不能落到登录拦截（否则访客上传直接被 401）。
        if (uri.startsWith("/support/media")) return true;
        // 客服语音播报：匿名访客可用，鉴权由 SupportRequestGuard 的代理密钥/平台 Key + 限流完成，
        // 不能落到登录拦截（否则未登录用户的播报请求直接 401）。
        if (uri.startsWith("/support/tts")) return true;
        // 匿名流量埋点（公开页 VISIT/商品浏览/前端错误）：无会话权威、字段经服务端白名单裁剪，
        // 只靠限流（60/min/客户端）防刷；与 /ab、/ad/track 同类。此前被登录拦截导致访客数据静默丢失。
        if (uri.equals("/merchant/traffic/events")) return true;
        // 商品图历史相对路径 /uploads/products/**（StorageUrls 出站原样）：商品页匿名可见，
        // 图片必须匿名可读。仅 GET 且仅 products 目录；证照/聊天等目录仍走登录拦截。
        if ("GET".equalsIgnoreCase(request.getMethod()) && uri.startsWith("/uploads/products/")) return true;
        // AI 内部工具网关请求：由 AiToolGuard 在控制器前置独立完成服务间凭证/API Key 鉴权与限流
        if (uri.startsWith("/internal/ai/tools")) return true;

        // 健康探针不创建会话，也不查询用户/订单数据；只允许公开的状态端点。
        if (isPublicHealthCheck(uri, request)) {
            return true;
        }

        // 实时身份识别（每次请求现场计算，保证准确性与实时性；身份变更无需重新登录即平滑切换）
        UserIdentity identity = identityService.identify(request);
        request.setAttribute(UserContext.IDENTITY_KEY, identity);

        if (isWhiteList(uri)) {
            return true;
        }
        // 统一读取一次当前用户：既做登录校验，也供后续 /admin/** 鉴权使用，避免重复查询与空指针风险
        User u = UserContext.current(request);
        if (u == null) {
            write(response, R.fail(401, "请先登录"));
            return false;
        }
        // 运营后台鉴权（越权访问记录审计日志）：
        // 原 ADMIN 全量放行；API-08 细分运营角色仅放行「细粒度 @RequirePerm（非 admin:all）」端点，
        // 未注解/仅 admin:all 的端点仍只会由原 ADMIN 进入，避免新角色绕过未标注接口。
        if (uri.startsWith("/admin/") || uri.contains("/admin/")) {
            if (!com.lanlink.shopping.common.UserRoles.isAdmin(u.getRoleId())) {
                if (!com.lanlink.shopping.common.UserRoles.isPlatformOperator(u.getRoleId())
                        || !hasFineGrainedPerm(handler)) {
                    auditService.record(u.getUserId(), "ACCESS_DENIED", "越权访问后台: " + uri, request);
                    write(response, R.fail(403, "无权限：仅平台运营可操作"));
                    return false;
                }
            }
        }
        return true;
    }

    /** 细分运营角色只允许进入显式标注了非 admin:all 权限的端点；由 PermInterceptor 继续校验。 */
    private static boolean hasFineGrainedPerm(Object handler) {
        if (!(handler instanceof HandlerMethod hm)) return false;
        RequirePerm need = AnnotatedElementUtils.findMergedAnnotation(hm.getMethod(), RequirePerm.class);
        if (need == null) {
            need = AnnotatedElementUtils.findMergedAnnotation(hm.getBeanType(), RequirePerm.class);
        }
        return need != null && need.value() != null && !need.value().isBlank()
                && !"admin:all".equals(need.value());
    }

    private boolean isPublicHealthCheck(String uri, HttpServletRequest request) {
        if (uri.equals("/actuator/prometheus")) {
            // Prometheus 指标只允许本机/容器内网直连抓取（docker-compose 的 172.x 网段）。
            // 公网部署（Vercel→Railway）不经过边缘 nginx 的 403，若无条件放行会暴露全部指标：
            //  - 只信 TCP 对端地址，不采信可伪造的 X-Forwarded-For 作为来源；
            //  - 但一旦请求带代理转发头，说明来自反向代理/PaaS 边缘（公网形态），直接拒绝；
            //    容器内 Prometheus 直连抓取不带这些头。
            if (request.getHeader("X-Forwarded-For") != null
                    || request.getHeader("Forwarded") != null) {
                return false;
            }
            return isPrivateOrLoopback(request.getRemoteAddr());
        }
        return uri.equals("/actuator/health")
                || uri.equals("/actuator/health/liveness")
                || uri.equals("/actuator/health/readiness");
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

    private boolean isWhiteList(String uri) {
        return uri.startsWith("/auth/login")
                || uri.startsWith("/auth/register")
                || uri.startsWith("/auth/register-code")
                || uri.startsWith("/auth/password-reset")
                // 平台能力目录：公开只读（API 版本/模块开关/行业目录），给前端与集成方做能力发现
                || uri.equals("/platform/capabilities")
                // 服务商目录 2.0：公开只读（已审核服务商画像与评分），不返回联系方式
                || uri.startsWith("/public/suppliers")
                // 商品推荐位公开浏览（个性化仅在 analytics 授权下生效，服务端自动降级）
                || uri.startsWith("/recommendations/")
                // A/B 实验：分流/曝光/转化公开上报（匿名用 sessionId 分桶，管理端 CRUD 在 /admin/**）
                || uri.startsWith("/ab/")
                // 社交登录：仅放行匿名可达的入口；/auth/social/bind/** 需登录（绑定动作挂在当前账号下）
                || uri.equals("/auth/social/providers")
                || uri.startsWith("/auth/social/authorize/")
                || uri.startsWith("/auth/social/callback/")
                || uri.equals("/auth/social/apple/return")
                || uri.startsWith("/auth/social/sandbox-login")
                // 语言自动识别的地理提示：启动期（登录前）即需调用
                || uri.startsWith("/i18n/")
                || uri.startsWith("/home/")
                || uri.startsWith("/category/")
                // 技术服务公开浏览（专家/需求/成果/政策/社区）；申请与工作台仍需登录
                || uri.startsWith("/tech/public/")
                // 助农产品公开浏览（滞销农产品/助农服务/助农政策）；对接申请需登录
                || uri.startsWith("/agri/public/")
                // 商品仅公开浏览(分页/详情)；发布/图片上传/我的列表/审核均需登录
                || uri.equals("/product/page")
                || uri.startsWith("/product/detail/")
                // 公开店铺卡片（店铺首页/店铺列表/搜索结果的店铺条目）：
                // 只返回店铺名、企业名、是否「平台特邀商户」，不含任何敏感字段
                || uri.equals("/merchant/shops")
                // 活动中心公开浏览（列表/详情）；领券/参与/券包/商户端均需登录
                || uri.equals("/campaign/list")
                || uri.startsWith("/campaign/detail/")
                // 商品详情页促销（公开浏览）：生效中命中该商品的促销（平台 + 商户）
                || uri.startsWith("/campaign/for-product/")
                // 领券中心券池：公开浏览（游客可看有哪些券）；领取/批量领取/券包仍需登录
                || uri.equals("/campaign/coupons/center")
                // 价格监控：商品价格走势、五维因子与市场资讯公开浏览（商品详情页/首页行情）
                || uri.startsWith("/price-monitor/trend/")
                || uri.startsWith("/price-monitor/factors/")
                || uri.startsWith("/price-monitor/auto-profile/")
                || uri.startsWith("/price-monitor/market/")
                || uri.equals("/price-monitor/news")
                || uri.equals("/price-monitor/news/live")
                || uri.equals("/price-monitor/news/daily")
                // 直播间公开浏览（广场/详情/商品/弹幕/进出场/点击埋点）；点赞评论可匿名（昵称降级），商户端与复盘需权限
                || uri.equals("/live/rooms")
                || uri.startsWith("/live/room/")
                || uri.startsWith("/live/product/")
                || uri.startsWith("/live/room-by-product/")
                // 订阅方案列表公开浏览；购买/我的/取消需登录
                || uri.equals("/subscription/plans")
                // 平台对公收款账户：收银台展示用，公开只读（未配置时返回空对象）
                || uri.equals("/payment/corporate-bank")
                // 支付渠道异步通知与同步回跳：无登录态，公开放行（内部已做签名校验）
                || uri.startsWith("/payment/notify/")
                || uri.equals("/payment/alipay/return")
                // 广告推广：商城广告位与曝光/点击上报公开（游客也可浏览商城广告位）
                || uri.equals("/ad/slots")
                || uri.equals("/ad/track")
                // 商品直播：直播广场、直播间详情、商品柜、互动弹幕、点赞公开放行
                || uri.equals("/live/rooms")
                || uri.startsWith("/live/room/")
                // 商品详情页按商品取直播间（游客可看生产线直播）
                || uri.startsWith("/live/room-by-product/")
                // Public one-click marketing unsubscribe uses a signed, account-bound token.
                || uri.equals("/marketing-email/unsubscribe")
                // 物流跟踪回调推送（承运商/聚合商服务器间调用）：无登录态，公开放行
                // （控制器内验签 + WebConfig 限流 + tracking_event 幂等；与 /payment/notify/ 同一模式）
                || uri.startsWith("/logistics/callback/");
    }

    private void write(HttpServletResponse response, R<?> body) throws Exception {
        // 拒绝语义同步到 HTTP 状态码（401 未登录 / 403 越权），与 AuthRateLimitInterceptor 的
        // 429 同一口径：状态码语义供网关/探针/渠道侧判断，body 保持 R 结构兼容既有前端逻辑
        response.setStatus(body.getCode() == null ? 200 : body.getCode());
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(objectMapper.writeValueAsString(body));
    }
}
