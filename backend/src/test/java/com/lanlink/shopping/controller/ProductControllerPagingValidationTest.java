package com.lanlink.shopping.controller;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.lanlink.shopping.common.GlobalExceptionHandler;
import com.lanlink.shopping.common.storage.StorageService;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.module.productreview.service.ProductAutoReviewService;
import com.lanlink.shopping.module.productreview.service.ProductReviewConfigService;
import com.lanlink.shopping.module.recommend.service.PersonalizeService;
import com.lanlink.shopping.module.search.ProductIndexJob;
import com.lanlink.shopping.service.AuditService;
import com.lanlink.shopping.service.MerchantService;
import com.lanlink.shopping.service.ProductService;
import com.lanlink.shopping.service.ProductTitleAiService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 公开商品分页参数校验（C-5）：current=-1 / size=-5 / size=10000 曾被当作正常分页返回 200。
 *
 * <p>本仓库业务校验统一走 {@link com.lanlink.shopping.common.BusinessException} →
 * R 信封 code=400 + 真实 HTTP 400（API-09 起）；未注册路径/服务端异常仍分别 404/500。
 */
class ProductControllerPagingValidationTest {

    private ProductService productService;
    private MerchantService merchantService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        productService = mock(ProductService.class);
        merchantService = mock(MerchantService.class);
        ProductController controller = new ProductController(
                productService, merchantService,
                mock(PersonalizeService.class), mock(ProductIndexJob.class),
                mock(ProductAutoReviewService.class), mock(ProductReviewConfigService.class),
                mock(StorageService.class), mock(AuditService.class),
                mock(ProductTitleAiService.class));
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void rejectsNegativeCurrentBeforeTouchingService() throws Exception {
        mockMvc.perform(get("/product/page").param("current", "-1").param("size", "12"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.containsString("current")));

        verifyNoInteractions(productService);
    }

    @Test
    void rejectsNegativeSizeBeforeTouchingService() throws Exception {
        mockMvc.perform(get("/product/page").param("current", "1").param("size", "-5"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));

        verifyNoInteractions(productService);
    }

    @Test
    void rejectsSizeAboveMaximum() throws Exception {
        mockMvc.perform(get("/product/page").param("current", "1").param("size", "101"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.containsString("1~100")));

        verifyNoInteractions(productService);
    }

    @Test
    void acceptsNormalPageSizeTwenty() throws Exception {
        Page<Product> page = new Page<>(1, 20);
        page.setRecords(List.of());
        when(productService.page(1L, 20L, null, null, null, null)).thenReturn(page);

        mockMvc.perform(get("/product/page").param("current", "1").param("size", "20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.current").value(1))
                .andExpect(jsonPath("$.data.size").value(20));

        verify(productService).page(1L, 20L, null, null, null, null);
    }

    @Test
    void rejectsOverlongSearchKeywordBeforeTouchingService() throws Exception {
        // 超长 keyword 会进入分词/嵌入推理；必须在控制器边界按 400 拒绝
        mockMvc.perform(get("/product/page").param("current", "1").param("size", "12")
                        .param("keyword", "钢".repeat(81)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400))
                .andExpect(jsonPath("$.message").value(
                        org.hamcrest.Matchers.containsString("80")));

        verifyNoInteractions(productService);
    }
}
