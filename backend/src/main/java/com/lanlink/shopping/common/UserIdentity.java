package com.lanlink.shopping.common;

import java.util.List;

/**
 * 用户身份类型（分类标准与识别口径）。
 *
 * 识别优先级：ADMIN > MERCHANT > VIP > BUYER > GUEST。
 *  - GUEST   访客：未登录，仅可浏览/搜索商品
 *  - BUYER   普通用户：已登录（采购方角色）
 *  - VIP     VIP 用户：采购方且累计已支付金额 ≥ 阈值（IdentityService.VIP_THRESHOLD）
 *  - MERCHANT 商户：商户角色
 *  - ADMIN   管理员：平台运营角色
 *
 * 每种身份的服务范围、功能权限由 IdentityService.permissionsOf(identity) 的权限矩阵统一描述，
 * 服务端据此做越权校验，前端据此做差异化渲染。
 */
public enum UserIdentity {

    GUEST("guest", "访客", "浏览商品、搜索", List.of("product:view", "product:search")),
    BUYER("buyer", "普通用户", "购物车、下单、订单管理、收货地址、个人资料",
            List.of("product:view", "product:search", "cart:manage", "order:create", "order:view",
                    "address:manage", "profile:manage", "credit:view", "credit:apply", "credit:repay")),
    VIP("vip", "VIP用户", "普通用户全部服务 + VIP 折扣价、专属服务",
            List.of("product:view", "product:search", "cart:manage", "order:create", "order:view",
                    "address:manage", "profile:manage", "vip:discount", "vip:service", "credit:view", "credit:apply", "credit:repay")),
    MERCHANT("merchant", "商户", "商品发布与管理、商户中心、订单履约、企业账期",
            List.of("product:view", "product:search", "cart:manage", "order:create", "order:view",
                    "address:manage", "profile:manage", "merchant:manage", "product:publish",
                    "credit:view", "credit:apply", "credit:repay")),

    /*
     * 平台业务类型账号（三类）。
     *
     * 定位：不是采购方，也不是平台管理员。它们只读商品与技术资料，并各自带一个
     * 业务标记权限（tech:*），用于前端显示角色标签、服务端做业务动作（如抢单）时的身份判断。
     * 刻意不给 order:create / cart:manage：这三类账号不参与下单，避免平台人员占用客户交易链路。
     */
    PLATFORM_EXPERT("platform_expert", "平台专家", "技术方案评估、产线诊断、专业答疑",
            List.of("product:view", "product:search", "tech:expert")),
    TECH_BROKER("tech_broker", "技术经纪人", "需求撮合、方案对接、项目跟进",
            List.of("product:view", "product:search", "tech:broker")),
    BUSINESS_STAFF("business_staff", "业务专员", "客户对接、工单跟进、现场协调",
            List.of("product:view", "product:search", "tech:staff")),

    /*
     * API-08 阶段 2：保留 admin:all（既有管理员行为不变），并新增四个独立运营身份。
     * 细分角色仅通过细粒度权限码访问已标注端点；未注解/仅 admin:all 的端点仍仅 ADMIN。
     */
    ADMIN("admin", "管理员", "全部前台服务 + 平台运营后台（数据概览、商户管理、商品管理、交易管理、审计日志）",
            List.of("admin:all", "merchant:sensitive:read", "finance:approve", "merchant:exit:read",
                    "settlement:manage", "support:manage", "ops:read", "techservice:manage", "agri:manage")),

    SUPPORT("support", "客服运营", "客服会话、工单、知识库与学习沙盒",
            List.of("support:manage")),
    FINANCE("finance", "财务运营", "退款复核、提现审核、结算与退店资金动作",
            List.of("finance:approve", "settlement:manage", "merchant:exit:read")),
    AUDITOR("auditor", "审核运营", "审计、风控、配置与只读运营数据",
            List.of("ops:read", "merchant:exit:read")),
    TECH_OPS("techops", "技服运营", "技服运营与客户沟通支撑",
            List.of("support:manage", "techservice:manage", "agri:manage"));

    /** 稳定标识（前端/日志使用） */
    private final String code;
    /** 展示名称 */
    private final String name;
    /** 服务范围说明（展示给用户） */
    private final String serviceScope;
    /** 功能权限集合 */
    private final List<String> permissions;

    UserIdentity(String code, String name, String serviceScope, List<String> permissions) {
        this.code = code;
        this.name = name;
        this.serviceScope = serviceScope;
        this.permissions = permissions;
    }

    public String getCode() { return code; }
    public String getName() { return name; }
    public String getServiceScope() { return serviceScope; }
    public List<String> getPermissions() { return permissions; }

    /** 是否包含指定权限；admin:all 视为通配符（管理员拥有全部权限） */
    public boolean has(String permission) {
        return permissions.contains("admin:all") || permissions.contains(permission);
    }
}
