package com.lanlink.shopping.platform;

import java.util.List;

/**
 * 行业配置（t_industry.config_json 的对外消费视图，v1 结构）。
 *
 * <p>这是「配置化能力」的行业维度契约：调用方只拿结构化字段，永远不直接持有/外发
 * config_json 原始串。v1 字段：
 * <ul>
 *   <li>version：配置版本，缺省/非法一律回退 1</li>
 *   <li>priority：行业拓展优先级（P0/P1/P2...），缺省 P1</li>
 *   <li>needQual：准入资质要求（如危险化学品经营许可证）</li>
 *   <li>serviceLines：该行业接入的服务线编码（对齐 8 技服线）</li>
 *   <li>compliance：附加合规说明（可选）</li>
 * </ul>
 *
 * <p>记录类型天然不可变；列表在解析侧已保证非 null 且不可变。
 */
public record IndustryProfile(int version,
                              String priority,
                              List<String> needQual,
                              List<String> serviceLines,
                              String compliance) {

    /** 默认画像：无配置/脏配置/未知行业统一回退到 v1 + P1 + 空清单。 */
    public static final IndustryProfile DEFAULT = new IndustryProfile(1, "P1", List.of(), List.of(), null);
}
