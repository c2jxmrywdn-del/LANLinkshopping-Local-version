package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.common.R;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.integration.security.RequirePerm;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import com.lanlink.shopping.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 产线升级服务工单运营后台：全量查看、业务类型/状态筛选、平台派单、推进状态。
 *
 * <p>三重约束与模块内其它后台接口一致：登录 + {@code @RequirePerm("techservice:manage")} + CSRF。
 */
@RestController
@RequestMapping("/admin/tech-service/work-orders")
public class TechWorkOrderAdminController {

    private final TechWorkOrderService workOrders;
    private final AuditService auditService;

    public TechWorkOrderAdminController(TechWorkOrderService workOrders, AuditService auditService) {
        this.workOrders = workOrders;
        this.auditService = auditService;
    }

    @GetMapping
    @RequirePerm("techservice:manage")
    public R<List<Map<String, Object>>> list(@RequestParam(value = "status", required = false) String status,
                                             @RequestParam(value = "businessType", required = false) String businessType) {
        return R.ok(workOrders.listAll(status, businessType).stream().map(this::toView).toList());
    }

    @GetMapping("/dispatch-options")
    @RequirePerm("techservice:manage")
    public R<Map<String, Object>> dispatchOptions(
            @RequestParam(value = "businessType", required = false) String businessType) {
        return R.ok(workOrders.dispatchOptions(businessType));
    }

    @GetMapping("/{orderId}")
    @RequirePerm("techservice:manage")
    public R<Map<String, Object>> detail(@PathVariable("orderId") Long orderId) {
        return R.ok(toView(workOrders.require(orderId)));
    }

    /** 发布到抢单池。 */
    @PostMapping("/{orderId}/publish")
    @RequirePerm("techservice:manage")
    public R<Map<String, Object>> publish(@PathVariable("orderId") Long orderId,
                                          @Valid @RequestBody TechWorkOrderRequests.Publish body,
                                          HttpServletRequest request) {
        Long adminId = UserContext.currentUserId(request);
        TechWorkOrder order = workOrders.publish(orderId, body, adminId);
        auditService.record(adminId, "TECH_WORK_ORDER_PUBLISH", "发布服务工单 " + order.getOrderNo(), request);
        return R.ok(toView(order));
    }

    /** 平台派单：服务商 + 陪跑人。 */
    @PostMapping("/{orderId}/dispatch")
    @RequirePerm("techservice:manage")
    public R<Map<String, Object>> dispatch(@PathVariable("orderId") Long orderId,
                                           @Valid @RequestBody TechWorkOrderRequests.Dispatch body,
                                           HttpServletRequest request) {
        Long adminId = UserContext.currentUserId(request);
        TechWorkOrder order = workOrders.dispatch(orderId, body, adminId);
        auditService.record(adminId, "TECH_WORK_ORDER_DISPATCH",
                "派单服务工单 " + order.getOrderNo() + "：服务商 " + order.getProviderName()
                        + " / 陪跑人 " + order.getEscortName(), request);
        return R.ok(toView(order));
    }

    /** 推进状态：对接中 / 已完成。 */
    @PostMapping("/{orderId}/advance")
    @RequirePerm("techservice:manage")
    public R<Map<String, Object>> advance(@PathVariable("orderId") Long orderId,
                                          @RequestBody Map<String, String> body,
                                          HttpServletRequest request) {
        Long adminId = UserContext.currentUserId(request);
        String target = body == null ? null : body.get("status");
        if (target == null || target.isBlank()) {
            throw new BusinessException(400, "请指定目标状态");
        }
        TechWorkOrder order = workOrders.advance(orderId, target.trim().toUpperCase());
        auditService.record(adminId, "TECH_WORK_ORDER_ADVANCE",
                "推进服务工单 " + order.getOrderNo() + " → " + order.getStatus(), request);
        return R.ok(toView(order));
    }

    private Map<String, Object> toView(TechWorkOrder order) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("orderId", order.getOrderId());
        view.put("orderNo", order.getOrderNo());
        view.put("companyName", order.getCompanyName());
        view.put("contactName", order.getContactName());
        view.put("contactPhone", order.getContactPhone());
        view.put("contactEmail", order.getContactEmail());
        view.put("address", order.getAddress());
        view.put("demand", order.getDemand());
        view.put("budget", order.getBudget());
        String businessType = order.getBusinessType() == null ? "OTHER" : order.getBusinessType();
        view.put("businessType", businessType);
        view.put("businessTypeLabel", com.lanlink.shopping.module.techservice.domain.TechWorkOrderBusinessType.labelOf(businessType));
        view.put("status", order.getStatus());
        view.put("statusLabel", TechWorkOrderService.statusLabel(order.getStatus()));
        view.put("assigneeUserId", order.getAssigneeUserId());
        view.put("assigneeName", order.getAssigneeName());
        view.put("claimedAt", order.getClaimedAt());
        // 历史 CLAIMED 数据只有 assignee；展示层按 provider 兜底，不迁移旧数据
        boolean legacyClaimed = order.getProviderUserId() == null && order.getAssigneeUserId() != null;
        view.put("providerUserId", legacyClaimed ? order.getAssigneeUserId() : order.getProviderUserId());
        view.put("providerName", legacyClaimed ? order.getAssigneeName() : order.getProviderName());
        view.put("escortUserId", order.getEscortUserId());
        view.put("escortName", order.getEscortName());
        view.put("dispatchedBy", order.getDispatchedBy());
        view.put("dispatchedAt", order.getDispatchedAt());
        view.put("dispatchNote", order.getDispatchNote());
        view.put("startedAt", order.getStartedAt());
        view.put("acceptedAt", order.getAcceptedAt());
        view.put("serviceProfileWarning", order.getServiceProfileWarning());
        view.put("publishNote", order.getPublishNote());
        view.put("publishedAt", order.getPublishedAt());
        view.put("contactChannels", order.getContactChannels());
        view.put("userId", order.getUserId());
        view.put("createTime", order.getCreateTime());
        return view;
    }
}
