package com.lanlink.shopping.platform;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 能力目录 HTTP 契约（Phase A+）：GET /platform/capabilities 公开只读，
 * 返回 R 信封 + apiVersion/modules/industries 三段数据。
 */
class PlatformCapabilityControllerTest {

    @Test
    void exposesCapabilitySnapshotAsJson() throws Exception {
        PlatformCapabilityRegistry registry = mock(PlatformCapabilityRegistry.class);
        Map<String, Object> module = new LinkedHashMap<>();
        module.put("code", "rfq");
        module.put("enabled", true);
        module.put("version", "v1");
        module.put("description", "询价报价（RFQ）");
        Map<String, Object> industry = new LinkedHashMap<>();
        industry.put("indId", 1L);
        industry.put("code", "construction");
        industry.put("name", "建筑行业");
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("apiVersion", "v1");
        snapshot.put("modules", List.of(module));
        snapshot.put("industries", List.of(industry));
        when(registry.snapshot()).thenReturn(snapshot);

        MockMvc mockMvc = MockMvcBuilders
                .standaloneSetup(new PlatformCapabilityController(registry))
                .build();

        mockMvc.perform(get("/platform/capabilities"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.apiVersion").value("v1"))
                .andExpect(jsonPath("$.data.modules").isArray())
                .andExpect(jsonPath("$.data.modules[0].code").value("rfq"))
                .andExpect(jsonPath("$.data.modules[0].enabled").value(true))
                .andExpect(jsonPath("$.data.modules[0].version").value("v1"))
                .andExpect(jsonPath("$.data.industries").isArray())
                .andExpect(jsonPath("$.data.industries[0].indId").value(1))
                .andExpect(jsonPath("$.data.industries[0].code").value("construction"))
                .andExpect(jsonPath("$.data.industries[0].name").value("建筑行业"));
    }
}
