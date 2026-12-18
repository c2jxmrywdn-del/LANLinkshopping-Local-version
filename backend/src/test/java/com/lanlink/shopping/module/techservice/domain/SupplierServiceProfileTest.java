package com.lanlink.shopping.module.techservice.domain;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** 服务商画像业务类型编解码：新增生产管理类编码按枚举顺序稳定输出、非法值拒绝。 */
class SupplierServiceProfileTest {

    @Test
    @DisplayName("解析：新增 6 个编码与旧编码混合时按枚举声明顺序输出且忽略未知值")
    void parseOrdersNewCodesByEnumDeclaration() {
        String raw = "CARBON_CBAM, unknown, MES_DIAGNOSIS, LINE_RETROFIT, EQUIPMENT_OEE";
        assertEquals(List.of("LINE_RETROFIT", "MES_DIAGNOSIS", "EQUIPMENT_OEE", "CARBON_CBAM"),
                SupplierServiceProfile.parseBusinessTypes(raw));
    }

    @Test
    @DisplayName("规范化：新增编码合法可保存，非法编码仍抛异常")
    void normalizeAcceptsNewCodesAndRejectsUnknown() {
        assertEquals(List.of("PRODUCTION_PLANNING", "QUALITY_TRACEABILITY", "SUPPLY_CHAIN_COLLAB"),
                SupplierServiceProfile.normalizeBusinessTypes(
                        List.of(" supply_chain_collab ", "PRODUCTION_PLANNING", "QUALITY_TRACEABILITY", "production_planning")));
        assertThrows(IllegalArgumentException.class,
                () -> SupplierServiceProfile.normalizeBusinessTypes(List.of("NOT_A_TYPE")));
    }
}
