package com.lanlink.shopping.config;

import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.entity.Category;
import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.entity.Product;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 缓存 JSON 反序列化白名单：本应用实体/常用 JDK 类型可回读，未列出的 @class 必须拒绝。
 */
class RedisConfigCacheSerializationTest {

    private final ObjectMapper mapper = new RedisConfig().cacheObjectMapper();

    @Test
    void roundTripsCachedEntityListsAndJdkValues() throws Exception {
        Industry industry = new Industry();
        industry.setIndId(1L);
        industry.setName("建筑行业");
        industry.setCode("construction");
        industry.setCreateTime(LocalDateTime.of(2026, 12, 15, 10, 0));

        Category category = new Category();
        category.setCatId(1L);
        category.setIndId(1L);
        category.setName("建筑钢材");
        category.setLevel(1);

        byte[] listBytes = mapper.writeValueAsBytes(new ArrayList<>(List.of(industry, category)));
        Object listBack = mapper.readValue(listBytes, Object.class);
        assertInstanceOf(List.class, listBack);
        assertEquals(2, ((List<?>) listBack).size());
        assertInstanceOf(Industry.class, ((List<?>) listBack).get(0));
        assertEquals("建筑行业", ((Industry) ((List<?>) listBack).get(0)).getName());
        assertInstanceOf(Category.class, ((List<?>) listBack).get(1));

        Map<String, Object> values = new LinkedHashMap<>();
        values.put("amount", new BigDecimal("86.00"));
        byte[] mapBytes = mapper.writeValueAsBytes(values);
        Object mapBack = mapper.readValue(mapBytes, Object.class);
        assertInstanceOf(Map.class, mapBack);
        assertEquals(new BigDecimal("86.00"), ((Map<?, ?>) mapBack).get("amount"));

        Product product = new Product();
        product.setProdId(1085L);
        product.setTitle("电子水泵");
        product.setPrice(new BigDecimal("86.00"));
        product.setCoverUrl("/api/uploads/products/a.png");
        product.setTierPrices(List.of(new Product.TierPrice(1, new BigDecimal("86.00"))));
        product.setCreateTime(LocalDateTime.of(2026, 12, 15, 10, 0));
        byte[] productBytes = mapper.writeValueAsBytes(product);
        Object productBack = mapper.readValue(productBytes, Object.class);
        assertInstanceOf(Product.class, productBack);
        assertEquals("电子水泵", ((Product) productBack).getTitle());
    }

    @Test
    void rejectsUnlistedPolymorphicType() {
        String malicious = "{\"@class\":\"java.lang.Runtime\"}";
        assertThrows(JsonMappingException.class, () -> mapper.readValue(malicious, Object.class));
    }
}
