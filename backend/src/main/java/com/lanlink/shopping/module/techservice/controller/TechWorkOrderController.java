package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.common.R;
import com.lanlink.shopping.common.UserIdentity;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.module.attachment.service.AttachmentBizType;
import com.lanlink.shopping.module.attachment.service.AttachmentService;
import com.lanlink.shopping.module.attachment.service.AttachmentView;
import com.lanlink.shopping.module.techservice.domain.TechNoGenerator;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrderNote;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderNoteService;
import com.lanlink.shopping.module.techservice.service.TechWorkOrderService;
import com.lanlink.shopping.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 技术解决方案服务工单（客户侧 + 专人侧）。
 *
 * <p>权限口径：
 * <ul>
 *   <li>提交 / 我的工单 / 撤回：仅登录用户本人；</li>
 *   <li>抢单：平台运营人员（admin:all），工单进入对接池后可见；</li>
 *   <li>查看单个工单：工单所有者、接单人、管理员，三者之一。</li>
 * </ul>
 * 工单含客户手机号与地址，列表接口对非所有者一律脱敏。
 */
@RestController
@RequestMapping("/tech/work-orders")
public class TechWorkOrderController {

    private final TechWorkOrderService workOrders;
    private final TechWorkOrderNoteService notes;
    private final AttachmentService attachments;
    private final AuditService auditService;
    private final boolean legacyClaimEnabled;

    public TechWorkOrderController(TechWorkOrderService workOrders,
                                   TechWorkOrderNoteService notes,
                                   AttachmentService attachments,
                                   AuditService auditService,
                                   @Value("${lanlink.tech.work-order.legacy-claim-enabled:false}")
                                   boolean legacyClaimEnabled) {
        this.workOrders = workOrders;
        this.notes = notes;
        this.attachments = attachments;
        this.auditService = auditService;
        this.legacyClaimEnabled = legacyClaimEnabled;
    }

    /** 提交工单。 */
    @PostMapping
    public R<Map<String, Object>> create(@Valid @RequestBody TechWorkOrderRequests.Create body,
                                         HttpServletRequest request) {
        Long userId = requireLogin(request);
        // 提交主体只限普通用户与商户：平台运营不作为需求方提交工单，
        // 运营的职责是审核发布与指派，避免自己发单自己抢单。
        UserIdentity identity = UserContext.identity(request);
        // 白名单而非黑名单：只有普通用户/VIP/商户是需求方。
        // 平台运营与三类业务账号（平台专家、技术经纪人、业务专员）都是服务方，
        // 新加角色默认落在白名单外，避免以后新增身份时又漏挡一次。
        if (identity != UserIdentity.BUYER && identity != UserIdentity.VIP
                && identity != UserIdentity.MERCHANT) {
            throw new BusinessException(403, "仅普通用户与商户可提交服务工单");
        }
        TechWorkOrder order = workOrders.create(body, userId);
        auditService.record(userId, "TECH_WORK_ORDER_CREATE", "提交服务工单 " + order.getOrderNo(), request);
        return R.ok(Map.of("orderNo", order.getOrderNo(), "orderId", order.getOrderId()));
    }

    /** 我的工单。 */
    @GetMapping("/mine")
    public R<List<Map<String, Object>>> mine(@RequestParam(value = "status", required = false) String status,
                                             HttpServletRequest request) {
        Long userId = requireLogin(request);
        boolean admin = UserContext.identity(request).has("admin:all");
        return R.ok(workOrders.listMine(userId, status).stream()
                // 我的工单：本人查看自己的单，联系方式应完整展示，否则用户无法核对填错没有
                .map(o -> toView(o, userId, admin, true)).toList());
    }

    /** 单个工单详情（含附件）。 */
    @GetMapping("/{orderId}")
    public R<Map<String, Object>> detail(@PathVariable("orderId") Long orderId, HttpServletRequest request) {
        Long userId = requireLogin(request);
        boolean admin = UserContext.identity(request).has("admin:all");
        TechWorkOrder order = workOrders.requireVisible(orderId, userId, admin);
        Map<String, Object> view = toView(order, userId, admin, true);
        // 能走到这里说明调用方是工单所有者、接单人或管理员（requireVisible 已校验），
        // 因此按业务对象取全部已绑定材料：接单人不是上传人，但必须能看到客户传的现场照片。
        view.put("attachments", attachments.listBoundOf(AttachmentBizType.TECH_WORK_ORDER, orderId));
        return R.ok(view);
    }

    /** 按工单号查看详情。消息和成功页只有工单号，没有内部 ID。 */
    @GetMapping("/by-no/{orderNo}")
    public R<Map<String, Object>> detailByNo(@PathVariable("orderNo") String orderNo, HttpServletRequest request) {
        requireLogin(request);
        TechWorkOrder found = workOrders.requireByNo(orderNo);
        return detail(found.getOrderId(), request);
    }

    /** 工单沟通记录。所有者、接单人、管理员看到同一条时间线。 */
    @GetMapping("/{orderId}/notes")
    public R<List<Map<String, Object>>> noteList(@PathVariable("orderId") Long orderId, HttpServletRequest request) {
        Long userId = requireLogin(request);
        boolean admin = UserContext.identity(request).has("admin:all");
        workOrders.requireVisible(orderId, userId, admin);
        return R.ok(notes.list(orderId).stream().map(n -> toNote(n, userId)).toList());
    }

    /** 在工单上留下一条沟通。对方会收到站内消息。 */
    @PostMapping("/{orderId}/notes")
    public R<Map<String, Object>> addNote(@PathVariable("orderId") Long orderId,
                                          @Valid @RequestBody TechWorkOrderRequests.Note body,
                                          HttpServletRequest request) {
        Long userId = requireLogin(request);
        boolean admin = UserContext.identity(request).has("admin:all");
        TechWorkOrder order = workOrders.requireVisible(orderId, userId, admin);
        TechWorkOrderNote note = notes.add(order, userId, senderName(request), body.getContent());
        return R.ok(toNote(note, userId));
    }

    /** 撤回工单。 */
    @PostMapping("/{orderId}/cancel")
    public R<Void> cancel(@PathVariable("orderId") Long orderId, HttpServletRequest request) {
        Long userId = requireLogin(request);
        TechWorkOrder order = workOrders.cancel(orderId, userId);
        auditService.record(userId, "TECH_WORK_ORDER_CANCEL", "撤回服务工单 " + order.getOrderNo(), request);
        return R.ok();
    }

    /** 抢单池：旧路径默认关闭，新流程统一由平台派单。 */
    @GetMapping("/claimable")
    public R<List<Map<String, Object>>> claimable(HttpServletRequest request) {
        Long userId = requireLogin(request);
        if (!legacyClaimEnabled) {
            throw new BusinessException(403, "旧抢单池已关闭，请使用平台派单");
        }
        UserIdentity identity = UserContext.identity(request);
        boolean admin = identity == UserIdentity.ADMIN;
        if (!isServiceSide(identity)) {
            throw new BusinessException(403, "仅平台服务方可访问抢单池");
        }
        return R.ok(workOrders.listClaimable().stream()
                .map(o -> toView(o, userId, admin, false)).toList());
    }

    /** 专人抢单（旧路径，默认关闭）。 */
    @PostMapping("/{orderId}/claim")
    public R<Map<String, Object>> claim(@PathVariable("orderId") Long orderId,
                                        @RequestBody(required = false) TechWorkOrderRequests.Claim body,
                                        HttpServletRequest request) {
        Long userId = requireLogin(request);
        if (!legacyClaimEnabled) {
            throw new BusinessException(410, "旧抢单路径已关闭，请使用平台派单");
        }
        UserIdentity identity = UserContext.identity(request);
        boolean admin = identity == UserIdentity.ADMIN;
        if (!isServiceSide(identity)) {
            throw new BusinessException(403, "仅平台服务方可抢单");
        }
        // 接单人一律取当前登录人：客户端传来的 assigneeUserId 不可信，
        // 否则管理员可以把单子挂到任意用户头上，责任归属与绩效统计都会失真。
        TechWorkOrderRequests.Claim fixed = new TechWorkOrderRequests.Claim();
        fixed.setAssigneeUserId(userId);
        fixed.setAssigneeName(resolveAssigneeName(body, request));
        TechWorkOrder order = workOrders.claim(orderId, fixed);
        auditService.record(userId, "TECH_WORK_ORDER_CLAIM", "接单 " + order.getOrderNo(), request);
        return R.ok(toView(order, userId, admin, true));
    }

    /** 接单人姓名兜底取值：优先用请求体，其次用登录账号昵称。 */
    private String resolveAssigneeName(TechWorkOrderRequests.Claim body, HttpServletRequest request) {
        // 姓名以登录账号为准：接单人是被审计追踪的责任人，
        // 允许客户端自报姓名等于允许冒名展示。
        String nickname = com.lanlink.shopping.config.UserContext.current(request).getNickname();
        if (nickname != null && !nickname.isBlank()) {
            return nickname.trim();
        }
        if (body != null && body.getAssigneeName() != null && !body.getAssigneeName().isBlank()) {
            return body.getAssigneeName().trim();
        }
        return "平台专人";
    }

    /** 我接的工单。 */
    @GetMapping("/assigned")
    public R<List<Map<String, Object>>> assigned(HttpServletRequest request) {
        Long userId = requireLogin(request);
        boolean admin = UserContext.identity(request).has("admin:all");
        return R.ok(workOrders.listByAssignee(userId).stream()
                // 我接的单：接单人需要完整联系方式才能按客户选择的方式对接
                .map(o -> toView(o, userId, admin, true)).toList());
    }

    private Map<String, Object> toNote(TechWorkOrderNote note, Long viewerId) {
        Map<String, Object> view = new java.util.LinkedHashMap<>();
        view.put("noteId", note.getNoteId());
        view.put("senderUserId", note.getSenderUserId());
        view.put("senderName", note.getSenderName());
        view.put("content", note.getContent());
        view.put("mine", java.util.Objects.equals(note.getSenderUserId(), viewerId));
        view.put("createTime", note.getCreateTime());
        return view;
    }

    private String senderName(HttpServletRequest request) {
        User user = UserContext.current(request);
        if (user != null && user.getNickname() != null && !user.getNickname().isBlank()) {
            return user.getNickname().trim();
        }
        return "用户";
    }

    private Long requireLogin(HttpServletRequest request) {
        Long userId = UserContext.currentUserId(request);
        if (userId == null) {
            throw new BusinessException(401, "请先登录");
        }
        return userId;
    }

    /**
     * 产线工单的可接单身份：平台运营 + 业务专员。
     *
     * <p>工单面向客户产线问题，只有负责客户对接的业务专员（及运营兜底）能抢单与提供服务。
     * 平台专家只做方案评估、技术经纪人只做技术服务板块的撮合，二者都不进产线工单抢单池。
     * 普通用户、商户是需求方，同样不能进。
     */
    private boolean isServiceSide(UserIdentity identity) {
        return identity == UserIdentity.ADMIN
                || identity == UserIdentity.BUSINESS_STAFF;
    }

    /**
     * 输出视图。手机号默认脱敏；只有工单所有者本人、接单人或管理员在详情里看到完整号码。
     */
    private Map<String, Object> toView(TechWorkOrder order, Long viewerId, boolean admin, boolean fullContact) {
        boolean owner = java.util.Objects.equals(order.getUserId(), viewerId);
        boolean assignee = java.util.Objects.equals(order.getAssigneeUserId(), viewerId);
        boolean provider = java.util.Objects.equals(order.getProviderUserId(), viewerId);
        boolean escort = java.util.Objects.equals(order.getEscortUserId(), viewerId);
        boolean canSeeFull = fullContact && (owner || assignee || provider || escort || admin);
        Map<String, Object> view = new java.util.LinkedHashMap<>();
        view.put("orderId", order.getOrderId());
        view.put("orderNo", order.getOrderNo());
        view.put("companyName", order.getCompanyName());
        view.put("contactName", order.getContactName());
        view.put("contactPhone", canSeeFull ? order.getContactPhone() : mask(order.getContactPhone()));
        view.put("contactEmail", canSeeFull ? order.getContactEmail() : maskEmail(order.getContactEmail()));
        view.put("address", canSeeFull ? order.getAddress() : maskAddress(order.getAddress()));
        view.put("demand", order.getDemand());
        view.put("budget", order.getBudget());
        String businessType = order.getBusinessType() == null ? "OTHER" : order.getBusinessType();
        view.put("businessType", businessType);
        view.put("businessTypeLabel", com.lanlink.shopping.module.techservice.domain.TechWorkOrderBusinessType.labelOf(businessType));
        view.put("status", order.getStatus());
        view.put("statusLabel", TechWorkOrderService.statusLabel(order.getStatus()));
        view.put("assigneeName", order.getAssigneeName());
        boolean legacyClaimed = order.getProviderUserId() == null && order.getAssigneeUserId() != null;
        view.put("providerUserId", legacyClaimed ? order.getAssigneeUserId() : order.getProviderUserId());
        view.put("providerName", legacyClaimed ? order.getAssigneeName() : order.getProviderName());
        view.put("escortUserId", order.getEscortUserId());
        view.put("escortName", order.getEscortName());
        view.put("dispatchedAt", order.getDispatchedAt());
        view.put("dispatchNote", order.getDispatchNote());
        view.put("claimedAt", order.getClaimedAt());
        view.put("publishNote", order.getPublishNote());
        view.put("publishedAt", order.getPublishedAt());
        view.put("contactChannels", order.getContactChannels());
        view.put("createTime", order.getCreateTime());
        view.put("mine", owner);
        return view;
    }

    private String mask(String phone) {
        if (phone == null || phone.length() < 7) {
            return phone;
        }
        return phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4);
    }

    private String maskEmail(String email) {
        if (email == null || !email.contains("@")) {
            return email;
        }
        int at = email.indexOf('@');
        String local = email.substring(0, at);
        String head = local.length() <= 2 ? local.substring(0, 1) : local.substring(0, 2);
        return head + "***" + email.substring(at);
    }

    private String maskAddress(String address) {
        if (address == null || address.length() <= 12) {
            return address;
        }
        return address.substring(0, 9) + "···";
    }
}
