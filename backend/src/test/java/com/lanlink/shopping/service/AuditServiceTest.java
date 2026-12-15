package com.lanlink.shopping.service;

import com.lanlink.shopping.entity.AuditLog;
import com.lanlink.shopping.mapper.AuditLogMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 审计流水回执：PII 调阅响应必须返回真实 auditLogId（insert 后回填），失败返回 null 不阻断主流程。
 */
class AuditServiceTest {

    @Test
    void recordReturningIdReturnsBackfilledPrimaryKey() {
        AuditLogMapper mapper = mock(AuditLogMapper.class);
        when(mapper.insert(any(AuditLog.class))).thenAnswer(inv -> {
            ((AuditLog) inv.getArgument(0)).setId(321L);
            return 1;
        });
        AuditService service = new AuditService(mapper);

        Long id = service.recordReturningId(9L, "MERCHANT_SENSITIVE_VIEW", "detail", null);

        assertEquals(321L, id);
        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(mapper).insert(captor.capture());
        assertEquals(9L, captor.getValue().getUserId());
        assertEquals("MERCHANT_SENSITIVE_VIEW", captor.getValue().getAction());
        assertNotNull(captor.getValue().getCreateTime());
    }

    @Test
    void auditFailureReturnsNullAndNeverThrows() {
        AuditLogMapper mapper = mock(AuditLogMapper.class);
        when(mapper.insert(any(AuditLog.class))).thenThrow(new RuntimeException("db down"));
        AuditService service = new AuditService(mapper);

        assertNull(service.recordReturningId(1L, "A", "d", null));
        assertDoesNotThrow(() -> service.record(1L, "A", "d", null), "旧 void 方法保持不抛语义");
    }

    @Test
    void anonymousAuditUsesSystemUserZero() {
        AuditLogMapper mapper = mock(AuditLogMapper.class);
        AuditService service = new AuditService(mapper);

        service.record(null, "ACCESS_DENIED", "d", null);

        ArgumentCaptor<AuditLog> captor = ArgumentCaptor.forClass(AuditLog.class);
        verify(mapper).insert(captor.capture());
        assertEquals(0L, captor.getValue().getUserId());
    }
}
