package com.lanlink.shopping.module.techservice.domain;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 业务类型枚举：新增生产管理/MES 等 6 类编码的合法性与中文标签锁。 */
class TechWorkOrderBusinessTypeTest {

    private static final List<String> NEW_CODES = List.of(
            "MES_DIAGNOSIS",
            "PRODUCTION_PLANNING",
            "QUALITY_TRACEABILITY",
            "EQUIPMENT_OEE",
            "SUPPLY_CHAIN_COLLAB",
            "CARBON_CBAM"
    );

    @Test
    @DisplayName("6 个新增生产管理类编码 isValid 为 true 且标签与前台一致")
    void newManufacturingCodesAreValidWithExpectedLabels() {
        assertEquals("生产管理/MES 诊断", TechWorkOrderBusinessType.labelOf("MES_DIAGNOSIS"));
        assertEquals("计划排产优化", TechWorkOrderBusinessType.labelOf("PRODUCTION_PLANNING"));
        assertEquals("质量追溯体系建设", TechWorkOrderBusinessType.labelOf("QUALITY_TRACEABILITY"));
        assertEquals("设备联网与 OEE 提升", TechWorkOrderBusinessType.labelOf("EQUIPMENT_OEE"));
        assertEquals("供应链协同", TechWorkOrderBusinessType.labelOf("SUPPLY_CHAIN_COLLAB"));
        assertEquals("碳数据/CBAM 合规辅导", TechWorkOrderBusinessType.labelOf("CARBON_CBAM"));
        for (String code : NEW_CODES) {
            assertTrue(TechWorkOrderBusinessType.isValid(code), code + " 应为合法业务类型");
        }
    }

    @Test
    @DisplayName("大小写与首尾空格容错，未知编码仍为 false 且 labelOf 回落其他")
    void trimmingIsToleratedAndUnknownCodesStayInvalid() {
        assertTrue(TechWorkOrderBusinessType.isValid("  mes_diagnosis "));
        assertEquals("生产管理/MES 诊断", TechWorkOrderBusinessType.labelOf("mes_diagnosis"));
        assertFalse(TechWorkOrderBusinessType.isValid("NOT_A_TYPE"));
        assertFalse(TechWorkOrderBusinessType.isValid(""));
        assertFalse(TechWorkOrderBusinessType.isValid(null));
        assertEquals("其他", TechWorkOrderBusinessType.labelOf("NOT_A_TYPE"));
    }

    @Test
    @DisplayName("枚举顺序：6 个新编码位于原有 7 项之后、OTHER 之前")
    void otherStaysLastAfterNewCodes() {
        List<String> names = Arrays.stream(TechWorkOrderBusinessType.values())
                .map(Enum::name)
                .toList();
        assertEquals(14, names.size());
        assertEquals("OTHER", names.get(names.size() - 1));
        assertEquals(NEW_CODES, names.subList(names.size() - 7, names.size() - 1));
    }
}
