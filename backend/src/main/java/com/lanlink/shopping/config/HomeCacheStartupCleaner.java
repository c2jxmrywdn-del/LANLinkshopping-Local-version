package com.lanlink.shopping.config;

import com.lanlink.shopping.service.HomeService;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 启动后清理首页缓存：Redis 可能保留上一次部署写入的行业/分类/热销数据，
 * 仅靠 TTL 会让新种子/数据变更最多延迟 1 小时才可见。
 */
@Component
public class HomeCacheStartupCleaner {

    private final HomeService homeService;

    public HomeCacheStartupCleaner(HomeService homeService) {
        this.homeService = homeService;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void evictOnStartup() {
        homeService.evictHomeCaches();
    }
}
