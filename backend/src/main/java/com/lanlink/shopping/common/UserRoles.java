package com.lanlink.shopping.common;

/**
 * 平台角色 ID 常量（t_role 固定种子数据）。
 * 供 AuthInterceptor 的 /admin/** 鉴权与各控制器运营视角判定共用，
 * 避免魔法数字 3L 散落多处造成口径漂移。
 */
public final class UserRoles {

    /** 平台运营（admin）：可访问 /admin/** 与运营后台全量视角 */
    public static final Long ADMIN_ROLE_ID = 3L;

    /** 商户（merchant） */
    public static final Long MERCHANT_ROLE_ID = 2L;

    /** 采购方（buyer） */
    public static final Long BUYER_ROLE_ID = 1L;

    /** API-08 阶段 2：独立运营角色（t_role 7–10） */
    public static final Long SUPPORT_ROLE_ID = 7L;
    public static final Long FINANCE_ROLE_ID = 8L;
    public static final Long AUDITOR_ROLE_ID = 9L;
    public static final Long TECH_OPS_ROLE_ID = 10L;

    private UserRoles() {
    }

    /** 是否平台运营（null 安全） */
    public static boolean isAdmin(Long roleId) {
        return ADMIN_ROLE_ID.equals(roleId);
    }

    /** 是否可进入后台的运营身份（原 ADMIN + 四个细分运营角色）。 */
    public static boolean isPlatformOperator(Long roleId) {
        return isAdmin(roleId)
                || SUPPORT_ROLE_ID.equals(roleId)
                || FINANCE_ROLE_ID.equals(roleId)
                || AUDITOR_ROLE_ID.equals(roleId)
                || TECH_OPS_ROLE_ID.equals(roleId);
    }

    /** 细分运营角色编码（仅角色 7–10）；非细分角色返回 null。 */
    public static String operatorCodeOf(Long roleId) {
        if (SUPPORT_ROLE_ID.equals(roleId)) return "support";
        if (FINANCE_ROLE_ID.equals(roleId)) return "finance";
        if (AUDITOR_ROLE_ID.equals(roleId)) return "auditor";
        if (TECH_OPS_ROLE_ID.equals(roleId)) return "techops";
        return null;
    }

    /**
     * 角色 ID → 稳定身份编码（admin/merchant/buyer）。
     *
     * <p>供审计、日志等需要可读身份的场景使用；未知/空角色按买家处理，
     * 与注册接口恒分配买家身份的约束保持一致。
     */
    public static String codeOf(Long roleId) {
        if (ADMIN_ROLE_ID.equals(roleId)) {
            return "admin";
        }
        String operator = operatorCodeOf(roleId);
        if (operator != null) {
            return operator;
        }
        if (MERCHANT_ROLE_ID.equals(roleId)) {
            return "merchant";
        }
        return "buyer";
    }
}
