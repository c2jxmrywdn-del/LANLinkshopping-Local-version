package com.lanlink.shopping.integration.security;

import com.lanlink.shopping.common.UserIdentity;
import com.lanlink.shopping.controller.*;
import com.lanlink.shopping.module.crm.controller.AdminRfmController;
import com.lanlink.shopping.module.finance.controller.AdminWithdrawalController;
import com.lanlink.shopping.module.merchantexit.controller.AdminMerchantExitController;
import com.lanlink.shopping.module.metrics.controller.MetricsController;
import com.lanlink.shopping.module.risk.controller.AdminRiskController;
import com.lanlink.shopping.module.settlement.controller.AdminSettlementController;
import com.lanlink.shopping.payment.PaymentController;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;

import java.lang.reflect.Method;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.*;

/**
 * API-08 阶段 1：权限码与最小注解覆盖。
 * 仅建立码与注解；ADMIN 保留 admin:all 通配，既有管理员行为不变。
 */
class AdminPermissionAnnotationTest {

    private static void assertClassPerm(Class<?> type, String expected) {
        RequirePerm perm = AnnotatedElementUtils.findMergedAnnotation(type, RequirePerm.class);
        assertNotNull(perm, type.getSimpleName() + " 缺少类级 @RequirePerm");
        assertEquals(expected, perm.value(), type.getSimpleName());
    }

    private static void assertMethodPerm(Class<?> type, String method, String expected) {
        Method m = Arrays.stream(type.getDeclaredMethods())
                .filter(it -> it.getName().equals(method)).findFirst()
                .orElseThrow(() -> new AssertionError("找不到方法: " + type.getSimpleName() + "#" + method));
        RequirePerm perm = m.getAnnotation(RequirePerm.class);
        assertNotNull(perm, type.getSimpleName() + "#" + method + " 缺少方法级 @RequirePerm");
        assertEquals(expected, perm.value(), type.getSimpleName() + "#" + method);
    }

    @Test
    void nineOpsControllersHaveMinimalAnnotations() {
        assertClassPerm(AdminAuditController.class, "ops:read");
        assertClassPerm(AdminConfigController.class, "ops:read");
        assertClassPerm(AdminMqDlqController.class, "ops:read");
        assertClassPerm(MetricsController.class, "ops:read");
        assertClassPerm(AdminRiskController.class, "ops:read");
        assertClassPerm(AdminRfmController.class, "ops:read");

        assertClassPerm(CustomerCommunicationController.class, "support:manage");
        assertClassPerm(MarketingEmailController.class, "support:manage");
        assertClassPerm(SupportLearningSandboxController.class, "support:manage");
        assertClassPerm(AdminRoleController.class, "admin:all");
    }

    @Test
    void sensitiveEndpointsUseFineGrainedCodes() {
        assertMethodPerm(MerchantController.class, "adminSensitive", "merchant:sensitive:read");
        assertMethodPerm(PaymentController.class, "refund", "finance:approve");
        assertMethodPerm(AdminWithdrawalController.class, "page", "finance:approve");
        assertMethodPerm(AdminWithdrawalController.class, "approve", "finance:approve");
        assertMethodPerm(AdminWithdrawalController.class, "reject", "finance:approve");
        assertClassPerm(AdminRefundReviewController.class, "finance:approve");

        assertMethodPerm(AdminSettlementController.class, "list", "settlement:manage");
        assertMethodPerm(AdminSettlementController.class, "detail", "settlement:manage");
        assertMethodPerm(AdminSettlementController.class, "approve", "settlement:manage");

        assertMethodPerm(AdminMerchantExitController.class, "list", "merchant:exit:read");
        assertMethodPerm(AdminMerchantExitController.class, "detail", "merchant:exit:read");
        assertMethodPerm(AdminMerchantExitController.class, "approve", "finance:approve");
        assertMethodPerm(AdminMerchantExitController.class, "reject", "finance:approve");
        assertMethodPerm(AdminMerchantExitController.class, "close", "finance:approve");
        assertMethodPerm(AdminMerchantExitController.class, "runNotice", "finance:approve");
    }

    @Test
    void adminKeepsWildcardAndNewCodesWhileBuyerIsDenied() {
        for (String code : new String[]{"merchant:sensitive:read", "finance:approve",
                "settlement:manage", "support:manage", "ops:read", "admin:all"}) {
            assertTrue(UserIdentity.ADMIN.has(code), "ADMIN 应通过: " + code);
            assertFalse(UserIdentity.BUYER.has(code), "BUYER 不应通过: " + code);
        }
    }

    @Test
    void independentOperatorPermissionMatrix() {
        assertTrue(UserIdentity.SUPPORT.has("support:manage"));
        assertFalse(UserIdentity.SUPPORT.has("finance:approve"));
        assertTrue(UserIdentity.FINANCE.has("finance:approve"));
        assertTrue(UserIdentity.FINANCE.has("settlement:manage"));
        assertTrue(UserIdentity.FINANCE.has("merchant:exit:read"));
        assertFalse(UserIdentity.FINANCE.has("ops:read"));
        assertTrue(UserIdentity.AUDITOR.has("ops:read"));
        assertTrue(UserIdentity.AUDITOR.has("merchant:exit:read"));
        assertFalse(UserIdentity.AUDITOR.has("support:manage"));
        assertFalse(UserIdentity.TECH_OPS.has("ops:read"));
        assertFalse(UserIdentity.TECH_OPS.has("merchant:exit:read"));
        assertTrue(UserIdentity.TECH_OPS.has("support:manage"));
        assertTrue(UserIdentity.TECH_OPS.has("techservice:manage"));
        assertFalse(UserIdentity.TECH_OPS.has("admin:all"));
    }
}
