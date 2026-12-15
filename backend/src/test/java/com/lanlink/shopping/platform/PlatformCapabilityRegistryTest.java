package com.lanlink.shopping.platform;

import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.mapper.IndustryMapper;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * 能力目录注册表（Phase A 扩展地基）：模块开关过滤、code 排序、行业映射、
 * 无 DB（mapper 缺失/异常）时公开端点仍可返回。
 */
class PlatformCapabilityRegistryTest {

    private static PlatformProperties properties() {
        PlatformProperties props = new PlatformProperties();
        props.setApiVersion("v1");
        Map<String, PlatformProperties.Module> modules = new LinkedHashMap<>();
        modules.put("settlement", module(true, "v1", "平台结算"));
        modules.put("rfq", module(true, "v1", "询价报价（RFQ）"));
        modules.put("live", module(false, "v1", "直播"));
        props.setModules(modules);
        return props;
    }

    private static PlatformProperties.Module module(boolean enabled, String version, String description) {
        PlatformProperties.Module m = new PlatformProperties.Module();
        m.setEnabled(enabled);
        m.setVersion(version);
        m.setDescription(description);
        return m;
    }

    private static Industry industry(long id, String code, String name, int sort) {
        Industry ind = new Industry();
        ind.setIndId(id);
        ind.setCode(code);
        ind.setName(name);
        ind.setSort(sort);
        ind.setConfigJson("{\"secret\":\"should-not-leak\"}");
        return ind;
    }

    @Test
    void includesDisabledModulesWithRealFlagAndSortsByCode() {
        PlatformCapabilityRegistry registry = new PlatformCapabilityRegistry(properties(), null);

        List<Map<String, Object>> modules = registry.modules();

        // R12：全量清单（含 disabled），前端不需要靠“已知 code 缺失”猜测禁用态
        assertEquals(3, modules.size());
        assertEquals("live", modules.get(0).get("code"));
        assertEquals("rfq", modules.get(1).get("code"));
        assertEquals("settlement", modules.get(2).get("code"));
        assertEquals(Boolean.FALSE, modules.get(0).get("enabled"), "禁用模块必须输出 enabled=false");
        assertEquals(Boolean.TRUE, modules.get(1).get("enabled"));
        assertEquals(Boolean.TRUE, modules.get(2).get("enabled"));
        assertEquals("v1", modules.get(1).get("version"));
        assertEquals("询价报价（RFQ）", modules.get(1).get("description"));
    }

    @Test
    void emptyModuleConfigReturnsEmptyList() {
        PlatformProperties props = new PlatformProperties();
        props.setApiVersion("v1");
        props.setModules(new LinkedHashMap<>());

        PlatformCapabilityRegistry registry = new PlatformCapabilityRegistry(props, null);

        assertTrue(registry.modules().isEmpty());
    }

    /**
     * 契约形状：前端 store 的判定规则必须能消费后端两种历史形态——
     * 1) 旧形态只返回 enabled 模块 → 已知 code 缺失=禁用；
     * 2) 新形态返回 enabled:false → 直接禁用；
     * 3) 未登记 code → fail-open。
     */
    @Test
    void capabilityShapeSatisfiesFrontendConsumerContract() {
        Set<String> known = Set.of("live", "rfq", "settlement");
        PlatformCapabilityRegistry full = new PlatformCapabilityRegistry(properties(), null);
        assertFalse(consumerModuleEnabled(full.modules(), "live", known), "显式 enabled:false 必须判禁用");
        assertTrue(consumerModuleEnabled(full.modules(), "rfq", known));

        PlatformProperties onlyEnabled = new PlatformProperties();
        onlyEnabled.setApiVersion("v1");
        Map<String, PlatformProperties.Module> onlyRfq = new LinkedHashMap<>();
        onlyRfq.put("rfq", module(true, "v1", "询价报价（RFQ）"));
        onlyEnabled.setModules(onlyRfq);
        PlatformCapabilityRegistry legacyShape = new PlatformCapabilityRegistry(onlyEnabled, null);
        assertFalse(consumerModuleEnabled(legacyShape.modules(), "live", known), "已知 code 缺失必须判禁用");
        assertTrue(consumerModuleEnabled(legacyShape.modules(), "rfq", known));
        assertTrue(consumerModuleEnabled(legacyShape.modules(), "not-registered", known), "未知 code fail-open");
    }

    /** 与 frontend/src/store/capability.js 的 moduleEnabled 同语义（仅用于锁定跨端契约形状）。 */
    private static boolean consumerModuleEnabled(List<Map<String, Object>> modules, String code, Set<String> known) {
        for (Map<String, Object> module : modules) {
            if (code.equals(module.get("code"))) {
                return !Boolean.FALSE.equals(module.get("enabled"));
            }
        }
        return !known.contains(code);
    }

    @Test
    void mapsIndustriesWithoutConfigJson() {
        IndustryMapper mapper = mock(IndustryMapper.class);
        when(mapper.selectList(any())).thenReturn(List.of(
                industry(1L, "construction", "建筑行业", 1),
                industry(17L, "non-ferrous-metals", "有色金属", 17)));
        PlatformCapabilityRegistry registry = new PlatformCapabilityRegistry(properties(), mapper);

        List<Map<String, Object>> industries = registry.industries();

        assertEquals(2, industries.size());
        assertEquals(1L, industries.get(0).get("indId"));
        assertEquals("construction", industries.get(0).get("code"));
        assertEquals("建筑行业", industries.get(0).get("name"));
        assertEquals("non-ferrous-metals", industries.get(1).get("code"));
        assertFalse(industries.get(0).containsKey("configJson"), "能力目录不得外发 config_json 原始串");
        assertFalse(industries.get(0).containsKey("config_json"));
    }

    @Test
    void toleratesMissingOrFailingDatabase() {
        PlatformCapabilityRegistry noMapper = new PlatformCapabilityRegistry(properties(), null);
        assertTrue(noMapper.industries().isEmpty());

        IndustryMapper failing = mock(IndustryMapper.class);
        when(failing.selectList(any())).thenThrow(new RuntimeException("db down"));
        PlatformCapabilityRegistry dbDown = new PlatformCapabilityRegistry(properties(), failing);
        assertTrue(dbDown.industries().isEmpty());

        Map<String, Object> snapshot = dbDown.snapshot();
        assertEquals("v1", snapshot.get("apiVersion"));
        assertEquals(3, ((List<?>) snapshot.get("modules")).size());
        assertTrue(((List<?>) snapshot.get("industries")).isEmpty());
    }

    @Test
    void industriesCacheServesWithin60sAndRefreshesAfterExpiry() {
        IndustryMapper mapper = mock(IndustryMapper.class);
        when(mapper.selectList(any())).thenReturn(
                List.of(industry(1L, "construction", "建筑行业", 1)),
                List.of(industry(1L, "construction", "建筑行业", 1),
                        industry(17L, "non-ferrous-metals", "有色金属", 17)));
        long[] now = {1_700_000_000_000L};
        PlatformCapabilityRegistry registry = new PlatformCapabilityRegistry(properties(), mapper, () -> now[0]);

        // 首次查库并缓存；TTL 内重复调用不再打库
        assertEquals(1, registry.industries().size());
        now[0] += PlatformCapabilityRegistry.INDUSTRIES_CACHE_TTL_MS - 1;
        assertEquals(1, registry.industries().size());
        verify(mapper, times(1)).selectList(any());

        // 到点过期后重新查库，拿到新快照
        now[0] += 1;
        assertEquals(2, registry.industries().size());
        verify(mapper, times(2)).selectList(any());
    }

    @Test
    void exceptionResultIsCachedFor60s() {
        IndustryMapper failing = mock(IndustryMapper.class);
        when(failing.selectList(any()))
                .thenThrow(new RuntimeException("db down"), new RuntimeException("db down again"));
        long[] now = {1_000L};
        PlatformCapabilityRegistry registry = new PlatformCapabilityRegistry(properties(), failing, () -> now[0]);

        // 异常降级为空表且不抛出；降级结果同样缓存 60s，避免公开端点刷库
        assertTrue(registry.industries().isEmpty());
        now[0] += PlatformCapabilityRegistry.INDUSTRIES_CACHE_TTL_MS - 1;
        assertTrue(registry.industries().isEmpty());
        verify(failing, times(1)).selectList(any());

        now[0] += 1;
        assertTrue(registry.industries().isEmpty());
        verify(failing, times(2)).selectList(any());
    }

    @Test
    void clearCacheForTestForcesReload() {
        IndustryMapper mapper = mock(IndustryMapper.class);
        when(mapper.selectList(any())).thenReturn(List.of(industry(1L, "construction", "建筑行业", 1)));
        PlatformCapabilityRegistry registry = new PlatformCapabilityRegistry(properties(), mapper);

        registry.industries();
        registry.clearCacheForTest();
        registry.industries();

        verify(mapper, times(2)).selectList(any());
    }

    @Test
    void springCanCreateRegistryWhenMultipleConstructorsExist() {
        // 双构造器（公开 2 参与测试用 3 参）下必须由 @Autowired 标注的公开构造器被选中
        try (org.springframework.context.annotation.AnnotationConfigApplicationContext context =
                     new org.springframework.context.annotation.AnnotationConfigApplicationContext()) {
            context.registerBean("industryMapper", IndustryMapper.class, () -> mock(IndustryMapper.class));
            context.register(PlatformProperties.class, PlatformCapabilityRegistry.class);
            context.refresh();
            assertNotNull(context.getBean(PlatformCapabilityRegistry.class));
        }
    }

    @Test
    void bindsPlatformBlockFromApplicationYml() throws Exception {
        // 不启动 Spring 容器，直接验证 application.yml → lanlink.platform 的宽松绑定结果（含连字符 Map 键）
        List<PropertySource<?>> sources = new YamlPropertySourceLoader()
                .load("application.yml", new ClassPathResource("application.yml"));
        PlatformProperties bound = new Binder(ConfigurationPropertySources.from(sources))
                .bind("lanlink.platform", Bindable.of(PlatformProperties.class))
                .orElseGet(PlatformProperties::new);

        assertEquals("v1", bound.getApiVersion());
        assertEquals(6, bound.getModules().size());
        assertTrue(bound.getModules().get("credit-term").isEnabled());
        assertEquals("账期结算", bound.getModules().get("credit-term").getDescription());
        assertEquals("v1", bound.getModules().get("rfq").getVersion());
    }
}
