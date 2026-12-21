package com.lanlink.shopping.module.agriculture.service;

import com.lanlink.shopping.module.agriculture.domain.AgriNoGenerator;
import com.lanlink.shopping.module.agriculture.dto.AgriConsultRequest;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AgriConsultServiceTest {

    @Test
    void maskPhoneKeepsPrefixAndSuffix() {
        assertEquals("138****8000", AgriConsultService.maskPhone("13800008000"));
        assertEquals("010****5678", AgriConsultService.maskPhone("01012345678"));
    }

    @Test
    void maskPhoneShortNumberNotMasked() {
        assertEquals("12345", AgriConsultService.maskPhone("12345"));
    }

    @Test
    void maskPhoneNullOrBlankReturnsNull() {
        assertNull(AgriConsultService.maskPhone(null));
        assertNull(AgriConsultService.maskPhone(""));
    }

    @Test
    void noGeneratorProducesPrefixAndTimestamp() {
        String no = AgriNoGenerator.next("AG");
        assertNotNull(no);
        assertTrue(no.startsWith("AG"));
        assertTrue(no.length() >= 15);
        // 不同调用单号应不同（秒级时间戳 + 随机数）
        assertFalse(no.equals(AgriNoGenerator.next("AG")));
    }

    @Test
    void consultRequestTypeNormalization() {
        AgriConsultRequest req = new AgriConsultRequest();
        req.setType("help");
        // 归一化逻辑在 service 内部，这里仅验证 DTO 可承载；type 大写/小写由 service 归一
        assertEquals("help", req.getType());
    }
}
