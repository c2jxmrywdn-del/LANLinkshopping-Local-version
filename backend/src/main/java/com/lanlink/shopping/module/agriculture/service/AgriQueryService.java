package com.lanlink.shopping.module.agriculture.service;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.lanlink.shopping.module.agriculture.entity.AgriProduct;
import com.lanlink.shopping.module.agriculture.entity.AgriPolicy;
import com.lanlink.shopping.module.agriculture.entity.AgriService;
import com.lanlink.shopping.module.agriculture.mapper.AgriProductMapper;
import com.lanlink.shopping.module.agriculture.mapper.AgriPolicyMapper;
import com.lanlink.shopping.module.agriculture.mapper.AgriServiceMapper;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 助农公开读模型：滞销农产品 / 助农服务 / 助农政策的列表与分页。 */
@Service
public class AgriQueryService {

    private final AgriProductMapper productMapper;
    private final AgriServiceMapper serviceMapper;
    private final AgriPolicyMapper policyMapper;

    public AgriQueryService(AgriProductMapper productMapper,
                            AgriServiceMapper serviceMapper,
                            AgriPolicyMapper policyMapper) {
        this.productMapper = productMapper;
        this.serviceMapper = serviceMapper;
        this.policyMapper = policyMapper;
    }

    public IPage<AgriProduct> productPage(long page, long size, String category, String region, String keyword) {
        String c = text(category);
        String r = text(region);
        String k = text(keyword);
        return productMapper.selectPage(new Page<>(Math.max(1, page), clampSize(size)),
                Wrappers.<AgriProduct>lambdaQuery()
                        .eq(AgriProduct::getStatus, "PUBLISHED")
                        .eq(c != null, AgriProduct::getCategory, c)
                        .eq(r != null, AgriProduct::getRegion, r)
                        .and(k != null, w -> w.like(AgriProduct::getName, k)
                                .or().like(AgriProduct::getDescription, k))
                        .orderByDesc(AgriProduct::getProductId));
    }

    public List<AgriProduct> topProducts(int limit) {
        return productMapper.selectList(Wrappers.<AgriProduct>lambdaQuery()
                .eq(AgriProduct::getStatus, "PUBLISHED")
                .orderByDesc(AgriProduct::getProductId)
                .last("LIMIT " + Math.max(1, limit)));
    }

    public AgriProduct product(Long id) {
        return productMapper.selectOne(Wrappers.<AgriProduct>lambdaQuery()
                .eq(AgriProduct::getProductId, id)
                .eq(AgriProduct::getStatus, "PUBLISHED"));
    }

    public List<AgriService> services() {
        return serviceMapper.selectList(Wrappers.<AgriService>lambdaQuery()
                .eq(AgriService::getStatus, 1)
                .orderByAsc(AgriService::getSort));
    }

    public List<AgriPolicy> policies(String region, String category) {
        String r = text(region);
        String c = text(category);
        return policyMapper.selectList(Wrappers.<AgriPolicy>lambdaQuery()
                .eq(AgriPolicy::getStatus, 1)
                .eq(r != null, AgriPolicy::getRegion, r)
                .eq(c != null, AgriPolicy::getCategory, c)
                .orderByAsc(AgriPolicy::getSort)
                .orderByDesc(AgriPolicy::getPublishDate));
    }

    /** 首页聚合统计（滞销农产品在架数、助农服务数、助农政策数，供公开展示）。 */
    public Map<String, Object> stats() {
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("products", productMapper.selectCount(Wrappers.<AgriProduct>lambdaQuery()
                .eq(AgriProduct::getStatus, "PUBLISHED")));
        stats.put("services", serviceMapper.selectCount(Wrappers.<AgriService>lambdaQuery()
                .eq(AgriService::getStatus, 1)));
        stats.put("policies", policyMapper.selectCount(Wrappers.<AgriPolicy>lambdaQuery()
                .eq(AgriPolicy::getStatus, 1)));
        return stats;
    }

    private static long clampSize(long size) {
        return Math.max(1, Math.min(60, size));
    }

    private static String text(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
