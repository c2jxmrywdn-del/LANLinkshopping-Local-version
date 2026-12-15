package com.lanlink.shopping.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.mapper.ProductMapper;
import com.lanlink.shopping.module.search.SearchService;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 商品列表列投影（Phase A 性能项）：page() 的 SQL select 段不得包含 detail 大字段，
 * 而详情接口 detailForPublic() 必须继续返回 detail 全文（契约不被列表瘦身波及）。
 */
class ProductServiceListProjectionTest {

    private ProductMapper productMapper;
    private ProductService service;

    @BeforeEach
    void setUp() {
        // 纯 mock 环境无 TableInfo 缓存，lambda 列名解析需先初始化实体元信息
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Product.class);
        productMapper = mock(ProductMapper.class);
        service = new ProductService(productMapper);
    }

    @Test
    @SuppressWarnings("unchecked")
    void pageQuerySelectsAllColumnsExceptDetail() {
        when(productMapper.selectPage(any(), any())).thenReturn(new Page<Product>());

        service.page(1, 10, null, null, null, null);

        ArgumentCaptor<Wrapper<Product>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(productMapper).selectPage(any(Page.class), captor.capture());
        String sqlSelect = ((AbstractWrapper<Product, ?, ?>) captor.getValue()).getSqlSelect();
        assertNotNull(sqlSelect, "列表查询必须显式列投影（不能回退为 SELECT *）");
        assertFalse(sqlSelect.toLowerCase().contains("detail"), "列表 SQL select 段不得包含 detail 大字段");
        // 其余字段仍在投影内（抽查关键列，防止投影误裁）
        assertTrue(sqlSelect.contains("prod_id"));
        assertTrue(sqlSelect.contains("title"));
        assertTrue(sqlSelect.contains("cover_url"));
    }

    @Test
    void detailForPublicStillReturnsDetail() {
        Product p = new Product();
        p.setProdId(9L);
        p.setStatus(1);
        p.setDetail("完整商品详情正文");
        when(productMapper.selectById(9L)).thenReturn(p);

        Product detail = service.detailForPublic(9L);

        assertEquals("完整商品详情正文", detail.getDetail());
    }

    @Test
    void semanticSearchResultsStripDetailBeforeReturn() throws Exception {
        // 语义搜索分支不走 page() 的 SQL 投影：出站前必须内存清空 detail（列表契约不含全文）
        SearchService searchService = mock(SearchService.class);
        java.lang.reflect.Field field = ProductService.class.getDeclaredField("searchService");
        field.setAccessible(true);
        field.set(service, searchService);

        Product hit = new Product();
        hit.setProdId(1L);
        hit.setDetail("语义搜索命中的长文详情");
        Page<Product> hitPage = new Page<>(1, 10);
        hitPage.setRecords(List.of(hit));
        when(searchService.search("工业泵", 1L, 10L, null, null)).thenReturn(hitPage);

        IPage<Product> out = service.searchPage(1, 10, "工业泵", null, null, null);

        assertSame(hitPage, out);
        assertNull(out.getRecords().get(0).getDetail(), "语义搜索分支出站必须清空 detail");
        verify(searchService).search("工业泵", 1L, 10L, null, null);
    }
}
