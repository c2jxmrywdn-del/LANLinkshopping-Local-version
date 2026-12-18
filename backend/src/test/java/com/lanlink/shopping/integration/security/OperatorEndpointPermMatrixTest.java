package com.lanlink.shopping.integration.security;

import com.lanlink.shopping.common.UserIdentity;
import com.lanlink.shopping.controller.*;
import com.lanlink.shopping.module.aikb.controller.KnowledgeAdminController;
import com.lanlink.shopping.module.campaign.controller.CampaignAdminController;
import com.lanlink.shopping.module.crm.controller.AdminRfmController;
import com.lanlink.shopping.module.finance.controller.AdminWithdrawalController;
import com.lanlink.shopping.module.merchantexit.controller.AdminMerchantExitController;
import com.lanlink.shopping.module.pricemonitor.controller.AdminPriceMonitorController;
import com.lanlink.shopping.module.risk.controller.AdminRiskController;
import com.lanlink.shopping.module.settlement.controller.AdminSettlementController;
import com.lanlink.shopping.module.techservice.controller.SupplierDirectoryAdminController;
import com.lanlink.shopping.module.techservice.controller.TechAdminController;
import com.lanlink.shopping.module.techservice.controller.TechWorkOrderAdminController;
import com.lanlink.shopping.support.AdminSupportTicketController;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;

import java.lang.reflect.Method;
import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.*;

/** 角色→页面→端点权限矩阵（API-08 阶段 2）。 */
class OperatorEndpointPermMatrixTest {

    private static RequirePerm classPerm(Class<?> type) {
        return AnnotatedElementUtils.findMergedAnnotation(type, RequirePerm.class);
    }

    private static RequirePerm methodPerm(Class<?> type, String name) {
        Method m = Arrays.stream(type.getDeclaredMethods()).filter(it -> it.getName().equals(name)).findFirst()
                .orElseThrow(() -> new AssertionError("找不到 " + type.getSimpleName() + "#" + name));
        RequirePerm p = m.getAnnotation(RequirePerm.class);
        return p != null ? p : classPerm(type);
    }

    private static void assertPerm(Class<?> type, String method, String expected) {
        RequirePerm p = methodPerm(type, method);
        assertNotNull(p, type.getSimpleName() + "#" + method + " 缺少权限注解");
        assertEquals(expected, p.value(), type.getSimpleName() + "#" + method);
    }

    private static void assertNotOps(Class<?> type, String method) {
        RequirePerm p = methodPerm(type, method);
        assertTrue(p == null || !"ops:read".equals(p.value()),
                type.getSimpleName() + "#" + method + " 不得使用 ops:read（写/审核需更高权限）");
    }

    @Test
    void supportPagesUseSupportManage() {
        assertEquals("support:manage", classPerm(KnowledgeAdminController.class).value());
        assertEquals("support:manage", classPerm(AdminSupportTicketController.class).value());
        assertEquals("support:manage", classPerm(CustomerCommunicationController.class).value());
        assertEquals("support:manage", classPerm(MarketingEmailController.class).value());
        assertEquals("support:manage", classPerm(SupportLearningSandboxController.class).value());
    }

    @Test
    void techPagesUseTechserviceManage() {
        assertEquals("techservice:manage", methodPerm(TechAdminController.class, "overview").value());
        assertEquals("techservice:manage", methodPerm(TechAdminController.class, "review").value());
        assertEquals("techservice:manage", methodPerm(JoinApplicationController.class, "adminList").value());
        assertEquals("techservice:manage", methodPerm(JoinApplicationController.class, "review").value());
        assertEquals("techservice:manage", methodPerm(TechWorkOrderAdminController.class, "dispatch").value());
        assertEquals("techservice:manage", methodPerm(TechWorkOrderAdminController.class, "dispatchOptions").value());
        assertEquals("techservice:manage", classPerm(SupplierDirectoryAdminController.class).value());
        assertEquals("techservice:manage", methodPerm(SupplierDirectoryAdminController.class, "list").value());
        assertEquals("techservice:manage", methodPerm(SupplierDirectoryAdminController.class, "updateProfile").value());
    }

    @Test
    void auditorReadsAreReadOnly() {
        assertEquals("ops:read", methodPerm(MerchantController.class, "adminList").value());
        assertEquals("ops:read", methodPerm(MerchantController.class, "adminDetail").value());
        assertEquals("ops:read", methodPerm(ProductController.class, "adminList").value());
        assertEquals("ops:read", methodPerm(ProductController.class, "adminDetail").value());
        assertEquals("ops:read", methodPerm(CampaignAdminController.class, "page").value());
        assertEquals("ops:read", methodPerm(AdminPriceMonitorController.class, "anomalies").value());
        assertEquals("merchant:exit:read", methodPerm(AdminMerchantExitController.class, "list").value());
        // 写/审核动作保持 admin:all（或页面类级 admin:all），auditor 不得触发
        assertNotOps(ProductController.class, "adminReview");
        assertNotOps(CampaignAdminController.class, "create");
        assertNotOps(AdminPriceMonitorController.class, "refresh");
    }

    @Test
    void financePagesAndSensitiveWritesUseFinanceCodes() {
        assertEquals("finance:approve", methodPerm(AdminWithdrawalController.class, "page").value());
        assertEquals("finance:approve", methodPerm(AdminWithdrawalController.class, "approve").value());
        assertEquals("finance:approve", methodPerm(OrderController.class, "adminList").value());
        assertEquals("finance:approve", methodPerm(AdminRefundReviewController.class, "approveOrder").value());
        assertEquals("settlement:manage", methodPerm(AdminSettlementController.class, "list").value());
        assertEquals("finance:approve", methodPerm(AdminMerchantExitController.class, "approve").value());
        assertEquals("finance:approve", methodPerm(CreditTermController.class, "adminAccounts").value());
        assertEquals("finance:approve", classPerm(AdminRefundReviewController.class).value());
        assertEquals("finance:approve", methodPerm(AdminRefundReviewController.class, "rmaDetail").value());
    }

    @Test
    void techOpsDoesNotInheritAuditorOpsPages() {
        assertFalse(UserIdentity.TECH_OPS.has("ops:read"));
        assertTrue(UserIdentity.TECH_OPS.has("support:manage"));
        assertTrue(UserIdentity.TECH_OPS.has("techservice:manage"));
    }

    @Test
    void opsWritesStayAdminOnly() {
        assertEquals("ops:read", methodPerm(AdminConfigController.class, "list").value());
        assertEquals("admin:all", methodPerm(AdminConfigController.class, "set").value());
        assertEquals("admin:all", methodPerm(AdminRiskController.class, "review").value());
        assertEquals("admin:all", methodPerm(AdminMqDlqController.class, "replay").value());
        assertEquals("admin:all", methodPerm(AdminRfmController.class, "rebuild").value());
    }
}
