package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.GlobalExceptionHandler;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.service.HomeService;
import com.lanlink.shopping.service.MerchantService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 首页热门位 limit 校验（C-6）：limit=-1 会被拼进 SQL 触发 DataAccessException → 503。
 *
 * <p>选择「非法即 400」而不是静默夹取：热门位是公开契约，静默夹取会把调用方 bug 藏起来；
 * API-09 起 BusinessException 按 code 返回真实 HTTP 400，body 仍为 R 信封。
 */
class HomeControllerValidationTest {

    private HomeService homeService;
    private MerchantService merchantService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        homeService = mock(HomeService.class);
        merchantService = mock(MerchantService.class);
        mockMvc = MockMvcBuilders.standaloneSetup(new HomeController(homeService, merchantService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void rejectsNegativeLimitBeforeTouchingService() throws Exception {
        mockMvc.perform(get("/home/hot").param("limit", "-1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.containsString("1~50")));

        verifyNoInteractions(homeService);
    }

    @Test
    void rejectsZeroLimit() throws Exception {
        mockMvc.perform(get("/home/hot").param("limit", "0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));

        verifyNoInteractions(homeService);
    }

    @Test
    void rejectsLimitAboveMaximum() throws Exception {
        mockMvc.perform(get("/home/hot").param("limit", "51"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));

        verifyNoInteractions(homeService);
    }

    @Test
    void acceptsValidLimit() throws Exception {
        List<Product> hot = List.of();
        when(homeService.hot(8)).thenReturn(hot);

        mockMvc.perform(get("/home/hot").param("limit", "8"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data").isArray());

        verify(homeService).hot(8);
        verify(merchantService).attachPlatformInvitedBadge(anyList());
    }
}
