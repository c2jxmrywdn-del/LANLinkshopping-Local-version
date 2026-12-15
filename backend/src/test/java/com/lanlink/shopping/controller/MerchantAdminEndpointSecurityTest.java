package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.service.LicenseViewGateService;
import com.lanlink.shopping.service.MerchantService;
import com.lanlink.shopping.vo.MerchantAdminListItemVO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 管理端商户资料/审核端点：响应必须禁缓存；review/mark 必须返回脱敏 VO，不得回传 Merchant 实体。
 */
class MerchantAdminEndpointSecurityTest {

    private MerchantService merchantService;
    private MerchantController controller;

    @BeforeEach
    void setUp() {
        merchantService = mock(MerchantService.class);
        controller = new MerchantController(merchantService, mock(LicenseViewGateService.class));
    }

    private static Merchant piiMerchant() {
        Merchant m = new Merchant();
        m.setMerId(10L);
        m.setEntId(100L);
        m.setUserId(7L);
        m.setRegType("公司");
        m.setRegCapital(new BigDecimal("100000"));
        m.setReviewStatus(1);
        m.setLegalPerson("张三");
        m.setLegalIdCard("110101199001011234");
        m.setBankAccount("6222021001123456789");
        m.setBankName("招商银行上海分行");
        m.setContactPhone("13900000001");
        m.setContactEmail("secret@example.com");
        m.setBusinessAddress("上海市浦东新区测试路 1 号");
        return m;
    }

    private static void assertNoStore(MockHttpServletResponse response) {
        String cache = response.getHeader("Cache-Control");
        assertNotNull(cache);
        assertTrue(cache.contains("no-store"), cache);
        assertTrue(cache.contains("no-cache"), cache);
        assertTrue(cache.contains("must-revalidate"), cache);
        assertEquals("no-cache", response.getHeader("Pragma"));
    }

    private static void assertMaskedVo(Object data) {
        assertTrue(data instanceof MerchantAdminListItemVO, "必须返回脱敏 VO，不得返回 Merchant 实体");
        MerchantAdminListItemVO vo = (MerchantAdminListItemVO) data;
        assertNotEquals("110101199001011234", vo.getLegalIdCard());
        assertNotEquals("6222021001123456789", vo.getBankAccount());
        assertNotEquals("13900000001", vo.getContactPhone());
        assertNotEquals("secret@example.com", vo.getContactEmail());
    }

    @Test
    void adminListAndDetailAreNoStore() {
        when(merchantService.listForAdmin(null)).thenReturn(List.of(piiMerchant()));
        Map<String, Object> detail = new LinkedHashMap<>();
        detail.put("merchant", Map.of("merId", 10L));
        when(merchantService.adminDetail(10L)).thenReturn(detail);

        MockHttpServletResponse listRes = new MockHttpServletResponse();
        R<List<MerchantAdminListItemVO>> list = controller.adminList(null, listRes);
        assertNoStore(listRes);
        assertMaskedVo(list.getData().get(0));

        MockHttpServletResponse detailRes = new MockHttpServletResponse();
        R<Map<String, Object>> detailBody = controller.adminDetail(10L, detailRes);
        assertNoStore(detailRes);
        assertEquals(10L, ((Map<?, ?>) detailBody.getData().get("merchant")).get("merId"));
    }

    @Test
    void reviewAndMarkPlatformInvitedReturnMaskedVoAndNoStore() {
        when(merchantService.review(10L, 1, null)).thenReturn(piiMerchant());
        when(merchantService.markPlatformInvited(10L, true)).thenReturn(piiMerchant());

        MockHttpServletResponse reviewRes = new MockHttpServletResponse();
        R<MerchantAdminListItemVO> review = controller.review(10L, 1, null, reviewRes);
        assertNoStore(reviewRes);
        assertMaskedVo(review.getData());

        MockHttpServletResponse markRes = new MockHttpServletResponse();
        R<MerchantAdminListItemVO> mark = controller.markPlatformInvited(10L, true, markRes);
        assertNoStore(markRes);
        assertMaskedVo(mark.getData());
    }

    @Test
    void batchReviewIsNoStore() {
        when(merchantService.batchReview(anyList(), any(), any(), any(), any()))
                .thenReturn(Map.of("total", 1, "success", 1, "failed", List.of()));
        MockHttpServletRequest request = new MockHttpServletRequest();
        MockHttpServletResponse response = new MockHttpServletResponse();

        R<Map<String, Object>> body = controller.batchReview(
                Map.of("merIds", List.of(10), "reviewStatus", 1), request, response);

        assertNoStore(response);
        assertEquals(1, body.getData().get("success"));
    }
}
