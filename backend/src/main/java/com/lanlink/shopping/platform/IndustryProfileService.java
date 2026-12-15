package com.lanlink.shopping.platform;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.mapper.IndustryMapper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 行业配置读取服务：把 t_industry.config_json 解析为 {@link IndustryProfile}。
 *
 * <p>容错策略（历史数据 5-16 行业配置为 '{}'，且运营可能手写脏 JSON）：
 * 空串/null/非对象 JSON/解析失败 → {@link IndustryProfile#DEFAULT}，绝不向上抛异常；
 * 未知行业（ID 不存在）同样回退默认画像。对外只暴露结构化画像，不直接外发 configJson 原始串。
 */
@Service
public class IndustryProfileService {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final IndustryMapper industryMapper;

    public IndustryProfileService(IndustryMapper industryMapper) {
        this.industryMapper = industryMapper;
    }

    /** 单行业画像；indId 为空/行业不存在/配置损坏时返回默认 v1 画像（不返回 null）。 */
    public IndustryProfile profile(Long indId) {
        if (indId == null || industryMapper == null) {
            return IndustryProfile.DEFAULT;
        }
        try {
            Industry industry = industryMapper.selectById(indId);
            if (industry == null) {
                return IndustryProfile.DEFAULT;
            }
            return parse(industry.getConfigJson());
        } catch (Exception e) {
            // 数据源异常同样不影响调用方：配置消费永远有默认值兜底
            return IndustryProfile.DEFAULT;
        }
    }

    /**
     * 全量行业画像（按 sort 升序，键为 indId）。
     * 供能力目录/运营看板一次性读取；数据源异常时返回空 Map，由调用方自行降级。
     */
    public Map<Long, IndustryProfile> allProfiles() {
        Map<Long, IndustryProfile> out = new LinkedHashMap<>();
        if (industryMapper == null) {
            return out;
        }
        try {
            List<Industry> industries = industryMapper.selectList(
                    Wrappers.<Industry>lambdaQuery().orderByAsc(Industry::getSort));
            if (industries == null) {
                return out;
            }
            for (Industry industry : industries) {
                if (industry != null && industry.getIndId() != null) {
                    out.put(industry.getIndId(), parse(industry.getConfigJson()));
                }
            }
        } catch (Exception e) {
            return out;
        }
        return out;
    }

    /**
     * config_json → IndustryProfile 的容错解析：
     * 空/脏 JSON/非对象根节点一律回退默认画像；数组字段过滤非文本项；compliance 对象转 JSON 串保留信息。
     */
    IndustryProfile parse(String configJson) {
        if (configJson == null || configJson.isBlank()) {
            return IndustryProfile.DEFAULT;
        }
        try {
            JsonNode root = JSON.readTree(configJson);
            if (root == null || !root.isObject()) {
                return IndustryProfile.DEFAULT;
            }
            int version = root.path("version").asInt(1);
            if (version <= 0) {
                version = 1;
            }
            String priority = root.path("priority").asText("P1");
            if (priority == null || priority.isBlank()) {
                priority = "P1";
            }
            JsonNode complianceNode = root.path("compliance");
            String compliance = null;
            if (complianceNode.isTextual()) {
                compliance = complianceNode.asText();
            } else if (complianceNode.isContainerNode()) {
                compliance = complianceNode.toString();
            }
            return new IndustryProfile(version, priority,
                    textList(root.path("needQual")), textList(root.path("serviceLines")), compliance);
        } catch (Exception e) {
            return IndustryProfile.DEFAULT;
        }
    }

    /** 数组节点 → 不可变文本列表；缺失/非数组/非文本项安全忽略。 */
    private static List<String> textList(JsonNode node) {
        if (node == null || !node.isArray()) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (JsonNode item : node) {
            if (item != null && item.isTextual() && !item.asText().isBlank()) {
                out.add(item.asText());
            }
        }
        return List.copyOf(out);
    }
}
