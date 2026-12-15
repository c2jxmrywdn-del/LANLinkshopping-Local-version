package com.lanlink.shopping.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.common.DesensitizeUtil;
import com.lanlink.shopping.entity.Role;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.mapper.RoleMapper;
import com.lanlink.shopping.mapper.UserMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * API-08 阶段 2：独立运营角色的目录与人员分配。
 *
 * <p>分配入口仅 admin:all 可调用；角色本身通过细粒度权限码访问已标注端点。
 * 该服务只负责角色归属，不删除/迁移既有 admin 角色；人员名单由运营决定。
 */
@Service
public class RoleAssignmentService {

    private static final Set<String> ASSIGNABLE_CODES = Set.of(
            "buyer", "merchant", "admin", "support", "finance", "auditor", "techops");

    private final UserMapper userMapper;
    private final RoleMapper roleMapper;
    private final AuditService auditService;

    public RoleAssignmentService(UserMapper userMapper, RoleMapper roleMapper, AuditService auditService) {
        this.userMapper = userMapper;
        this.roleMapper = roleMapper;
        this.auditService = auditService;
    }

    public List<Map<String, Object>> roles() {
        return roleMapper.selectList(Wrappers.<Role>lambdaQuery().orderByAsc(Role::getRoleId)).stream()
                .map(r -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("roleId", r.getRoleId());
                    m.put("roleCode", r.getRoleCode());
                    m.put("roleName", r.getRoleName());
                    return m;
                })
                .toList();
    }

    /** 人员检索（按手机号/昵称，最多 50 条；手机号脱敏返回）。 */
    public List<Map<String, Object>> users(String keyword) {
        var qw = Wrappers.<User>lambdaQuery();
        if (StringUtils.hasText(keyword)) {
            String k = keyword.trim();
            qw.and(w -> w.like(User::getPhone, k).or().like(User::getNickname, k));
        }
        qw.orderByDesc(User::getUserId).last("LIMIT 50");
        List<User> users = userMapper.selectList(qw);
        Map<Long, Role> roles = new LinkedHashMap<>();
        roleMapper.selectList(Wrappers.<Role>lambdaQuery()).forEach(r -> roles.put(r.getRoleId(), r));
        return users.stream().map(u -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("userId", u.getUserId());
            m.put("phone", DesensitizeUtil.maskPhone(u.getPhone()));
            m.put("nickname", u.getNickname());
            m.put("roleId", u.getRoleId());
            Role r = roles.get(u.getRoleId());
            m.put("roleCode", r == null ? null : r.getRoleCode());
            m.put("roleName", r == null ? null : r.getRoleName());
            return m;
        }).toList();
    }

    @Transactional
    public Map<String, Object> assignRole(Long userId, String roleCode, Long operatorId, HttpServletRequest request) {
        if (userId == null || !StringUtils.hasText(roleCode)) {
            throw new BusinessException("用户与角色不能为空");
        }
        if (operatorId != null && operatorId.equals(userId)) {
            throw new BusinessException(403, "不能修改自己的角色，避免后台失去管理员");
        }
        String code = roleCode.trim().toLowerCase();
        if (!ASSIGNABLE_CODES.contains(code)) throw new BusinessException("不支持的角色");
        Role role = roleMapper.selectOne(Wrappers.<Role>lambdaQuery().eq(Role::getRoleCode, code));
        if (role == null) throw new BusinessException("角色未初始化，请重启后端补齐角色目录");
        User user = userMapper.selectById(userId);
        if (user == null) throw new BusinessException("用户不存在");
        Long oldRoleId = user.getRoleId();
        user.setRoleId(role.getRoleId());
        user.setUpdateTime(LocalDateTime.now());
        userMapper.updateById(user);
        if (auditService != null) {
            auditService.record(operatorId, "ROLE_ASSIGN",
                    "用户 #" + userId + " 角色 " + oldRoleId + " → " + role.getRoleId()
                            + "(" + role.getRoleCode() + ")", request);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("userId", userId);
        out.put("roleId", role.getRoleId());
        out.put("roleCode", role.getRoleCode());
        out.put("roleName", role.getRoleName());
        return out;
    }
}
