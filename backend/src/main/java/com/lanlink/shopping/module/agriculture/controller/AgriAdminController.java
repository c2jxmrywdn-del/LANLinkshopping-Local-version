package com.lanlink.shopping.module.agriculture.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.integration.security.RequirePerm;
import com.lanlink.shopping.module.agriculture.api.AgriViews;
import com.lanlink.shopping.module.agriculture.entity.AgriConsult;
import com.lanlink.shopping.module.agriculture.service.AgriAdminService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 助农产品运营后台（仅平台运营）。
 * 登录 + @RequirePerm("agri:manage") + CSRF 三重约束（见 WebConfig / CsrfInterceptor）。
 */
@RestController
@RequestMapping("/admin/agri")
@RequirePerm("agri:manage")
public class AgriAdminController {

    private final AgriAdminService adminService;

    public AgriAdminController(AgriAdminService adminService) {
        this.adminService = adminService;
    }

    /** 对接申请列表（可按状态/类型筛选）。 */
    @GetMapping("/consultations")
    public R<List<AgriViews.Consult>> consultations(@RequestParam(required = false) String status,
                                                    @RequestParam(required = false) String type) {
        return R.ok(adminService.list(status, type).stream().map(AgriApplyController::toConsult).toList());
    }

    /** 对接申请详情。 */
    @GetMapping("/consultations/{id}")
    public R<AgriViews.Consult> consultation(@PathVariable Long id) {
        AgriConsult consult = adminService.detail(id);
        return consult == null ? R.fail("申请不存在") : R.ok(AgriApplyController.toConsult(consult));
    }

    /** 跟进对接状态（审核/对接中/完成/驳回/取消）。 */
    @PostMapping("/consultations/{id}/advance")
    public R<AgriViews.Consult> advance(@PathVariable Long id, @RequestBody Map<String, String> body) {
        String status = body.get("status");
        String note = body.get("note");
        AgriConsult consult = adminService.advance(id, status, note);
        return consult == null ? R.fail("申请不存在") : R.ok("已更新", AgriApplyController.toConsult(consult));
    }
}
