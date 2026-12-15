package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.integration.security.RequirePerm;
import com.lanlink.shopping.service.RoleAssignmentService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * API-08 阶段 2：运营角色目录与人员分配（仅 admin:all）。
 * 分配后 IdentityService 每次请求实时读取 DB，下一次请求即生效。
 */
@RestController
@RequestMapping("/admin")
@RequirePerm("admin:all")
public class AdminRoleController {

    private final RoleAssignmentService service;

    public AdminRoleController(RoleAssignmentService service) {
        this.service = service;
    }

    @GetMapping("/roles")
    public R<List<Map<String, Object>>> roles(HttpServletResponse response) {
        noStore(response);
        return R.ok(service.roles());
    }

    @GetMapping("/users")
    public R<List<Map<String, Object>>> users(@RequestParam(required = false) String keyword,
                                              HttpServletResponse response) {
        noStore(response);
        return R.ok(service.users(keyword));
    }

    @PostMapping("/users/{userId}/role")
    public R<Map<String, Object>> assign(@PathVariable Long userId,
                                         @RequestBody Map<String, Object> body,
                                         HttpServletRequest request,
                                         HttpServletResponse response) {
        noStore(response);
        String roleCode = body == null ? null : String.valueOf(body.getOrDefault("roleCode", ""));
        Long operatorId = UserContext.currentUserId(request);
        return R.ok(service.assignRole(userId, roleCode, operatorId, request));
    }

    private static void noStore(HttpServletResponse response) {
        if (response == null) return;
        response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        response.setHeader("Pragma", "no-cache");
    }
}
