package com.lanlink.shopping.service;

import com.lanlink.shopping.config.RedisConfig;
import com.lanlink.shopping.entity.Category;
import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.mapper.CategoryMapper;
import com.lanlink.shopping.mapper.IndustryMapper;
import com.lanlink.shopping.mapper.ProductMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.AnnotationCacheOperationSource;
import org.springframework.cache.concurrent.ConcurrentMapCacheManager;
import org.springframework.cache.interceptor.CacheInterceptor;
import org.springframework.cache.interceptor.SimpleKey;
import org.springframework.data.redis.RedisConnectionFailureException;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 首页缓存行为：参数索引键（#p0）、启动/写后清缓存、Redis 读失败回源。
 */
class HomeServiceCacheTest {

    private IndustryMapper industryMapper;
    private CategoryMapper categoryMapper;
    private ProductMapper productMapper;
    private HomeService target;

    @BeforeEach
    void setUp() {
        industryMapper = mock(IndustryMapper.class);
        categoryMapper = mock(CategoryMapper.class);
        productMapper = mock(ProductMapper.class);
        when(industryMapper.selectList(any())).thenReturn(List.of(new Industry()));
        when(categoryMapper.selectList(any())).thenReturn(List.of(new Category()));
        when(productMapper.selectList(any())).thenReturn(List.of(new Product()));
        target = new HomeService(industryMapper, categoryMapper, productMapper, new HomeQuerySingleFlight());
    }

    private HomeService proxy(CacheManager cacheManager) throws Exception {
        CacheInterceptor interceptor = new CacheInterceptor();
        interceptor.setCacheManager(cacheManager);
        interceptor.setCacheOperationSource(new AnnotationCacheOperationSource());
        interceptor.setErrorHandler(new RedisConfig().errorHandler());
        interceptor.afterPropertiesSet();
        interceptor.afterSingletonsInstantiated();

        ProxyFactory factory = new ProxyFactory(target);
        factory.setProxyTargetClass(true);
        factory.addAdvice(interceptor);
        return (HomeService) factory.getProxy();
    }

    @Test
    void usesParameterIndexKeysAndCachesResults() throws Exception {
        ConcurrentMapCacheManager cacheManager = new ConcurrentMapCacheManager(
                "home:industries", "home:categories", "home:hot");
        HomeService proxy = proxy(cacheManager);

        proxy.industries();
        proxy.categories(null);
        proxy.categories(1L);
        proxy.hot(8);

        assertNotNull(cacheManager.getCache("home:industries").get(SimpleKey.EMPTY));
        assertNotNull(cacheManager.getCache("home:categories").get("all"));
        assertNotNull(cacheManager.getCache("home:categories").get(1L));
        assertNotNull(cacheManager.getCache("home:hot").get(8));
        verify(industryMapper, times(1)).selectList(any());
        verify(categoryMapper, times(2)).selectList(any());
        verify(productMapper, times(1)).selectList(any());
    }

    @Test
    void evictHomeCachesClearsAllThreeCaches() throws Exception {
        ConcurrentMapCacheManager cacheManager = new ConcurrentMapCacheManager(
                "home:industries", "home:categories", "home:hot");
        HomeService proxy = proxy(cacheManager);
        proxy.hot(8);
        assertNotNull(cacheManager.getCache("home:hot").get(8));

        proxy.evictHomeCaches();

        assertNull(cacheManager.getCache("home:industries").get(SimpleKey.EMPTY));
        assertNull(cacheManager.getCache("home:categories").get("all"));
        assertNull(cacheManager.getCache("home:hot").get(8));
    }

    @Test
    void redisReadFailureFallsBackToDatabaseInsteadOfPropagating() throws Exception {
        CacheManager cacheManager = mock(CacheManager.class);
        Cache failingCache = mock(Cache.class);
        when(cacheManager.getCache("home:hot")).thenReturn(failingCache);
        when(failingCache.getName()).thenReturn("home:hot");
        when(failingCache.get(any())).thenThrow(new RedisConnectionFailureException("redis down"));
        HomeService proxy = proxy(cacheManager);

        List<Product> result = proxy.hot(8);

        assertNotNull(result);
        assertEquals(1, result.size());
        verify(productMapper, times(1)).selectList(any());
    }
}
