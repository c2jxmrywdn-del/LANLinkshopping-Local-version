package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.common.R;
import com.lanlink.shopping.service.HomeService;
import com.lanlink.shopping.service.MerchantService;
import org.springframework.web.bind.annotation.*;

/**
 * 首页 / 行业 / 分类 (公开)
 */
@RestController
public class HomeController {

    /** 首页热门位上限：防御 limit=-1（拼进 SQL 直接 503）与超大 limit 拖库。 */
    private static final int MAX_HOT_LIMIT = 50;

    private final HomeService homeService;
    private final MerchantService merchantService;

    public HomeController(HomeService homeService, MerchantService merchantService) {
        this.homeService = homeService;
        this.merchantService = merchantService;
    }

    @GetMapping("/home/industries")
    public R<?> industries() {
        return R.ok(homeService.industries());
    }

    @GetMapping("/home/hot")
    public R<?> hot(@RequestParam(defaultValue = "8") int limit) {
        // 选择「非法即 400」而不是静默夹取：热门位是公开契约，静默夹取会把调用方
        // 的分页/展示 bug 藏起来；此前 limit=-1 会拼进 SQL 触发 DataAccessException → 503。
        if (limit < 1 || limit > MAX_HOT_LIMIT) {
            throw new BusinessException(400, "limit 必须在 1~" + MAX_HOT_LIMIT + " 之间");
        }
        var products = homeService.hot(limit);
        merchantService.attachPlatformInvitedBadge(products);
        return R.ok(products);
    }

    @GetMapping("/category/list")
    public R<?> categories(@RequestParam(required = false) Long indId) {
        return R.ok(homeService.categories(indId));
    }
}
