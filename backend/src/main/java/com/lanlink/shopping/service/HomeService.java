package com.lanlink.shopping.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.entity.Category;
import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.mapper.CategoryMapper;
import com.lanlink.shopping.mapper.IndustryMapper;
import com.lanlink.shopping.mapper.ProductMapper;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * 首页 / 行业解决方案服务
 */
@Service
public class HomeService {

    private final IndustryMapper industryMapper;
    private final CategoryMapper categoryMapper;
    private final ProductMapper productMapper;
    private final HomeQuerySingleFlight singleFlight;

    public HomeService(IndustryMapper industryMapper, CategoryMapper categoryMapper, ProductMapper productMapper,
                       HomeQuerySingleFlight singleFlight) {
        this.industryMapper = industryMapper;
        this.categoryMapper = categoryMapper;
        this.productMapper = productMapper;
        this.singleFlight = singleFlight;
    }

    /**
     * 行业列表变化少，缓存 1 小时（TTL 见 RedisConfig）。
     * 防击穿由 HomeQuerySingleFlight 提供；不使用 sync=true，因为同步加载路径不经过
     * CacheErrorHandler，Redis 故障会把异常抛给请求。
     */
    @Cacheable(cacheNames = "home:industries")
    public List<Industry> industries() {
        return singleFlight.load("industries", () ->
                industryMapper.selectList(Wrappers.<Industry>lambdaQuery().orderByAsc(Industry::getSort)));
    }

    /** 分类按行业维度缓存 1 小时；indId 为空时使用 all 键。用 #p0 不依赖编译参数名。 */
    @Cacheable(cacheNames = "home:categories", key = "#p0 == null ? 'all' : #p0")
    public List<Category> categories(Long indId) {
        return singleFlight.load("categories:" + (indId == null ? "all" : indId), () ->
                categoryMapper.selectList(Wrappers.<Category>lambdaQuery()
                        .eq(indId != null, Category::getIndId, indId)
                        .orderByAsc(Category::getSort)));
    }

    /** 首页热销/推荐：变化较快，缓存 2 分钟；用 #p0 不依赖编译参数名。 */
    @Cacheable(cacheNames = "home:hot", key = "#p0")
    public List<Product> hot(int limit) {
        return singleFlight.load("hot:" + limit, () ->
                productMapper.selectList(Wrappers.<Product>lambdaQuery()
                        .eq(Product::getStatus, 1)
                        .orderByDesc(Product::getSales)
                        .last("limit " + limit)));
    }

    /**
     * 首页缓存失效入口：行业/分类/热销数据变更后调用。
     * 启动时也会由 HomeCacheStartupCleaner 清一次，避免旧 Redis 缓存跨部署残留。
     */
    @CacheEvict(cacheNames = {"home:industries", "home:categories", "home:hot"}, allEntries = true)
    public void evictHomeCaches() {
    }
}
