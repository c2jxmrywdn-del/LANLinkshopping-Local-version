package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.module.techservice.service.SupplierDirectoryService;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PublicSupplierControllerTest {

    @Test
    void publicDirectoryReturnsServiceProjection() {
        SupplierDirectoryService service = mock(SupplierDirectoryService.class);
        List<Map<String, Object>> data = List.of(Map.of("merId", 1L, "enterpriseName", "服务商甲"));
        when(service.publicList()).thenReturn(data);

        R<List<Map<String, Object>>> result = new PublicSupplierController(service).list();

        assertEquals(200, result.getCode());
        assertSame(data, result.getData());
    }
}
