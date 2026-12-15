package com.lanlink.shopping.module.recommend.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.AbstractWrapper;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.lanlink.shopping.entity.Category;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.mapper.CategoryMapper;
import com.lanlink.shopping.mapper.ProductMapper;
import com.lanlink.shopping.mapper.UserHabitMapper;
import com.lanlink.shopping.module.recommend.mapper.RecommendStatMapper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.*;

/**
 * C6 列表投影：个性化推流候选 SQL 不得读取 detail 大字段；
 * 排序（销量降序）、总数、分页与出站 detail=null 契约保持不变。
 */
class PersonalizeServiceProjectionTest {

    private ProductMapper productMapper;
    private CategoryMapper categoryMapper;
    private UserHabitMapper habitMapper;
    private RecommendStatMapper statMapper;
    private PersonalizeService service;

    @BeforeEach
    void setUp() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), Product.class);
        productMapper = mock(ProductMapper.class);
        categoryMapper = mock(CategoryMapper.class);
        habitMapper = mock(UserHabitMapper.class);
        statMapper = mock(RecommendStatMapper.class);
        service = new PersonalizeService(productMapper, categoryMapper, habitMapper, statMapper);
        ReflectionTestUtils.setField(service, "enabled", true);
    }

    @Test
    @SuppressWarnings("unchecked")
    void candidateQueryExcludesDetailAndKeepsOrderTotalPaging() {
        when(habitMapper.findPayloadConsented(anyLong()))
                .thenReturn("{\"categories\":{\"钢材\":5}}");
        Category cat = new Category();
        cat.setCatId(10L);
        cat.setName("钢材");
        when(categoryMapper.selectList(any())).thenReturn(List.of(cat));
        when(statMapper.hotTopWithScores(anyInt())).thenReturn(List.of());
        when(productMapper.selectObjs(any())).thenReturn(List.of());

        Product lowSales = product(1L, 10L, 10, "低销量详情");
        Product highSales = product(2L, 10L, 200, "高销量详情");
        when(productMapper.selectList(any())).thenReturn(List.of(lowSales, highSales));

        IPage<Product> out = service.page(1, 10, 7L, "1", null, null, null, null);

        ArgumentCaptor<Wrapper<Product>> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(productMapper).selectList(captor.capture());
        String sqlSelect = ((AbstractWrapper<Product, ?, ?>) captor.getValue()).getSqlSelect();
        assertNotNull(sqlSelect, "个性化候选查询必须显式列投影");
        assertFalse(sqlSelect.toLowerCase().contains("detail"), "候选 SQL select 段不得包含 detail");
        assertTrue(sqlSelect.contains("prod_id"));
        assertTrue(sqlSelect.contains("title"));
        assertTrue(sqlSelect.contains("cover_url"));

        assertEquals(2, out.getTotal(), "总数不得因投影变化");
        assertEquals(2, out.getRecords().size());
        assertEquals(2L, out.getRecords().get(0).getProdId(), "销量高的商品排序不变");
        assertEquals(1L, out.getRecords().get(1).getProdId());
        assertTrue(out.getRecords().stream().allMatch(p -> p.getDetail() == null),
                "列表出站记录 detail 必须为 null");
    }

    private static Product product(long id, long catId, int sales, String detail) {
        Product p = new Product();
        p.setProdId(id);
        p.setCatId(catId);
        p.setSales(sales);
        p.setTitle("钢材 " + id);
        p.setCoverUrl("/products/" + id + ".webp");
        p.setStatus(1);
        p.setReviewStatus(1);
        p.setDeleted(0);
        p.setCreateTime(LocalDateTime.now().minusDays(1));
        p.setDetail(detail);
        return p;
    }
}
