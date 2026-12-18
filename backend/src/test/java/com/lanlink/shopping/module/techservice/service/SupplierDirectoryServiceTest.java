package com.lanlink.shopping.module.techservice.service;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.entity.Enterprise;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.module.techservice.dto.SupplierProfileRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 服务商目录：安全投影、过滤、绩效口径与画像校验。 */
class SupplierDirectoryServiceTest {

    private MerchantMapper merchantMapper;
    private EnterpriseMapper enterpriseMapper;
    private JdbcTemplate jdbcTemplate;
    private SupplierDirectoryService service;

    @BeforeEach
    void setUp() {
        merchantMapper = mock(MerchantMapper.class);
        enterpriseMapper = mock(EnterpriseMapper.class);
        jdbcTemplate = mock(JdbcTemplate.class);
        service = new SupplierDirectoryService(merchantMapper, enterpriseMapper, jdbcTemplate);
        when(enterpriseMapper.selectBatchIds(any())).thenReturn(List.of(enterprise(600L, "重庆精工服务商")));
    }

    @Test
    void publicDirectoryOnlyApprovedOpenAndNeverExposesPii() {
        Merchant open = merchant(1L, 200L, 600L, 1, null,
                "AUTOMATION,LINE_RETROFIT", "自动化,产线改造", 2, 24, 7, new BigDecimal("4.80"), 6);
        open.setContactPhone("13900000001");
        open.setBusinessAddress("重庆市渝北区测试路 1 号");
        Merchant closed = merchant(2L, 201L, 600L, 1, "CLOSED",
                "AUTOMATION", null, null, null, null, null, null);
        Merchant pending = merchant(3L, 202L, 600L, 0, null,
                "LINE_RETROFIT", null, null, null, null, null, null);
        when(merchantMapper.selectList(any())).thenReturn(List.of(open, closed, pending));

        List<Map<String, Object>> list = service.publicList();

        assertEquals(1, list.size(), "仅已审核且未关闭商户公开");
        Map<String, Object> view = list.get(0);
        assertEquals(1L, view.get("merId"));
        assertEquals("重庆精工服务商", view.get("enterpriseName"));
        assertEquals(List.of("LINE_RETROFIT", "AUTOMATION"), view.get("serviceBusinessTypes"),
                "业务类型按枚举顺序规范化");
        assertEquals(List.of("自动化", "产线改造"), view.get("serviceTags"));
        assertEquals(new BigDecimal("4.80"), view.get("serviceRating"));
        assertEquals(6, view.get("caseCount"));
        assertEquals(java.util.Set.of("merId", "enterpriseName", "industry", "serviceBusinessTypes",
                "serviceTags", "slaResponseHours", "slaOnsiteHours", "slaAcceptanceDays",
                "serviceRating", "caseCount"), view.keySet(), "公开字段必须最小化");
        for (String forbidden : List.of("contactPhone", "contactEmail", "businessAddress",
                "legalPerson", "legalIdCard", "bankAccount", "licenseUrl", "taxProofUrls")) {
            assertFalse(view.containsKey(forbidden), "公开目录不得包含 " + forbidden);
        }
    }

    @Test
    void adminFiltersByBusinessTypeStatusAndKeyword() {
        Merchant automation = merchant(1L, 200L, 600L, 1, null,
                "AUTOMATION", "自动化集成", 2, 24, 7, new BigDecimal("4.80"), 6);
        Merchant retrofit = merchant(2L, 201L, 600L, 1, null,
                "LINE_RETROFIT", "整线改造", 8, 48, 15, new BigDecimal("4.60"), 3);
        Merchant pending = merchant(3L, 202L, 600L, 0, null,
                "AUTOMATION", "自动化", null, null, null, null, null);
        when(merchantMapper.selectList(any())).thenReturn(List.of(automation, retrofit, pending));

        assertEquals(List.of(3L, 1L), ids(service.adminList(null, "AUTOMATION", null)),
                "业务类型过滤不隐含审核状态；默认评分 5.00 的待审商户排前");
        assertEquals(List.of(3L), ids(service.adminList(null, null, "PENDING")));
        assertEquals(List.of(1L), ids(service.adminList("自动化集成", null, null)));
        assertEquals(List.of(2L), ids(service.adminList("整线", null, "approved")));
        assertThrows(BusinessException.class, () -> service.adminList(null, "NOT_A_TYPE", null));
        assertThrows(BusinessException.class, () -> service.adminList(null, null, "UNKNOWN"));
    }

    @Test
    void performanceUsesDispatchedWorkOrdersAndRoundsHoursAndAcceptanceRate() {
        Merchant merchant = merchant(1L, 200L, 600L, 1, null,
                "AUTOMATION", "自动化", 2, 24, 7, new BigDecimal("4.80"), 6);
        when(merchantMapper.selectList(any())).thenReturn(List.of(merchant));
        when(jdbcTemplate.queryForMap(anyString(), eq(200L))).thenReturn(Map.of(
                "dispatched_count", 4,
                "completed_count", 2,
                "avg_start_minutes", 120,
                "avg_complete_minutes", 480));

        Map<String, Object> view = service.adminList(null, null, null).get(0);

        assertEquals(4L, view.get("dispatchedCount"));
        assertEquals(2L, view.get("completedCount"));
        assertEquals(50.0, view.get("acceptanceRate"));
        assertEquals(2.0, view.get("avgDispatchToStartHours"));
        assertEquals(8.0, view.get("avgDispatchToCompleteHours"));
        assertEquals(true, view.get("hasPerformance"));
    }

    @Test
    void emptyPerformanceReturnsZeroCountsAndNullAverages() {
        Merchant merchant = merchant(1L, 200L, 600L, 1, null,
                "AUTOMATION", "自动化", 2, 24, 7, new BigDecimal("4.80"), 6);
        when(merchantMapper.selectList(any())).thenReturn(List.of(merchant));
        when(jdbcTemplate.queryForMap(anyString(), eq(200L))).thenReturn(Map.of(
                "dispatched_count", 0, "completed_count", 0));

        Map<String, Object> view = service.adminList(null, null, null).get(0);

        assertEquals(0L, view.get("dispatchedCount"));
        assertEquals(0.0, view.get("acceptanceRate"));
        assertNull(view.get("avgDispatchToStartHours"));
        assertNull(view.get("avgDispatchToCompleteHours"));
        assertEquals(false, view.get("hasPerformance"));
    }

    @Test
    void updateProfileNormalizesTypesTagsRatingAndAuditView() {
        Merchant merchant = merchant(1L, 200L, 600L, 1, null,
                null, null, null, null, null, null, null);
        when(merchantMapper.selectOne(any())).thenReturn(merchant);
        when(merchantMapper.update(isNull(), any())).thenReturn(1);
        when(enterpriseMapper.selectById(600L)).thenReturn(enterprise(600L, "重庆精工服务商"));

        SupplierProfileRequest req = new SupplierProfileRequest();
        req.setServiceBusinessTypes(List.of(" automation ", "LINE_RETROFIT", "automation"));
        req.setServiceTags(List.of(" 精密 ", "精密", " "));
        req.setSlaResponseHours(2);
        req.setSlaOnsiteHours(24);
        req.setSlaAcceptanceDays(7);
        req.setServiceRating(new BigDecimal("4.8"));
        req.setCaseCount(9);

        Map<String, Object> view = service.updateProfile(1L, req);

        assertEquals(List.of("LINE_RETROFIT", "AUTOMATION"), view.get("serviceBusinessTypes"));
        assertEquals(List.of("精密"), view.get("serviceTags"));
        assertEquals(new BigDecimal("4.80"), view.get("serviceRating"));
        assertEquals(9, view.get("caseCount"));
        assertEquals(true, view.get("profileConfigured"));
        verify(merchantMapper).update(isNull(), any());
    }

    @Test
    void updateProfileRejectsInvalidTypeSlaRatingAndTags() {
        Merchant merchant = merchant(1L, 200L, 600L, 1, null,
                null, null, null, null, null, null, null);
        when(merchantMapper.selectOne(any())).thenReturn(merchant);

        SupplierProfileRequest badType = new SupplierProfileRequest();
        badType.setServiceBusinessTypes(List.of("NOT_A_TYPE"));
        assertEquals(400, assertThrows(BusinessException.class,
                () -> service.updateProfile(1L, badType)).getCode());

        SupplierProfileRequest badSla = new SupplierProfileRequest();
        badSla.setSlaResponseHours(-1);
        assertEquals(400, assertThrows(BusinessException.class,
                () -> service.updateProfile(1L, badSla)).getCode());

        SupplierProfileRequest tooHighOnsite = new SupplierProfileRequest();
        tooHighOnsite.setSlaOnsiteHours(721);
        assertEquals(400, assertThrows(BusinessException.class,
                () -> service.updateProfile(1L, tooHighOnsite)).getCode());

        SupplierProfileRequest tooLongAcceptance = new SupplierProfileRequest();
        tooLongAcceptance.setSlaAcceptanceDays(366);
        assertEquals(400, assertThrows(BusinessException.class,
                () -> service.updateProfile(1L, tooLongAcceptance)).getCode());

        SupplierProfileRequest badRating = new SupplierProfileRequest();
        badRating.setServiceRating(new BigDecimal("5.01"));
        assertEquals(400, assertThrows(BusinessException.class,
                () -> service.updateProfile(1L, badRating)).getCode());

        SupplierProfileRequest badTag = new SupplierProfileRequest();
        badTag.setServiceTags(List.of("123456789012345678901"));
        assertEquals(400, assertThrows(BusinessException.class,
                () -> service.updateProfile(1L, badTag)).getCode());

        verify(merchantMapper, never()).update(isNull(), any());
    }

    private static List<Long> ids(List<Map<String, Object>> list) {
        return list.stream().map(view -> (Long) view.get("merId")).toList();
    }

    private static Merchant merchant(Long merId, Long userId, Long entId, Integer reviewStatus,
                                     String exitStatus, String types, String tags,
                                     Integer response, Integer onsite, Integer acceptance,
                                     BigDecimal rating, Integer caseCount) {
        Merchant merchant = new Merchant();
        merchant.setMerId(merId);
        merchant.setUserId(userId);
        merchant.setEntId(entId);
        merchant.setReviewStatus(reviewStatus);
        merchant.setExitStatus(exitStatus);
        merchant.setServiceBusinessTypes(types);
        merchant.setServiceTags(tags);
        merchant.setSlaResponseHours(response);
        merchant.setSlaOnsiteHours(onsite);
        merchant.setSlaAcceptanceDays(acceptance);
        merchant.setServiceRating(rating);
        merchant.setCaseCount(caseCount);
        return merchant;
    }

    private static Enterprise enterprise(Long entId, String name) {
        Enterprise enterprise = new Enterprise();
        enterprise.setEntId(entId);
        enterprise.setName(name);
        return enterprise;
    }
}
