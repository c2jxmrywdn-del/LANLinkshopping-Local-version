package com.lanlink.shopping.module.techservice;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.entity.Enterprise;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.entity.Role;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.RoleMapper;
import com.lanlink.shopping.mapper.UserMapper;
import com.lanlink.shopping.module.attachment.service.AttachmentService;
import com.lanlink.shopping.module.techservice.domain.TechNoGenerator;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.module.techservice.entity.TechExpert;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.event.TechSideEffectEvent;
import com.lanlink.shopping.module.techservice.mapper.TechExpertMapper;
import com.lanlink.shopping.module.techservice.mapper.TechWorkOrderMapper;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 服务工单状态机回归锁。
 *
 * <p>重点锁三件事：抢单必须走带状态条件的 CAS（并发下只允许一人成功）、
 * 提交人不能接自己的单、被接单后客户不能再撤回。
 */
class TechWorkOrderServiceTest {

    private TechWorkOrderMapper mapper;
    private AttachmentService attachments;
    private ApplicationEventPublisher publisher;
    private UserMapper userMapper;
    private TechExpertMapper expertMapper;
    private MerchantMapper merchantMapper;
    private EnterpriseMapper enterpriseMapper;
    private RoleMapper roleMapper;
    private TechWorkOrderService service;

    @BeforeEach
    void setUp() {
        mapper = mock(TechWorkOrderMapper.class);
        attachments = mock(AttachmentService.class);
        publisher = mock(ApplicationEventPublisher.class);
        userMapper = mock(UserMapper.class);
        expertMapper = mock(TechExpertMapper.class);
        merchantMapper = mock(MerchantMapper.class);
        enterpriseMapper = mock(EnterpriseMapper.class);
        roleMapper = mock(RoleMapper.class);
        when(expertMapper.selectList(any())).thenReturn(List.of());
        when(merchantMapper.selectList(any())).thenReturn(List.of());
        when(enterpriseMapper.selectBatchIds(any())).thenReturn(List.of());
        service = new TechWorkOrderService(mapper, attachments, publisher, userMapper, expertMapper,
                merchantMapper, enterpriseMapper, roleMapper);
    }

    private TechWorkOrder publishedOrder() {
        TechWorkOrder order = new TechWorkOrder();
        order.setOrderId(1L);
        order.setOrderNo(TechNoGenerator.next("WO"));
        order.setUserId(100L);
        order.setCompanyName("测试公司");
        order.setContactName("张三");
        order.setContactPhone("13900000001");
        order.setAddress("重庆市渝北区测试路 1 号");
        order.setDemand("产线节拍偏低");
        order.setBudget(new BigDecimal("500000"));
        order.setStatus(TechWorkOrderService.STATUS_PUBLISHED);
        return order;
    }

    @Test
    @DisplayName("提交工单：状态为 SUBMITTED，对接方式规范化为大写并去重")
    void createNormalizesStatusAndChannels() {
        when(mapper.insert(any(TechWorkOrder.class))).thenReturn(1);

        TechWorkOrderRequests.Create req = new TechWorkOrderRequests.Create();
        req.setCompanyName("  重庆建工采购有限公司  ");
        req.setContactName("张三");
        req.setContactPhone("13900000001");
        req.setAddress("重庆市渝北区测试路 1 号");
        req.setDemand("产线节拍偏低，希望做自动化改造");
        req.setBusinessType("AUTOMATION");
        req.setContactChannels(List.of("phone", "MESSAGE", "PHONE", "unknown"));

        service.create(req, 100L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).insert(captor.capture());
        TechWorkOrder saved = captor.getValue();
        assertEquals(TechWorkOrderService.STATUS_SUBMITTED, saved.getStatus());
        assertEquals("重庆建工采购有限公司", saved.getCompanyName(), "首尾空格应被裁掉");
        assertEquals("PHONE,MESSAGE", saved.getContactChannels(), "非法值被丢弃，且按传入顺序去重");
    }

    @Test
    @DisplayName("未传对接方式时默认 MESSAGE，避免落库为空")
    void createDefaultsToPlatformMessage() {
        when(mapper.insert(any(TechWorkOrder.class))).thenReturn(1);

        TechWorkOrderRequests.Create req = new TechWorkOrderRequests.Create();
        req.setCompanyName("测试公司");
        req.setContactName("张三");
        req.setContactPhone("13900000001");
        req.setAddress("重庆市渝北区测试路 1 号");
        req.setDemand("产线节拍偏低");
        req.setBusinessType("OTHER");

        service.create(req, 100L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).insert(captor.capture());
        assertEquals("MESSAGE", captor.getValue().getContactChannels());
        assertEquals("OTHER", captor.getValue().getBusinessType());
    }

    @Test
    @DisplayName("抢单：带状态条件的 UPDATE 返回 1 行才算成功，并写入接单人与时间")
    void claimSucceedsWhenCasMatches() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        TechWorkOrderRequests.Claim req = new TechWorkOrderRequests.Claim();
        req.setAssigneeUserId(200L);
        req.setAssigneeName("李工程师");

        service.claim(1L, req);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals(TechWorkOrderService.STATUS_CLAIMED, captor.getValue().getStatus());
        assertEquals(200L, captor.getValue().getAssigneeUserId());
        assertEquals("李工程师", captor.getValue().getAssigneeName());
        assertTrue(captor.getValue().getClaimedAt() != null);
    }

    @Test
    @DisplayName("抢单：CAS 影响 0 行说明被抢先，必须抛 409 而不是当成成功")
    void claimFailsWhenSomeoneElseWon() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(0);

        TechWorkOrderRequests.Claim req = new TechWorkOrderRequests.Claim();
        req.setAssigneeUserId(200L);
        req.setAssigneeName("李工程师");

        BusinessException ex = assertThrows(BusinessException.class, () -> service.claim(1L, req));
        assertEquals(409, ex.getCode());
        assertTrue(ex.getMessage().contains("已被其他专人接单"));
    }

    @Test
    @DisplayName("抢单：工单提交人不能接自己的单")
    void claimRejectsSelfOrder() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());

        TechWorkOrderRequests.Claim req = new TechWorkOrderRequests.Claim();
        req.setAssigneeUserId(100L);
        req.setAssigneeName("本人");

        BusinessException ex = assertThrows(BusinessException.class, () -> service.claim(1L, req));
        assertEquals(403, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("发布：非 SUBMITTED 状态不能重复发布")
    void publishRejectsWrongStatus() {
        TechWorkOrder claimed = publishedOrder();
        claimed.setStatus(TechWorkOrderService.STATUS_CLAIMED);
        when(mapper.selectById(1L)).thenReturn(claimed);

        TechWorkOrderRequests.Publish req = new TechWorkOrderRequests.Publish();
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.publish(1L, req, 9L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("撤回：已被接单的工单不能由客户撤回")
    void cancelRejectsClaimedOrder() {
        TechWorkOrder claimed = publishedOrder();
        claimed.setStatus(TechWorkOrderService.STATUS_CLAIMED);
        when(mapper.selectById(1L)).thenReturn(claimed);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.cancel(1L, 100L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("撤回：非工单所有者一律 403")
    void cancelRejectsNonOwner() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());

        BusinessException ex = assertThrows(BusinessException.class, () -> service.cancel(1L, 999L));
        assertEquals(403, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("推进：只允许 CLAIMED→IN_PROGRESS 与 IN_PROGRESS→ACCEPTED")
    void advanceOnlyAllowsAdjacentSteps() {
        TechWorkOrder claimed = publishedOrder();
        claimed.setStatus(TechWorkOrderService.STATUS_CLAIMED);
        when(mapper.selectById(1L)).thenReturn(claimed);

        BusinessException skipped = assertThrows(BusinessException.class,
                () -> service.advance(1L, TechWorkOrderService.STATUS_ACCEPTED));
        assertEquals(400, skipped.getCode(), "不允许从 CLAIMED 直接跳到 ACCEPTED");
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("查看：非所有者、非接单人、非管理员一律 403")
    void requireVisibleRejectsStranger() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.requireVisible(1L, 999L, false));
        assertEquals(403, ex.getCode());
    }

    @Test
    @DisplayName("查看：所有者与接单人可见，管理员亦可见")
    void requireVisibleAllowsOwnerAssigneeAndAdmin() {
        TechWorkOrder order = publishedOrder();
        order.setAssigneeUserId(200L);
        when(mapper.selectById(1L)).thenReturn(order);

        assertEquals(order, service.requireVisible(1L, 100L, false));
        assertEquals(order, service.requireVisible(1L, 200L, false));
        assertEquals(order, service.requireVisible(1L, 999L, true));
    }

    @Test
    @DisplayName("查看：派单后的服务商与陪跑人均可见")
    void requireVisibleAllowsProviderAndEscort() {
        TechWorkOrder order = publishedOrder();
        order.setProviderUserId(200L);
        order.setEscortUserId(300L);
        when(mapper.selectById(1L)).thenReturn(order);

        assertEquals(order, service.requireVisible(1L, 200L, false));
        assertEquals(order, service.requireVisible(1L, 300L, false));
        assertThrows(BusinessException.class, () -> service.requireVisible(1L, 999L, false));
    }

    @Test
    @DisplayName("创建：业务类型为空时归一 OTHER，兼容旧缓存页面")
    void createBlankBusinessTypeDefaultsOther() {
        when(mapper.insert(any(TechWorkOrder.class))).thenReturn(1);
        TechWorkOrderRequests.Create req = createRequest();
        req.setBusinessType(null);

        service.create(req, 100L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).insert(captor.capture());
        assertEquals("OTHER", captor.getValue().getBusinessType());
    }

    @Test
    @DisplayName("创建：非法业务类型必须拒绝且不落库")
    void createRejectsUnknownBusinessType() {
        TechWorkOrderRequests.Create req = createRequest();
        req.setBusinessType("NOT_A_TYPE");

        BusinessException ex = assertThrows(BusinessException.class, () -> service.create(req, 100L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).insert(any(TechWorkOrder.class));
    }

    @Test
    @DisplayName("创建：生产管理类新业务类型（MES 诊断等）可通过校验并落库")
    void createAcceptsManufacturingBusinessTypes() {
        for (String code : List.of("MES_DIAGNOSIS", "PRODUCTION_PLANNING", "QUALITY_TRACEABILITY",
                "EQUIPMENT_OEE", "SUPPLY_CHAIN_COLLAB", "CARBON_CBAM")) {
            mapper = mock(TechWorkOrderMapper.class);
            service = new TechWorkOrderService(mapper, attachments, publisher, userMapper, expertMapper,
                    merchantMapper, enterpriseMapper, roleMapper);
            when(mapper.insert(any(TechWorkOrder.class))).thenReturn(1);
            TechWorkOrderRequests.Create req = createRequest();
            req.setBusinessType(" " + code.toLowerCase() + " ");

            service.create(req, 100L);

            ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
            verify(mapper).insert(captor.capture());
            assertEquals(code, captor.getValue().getBusinessType());
        }
    }

    @Test
    @DisplayName("派单：CAS 成功写入服务商、陪跑人、派单人和时间，并通知三方")
    void dispatchSucceedsAndNotifiesCustomerProviderEscort() {
        TechWorkOrder initial = publishedOrder();
        TechWorkOrder dispatched = publishedOrder();
        dispatched.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        when(mapper.selectById(1L)).thenReturn(initial, dispatched);
        when(userMapper.selectById(200L)).thenReturn(user(200L, "服务商甲", 4L));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "陪跑乙", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "服务商甲")));
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        TechWorkOrder result = service.dispatch(1L, dispatchRequest(200L, 300L), 9L);

        assertEquals(TechWorkOrderService.STATUS_DISPATCHED, result.getStatus());
        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals(TechWorkOrderService.STATUS_DISPATCHED, captor.getValue().getStatus());
        assertEquals(200L, captor.getValue().getProviderUserId());
        assertEquals("服务商甲", captor.getValue().getProviderName());
        assertEquals(300L, captor.getValue().getEscortUserId());
        assertEquals("陪跑乙", captor.getValue().getEscortName());
        assertEquals(9L, captor.getValue().getDispatchedBy());
        assertTrue(captor.getValue().getDispatchedAt() != null);
        verify(publisher, org.mockito.Mockito.times(3)).publishEvent(any(TechSideEffectEvent.class));
    }

    @Test
    @DisplayName("派单：不能把工单派给提交客户")
    void dispatchRejectsSelfProvider() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(userMapper.selectById(100L)).thenReturn(user(100L, "客户本人", 1L));

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.dispatch(1L, dispatchRequest(100L, 300L), 9L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("派单：陪跑人必须是平台运营角色")
    void dispatchRejectsNonOperatorEscort() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(userMapper.selectById(200L)).thenReturn(user(200L, "服务商甲", 4L));
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "服务商甲")));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "财务", 8L));

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.dispatch(1L, dispatchRequest(200L, 300L), 9L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("派单：用户存在但既非启用专家也非已审核商户必须拒绝")
    void dispatchRejectsNonExpertProvider() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(userMapper.selectById(200L)).thenReturn(user(200L, "普通用户", 1L));
        when(expertMapper.selectList(any())).thenReturn(List.of());
        when(merchantMapper.selectList(any())).thenReturn(List.of());

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.dispatch(1L, dispatchRequest(200L, 300L), 9L));
        assertEquals(400, ex.getCode());
        assertTrue(ex.getMessage().contains("启用中的技术专家或已审核商户"));
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("派单：已审核商户可作为服务商，名称取企业名")
    void dispatchAllowsApprovedMerchantProvider() {
        TechWorkOrder initial = publishedOrder();
        TechWorkOrder dispatched = publishedOrder();
        dispatched.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        when(mapper.selectById(1L)).thenReturn(initial, dispatched);
        when(userMapper.selectById(200L)).thenReturn(user(200L, "商户负责人", 2L));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "陪跑乙", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of());
        when(merchantMapper.selectList(any())).thenReturn(List.of(merchant(500L, 200L, 600L)));
        Enterprise enterprise = enterprise(600L, "审核通过的企业");
        when(enterpriseMapper.selectById(600L)).thenReturn(enterprise);
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        service.dispatch(1L, dispatchRequest(200L, 300L), 9L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals(200L, captor.getValue().getProviderUserId());
        assertEquals("审核通过的企业", captor.getValue().getProviderName());
    }

    @Test
    @DisplayName("派单：服务商与陪跑人不能是同一人")
    void dispatchRejectsSameProviderAndEscort() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(userMapper.selectById(200L)).thenReturn(user(200L, "服务商甲", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "服务商甲")));

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.dispatch(1L, dispatchRequest(200L, 200L), 9L));
        assertEquals(400, ex.getCode());
        verify(mapper, never()).update(any(TechWorkOrder.class), any());
    }

    @Test
    @DisplayName("派单：忽略请求体自报名称，服务端只取专家名与用户昵称")
    void dispatchIgnoresForgedNames() {
        TechWorkOrder initial = publishedOrder();
        TechWorkOrder dispatched = publishedOrder();
        dispatched.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        when(mapper.selectById(1L)).thenReturn(initial, dispatched);
        when(userMapper.selectById(200L)).thenReturn(user(200L, "真实用户昵称", 4L));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "真实陪跑昵称", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "真实专家名")));
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);
        TechWorkOrderRequests.Dispatch body = dispatchRequest(200L, 300L);
        body.setProviderName("伪造服务商");
        body.setEscortName("伪造陪跑人");

        service.dispatch(1L, body, 9L);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals("真实专家名", captor.getValue().getProviderName());
        assertEquals("真实陪跑昵称", captor.getValue().getEscortName());
    }

    @Test
    @DisplayName("派单：CAS 影响 0 行说明状态已变化，必须 409")
    void dispatchFailsWhenCasMisses() {
        when(mapper.selectById(1L)).thenReturn(publishedOrder());
        when(userMapper.selectById(200L)).thenReturn(user(200L, "服务商甲", 4L));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "陪跑乙", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "服务商甲")));
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(0);

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.dispatch(1L, dispatchRequest(200L, 300L), 9L));
        assertEquals(409, ex.getCode());
    }

    @Test
    @DisplayName("推进：DISPATCHED 可以进入 IN_PROGRESS，不能跳过状态")
    void advanceAllowsDispatchedToInProgress() {
        TechWorkOrder dispatched = publishedOrder();
        dispatched.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        when(mapper.selectById(1L)).thenReturn(dispatched);
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        service.advance(1L, TechWorkOrderService.STATUS_IN_PROGRESS);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals(TechWorkOrderService.STATUS_IN_PROGRESS, captor.getValue().getStatus());
        assertTrue(captor.getValue().getStartedAt() != null, "开始对接时间用于绩效口径");
    }

    @Test
    @DisplayName("推进：IN_PROGRESS → ACCEPTED 记录验收时间")
    void advanceRecordsAcceptedAt() {
        TechWorkOrder inProgress = publishedOrder();
        inProgress.setStatus(TechWorkOrderService.STATUS_IN_PROGRESS);
        when(mapper.selectById(1L)).thenReturn(inProgress);
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        service.advance(1L, TechWorkOrderService.STATUS_ACCEPTED);

        ArgumentCaptor<TechWorkOrder> captor = ArgumentCaptor.forClass(TechWorkOrder.class);
        verify(mapper).update(captor.capture(), any());
        assertEquals(TechWorkOrderService.STATUS_ACCEPTED, captor.getValue().getStatus());
        assertTrue(captor.getValue().getAcceptedAt() != null, "验收完成时间用于绩效口径");
    }

    @Test
    @DisplayName("派单选项：businessType 匹配优先，其次未配置画像，再次不匹配；并返回画像字段")
    void dispatchOptionsRanksMatchingProvidersFirst() {
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "专家甲")));
        Merchant matching = merchant(500L, 400L, 600L);
        matching.setServiceBusinessTypes("AUTOMATION");
        matching.setServiceTags("自动化集成");
        matching.setSlaResponseHours(2);
        matching.setSlaOnsiteHours(24);
        matching.setSlaAcceptanceDays(7);
        matching.setServiceRating(new BigDecimal("4.80"));
        matching.setCaseCount(6);
        Merchant unconfigured = merchant(501L, 401L, 600L);
        Merchant mismatch = merchant(502L, 402L, 600L);
        mismatch.setServiceBusinessTypes("LINE_RETROFIT");
        mismatch.setServiceRating(new BigDecimal("5.00"));
        mismatch.setSlaResponseHours(1);
        when(merchantMapper.selectList(any())).thenReturn(List.of(matching, unconfigured, mismatch));
        when(enterpriseMapper.selectBatchIds(any())).thenReturn(List.of(enterprise(600L, "服务商")));

        Map<String, Object> options = service.dispatchOptions("AUTOMATION");

        List<?> providers = (List<?>) options.get("providers");
        assertEquals(List.of(400L, 200L, 401L, 402L),
                providers.stream().map(p -> ((Map<?, ?>) p).get("userId")).toList());
        Map<?, ?> match = (Map<?, ?>) providers.get(0);
        assertEquals("AUTOMATION", options.get("businessType"));
        assertEquals(List.of("AUTOMATION"), match.get("serviceBusinessTypes"));
        assertEquals(List.of("自动化集成"), match.get("serviceTags"));
        assertEquals(6, match.get("caseCount"));
        assertEquals(true, match.get("profileConfigured"));
        assertEquals(true, match.get("businessTypeMatched"));
        Map<?, ?> sla = (Map<?, ?>) match.get("sla");
        assertEquals(2, sla.get("responseHours"));
        assertEquals(24, sla.get("onsiteHours"));
        assertEquals(7, sla.get("acceptanceDays"));
        assertFalse(match.containsKey("phone"));
        assertFalse(match.containsKey("address"));
    }

    @Test
    @DisplayName("派单：商户画像未覆盖工单业务类型时返回提示但不阻断")
    void dispatchReturnsProfileWarningOnTypeMismatch() {
        TechWorkOrder initial = publishedOrder();
        initial.setBusinessType("AUTOMATION");
        TechWorkOrder dispatched = publishedOrder();
        dispatched.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        when(mapper.selectById(1L)).thenReturn(initial, dispatched);
        when(userMapper.selectById(200L)).thenReturn(user(200L, "商户负责人", 2L));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "陪跑乙", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of());
        Merchant merchant = merchant(500L, 200L, 600L);
        merchant.setServiceBusinessTypes("LINE_RETROFIT");
        when(merchantMapper.selectList(any())).thenReturn(List.of(merchant));
        when(enterpriseMapper.selectById(600L)).thenReturn(enterprise(600L, "审核通过的企业"));
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        TechWorkOrder result = service.dispatch(1L, dispatchRequest(200L, 300L), 9L);

        assertTrue(result.getServiceProfileWarning().contains("未覆盖工单业务类型"));
        verify(publisher, org.mockito.Mockito.times(3)).publishEvent(any(TechSideEffectEvent.class));
    }

    @Test
    @DisplayName("派单：服务商未配置画像时允许并返回标注")
    void dispatchReturnsUnconfiguredProfileWarning() {
        TechWorkOrder initial = publishedOrder();
        TechWorkOrder dispatched = publishedOrder();
        dispatched.setStatus(TechWorkOrderService.STATUS_DISPATCHED);
        when(mapper.selectById(1L)).thenReturn(initial, dispatched);
        when(userMapper.selectById(200L)).thenReturn(user(200L, "服务商甲", 4L));
        when(userMapper.selectById(300L)).thenReturn(user(300L, "陪跑乙", 7L));
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "服务商甲")));
        when(mapper.update(any(TechWorkOrder.class), any())).thenReturn(1);

        TechWorkOrder result = service.dispatch(1L, dispatchRequest(200L, 300L), 9L);

        assertTrue(result.getServiceProfileWarning().contains("未配置服务画像"));
    }

    @Test
    @DisplayName("派单选项：服务商来自启用专家，陪跑人只返回运营字段，不含手机号")
    void dispatchOptionsReturnsActiveProvidersAndEscortRoles() {
        when(expertMapper.selectList(any())).thenReturn(List.of(expert(200L, "服务商甲")));
        when(merchantMapper.selectList(any())).thenReturn(List.of(merchant(500L, 400L, 600L)));
        Enterprise enterprise = enterprise(600L, "审核商户");
        when(enterpriseMapper.selectBatchIds(any())).thenReturn(List.of(enterprise));
        User escort = user(300L, "陪跑乙", 7L);
        when(userMapper.selectList(any())).thenReturn(List.of(escort));
        Role role = new Role();
        role.setRoleId(7L);
        role.setRoleCode("support");
        role.setRoleName("客服运营");
        when(roleMapper.selectList(any())).thenReturn(List.of(role));

        Map<String, Object> options = service.dispatchOptions();

        assertEquals(2, ((List<?>) options.get("providers")).size());
        assertEquals(1, ((List<?>) options.get("escorts")).size());
        Map<?, ?> expertProvider = (Map<?, ?>) ((List<?>) options.get("providers")).get(0);
        Map<?, ?> merchantProvider = (Map<?, ?>) ((List<?>) options.get("providers")).get(1);
        Map<?, ?> escortView = (Map<?, ?>) ((List<?>) options.get("escorts")).get(0);
        assertEquals(200L, expertProvider.get("userId"));
        assertEquals("服务商甲", expertProvider.get("name"));
        assertEquals("EXPERT", expertProvider.get("source"));
        assertEquals(400L, merchantProvider.get("userId"));
        assertEquals("审核商户", merchantProvider.get("name"));
        assertEquals("MERCHANT", merchantProvider.get("source"));
        assertEquals("support", escortView.get("roleCode"));
        assertFalse(merchantProvider.containsKey("phone"));
        assertFalse(merchantProvider.containsKey("address"));
    }

    private static TechWorkOrderRequests.Create createRequest() {
        TechWorkOrderRequests.Create req = new TechWorkOrderRequests.Create();
        req.setCompanyName("测试公司");
        req.setContactName("张三");
        req.setContactPhone("13900000001");
        req.setAddress("重庆市渝北区测试路 1 号");
        req.setDemand("产线节拍偏低");
        req.setBusinessType("LINE_RETROFIT");
        return req;
    }

    private static TechWorkOrderRequests.Dispatch dispatchRequest(Long providerUserId, Long escortUserId) {
        TechWorkOrderRequests.Dispatch req = new TechWorkOrderRequests.Dispatch();
        req.setProviderUserId(providerUserId);
        req.setEscortUserId(escortUserId);
        req.setDispatchNote("按业务类型综合匹配");
        return req;
    }

    private static User user(Long userId, String nickname, Long roleId) {
        User user = new User();
        user.setUserId(userId);
        user.setNickname(nickname);
        user.setRoleId(roleId);
        return user;
    }

    private static TechExpert expert(Long userId, String name) {
        TechExpert expert = new TechExpert();
        expert.setUserId(userId);
        expert.setName(name);
        expert.setOrganization("测试服务商");
        expert.setDomains("自动化");
        expert.setStatus(1);
        return expert;
    }

    private static Merchant merchant(Long merId, Long userId, Long entId) {
        Merchant merchant = new Merchant();
        merchant.setMerId(merId);
        merchant.setUserId(userId);
        merchant.setEntId(entId);
        merchant.setReviewStatus(1);
        return merchant;
    }

    private static Enterprise enterprise(Long entId, String name) {
        Enterprise enterprise = new Enterprise();
        enterprise.setEntId(entId);
        enterprise.setName(name);
        return enterprise;
    }
}
