package com.lanlink.shopping.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.entity.Enterprise;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.QualificationMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * API-07 详情脱敏：adminDetail 默认响应不得下发 Merchant 实体或任何 PII 明文键/值；
 * 明文只允许经二次验权的 /admin/sensitive 获取。
 */
class MerchantServiceAdminDetailProjectionTest {

    private MerchantMapper merchantMapper;
    private EnterpriseMapper enterpriseMapper;
    private QualificationMapper qualificationMapper;
    private MerchantService service;

    @BeforeEach
    void setUp() {
        merchantMapper = mock(MerchantMapper.class);
        enterpriseMapper = mock(EnterpriseMapper.class);
        qualificationMapper = mock(QualificationMapper.class);
        service = new MerchantService(merchantMapper, enterpriseMapper, qualificationMapper,
                mock(AuditService.class), mock(com.lanlink.shopping.mapper.UserMapper.class));
    }

    @Test
    void adminDetailReturnsSafeProjectionWithoutPiiKeysOrValues() throws Exception {
        Merchant m = new Merchant();
        m.setMerId(10L);
        m.setEntId(100L);
        m.setUserId(7L);
        m.setRegType("公司");
        m.setRegCapital(new BigDecimal("100000"));
        m.setTaxStatus(1);
        m.setJoinType("直连申请");
        m.setJoinCode("JOIN-2026");
        m.setReviewStatus(1);
        m.setLicenseUrl("/api/uploads/licenses/a.png");
        m.setTaxProofUrls("/api/uploads/tax/a.pdf,/api/uploads/tax/b.pdf");
        m.setHasSpecialPermit(1);
        m.setSpecialPermitName("危化品经营许可证");
        m.setSpecialPermitUrl("/api/uploads/special/a.pdf");
        m.setTaxRegNo("91310000XXXXXXXXX");
        m.setPlatformInvited(1);
        m.setExitStatus(null);
        m.setCreateTime(LocalDateTime.now());
        m.setUpdateTime(LocalDateTime.now());
        m.setLegalPerson("张三");
        m.setLegalIdCard("110101199001011234");
        m.setBankAccount("6222021001123456789");
        m.setBankName("招商银行上海分行");
        m.setContactPhone("13900000001");
        m.setContactEmail("secret@example.com");
        m.setBusinessAddress("上海市浦东新区测试路 1 号");
        when(merchantMapper.selectById(10L)).thenReturn(m);
        Enterprise ent = new Enterprise();
        ent.setEntId(100L);
        ent.setName("测试企业");
        ent.setCreditCode("91310000TEST000001");
        when(enterpriseMapper.selectById(100L)).thenReturn(ent);
        when(qualificationMapper.selectList(any())).thenReturn(List.of());

        Map<String, Object> out = service.adminDetail(10L);

        Object merchantObj = out.get("merchant");
        assertNotNull(merchantObj);
        assertFalse(merchantObj instanceof Merchant, "adminDetail 不得下发 Merchant 实体");
        @SuppressWarnings("unchecked")
        Map<String, Object> merchant = (Map<String, Object>) merchantObj;
        for (String forbidden : List.of("legalPerson", "legalIdCard", "bankAccount", "bankName",
                "contactPhone", "contactEmail", "businessAddress")) {
            assertFalse(merchant.containsKey(forbidden), "安全投影不得包含 PII 键: " + forbidden);
        }
        assertEquals(10L, merchant.get("merId"));
        assertEquals("JOIN-2026", merchant.get("joinCode"));
        assertEquals("危化品经营许可证", merchant.get("specialPermitName"));

        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(out);
        assertFalse(json.contains("110101199001011234"), "不得出现 18 位身份证明文");
        assertFalse(json.contains("6222021001123456789"), "不得出现 19 位银行账号明文");
        assertFalse(json.contains("13900000001"));
        assertFalse(json.contains("secret@example.com"));

        @SuppressWarnings("unchecked")
        Map<String, Object> masked = (Map<String, Object>) out.get("sensitiveMasked");
        assertNotNull(masked);
        assertNotEquals("110101199001011234", masked.get("legalIdCardMasked"));
        assertNotEquals("6222021001123456789", masked.get("bankAccountMasked"));
        assertEquals("招商银行上海分行", masked.get("bankName"));
    }
}
