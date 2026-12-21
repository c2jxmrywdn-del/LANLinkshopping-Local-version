package com.lanlink.shopping.module.agriculture.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.lanlink.shopping.common.R;
import com.lanlink.shopping.module.agriculture.api.AgriViews;
import com.lanlink.shopping.module.agriculture.entity.AgriProduct;
import com.lanlink.shopping.module.agriculture.entity.AgriPolicy;
import com.lanlink.shopping.module.agriculture.entity.AgriService;
import com.lanlink.shopping.module.agriculture.service.AgriQueryService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 助农产品公开目录（无需登录）。只返回 AgriViews 契约，实体不出模块。
 * 公开浏览经 AuthInterceptor 白名单放行；联系方式等敏感字段不在此暴露。
 */
@RestController
@RequestMapping("/agri/public")
public class AgriPublicController {

    private final AgriQueryService queryService;

    public AgriPublicController(AgriQueryService queryService) {
        this.queryService = queryService;
    }

    /** 首页聚合：滞销农产品（精选）+ 助农服务 + 助农政策 + 统计。 */
    @GetMapping("/overview")
    public R<AgriViews.Overview> overview() {
        List<AgriProduct> products = queryService.topProducts(6);
        List<AgriService> services = queryService.services();
        List<AgriPolicy> policies = queryService.policies(null, null);
        if (policies.size() > 6) policies = policies.subList(0, 6);
        Map<String, Object> stats = queryService.stats();
        return R.ok(new AgriViews.Overview(
                products.stream().map(AgriPublicController::toProduct).toList(),
                services.stream().map(AgriPublicController::toService).toList(),
                policies.stream().map(AgriPublicController::toPolicy).toList(),
                stats));
    }

    /** 滞销农产品分页列表。 */
    @GetMapping("/products")
    public R<AgriViews.ProductPage> products(@RequestParam(defaultValue = "1") long page,
                                             @RequestParam(defaultValue = "12") long size,
                                             @RequestParam(required = false) String category,
                                             @RequestParam(required = false) String region,
                                             @RequestParam(required = false) String keyword) {
        IPage<AgriProduct> result = queryService.productPage(page, size, category, region, keyword);
        List<AgriProduct> records = result.getRecords();
        return R.ok(new AgriViews.ProductPage(
                records.stream().map(AgriPublicController::toProduct).toList(),
                result.getTotal(), result.getCurrent(), result.getSize()));
    }

    /** 滞销农产品详情。 */
    @GetMapping("/products/{id}")
    public R<AgriViews.Product> product(@PathVariable Long id) {
        AgriProduct product = queryService.product(id);
        return product == null ? R.fail("农产品不存在或已下架") : R.ok(toProduct(product));
    }

    /** 助农服务列表。 */
    @GetMapping("/services")
    public R<List<AgriViews.Service>> services() {
        return R.ok(queryService.services().stream().map(AgriPublicController::toService).toList());
    }

    /** 助农政策列表（可按地区/分类筛选）。 */
    @GetMapping("/policies")
    public R<List<AgriViews.Policy>> policies(@RequestParam(required = false) String region,
                                              @RequestParam(required = false) String category) {
        return R.ok(queryService.policies(region, category).stream().map(AgriPublicController::toPolicy).toList());
    }

    private static AgriViews.Product toProduct(AgriProduct p) {
        return new AgriViews.Product(p.getProductId(), p.getProductNo(), p.getName(), p.getCategory(),
                p.getRegion(), p.getQuantity(), p.getUnit(), p.getDescription(), p.getStatus(), p.getCreateTime());
    }

    private static AgriViews.Service toService(AgriService s) {
        return new AgriViews.Service(s.getServiceId(), s.getName(), s.getCategory(), s.getDescription(), s.getSort());
    }

    private static AgriViews.Policy toPolicy(AgriPolicy p) {
        return new AgriViews.Policy(p.getPolicyId(), p.getTitle(), p.getIssuer(), p.getRegion(), p.getCategory(),
                p.getPublishDate(), p.getSummary(), p.getUrl(), p.getHighlight(), p.getSort());
    }
}
