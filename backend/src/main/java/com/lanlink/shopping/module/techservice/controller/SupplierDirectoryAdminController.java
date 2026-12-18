package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.integration.security.RequirePerm;
import com.lanlink.shopping.module.techservice.dto.SupplierProfileRequest;
import com.lanlink.shopping.module.techservice.service.SupplierDirectoryService;
import com.lanlink.shopping.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 运营端服务商目录：techservice:manage 专用；列表含履约绩效，画像更新留审计。
 *
 * <p>与商户 PII 接口隔离：本控制器只经安全投影读写服务画像，响应强制 no-store。
 */
@RestController
@RequestMapping("/admin/suppliers")
@RequirePerm("techservice:manage")
public class SupplierDirectoryAdminController {

    private final SupplierDirectoryService suppliers;
    private final AuditService auditService;

    public SupplierDirectoryAdminController(SupplierDirectoryService suppliers, AuditService auditService) {
        this.suppliers = suppliers;
        this.auditService = auditService;
    }

    @GetMapping
    public R<List<Map<String, Object>>> list(@RequestParam(value = "keyword", required = false) String keyword,
                                             @RequestParam(value = "businessType", required = false) String businessType,
                                             @RequestParam(value = "status", required = false) String status,
                                             HttpServletResponse response) {
        noStore(response);
        return R.ok(suppliers.adminList(keyword, businessType, status));
    }

    @PutMapping("/{merId}/profile")
    public R<Map<String, Object>> updateProfile(@PathVariable("merId") Long merId,
                                                @Valid @RequestBody SupplierProfileRequest body,
                                                HttpServletRequest request,
                                                HttpServletResponse response) {
        noStore(response);
        Map<String, Object> view = suppliers.updateProfile(merId, body);
        Long adminId = UserContext.currentUserId(request);
        auditService.record(adminId, "SUPPLIER_PROFILE_UPDATE",
                "更新服务商画像 merId=" + merId + " types=" + view.get("serviceBusinessTypes"), request);
        return R.ok(view);
    }

    private static void noStore(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store, max-age=0");
        response.setHeader("Pragma", "no-cache");
        response.setHeader("X-Content-Type-Options", "nosniff");
    }
}
