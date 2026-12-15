package com.lanlink.shopping.config;

import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.mapper.IndustryMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.*;

/**
 * 24 行业目录启动补齐（Phase A）：缺失才插入、已存在不插入、开关关闭零数据库访问。
 */
class IndustryCatalogInitializerTest {

    private IndustryMapper industryMapper;

    @BeforeEach
    void setUp() {
        industryMapper = mock(IndustryMapper.class);
    }

    @Test
    void insertsMissingIndustriesWithFixedIds() {
        when(industryMapper.selectById(anyLong())).thenReturn(null);

        new IndustryCatalogInitializer(industryMapper, true).run();

        ArgumentCaptor<Industry> captor = ArgumentCaptor.forClass(Industry.class);
        verify(industryMapper, times(8)).insert(captor.capture());
        List<Industry> inserted = captor.getAllValues();
        assertEquals(List.of(17L, 18L, 19L, 20L, 21L, 22L, 23L, 24L),
                inserted.stream().map(Industry::getIndId).toList());
        assertEquals("non-ferrous-metals", inserted.get(0).getCode());
        assertEquals("有色金属", inserted.get(0).getName());
        assertEquals("industrial-digital-services", inserted.get(7).getCode());
        // v1 配置结构：煤炭矿业按 P2 起步，其余 P1
        assertTrue(inserted.get(6).getConfigJson().contains("\"priority\":\"P2\""));
        assertTrue(inserted.get(0).getConfigJson().contains("\"version\":1"));
    }

    @Test
    void skipsExistingIndustries() {
        when(industryMapper.selectById(anyLong())).thenReturn(new Industry());

        new IndustryCatalogInitializer(industryMapper, true).run();

        verify(industryMapper, never()).insert(any(Industry.class));
    }

    @Test
    void doesNotOverwriteIndustryIdsOccupiedByOtherData() {
        // 17 已被其它数据占用（编码/名称都不同）：必须原样跳过，不 insert 也不 update
        Industry occupied = new Industry();
        occupied.setIndId(17L);
        occupied.setName("既有行业数据");
        occupied.setCode("legacy-17");
        when(industryMapper.selectById(anyLong())).thenAnswer(inv ->
                Long.valueOf(17L).equals(inv.getArgument(0)) ? occupied : null);

        new IndustryCatalogInitializer(industryMapper, true).run();

        ArgumentCaptor<Industry> captor = ArgumentCaptor.forClass(Industry.class);
        verify(industryMapper, times(7)).insert(captor.capture());
        assertTrue(captor.getAllValues().stream()
                .noneMatch(i -> Long.valueOf(17L).equals(i.getIndId())), "已占用 ID 不得覆盖插入");
        verify(industryMapper, never()).updateById(any(Industry.class));
        verify(industryMapper, never()).update(any(), any());
        assertEquals("legacy-17", occupied.getCode(), "既有数据不得被改写");
        assertEquals("既有行业数据", occupied.getName());
    }

    @Test
    void switchOffMeansNoDatabaseAccess() {
        new IndustryCatalogInitializer(industryMapper, false).run();

        verifyNoInteractions(industryMapper);
    }
}
