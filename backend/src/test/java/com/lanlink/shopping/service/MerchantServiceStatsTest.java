package com.lanlink.shopping.service;

import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.QualificationMapper;
import com.lanlink.shopping.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 商户运营统计 COUNT 化（Phase A 性能项）：字段与口径（total/pending/passed/rejected/
 * autoPassRate 一位小数/avgReviewHours 1.8）与旧实现完全一致。
 */
class MerchantServiceStatsTest {

    private MerchantMapper merchantMapper;
    private MerchantService service;

    @BeforeEach
    void setUp() {
        merchantMapper = mock(MerchantMapper.class);
        service = new MerchantService(merchantMapper,
                mock(EnterpriseMapper.class), mock(QualificationMapper.class),
                mock(AuditService.class), mock(UserMapper.class));
    }

    @Test
    void statsKeepsFieldNamesAndRateScale() {
        // 调用顺序：total → pending → passed → rejected
        when(merchantMapper.selectCount(any())).thenReturn(12L, 3L, 8L, 1L);

        Map<String, Object> stats = service.stats();

        assertEquals(12L, stats.get("total"));
        assertEquals(3L, stats.get("pending"));
        assertEquals(8L, stats.get("passed"));
        assertEquals(1L, stats.get("rejected"));
        assertEquals(66.7, (Double) stats.get("autoPassRate"), 0.0001);
        assertEquals(1.8, (Double) stats.get("avgReviewHours"), 0.0001);
        verify(merchantMapper, times(4)).selectCount(any());
    }

    @Test
    void statsHandlesEmptyTable() {
        when(merchantMapper.selectCount(any())).thenReturn(0L);

        Map<String, Object> stats = service.stats();

        assertEquals(0L, stats.get("total"));
        assertEquals(0.0, (Double) stats.get("autoPassRate"), 0.0001);
    }
}
