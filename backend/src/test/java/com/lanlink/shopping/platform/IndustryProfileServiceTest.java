package com.lanlink.shopping.platform;

import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.mapper.IndustryMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 行业配置消费（Phase A）：合法 JSON / 空串 / 脏 JSON / 未知行业都必须返回稳定画像。
 */
class IndustryProfileServiceTest {

    private IndustryMapper industryMapper;
    private IndustryProfileService service;

    @BeforeEach
    void setUp() {
        industryMapper = mock(IndustryMapper.class);
        service = new IndustryProfileService(industryMapper);
    }

    private Industry industry(long id, String configJson) {
        Industry ind = new Industry();
        ind.setIndId(id);
        ind.setConfigJson(configJson);
        return ind;
    }

    @Test
    void parsesValidV1Config() {
        when(industryMapper.selectById(1L)).thenReturn(industry(1L,
                "{\"version\":2,\"priority\":\"P0\",\"needQual\":[\"危险化学品经营许可证\"],"
                        + "\"serviceLines\":[\"rfq\",\"credit-term\"],\"compliance\":\"需年检\"}"));

        IndustryProfile profile = service.profile(1L);

        assertEquals(2, profile.version());
        assertEquals("P0", profile.priority());
        assertEquals(List.of("危险化学品经营许可证"), profile.needQual());
        assertEquals(List.of("rfq", "credit-term"), profile.serviceLines());
        assertEquals("需年检", profile.compliance());
    }

    @Test
    void blankConfigFallsBackToDefault() {
        when(industryMapper.selectById(1L)).thenReturn(industry(1L, ""));

        IndustryProfile profile = service.profile(1L);

        assertEquals(IndustryProfile.DEFAULT, profile);
    }

    @Test
    void legacyEmptyObjectGivesV1Defaults() {
        when(industryMapper.selectById(5L)).thenReturn(industry(5L, "{}"));

        IndustryProfile profile = service.profile(5L);

        assertEquals(1, profile.version());
        assertEquals("P1", profile.priority());
        assertTrue(profile.needQual().isEmpty());
        assertTrue(profile.serviceLines().isEmpty());
        assertNull(profile.compliance());
    }

    @Test
    void dirtyJsonFallsBackToDefault() {
        when(industryMapper.selectById(1L)).thenReturn(industry(1L, "{not-a-json"));
        assertEquals(IndustryProfile.DEFAULT, service.profile(1L));
    }

    @Test
    void nonObjectJsonFallsBackToDefault() {
        when(industryMapper.selectById(1L)).thenReturn(industry(1L, "[1,2,3]"));
        assertEquals(IndustryProfile.DEFAULT, service.profile(1L));
    }

    @Test
    void unknownIndustryFallsBackToDefault() {
        when(industryMapper.selectById(999L)).thenReturn(null);
        assertEquals(IndustryProfile.DEFAULT, service.profile(999L));
        assertEquals(IndustryProfile.DEFAULT, service.profile(null));
    }

    @Test
    void allProfilesKeyedByIndustryId() {
        Industry a = industry(7L, "{\"priority\":\"P0\"}");
        Industry b = industry(3L, "");
        when(industryMapper.selectList(any())).thenReturn(List.of(a, b));

        Map<Long, IndustryProfile> profiles = service.allProfiles();

        assertEquals(2, profiles.size());
        assertEquals("P0", profiles.get(7L).priority());
        assertEquals(IndustryProfile.DEFAULT, profiles.get(3L));
        verify(industryMapper).selectList(any());
    }
}
