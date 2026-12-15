package com.lanlink.shopping.service;

import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.QualificationMapper;
import com.lanlink.shopping.mapper.UserMapper;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * API-07：getAdminSensitive 使用 recordReturningId 返回真实审计流水，并写入响应。
 */
class MerchantSensitiveAuditTest {

    private MerchantService service(MerchantMapper merchantMapper, AuditService auditService) {
        return new MerchantService(merchantMapper, mock(EnterpriseMapper.class),
                mock(QualificationMapper.class), auditService, mock(UserMapper.class));
    }

    private Merchant merchant(long merId) {
        Merchant m = new Merchant();
        m.setMerId(merId);
        m.setLegalPerson("张三");
        m.setLegalIdCard("110101199001011234");
        m.setBankAccount("6222000011112222");
        m.setBankName("测试银行");
        return m;
    }

    @Test
    void returnsBackfilledAuditLogId() {
        MerchantMapper merchantMapper = mock(MerchantMapper.class);
        when(merchantMapper.selectById(10L)).thenReturn(merchant(10L));
        AuditService auditService = mock(AuditService.class);
        when(auditService.recordReturningId(eq(1L), eq("MERCHANT_SENSITIVE_VIEW"), contains("#10"), any()))
                .thenReturn(777L);

        Map<String, Object> out = service(merchantMapper, auditService).getAdminSensitive(10L, 1L, null);

        assertEquals(777L, out.get("auditLogId"));
        assertEquals(true, out.get("auditLogged"));
        assertEquals("110101199001011234", out.get("legalIdCard"));
        verify(auditService).recordReturningId(eq(1L), eq("MERCHANT_SENSITIVE_VIEW"), contains("#10"), any());
        verify(auditService, never()).record(any(), any(), any(), any());
    }

    @Test
    void auditFailureMarksNotLoggedAndKeepsDataAvailable() {
        MerchantMapper merchantMapper = mock(MerchantMapper.class);
        when(merchantMapper.selectById(10L)).thenReturn(merchant(10L));
        AuditService auditService = mock(AuditService.class);
        when(auditService.recordReturningId(any(), any(), any(), any())).thenReturn(null);

        Map<String, Object> out = service(merchantMapper, auditService).getAdminSensitive(10L, 1L, null);

        assertNull(out.get("auditLogId"));
        assertEquals(false, out.get("auditLogged"));
        assertEquals("张三", out.get("legalPerson"));
    }
}
