package com.lanlink.shopping.service;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.entity.Role;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.mapper.RoleMapper;
import com.lanlink.shopping.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/** API-08 阶段 2：独立运营角色的分配、审计与非法目标拦截。 */
class RoleAssignmentServiceTest {

    private UserMapper userMapper;
    private RoleMapper roleMapper;
    private AuditService auditService;
    private RoleAssignmentService service;

    @BeforeEach
    void setUp() {
        userMapper = mock(UserMapper.class);
        roleMapper = mock(RoleMapper.class);
        auditService = mock(AuditService.class);
        service = new RoleAssignmentService(userMapper, roleMapper, auditService);
    }

    private static Role role(long id, String code, String name) {
        Role r = new Role();
        r.setRoleId(id);
        r.setRoleCode(code);
        r.setRoleName(name);
        return r;
    }

    @Test
    void assignsSupportRoleAndAudits() {
        User user = new User();
        user.setUserId(20L);
        user.setRoleId(1L);
        when(userMapper.selectById(20L)).thenReturn(user);
        when(roleMapper.selectOne(any())).thenReturn(role(7L, "support", "客服运营"));
        MockHttpServletRequest request = new MockHttpServletRequest();

        Map<String, Object> out = service.assignRole(20L, "support", 1L, request);

        assertEquals(7L, user.getRoleId());
        assertEquals("support", out.get("roleCode"));
        verify(userMapper).updateById(user);
        verify(auditService).record(eq(1L), eq("ROLE_ASSIGN"), contains("support"), eq(request));
    }

    @Test
    void rejectsUnknownRoleAndSelfChange() {
        BusinessException unknown = assertThrows(BusinessException.class,
                () -> service.assignRole(20L, "root", 1L, new MockHttpServletRequest()));
        assertEquals(400, unknown.getCode(), "非法角色保持 400");
        BusinessException self = assertThrows(BusinessException.class,
                () -> service.assignRole(1L, "support", 1L, new MockHttpServletRequest()));
        assertEquals(403, self.getCode(), "自改角色必须是 403");
        assertTrue(self.getMessage().contains("不能修改自己"));
        verify(userMapper, never()).updateById(any(User.class));
    }
}
