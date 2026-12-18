package com.lanlink.shopping.module.techservice.domain;

import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 服务商画像的存储编解码：service_business_types / service_tags 为逗号分隔字符串。
 *
 * <p>只做解析、去重、规范化，不读取任何商户敏感字段。
 */
public final class SupplierServiceProfile {

    private SupplierServiceProfile() {
    }

    /** 解析业务类型：忽略空值、未知编码与重复项，按枚举声明顺序稳定输出。 */
    public static List<String> parseBusinessTypes(String raw) {
        Set<String> selected = new LinkedHashSet<>();
        if (StringUtils.hasText(raw)) {
            for (String part : raw.split(",")) {
                String code = part == null ? "" : part.trim().toUpperCase(Locale.ROOT);
                if (TechWorkOrderBusinessType.isValid(code)) selected.add(code);
            }
        }
        List<String> ordered = new ArrayList<>();
        for (TechWorkOrderBusinessType type : TechWorkOrderBusinessType.values()) {
            if (selected.contains(type.name())) ordered.add(type.name());
        }
        return ordered;
    }

    /** 规范化业务类型列表：校验非法编码，按枚举顺序去重输出。 */
    public static List<String> normalizeBusinessTypes(List<String> raw) {
        if (raw == null) return List.of();
        Set<String> selected = new LinkedHashSet<>();
        for (String part : raw) {
            String code = part == null ? "" : part.trim().toUpperCase(Locale.ROOT);
            if (!StringUtils.hasText(code)) continue;
            if (!TechWorkOrderBusinessType.isValid(code)) {
                throw new IllegalArgumentException("不支持的产线升级业务类型: " + part);
            }
            selected.add(code);
        }
        List<String> ordered = new ArrayList<>();
        for (TechWorkOrderBusinessType type : TechWorkOrderBusinessType.values()) {
            if (selected.contains(type.name())) ordered.add(type.name());
        }
        return ordered;
    }

    public static String joinBusinessTypes(List<String> types) {
        if (types == null || types.isEmpty()) return null;
        return String.join(",", types);
    }

    public static List<String> parseTags(String raw) {
        if (!StringUtils.hasText(raw)) return List.of();
        List<String> tags = new ArrayList<>();
        for (String part : raw.split(",")) {
            String tag = part == null ? "" : part.trim();
            if (!tag.isEmpty() && !tags.contains(tag)) tags.add(tag);
        }
        return tags;
    }

    public static String joinTags(List<String> tags) {
        if (tags == null || tags.isEmpty()) return null;
        return String.join(",", tags);
    }

    /** 是否已配置服务业务类型（用于区分“未配置画像”与“已配置但不匹配”）。 */
    public static boolean configured(List<String> types) {
        return types != null && !types.isEmpty();
    }
}
