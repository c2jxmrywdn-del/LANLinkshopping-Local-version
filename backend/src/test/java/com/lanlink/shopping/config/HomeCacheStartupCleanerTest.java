package com.lanlink.shopping.config;

import com.lanlink.shopping.service.HomeService;
import org.junit.jupiter.api.Test;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class HomeCacheStartupCleanerTest {

    @Test
    void evictsHomeCachesOnStartup() {
        HomeService homeService = mock(HomeService.class);

        new HomeCacheStartupCleaner(homeService).evictOnStartup();

        verify(homeService).evictHomeCaches();
    }
}
