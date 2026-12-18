package com.lanlink.shopping.module.techservice.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.entity.Enterprise;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.entity.Role;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.RoleMapper;
import com.lanlink.shopping.mapper.UserMapper;
import com.lanlink.shopping.module.attachment.service.AttachmentBizType;
import com.lanlink.shopping.module.attachment.service.AttachmentService;
import com.lanlink.shopping.module.techservice.domain.SupplierServiceProfile;
import com.lanlink.shopping.module.techservice.domain.TechNoGenerator;
import com.lanlink.shopping.module.techservice.domain.TechWorkOrderBusinessType;
import com.lanlink.shopping.module.techservice.dto.TechWorkOrderRequests;
import com.lanlink.shopping.module.techservice.entity.TechExpert;
import com.lanlink.shopping.module.techservice.entity.TechWorkOrder;
import com.lanlink.shopping.module.techservice.event.TechSideEffectEvent;
import com.lanlink.shopping.module.techservice.mapper.TechExpertMapper;
import com.lanlink.shopping.module.techservice.mapper.TechWorkOrderMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * 产线升级服务工单：提交 → 后台发布/派单 → 服务商与陪跑人对接 → 验收。
 *
 * <p>派单的并发安全：用「带状态条件的 UPDATE」做 CAS——
 * {@code UPDATE ... SET provider=?, escort=? WHERE order_id=? AND status IN ('SUBMITTED','PUBLISHED')}。
 * 影响行数为 0 说明状态已变，直接回滚并报错，不加锁也不靠先查后写。
 */
@Service
public class TechWorkOrderService {

    private static final Logger log = LoggerFactory.getLogger(TechWorkOrderService.class);

    public static final String STATUS_SUBMITTED = "SUBMITTED";
    public static final String STATUS_PUBLISHED = "PUBLISHED";
    public static final String STATUS_CLAIMED = "CLAIMED";
    public static final String STATUS_DISPATCHED = "DISPATCHED";
    public static final String STATUS_IN_PROGRESS = "IN_PROGRESS";
    public static final String STATUS_ACCEPTED = "ACCEPTED";
    public static final String STATUS_CANCELLED = "CANCELLED";

    /** 允许客户选择的对接方式；写入前过滤非法值，避免把任意字符串落库 */
    private static final Set<String> ALLOWED_CHANNELS = Set.of("PHONE", "EMAIL", "MESSAGE");

    /** 陪跑人角色：管理员/业务专员/客服运营/技服运营；不含财务与审核运营。 */
    private static final Set<Long> ESCORT_ROLE_IDS = Set.of(3L, 6L, 7L, 10L);

    private final TechWorkOrderMapper workOrderMapper;
    private final AttachmentService attachments;
    private final ApplicationEventPublisher eventPublisher;
    private final UserMapper userMapper;
    private final TechExpertMapper techExpertMapper;
    private final MerchantMapper merchantMapper;
    private final EnterpriseMapper enterpriseMapper;
    private final RoleMapper roleMapper;

    public TechWorkOrderService(TechWorkOrderMapper workOrderMapper,
                                AttachmentService attachments,
                                ApplicationEventPublisher eventPublisher,
                                UserMapper userMapper,
                                TechExpertMapper techExpertMapper,
                                MerchantMapper merchantMapper,
                                EnterpriseMapper enterpriseMapper,
                                RoleMapper roleMapper) {
        this.workOrderMapper = workOrderMapper;
        this.attachments = attachments;
        this.eventPublisher = eventPublisher;
        this.userMapper = userMapper;
        this.techExpertMapper = techExpertMapper;
        this.merchantMapper = merchantMapper;
        this.enterpriseMapper = enterpriseMapper;
        this.roleMapper = roleMapper;
    }

    /** 客户提交工单。附件在此之前已通过 /attachment/upload 上传，这里只做绑定。 */
    @Transactional
    public TechWorkOrder create(TechWorkOrderRequests.Create req, Long userId) {
        TechWorkOrder order = new TechWorkOrder();
        order.setOrderNo(TechNoGenerator.next("WO"));
        order.setUserId(userId);
        order.setCompanyName(req.getCompanyName().trim());
        order.setContactName(req.getContactName().trim());
        order.setContactPhone(req.getContactPhone().trim());
        order.setContactEmail(StringUtils.hasText(req.getContactEmail()) ? req.getContactEmail().trim() : null);
        order.setAddress(req.getAddress().trim());
        order.setDemand(req.getDemand().trim());
        order.setBudget(req.getBudget());
        order.setBusinessType(normalizeBusinessType(req.getBusinessType()));
        order.setStatus(STATUS_SUBMITTED);
        order.setContactChannels(normalizeChannels(req.getContactChannels()));
        workOrderMapper.insert(order);

        // 绑定附件：单号必须属于当前用户，绑定后归属落到工单
        if (req.getAttachmentNos() != null && !req.getAttachmentNos().isEmpty()) {
            for (String no : new LinkedHashSet<>(req.getAttachmentNos())) {
                if (!StringUtils.hasText(no)) {
                    continue;
                }
                attachments.bind(no, AttachmentBizType.TECH_WORK_ORDER, order.getOrderId(), userId, false);
            }
        }

        notify(userId, "工单已提交", "您的服务工单 " + order.getOrderNo() + " 已提交，平台审核发布后将有专人对接",
                order.getOrderNo());
        return order;
    }

    /** 后台发布：工单进入抢单池。 */
    @Transactional
    public TechWorkOrder publish(Long orderId, TechWorkOrderRequests.Publish req, Long adminId) {
        TechWorkOrder order = require(orderId);
        if (!STATUS_SUBMITTED.equals(order.getStatus())) {
            throw new BusinessException(400, "只有待发布的工单可以发布，当前状态：" + statusLabel(order.getStatus()));
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_PUBLISHED);
        patch.setPublishNote(StringUtils.hasText(req.getPublishNote()) ? req.getPublishNote().trim() : null);
        patch.setPublishedBy(adminId);
        patch.setPublishedAt(LocalDateTime.now());
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .eq(TechWorkOrder::getStatus, STATUS_SUBMITTED));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        notify(order.getUserId(), "工单已发布", "您的服务工单 " + order.getOrderNo()
                + " 已进入对接池，专人接单后会通过您选择的方式联系您", order.getOrderNo());
        return require(orderId);
    }

    /** 专人抢单：同一工单只允许一人成功。 */
    @Transactional
    public TechWorkOrder claim(Long orderId, TechWorkOrderRequests.Claim req) {
        TechWorkOrder order = require(orderId);
        if (!STATUS_PUBLISHED.equals(order.getStatus())) {
            throw new BusinessException(409, "该工单已被接单或尚未发布，当前状态：" + statusLabel(order.getStatus()));
        }
        // 防自接自单：工单提交者不能接自己的单
        if (Objects.equals(order.getUserId(), req.getAssigneeUserId())) {
            throw new BusinessException(403, "不能接自己提交的工单");
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_CLAIMED);
        patch.setAssigneeUserId(req.getAssigneeUserId());
        patch.setAssigneeName(req.getAssigneeName().trim());
        patch.setClaimedAt(LocalDateTime.now());
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .eq(TechWorkOrder::getStatus, STATUS_PUBLISHED));
        if (updated == 0) {
            // 并发下另一个专人抢先，CAS 失败
            throw new BusinessException(409, "手慢了，该工单已被其他专人接单");
        }
        notify(order.getUserId(), "专人已接单", "您的服务工单 " + order.getOrderNo() + " 已由 "
                + req.getAssigneeName().trim() + " 接单，将按您选择的方式与您联系", order.getOrderNo());
        notify(req.getAssigneeUserId(), "接单成功", "您已接下服务工单 " + order.getOrderNo()
                + "，请联系客户 " + order.getContactName() + "（" + maskPhone(order.getContactPhone()) + "）", order.getOrderNo());
        return require(orderId);
    }

    /** 平台派单：从 SUBMITTED/PUBLISHED 一次性写入服务商与陪跑人，CAS 防止并发覆盖。 */
    @Transactional
    public TechWorkOrder dispatch(Long orderId, TechWorkOrderRequests.Dispatch req, Long adminId) {
        TechWorkOrder order = require(orderId);
        if (!STATUS_SUBMITTED.equals(order.getStatus()) && !STATUS_PUBLISHED.equals(order.getStatus())) {
            throw new BusinessException(409, "只有待发布或待接单的工单可以派单，当前状态：" + statusLabel(order.getStatus()));
        }
        User provider = userMapper.selectById(req.getProviderUserId());
        if (provider == null) {
            throw new BusinessException(400, "服务商用户不存在");
        }
        if (Objects.equals(req.getProviderUserId(), order.getUserId())) {
            throw new BusinessException(400, "服务商不能是提交工单的客户");
        }
        TechExpert providerExpert = activeExpert(req.getProviderUserId());
        Merchant providerMerchant = providerExpert == null ? activeMerchant(req.getProviderUserId()) : null;
        if (providerExpert == null && providerMerchant == null) {
            throw new BusinessException(400, "服务商必须是启用中的技术专家或已审核商户");
        }
        User escort = userMapper.selectById(req.getEscortUserId());
        if (escort == null) {
            throw new BusinessException(400, "陪跑人用户不存在");
        }
        if (!ESCORT_ROLE_IDS.contains(escort.getRoleId())) {
            throw new BusinessException(400, "陪跑人必须是平台运营人员");
        }
        if (Objects.equals(req.getProviderUserId(), req.getEscortUserId())) {
            throw new BusinessException(400, "服务商和陪跑人不能是同一人");
        }

        // 名称只取服务端可信来源：专家档案名 / 商户企业名，忽略请求体自报名称。
        String providerName = providerExpert != null
                ? fitName(providerExpert.getName(), "服务商")
                : fitName(enterpriseName(providerMerchant.getEntId()), "商户服务商");
        String escortName = fitName(escort.getNickname(), "平台运营");
        String note = StringUtils.hasText(req.getDispatchNote()) ? req.getDispatchNote().trim() : null;
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_DISPATCHED);
        patch.setProviderUserId(req.getProviderUserId());
        patch.setProviderName(providerName);
        patch.setEscortUserId(req.getEscortUserId());
        patch.setEscortName(escortName);
        patch.setDispatchedBy(adminId);
        patch.setDispatchedAt(LocalDateTime.now());
        patch.setDispatchNote(note);
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .in(TechWorkOrder::getStatus, STATUS_SUBMITTED, STATUS_PUBLISHED));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        notify(order.getUserId(), "平台已派单", "您的服务工单 " + order.getOrderNo()
                + " 已安排服务商 " + providerName + "，陪跑人 " + escortName + " 将与您联系", order.getOrderNo());
        notify(req.getProviderUserId(), "收到新工单派单", "平台已将服务工单 " + order.getOrderNo()
                + " 派给您，请及时联系客户 " + order.getContactName() + "（" + maskPhone(order.getContactPhone()) + "）",
                order.getOrderNo());
        notify(req.getEscortUserId(), "收到陪跑任务", "您已成为服务工单 " + order.getOrderNo()
                + " 的陪跑人，请跟进服务商与客户对接", order.getOrderNo());
        TechWorkOrder result = require(orderId);
        result.setServiceProfileWarning(providerProfileWarning(providerMerchant, order.getBusinessType()));
        return result;
    }

    /** 服务画像未配置时允许派单并提示；配置了但不覆盖工单业务类型时提示确认。 */
    private String providerProfileWarning(Merchant merchant, String businessType) {
        if (merchant == null) {
            return "技术专家未配置服务画像，本次按允许处理";
        }
        List<String> types = SupplierServiceProfile.parseBusinessTypes(merchant.getServiceBusinessTypes());
        if (!SupplierServiceProfile.configured(types)) {
            return "服务商未配置服务画像，本次按允许处理";
        }
        String type = StringUtils.hasText(businessType)
                ? businessType.trim().toUpperCase(Locale.ROOT) : TechWorkOrderBusinessType.OTHER.name();
        return types.contains(type) ? null : "服务商服务类型未覆盖工单业务类型，请确认后跟进";
    }

    /** 派单选项：启用中的专家/服务商，以及平台运营陪跑人；不返回手机号。 */
    public Map<String, Object> dispatchOptions() {
        return dispatchOptions(null);
    }

    /**
     * 派单选项（服务商目录 2.0）：
     * businessType 仅用于匹配排序（已配置且覆盖 > 未配置画像 > 已配置不覆盖），再做评分/响应 SLA 排序。
     */
    public Map<String, Object> dispatchOptions(String businessType) {
        String filterType = normalizeOptionalBusinessType(businessType);
        List<TechExpert> experts = techExpertMapper.selectList(Wrappers.<TechExpert>lambdaQuery()
                .eq(TechExpert::getStatus, 1)
                .isNotNull(TechExpert::getUserId)
                .orderByDesc(TechExpert::getSort)
                .orderByDesc(TechExpert::getServiceCount));
        Map<Long, Map<String, Object>> providersById = new LinkedHashMap<>();
        for (TechExpert expert : experts) {
            if (expert.getUserId() == null || providersById.containsKey(expert.getUserId())) continue;
            Map<String, Object> provider = new LinkedHashMap<>();
            provider.put("userId", expert.getUserId());
            provider.put("name", expert.getName());
            provider.put("organization", expert.getOrganization());
            provider.put("domains", expert.getDomains());
            provider.put("source", "EXPERT");
            provider.put("serviceBusinessTypes", List.of());
            provider.put("serviceTags", List.of());
            provider.put("sla", sla(null, null, null));
            provider.put("rating", null);
            provider.put("caseCount", 0);
            provider.put("profileConfigured", false);
            provider.put("businessTypeMatched", null);
            providersById.put(expert.getUserId(), provider);
        }

        // 已审核且未关闭的商户也作为服务商来源；只取安全列，不读取手机号/地址等敏感列。
        List<Merchant> merchants = merchantMapper.selectList(new QueryWrapper<Merchant>()
                .select("mer_id", "ent_id", "user_id", "service_business_types", "service_tags",
                        "sla_response_hours", "sla_onsite_hours", "sla_acceptance_days",
                        "service_rating", "case_count")
                .eq("review_status", 1)
                .isNotNull("user_id")
                .and(w -> w.isNull("exit_status").or().ne("exit_status", "CLOSED"))
                .orderByDesc("mer_id"));
        if (!merchants.isEmpty()) {
            List<Long> entIds = merchants.stream().map(Merchant::getEntId).filter(Objects::nonNull).distinct().toList();
            Map<Long, Enterprise> enterprises = new LinkedHashMap<>();
            if (!entIds.isEmpty()) {
                for (Enterprise enterprise : enterpriseMapper.selectBatchIds(entIds)) {
                    enterprises.put(enterprise.getEntId(), enterprise);
                }
            }
            for (Merchant merchant : merchants) {
                if (merchant.getUserId() == null || providersById.containsKey(merchant.getUserId())) continue;
                Enterprise enterprise = enterprises.get(merchant.getEntId());
                String name = enterprise != null && StringUtils.hasText(enterprise.getName())
                        ? enterprise.getName().trim() : "商户服务商";
                List<String> types = SupplierServiceProfile.parseBusinessTypes(merchant.getServiceBusinessTypes());
                boolean configured = SupplierServiceProfile.configured(types);
                Map<String, Object> provider = new LinkedHashMap<>();
                provider.put("userId", merchant.getUserId());
                provider.put("name", name);
                provider.put("organization", null);
                provider.put("domains", null);
                provider.put("source", "MERCHANT");
                provider.put("serviceBusinessTypes", types);
                provider.put("serviceTags", SupplierServiceProfile.parseTags(merchant.getServiceTags()));
                provider.put("sla", sla(merchant.getSlaResponseHours(), merchant.getSlaOnsiteHours(),
                        merchant.getSlaAcceptanceDays()));
                provider.put("rating", merchant.getServiceRating());
                provider.put("caseCount", merchant.getCaseCount() == null ? 0 : merchant.getCaseCount());
                provider.put("profileConfigured", configured);
                provider.put("businessTypeMatched", filterType == null || !configured
                        ? null : types.contains(filterType));
                providersById.put(merchant.getUserId(), provider);
            }
        }

        List<User> escortUsers = userMapper.selectList(Wrappers.<User>lambdaQuery()
                .in(User::getRoleId, ESCORT_ROLE_IDS)
                .orderByAsc(User::getUserId));
        Map<Long, Role> roles = new LinkedHashMap<>();
        if (!escortUsers.isEmpty()) {
            roleMapper.selectList(Wrappers.<Role>lambdaQuery().in(Role::getRoleId, ESCORT_ROLE_IDS))
                    .forEach(role -> roles.put(role.getRoleId(), role));
        }
        List<Map<String, Object>> escorts = new ArrayList<>();
        for (User user : escortUsers) {
            Role role = roles.get(user.getRoleId());
            Map<String, Object> escort = new LinkedHashMap<>();
            escort.put("userId", user.getUserId());
            escort.put("nickname", user.getNickname());
            escort.put("roleCode", role == null ? null : role.getRoleCode());
            escort.put("roleName", role == null ? null : role.getRoleName());
            escorts.add(escort);
        }
        List<Map<String, Object>> providers = new ArrayList<>(providersById.values());
        providers.sort(providerComparator(filterType));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("businessType", filterType);
        out.put("providers", providers);
        out.put("escorts", escorts);
        return out;
    }

    private static Comparator<Map<String, Object>> providerComparator(String businessType) {
        return Comparator
                .comparingInt((Map<String, Object> provider) -> providerRank(provider, businessType))
                .thenComparing((Map<String, Object> provider) -> (BigDecimal) provider.get("rating"),
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing((Map<String, Object> provider) -> slaResponseHours(provider),
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing((Map<String, Object> provider) -> (Long) provider.get("userId"),
                        Comparator.nullsLast(Comparator.naturalOrder()));
    }

    /** 0=已配置且覆盖，1=未配置画像（默认允许），2=已配置但不覆盖。 */
    private static int providerRank(Map<String, Object> provider, String businessType) {
        if (businessType == null) return 1;
        if (Boolean.TRUE.equals(provider.get("businessTypeMatched"))) return 0;
        return Boolean.TRUE.equals(provider.get("profileConfigured")) ? 2 : 1;
    }

    @SuppressWarnings("unchecked")
    private static Integer slaResponseHours(Map<String, Object> provider) {
        Object sla = provider.get("sla");
        return sla instanceof Map<?, ?> map && map.get("responseHours") instanceof Number number
                ? number.intValue() : null;
    }

    private static Map<String, Object> sla(Integer responseHours, Integer onsiteHours, Integer acceptanceDays) {
        Map<String, Object> sla = new LinkedHashMap<>();
        sla.put("responseHours", responseHours);
        sla.put("onsiteHours", onsiteHours);
        sla.put("acceptanceDays", acceptanceDays);
        return sla;
    }

    private static String normalizeOptionalBusinessType(String raw) {
        if (!StringUtils.hasText(raw)) return null;
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (!TechWorkOrderBusinessType.isValid(code)) {
            throw new BusinessException(400, "请选择有效的业务类型");
        }
        return code;
    }

    /** 推进状态：DISPATCHED/CLAIMED → IN_PROGRESS → ACCEPTED。 */
    @Transactional
    public TechWorkOrder advance(Long orderId, String targetStatus) {
        TechWorkOrder order = require(orderId);
        String current = order.getStatus();
        boolean allowed = ((STATUS_CLAIMED.equals(current) || STATUS_DISPATCHED.equals(current))
                && STATUS_IN_PROGRESS.equals(targetStatus))
                || (STATUS_IN_PROGRESS.equals(current) && STATUS_ACCEPTED.equals(targetStatus));
        if (!allowed) {
            throw new BusinessException(400, "状态不允许从 " + statusLabel(current) + " 变更为 " + statusLabel(targetStatus));
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(targetStatus);
        LocalDateTime now = LocalDateTime.now();
        if (STATUS_IN_PROGRESS.equals(targetStatus)) {
            patch.setStartedAt(now);
        } else if (STATUS_ACCEPTED.equals(targetStatus)) {
            patch.setAcceptedAt(now);
        }
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .eq(TechWorkOrder::getStatus, current));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        if (STATUS_ACCEPTED.equals(targetStatus)) {
            notify(order.getUserId(), "服务已完成", "服务工单 " + order.getOrderNo()
                    + " 已确认完成如需继续跟进，可提交新的工单", order.getOrderNo());
        }
        return require(orderId);
    }

    /** 客户撤回：仅在未被接单前允许。 */
    @Transactional
    public TechWorkOrder cancel(Long orderId, Long userId) {
        TechWorkOrder order = require(orderId);
        if (!Objects.equals(order.getUserId(), userId)) {
            throw new BusinessException(403, "只能撤回自己的工单");
        }
        if (!STATUS_SUBMITTED.equals(order.getStatus()) && !STATUS_PUBLISHED.equals(order.getStatus())) {
            throw new BusinessException(400, "工单已被接单，无法撤回，请联系对接专人");
        }
        TechWorkOrder patch = new TechWorkOrder();
        patch.setStatus(STATUS_CANCELLED);
        int updated = workOrderMapper.update(patch, Wrappers.<TechWorkOrder>lambdaUpdate()
                .eq(TechWorkOrder::getOrderId, orderId)
                .in(TechWorkOrder::getStatus, STATUS_SUBMITTED, STATUS_PUBLISHED));
        if (updated == 0) {
            throw new BusinessException(409, "工单状态已变化，请刷新后重试");
        }
        return require(orderId);
    }

    public TechWorkOrder require(Long orderId) {
        TechWorkOrder order = workOrderMapper.selectById(orderId);
        if (order == null) {
            throw new BusinessException(404, "工单不存在");
        }
        return order;
    }

    /** 按工单号读取。工单号是消息和成功页上用户能看到的编号。 */
    public TechWorkOrder requireByNo(String orderNo) {
        TechWorkOrder order = workOrderMapper.selectOne(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getOrderNo, orderNo));
        if (order == null) {
            throw new BusinessException(404, "工单不存在");
        }
        return order;
    }

    /** 我的工单列表（按状态过滤，可选）。 */
    public List<TechWorkOrder> listMine(Long userId, String status) {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getUserId, userId)
                .eq(StringUtils.hasText(status), TechWorkOrder::getStatus, status)
                .orderByDesc(TechWorkOrder::getCreateTime));
    }

    /** 抢单池：后台发布且尚未被接的工单。 */
    public List<TechWorkOrder> listClaimable() {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(TechWorkOrder::getStatus, STATUS_PUBLISHED)
                .orderByDesc(TechWorkOrder::getPublishedAt));
    }

    /** 我参与/接手的工单：兼容旧 CLAIMED 的 assignee 与新派单的 provider/escort。 */
    public List<TechWorkOrder> listByAssignee(Long assigneeUserId) {
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .and(w -> w.eq(TechWorkOrder::getAssigneeUserId, assigneeUserId)
                        .or().eq(TechWorkOrder::getProviderUserId, assigneeUserId)
                        .or().eq(TechWorkOrder::getEscortUserId, assigneeUserId))
                .orderByDesc(TechWorkOrder::getCreateTime));
    }

    /** 运营后台全量列表。 */
    public List<TechWorkOrder> listAll(String status) {
        return listAll(status, null);
    }

    /** 运营后台全量列表，支持业务类型与状态过滤。 */
    public List<TechWorkOrder> listAll(String status, String businessType) {
        String type = StringUtils.hasText(businessType) ? normalizeBusinessType(businessType) : null;
        return workOrderMapper.selectList(Wrappers.<TechWorkOrder>lambdaQuery()
                .eq(StringUtils.hasText(status), TechWorkOrder::getStatus, status)
                .eq(type != null, TechWorkOrder::getBusinessType, type)
                .orderByDesc(TechWorkOrder::getCreateTime));
    }

    /** 读取单个工单并做归属校验：所有者、旧接单人、服务商、陪跑人、管理员可见。 */
    public TechWorkOrder requireVisible(Long orderId, Long userId, boolean admin) {
        TechWorkOrder order = require(orderId);
        boolean owner = Objects.equals(order.getUserId(), userId);
        boolean assignee = Objects.equals(order.getAssigneeUserId(), userId);
        boolean provider = Objects.equals(order.getProviderUserId(), userId);
        boolean escort = Objects.equals(order.getEscortUserId(), userId);
        if (!owner && !assignee && !provider && !escort && !admin) {
            throw new BusinessException(403, "无权查看该工单");
        }
        return order;
    }

    private String normalizeBusinessType(String raw) {
        if (!StringUtils.hasText(raw)) return TechWorkOrderBusinessType.OTHER.name();
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (!TechWorkOrderBusinessType.isValid(code)) {
            throw new BusinessException(400, "请选择有效的业务类型");
        }
        return code;
    }

    private TechExpert activeExpert(Long userId) {
        List<TechExpert> experts = techExpertMapper.selectList(Wrappers.<TechExpert>lambdaQuery()
                .eq(TechExpert::getUserId, userId)
                .eq(TechExpert::getStatus, 1)
                .orderByDesc(TechExpert::getSort));
        return experts.isEmpty() ? null : experts.get(0);
    }

    private Merchant activeMerchant(Long userId) {
        List<Merchant> merchants = merchantMapper.selectList(new QueryWrapper<Merchant>()
                .select("mer_id", "ent_id", "user_id", "service_business_types", "service_tags",
                        "sla_response_hours", "sla_onsite_hours", "sla_acceptance_days",
                        "service_rating", "case_count")
                .eq("user_id", userId)
                .eq("review_status", 1)
                .and(w -> w.isNull("exit_status").or().ne("exit_status", "CLOSED"))
                .orderByDesc("mer_id")
                .last("LIMIT 1"));
        return merchants.isEmpty() ? null : merchants.get(0);
    }

    private String enterpriseName(Long entId) {
        if (entId == null) return null;
        Enterprise enterprise = enterpriseMapper.selectById(entId);
        return enterprise == null ? null : enterprise.getName();
    }

    private String fitName(String value, String fallback) {
        String name = StringUtils.hasText(value) ? value.trim() : fallback;
        return name.length() > 60 ? name.substring(0, 60) : name;
    }

    private String normalizeChannels(List<String> channels) {
        if (channels == null || channels.isEmpty()) {
            return "MESSAGE";
        }
        LinkedHashSet<String> picked = new LinkedHashSet<>();
        for (String ch : channels) {
            if (StringUtils.hasText(ch) && ALLOWED_CHANNELS.contains(ch.trim().toUpperCase())) {
                picked.add(ch.trim().toUpperCase());
            }
        }
        return picked.isEmpty() ? "MESSAGE" : String.join(",", picked);
    }

    private void notify(Long userId, String title, String content, String relatedNo) {
        if (userId == null) {
            return;
        }
        try {
            eventPublisher.publishEvent(new TechSideEffectEvent(userId, title, content, relatedNo));
        } catch (RuntimeException e) {
            // 通知失败不回滚主流程：工单状态已经正确落库
            log.warn("[work-order] 站内消息发送失败 userId={} relatedNo={}", userId, relatedNo, e);
        }
    }

    private String maskPhone(String phone) {
        if (phone == null || phone.length() < 7) {
            return phone;
        }
        return phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4);
    }

    public static String statusLabel(String status) {
        if (status == null) {
            return "未知";
        }
        return switch (status) {
            case STATUS_SUBMITTED -> "已提交";
            case STATUS_PUBLISHED -> "待接单";
            case STATUS_CLAIMED -> "已接单";
            case STATUS_DISPATCHED -> "平台已派单";
            case STATUS_IN_PROGRESS -> "对接中";
            case STATUS_ACCEPTED -> "已完成";
            case STATUS_CANCELLED -> "已撤回";
            default -> status;
        };
    }
}
