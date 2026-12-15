package com.lanlink.shopping.service;

import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.ProductMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 运营统计 COUNT 化（Phase A 性能项）：字段名、口径与返回值必须与旧的全表 stream 计数一致。
 * 商品：total/pending/approved/rejected/onSale/offShelf/passRate（一位小数）。
 */
class ProductServiceStatsTest {

    private ProductMapper productMapper;
    private ProductService service;

    @BeforeEach
    void setUp() {
        productMapper = mock(ProductMapper.class);
        service = new ProductService(productMapper);
    }

    @Test
    void adminStatsKeepsFieldNamesAndRateScale() {
        // 调用顺序：total → pending → approved → rejected → onSale → offShelf
        when(productMapper.selectCount(any())).thenReturn(10L, 2L, 7L, 1L, 6L, 3L);

        Map<String, Object> stats = service.adminStats();

        assertEquals(10L, stats.get("total"));
        assertEquals(2L, stats.get("pending"));
        assertEquals(7L, stats.get("approved"));
        assertEquals(1L, stats.get("rejected"));
        assertEquals(6L, stats.get("onSale"));
        assertEquals(3L, stats.get("offShelf"));
        assertEquals(70.0, (Double) stats.get("passRate"), 0.0001);
        verify(productMapper, times(6)).selectCount(any());
    }

    @Test
    void adminStatsHandlesEmptyTable() {
        when(productMapper.selectCount(any())).thenReturn(0L);

        Map<String, Object> stats = service.adminStats();

        assertEquals(0L, stats.get("total"));
        assertEquals(0.0, (Double) stats.get("passRate"), 0.0001);
    }
}
