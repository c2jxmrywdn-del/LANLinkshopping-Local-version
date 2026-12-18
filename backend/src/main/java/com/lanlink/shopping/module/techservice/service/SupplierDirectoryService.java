package com.lanlink.shopping.module.techservice.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.entity.Enterprise;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.module.techservice.domain.SupplierServiceProfile;
import com.lanlink.shopping.module.techservice.domain.TechWorkOrderBusinessType;
import com.lanlink.shopping.module.techservice.dto.SupplierProfileRequest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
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
 * 服务商目录 2.0：已审核商户作为产线升级服务商，提供公开目录、运营画像维护与履约绩效。
 *
 * <p>安全边界：所有查询只选择非敏感列，输出只通过显式 Map 字段投影；
 * 手机号、地址、证件、银行账号等 PII 绝不进入本服务的 SELECT 或响应。
 */
@Service
public class SupplierDirectoryService {

    private static final String SAFE_MERCHANT_COLUMNS = String.join(", ",
            "mer_id", "ent_id", "user_id", "reg_type", "review_status", "exit_status",
            "service_business_types", "service_tags",
            "sla_response_hours", "sla_onsite_hours", "sla_acceptance_days",
            "service_rating", "case_count");

    private static final String PERFORMANCE_SQL = """
            SELECT COUNT(*) AS dispatched_count,
                   COALESCE(SUM(CASE WHEN status = 'ACCEPTED' THEN 1 ELSE 0 END), 0) AS completed_count,
                   AVG(CASE WHEN started_at IS NOT NULL AND dispatched_at IS NOT NULL
                            THEN TIMESTAMPDIFF(MINUTE, dispatched_at, started_at) END) AS avg_start_minutes,
                   AVG(CASE WHEN accepted_at IS NOT NULL AND dispatched_at IS NOT NULL
                            THEN TIMESTAMPDIFF(MINUTE, dispatched_at, accepted_at) END) AS avg_complete_minutes
              FROM t_tech_work_order
             WHERE deleted = 0 AND provider_user_id = ? AND dispatched_at IS NOT NULL
            """;

    private final MerchantMapper merchantMapper;
    private final EnterpriseMapper enterpriseMapper;
    private final JdbcTemplate jdbcTemplate;

    public SupplierDirectoryService(MerchantMapper merchantMapper,
                                    EnterpriseMapper enterpriseMapper,
                                    JdbcTemplate jdbcTemplate) {
        this.merchantMapper = merchantMapper;
        this.enterpriseMapper = enterpriseMapper;
        this.jdbcTemplate = jdbcTemplate;
    }

    /** 公开目录：仅已审核且未关闭商户；最小字段，不含联系方式。 */
    public List<Map<String, Object>> publicList() {
        List<Merchant> merchants = safeMerchants();
        Map<Long, Enterprise> enterprises = enterpriseIndex(merchants);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Merchant merchant : merchants) {
            if (!"approved".equals(statusOf(merchant))) continue;
            out.add(publicView(merchant, enterpriseName(enterprises, merchant.getEntId())));
        }
        out.sort(Comparator
                .comparing((Map<String, Object> view) -> list(view.get("serviceBusinessTypes")).isEmpty())
                .thenComparing((Map<String, Object> view) -> rating(view.get("serviceRating")),
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing((Map<String, Object> view) -> number(view.get("slaResponseHours")),
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(view -> number(view.get("merId")), Comparator.nullsLast(Comparator.naturalOrder())));
        return out;
    }

    /** 运营目录：支持关键字、业务类型、状态过滤；含履约绩效。 */
    public List<Map<String, Object>> adminList(String keyword, String businessType, String status) {
        String type = normalizeFilterBusinessType(businessType);
        String statusFilter = normalizeStatusFilter(status);
        String kw = StringUtils.hasText(keyword) ? keyword.trim().toLowerCase(Locale.ROOT) : "";
        List<Merchant> merchants = safeMerchants();
        Map<Long, Enterprise> enterprises = enterpriseIndex(merchants);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Merchant merchant : merchants) {
            String merchantStatus = statusOf(merchant);
            if (statusFilter != null && !statusFilter.equals(merchantStatus)) continue;
            List<String> types = SupplierServiceProfile.parseBusinessTypes(merchant.getServiceBusinessTypes());
            if (type != null && !types.contains(type)) continue;
            String name = enterpriseName(enterprises, merchant.getEntId());
            if (!kw.isEmpty() && !keywordMatches(kw, name, merchant, types)) continue;
            out.add(adminView(merchant, name));
        }
        out.sort(Comparator
                .comparing((Map<String, Object> view) -> list(view.get("serviceBusinessTypes")).isEmpty())
                .thenComparing((Map<String, Object> view) -> rating(view.get("serviceRating")),
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(view -> number(view.get("merId")), Comparator.nullsLast(Comparator.naturalOrder())));
        return out;
    }

    /** 运营端更新服务画像：全量替换；非法业务类型/数值范围返回 400。 */
    @Transactional
    public Map<String, Object> updateProfile(Long merId, SupplierProfileRequest req) {
        Merchant merchant = requireSafeMerchant(merId);
        List<String> types = normalizeTypes(req.getServiceBusinessTypes());
        List<String> tags = normalizeTags(req.getServiceTags());
        validateSla(req.getSlaResponseHours(), 720, "响应 SLA");
        validateSla(req.getSlaOnsiteHours(), 720, "到场 SLA");
        validateSla(req.getSlaAcceptanceDays(), 365, "验收周期");
        BigDecimal rating = normalizeRating(req.getServiceRating());
        int caseCount = req.getCaseCount() == null ? 0 : req.getCaseCount();
        if (caseCount < 0 || caseCount > 100000) {
            throw new BusinessException(400, "案例数需在 0–100000 之间");
        }

        String businessTypesText = SupplierServiceProfile.joinBusinessTypes(types);
        String tagsText = SupplierServiceProfile.joinTags(tags);
        UpdateWrapper<Merchant> update = new UpdateWrapper<Merchant>()
                .eq("mer_id", merId)
                .set("service_business_types", businessTypesText)
                .set("service_tags", tagsText)
                .set("sla_response_hours", req.getSlaResponseHours())
                .set("sla_onsite_hours", req.getSlaOnsiteHours())
                .set("sla_acceptance_days", req.getSlaAcceptanceDays())
                .set("service_rating", rating)
                .set("case_count", caseCount);
        merchantMapper.update(null, update);

        merchant.setServiceBusinessTypes(businessTypesText);
        merchant.setServiceTags(tagsText);
        merchant.setSlaResponseHours(req.getSlaResponseHours());
        merchant.setSlaOnsiteHours(req.getSlaOnsiteHours());
        merchant.setSlaAcceptanceDays(req.getSlaAcceptanceDays());
        merchant.setServiceRating(rating);
        merchant.setCaseCount(caseCount);
        return adminView(merchant, enterpriseName(merchant.getEntId()));
    }

    private List<Merchant> safeMerchants() {
        return merchantMapper.selectList(new QueryWrapper<Merchant>().select(SAFE_MERCHANT_COLUMNS));
    }

    private Merchant requireSafeMerchant(Long merId) {
        Merchant merchant = merchantMapper.selectOne(new QueryWrapper<Merchant>()
                .select(SAFE_MERCHANT_COLUMNS)
                .eq("mer_id", merId));
        if (merchant == null) throw new BusinessException(404, "商户不存在");
        return merchant;
    }

    private Map<Long, Enterprise> enterpriseIndex(List<Merchant> merchants) {
        List<Long> entIds = merchants.stream().map(Merchant::getEntId).filter(Objects::nonNull).distinct().toList();
        Map<Long, Enterprise> map = new LinkedHashMap<>();
        if (entIds.isEmpty()) return map;
        for (Enterprise enterprise : enterpriseMapper.selectBatchIds(entIds)) {
            map.put(enterprise.getEntId(), enterprise);
        }
        return map;
    }

    private String enterpriseName(Long entId) {
        if (entId == null) return "商户服务商";
        Enterprise enterprise = enterpriseMapper.selectById(entId);
        return enterprise != null && StringUtils.hasText(enterprise.getName())
                ? enterprise.getName().trim() : "商户服务商";
    }

    private static String enterpriseName(Map<Long, Enterprise> enterprises, Long entId) {
        Enterprise enterprise = entId == null ? null : enterprises.get(entId);
        return enterprise != null && StringUtils.hasText(enterprise.getName())
                ? enterprise.getName().trim() : "商户服务商";
    }

    private Map<String, Object> publicView(Merchant merchant, String enterpriseName) {
        List<String> types = SupplierServiceProfile.parseBusinessTypes(merchant.getServiceBusinessTypes());
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("merId", merchant.getMerId());
        view.put("enterpriseName", enterpriseName);
        // 现有 t_merchant / t_enterprise 无独立行业字段：保留键位但不虚构行业
        view.put("industry", null);
        view.put("serviceBusinessTypes", types);
        view.put("serviceTags", SupplierServiceProfile.parseTags(merchant.getServiceTags()));
        view.put("slaResponseHours", merchant.getSlaResponseHours());
        view.put("slaOnsiteHours", merchant.getSlaOnsiteHours());
        view.put("slaAcceptanceDays", merchant.getSlaAcceptanceDays());
        view.put("serviceRating", defaultRating(merchant.getServiceRating()));
        view.put("caseCount", merchant.getCaseCount() == null ? 0 : merchant.getCaseCount());
        return view;
    }

    private Map<String, Object> adminView(Merchant merchant, String enterpriseName) {
        List<String> types = SupplierServiceProfile.parseBusinessTypes(merchant.getServiceBusinessTypes());
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("merId", merchant.getMerId());
        view.put("enterpriseName", enterpriseName);
        view.put("industry", null);
        view.put("userId", merchant.getUserId());
        view.put("reviewStatus", merchant.getReviewStatus());
        view.put("exitStatus", merchant.getExitStatus());
        view.put("status", statusOf(merchant));
        view.put("serviceBusinessTypes", types);
        view.put("serviceTags", SupplierServiceProfile.parseTags(merchant.getServiceTags()));
        view.put("slaResponseHours", merchant.getSlaResponseHours());
        view.put("slaOnsiteHours", merchant.getSlaOnsiteHours());
        view.put("slaAcceptanceDays", merchant.getSlaAcceptanceDays());
        view.put("serviceRating", defaultRating(merchant.getServiceRating()));
        view.put("caseCount", merchant.getCaseCount() == null ? 0 : merchant.getCaseCount());
        view.put("profileConfigured", SupplierServiceProfile.configured(types));
        view.putAll(performance(merchant.getUserId()));
        return view;
    }

    /** 履约绩效口径：只统计平台派单（provider_user_id + dispatched_at）的有效工单。 */
    private Map<String, Object> performance(Long userId) {
        Map<String, Object> out = new LinkedHashMap<>();
        long dispatched = 0;
        long completed = 0;
        Double avgStartHours = null;
        Double avgCompleteHours = null;
        if (userId != null) {
            Map<String, Object> row = null;
            try {
                row = jdbcTemplate.queryForMap(PERFORMANCE_SQL, userId);
            } catch (DataAccessException ignored) {
                // 绩效不可用不阻断目录；返回零值并在前端显示 —
            }
            dispatched = longValue(row, "dispatched_count");
            completed = longValue(row, "completed_count");
            avgStartHours = hours(row, "avg_start_minutes");
            avgCompleteHours = hours(row, "avg_complete_minutes");
        }
        double acceptanceRate = dispatched == 0 ? 0d
                : Math.round(completed * 1000.0 / dispatched) / 10.0;
        out.put("dispatchedCount", dispatched);
        out.put("completedCount", completed);
        out.put("acceptanceRate", acceptanceRate);
        out.put("avgDispatchToStartHours", avgStartHours);
        out.put("avgDispatchToCompleteHours", avgCompleteHours);
        out.put("hasPerformance", dispatched > 0);
        return out;
    }

    private static long longValue(Map<String, Object> row, String key) {
        Object value = find(row, key);
        return value instanceof Number number ? number.longValue() : 0L;
    }

    private static Double hours(Map<String, Object> row, String key) {
        Object value = find(row, key);
        if (!(value instanceof Number number)) return null;
        double hours = number.doubleValue() / 60.0;
        return Math.round(hours * 10.0) / 10.0;
    }

    private static Object find(Map<String, Object> row, String key) {
        if (row == null) return null;
        if (row.containsKey(key)) return row.get(key);
        for (Map.Entry<String, Object> entry : row.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(key)) return entry.getValue();
        }
        return null;
    }

    private static BigDecimal defaultRating(BigDecimal rating) {
        return rating == null ? new BigDecimal("5.00") : rating;
    }

    private static BigDecimal normalizeRating(BigDecimal rating) {
        if (rating == null) return new BigDecimal("5.00");
        if (rating.compareTo(BigDecimal.ZERO) < 0 || rating.compareTo(new BigDecimal("5.00")) > 0) {
            throw new BusinessException(400, "服务评分需在 0–5 之间");
        }
        return rating.setScale(2, RoundingMode.HALF_UP);
    }

    private static void validateSla(Integer value, int max, String label) {
        if (value == null) return;
        if (value < 0 || value > max) {
            throw new BusinessException(400, label + "需在 0–" + max + " 之间");
        }
    }

    private static List<String> normalizeTypes(List<String> raw) {
        try {
            return SupplierServiceProfile.normalizeBusinessTypes(raw);
        } catch (IllegalArgumentException ex) {
            throw new BusinessException(400, ex.getMessage());
        }
    }

    private static List<String> normalizeTags(List<String> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        Set<String> tags = new LinkedHashSet<>();
        for (String part : raw) {
            String tag = part == null ? "" : part.trim();
            if (tag.isEmpty()) continue;
            if (tag.length() > 20) throw new BusinessException(400, "单个服务标签不能超过 20 个字符");
            tags.add(tag);
        }
        if (tags.size() > 8) throw new BusinessException(400, "服务标签最多 8 个");
        String joined = String.join(",", tags);
        if (joined.length() > 255) throw new BusinessException(400, "服务标签总长度不能超过 255 个字符");
        return List.copyOf(tags);
    }

    private static String normalizeFilterBusinessType(String raw) {
        if (!StringUtils.hasText(raw)) return null;
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (!TechWorkOrderBusinessType.isValid(code)) {
            throw new BusinessException(400, "请选择有效的业务类型");
        }
        return code;
    }

    private static String normalizeStatusFilter(String raw) {
        if (!StringUtils.hasText(raw) || "ALL".equalsIgnoreCase(raw.trim())) return null;
        String status = raw.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("approved", "pending", "rejected", "closed").contains(status)) {
            throw new BusinessException(400, "请选择有效的商户状态");
        }
        return status;
    }

    private static String statusOf(Merchant merchant) {
        if ("CLOSED".equals(merchant.getExitStatus())) return "closed";
        Integer reviewStatus = merchant.getReviewStatus();
        if (reviewStatus == null) return "unknown";
        return switch (reviewStatus) {
            case 0 -> "pending";
            case 1 -> "approved";
            case 2 -> "rejected";
            default -> "unknown";
        };
    }

    private static boolean keywordMatches(String keyword, String name, Merchant merchant, List<String> types) {
        StringBuilder haystack = new StringBuilder();
        if (name != null) haystack.append(name.toLowerCase(Locale.ROOT));
        for (String tag : SupplierServiceProfile.parseTags(merchant.getServiceTags())) {
            haystack.append(' ').append(tag.toLowerCase(Locale.ROOT));
        }
        for (String type : types) {
            haystack.append(' ').append(type.toLowerCase(Locale.ROOT))
                    .append(' ').append(TechWorkOrderBusinessType.labelOf(type).toLowerCase(Locale.ROOT));
        }
        return haystack.toString().contains(keyword);
    }

    private static List<?> list(Object value) {
        return value instanceof List<?> items ? items : List.of();
    }

    private static Integer number(Object value) {
        return value instanceof Number number ? number.intValue() : null;
    }

    private static BigDecimal rating(Object value) {
        return value instanceof BigDecimal decimal ? decimal : null;
    }
}
