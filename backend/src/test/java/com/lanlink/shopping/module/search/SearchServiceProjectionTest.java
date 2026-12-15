package com.lanlink.shopping.module.search;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.mapper.CategoryMapper;
import com.lanlink.shopping.mapper.ProductMapper;
import com.lanlink.shopping.mapper.UserHabitMapper;
import com.lanlink.shopping.module.aikb.EmbeddingService;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * C6 列表投影：搜索「词面召回 + 物化」两条 SQL 都不得读取 detail；
 * RRF + 多目标融合后的排序、总数、分页与出站 detail=null 契约保持不变。
 */
class SearchServiceProjectionTest {

    private ProductMapper productMapper;
    private SearchService service;

    @BeforeEach
    void setUp() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Product.class);
        productMapper = mock(ProductMapper.class);
        EmbeddingService embeddingService = mock(EmbeddingService.class);
        ProductVectorStore vectorStore = mock(ProductVectorStore.class);
        when(vectorStore.available()).thenReturn(false);
        SearchRankScorer scorer = new SearchRankScorer(true, 0.55, 0.15, 0.20, 0.10);
        service = new SearchService(productMapper, embeddingService, vectorStore, scorer,
                mock(CategoryMapper.class), mock(UserHabitMapper.class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void recallAndMaterializeQueriesExcludeDetailWhileRankAndTotalUnchanged() {
        when(productMapper.selectCount(any())).thenReturn(10L);
        Product lowSales = product(1L, 10, "低销量详情");
        Product highSales = product(2L, 200, "高销量详情");
        when(productMapper.selectList(any())).thenReturn(List.of(lowSales, highSales));

        Page<Product> out = service.search("steel", 1, 10, null, null);

        ArgumentCaptor<Wrapper<Product>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(productMapper, times(2)).selectList(captor.capture());
        for (Wrapper<Product> wrapper : captor.getAllValues()) {
            String sqlSelect = ((AbstractWrapper<Product, ?, ?>) wrapper).getSqlSelect();
            assertNotNull(sqlSelect, "搜索召回/物化都必须显式列投影");
            assertFalse(sqlSelect.toLowerCase().contains("detail"), "搜索 SQL select 段不得包含 detail");
            assertTrue(sqlSelect.contains("prod_id"));
        }

        assertEquals(2, out.getTotal(), "召回池总数不得因投影变化");
        assertEquals(2, out.getRecords().size());
        assertEquals(2L, out.getRecords().get(0).getProdId(), "融合排序（销量权重）结果不变");
        assertEquals(1L, out.getRecords().get(1).getProdId());
        assertTrue(out.getRecords().stream().allMatch(p -> p.getDetail() == null),
                "列表出站记录 detail 必须为 null");
        verify(productMapper, times(1)).selectCount(any());
    }

    private static Product product(long id, int sales, String detail) {
        Product p = new Product();
        p.setProdId(id);
        p.setCatId(10L);
        p.setSales(sales);
        p.setStock(100);
        p.setTitle("steel " + id);
        p.setStatus(1);
        p.setReviewStatus(1);
        p.setDeleted(0);
        p.setCreateTime(LocalDateTime.now().minusDays(1));
        p.setDetail(detail);
        return p;
    }
}
