package com.lanlink.shopping.module.techservice.domain;

import java.util.Locale;

/** 产线升级工单业务类型；编码稳定，中文标签由服务端统一返回。 */
public enum TechWorkOrderBusinessType {
    LINE_RETROFIT("产线升级改造"),
    AUTOMATION("自动化/智能化改造"),
    PROCESS_OPTIMIZATION("工艺参数与节拍优化"),
    QUALITY_YIELD("质量与良品率提升"),
    EQUIPMENT_SELECTION("设备选型与产线规划"),
    COMMISSIONING("调试/验收/中试"),
    MAINTENANCE("维保与售后陪跑"),
    MES_DIAGNOSIS("生产管理/MES 诊断"),
    PRODUCTION_PLANNING("计划排产优化"),
    QUALITY_TRACEABILITY("质量追溯体系建设"),
    EQUIPMENT_OEE("设备联网与 OEE 提升"),
    SUPPLY_CHAIN_COLLAB("供应链协同"),
    CARBON_CBAM("碳数据/CBAM 合规辅导"),
    OTHER("其他");

    private final String label;

    TechWorkOrderBusinessType(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    public static boolean isValid(String code) {
        if (code == null || code.isBlank()) return false;
        try {
            valueOf(code.trim().toUpperCase(Locale.ROOT));
            return true;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    public static String labelOf(String code) {
        if (code == null || code.isBlank()) return OTHER.label;
        try {
            return valueOf(code.trim().toUpperCase(Locale.ROOT)).label;
        } catch (IllegalArgumentException ex) {
            return OTHER.label;
        }
    }
}
