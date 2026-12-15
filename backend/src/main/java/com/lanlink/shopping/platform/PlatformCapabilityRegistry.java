package com.lanlink.shopping.platform;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.mapper.IndustryMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.LongSupplier;

/**
 * 平台能力目录注册表：聚合「API 版本 + 启用模块 + 行业目录」的只读快照。
 *
 * <p>输出契约（GET /platform/capabilities）：
 * <pre>
 * {
 *   "apiVersion": "v1",
 *   "modules": [{"code","enabled","version","description"}...],  // 按 code 升序，含 disabled
 *   "industries": [{"indId","code","name"}...]                    // 按 t_industry.sort 升序
 * }
 * </pre>
 * 行业读取失败（DB 不可达/表未就绪）时降级为空列表，能力目录本身保持可用。
 *
 * <p>性能：行业清单是低变化字典数据，进程内缓存 60s（volatile 快照 + 时间戳，双检锁刷新）；
 * DB 异常时空结果同样缓存 60s，避免公开端点被刷时每个请求都打库。模块开关保持配置直读
 * （运营改 yml 后无需等缓存过期）。
 */
@Component
public class PlatformCapabilityRegistry {

    /** 行业清单缓存有效期（毫秒）。 */
    static final long INDUSTRIES_CACHE_TTL_MS = 60_000L;

    private final PlatformProperties properties;
    private final IndustryMapper industryMapper;
    private final LongSupplier clock;

    private volatile List<Map<String, Object>> industriesCache;
    private volatile long industriesCacheAt;

    @Autowired
    public PlatformCapabilityRegistry(PlatformProperties properties,
                                      @Autowired(required = false) IndustryMapper industryMapper) {
        this(properties, industryMapper, System::currentTimeMillis);
    }

    /** 测试专用构造器：注入可控时钟验证缓存过期（package-private，不参与 Spring 候选选择）。 */
    PlatformCapabilityRegistry(PlatformProperties properties, IndustryMapper industryMapper, LongSupplier clock) {
        this.properties = properties;
        this.industryMapper = industryMapper;
        this.clock = clock != null ? clock : System::currentTimeMillis;
    }

    /** 能力目录快照（每次实时组装；数据量小且允许缓存前先保证一致性）。 */
    public Map<String, Object> snapshot() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("apiVersion", properties != null ? properties.getApiVersion() : "v1");
        out.put("modules", modules());
        out.put("industries", industries());
        return out;
    }

    /** 全部已登记模块（按 code 字典序，enabled 输出真实配置值）；配置缺失时返回空列表。 */
    public List<Map<String, Object>> modules() {
        List<Map<String, Object>> out = new ArrayList<>();
        if (properties == null || properties.getModules() == null || properties.getModules().isEmpty()) {
            return out;
        }
        properties.getModules().entrySet().stream()
                .filter(e -> e.getKey() != null && e.getValue() != null)
                .sorted(Map.Entry.comparingByKey())
                .forEach(e -> {
                    PlatformProperties.Module module = e.getValue();
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("code", e.getKey());
                    item.put("enabled", module.isEnabled());
                    item.put("version", module.getVersion());
                    item.put("description", module.getDescription());
                    out.add(item);
                });
        return out;
    }

    /** 行业目录（indId/code/name，按 sort 升序）；60s 进程内缓存，不输出 config_json 原始串。 */
    public List<Map<String, Object>> industries() {
        List<Map<String, Object>> cached = industriesCache;
        long cachedAt = industriesCacheAt;
        if (cached != null && clock.getAsLong() - cachedAt < INDUSTRIES_CACHE_TTL_MS) {
            return cached;
        }
        synchronized (this) {
            cached = industriesCache;
            cachedAt = industriesCacheAt;
            if (cached != null && clock.getAsLong() - cachedAt < INDUSTRIES_CACHE_TTL_MS) {
                return cached;
            }
            List<Map<String, Object>> snapshot = List.copyOf(loadIndustries());
            industriesCache = snapshot;
            industriesCacheAt = clock.getAsLong();
            return snapshot;
        }
    }

    /** 测试专用：清空行业缓存（package-private，不影响生产 API）。 */
    void clearCacheForTest() {
        synchronized (this) {
            industriesCache = null;
            industriesCacheAt = 0L;
        }
    }

    /** 实际读库组装（异常时返回空清单，由 industries() 缓存该降级结果 60s）。 */
    private List<Map<String, Object>> loadIndustries() {
        List<Map<String, Object>> out = new ArrayList<>();
        if (industryMapper == null) {
            return out;
        }
        try {
            List<Industry> industries = industryMapper.selectList(
                    Wrappers.<Industry>lambdaQuery().orderByAsc(Industry::getSort));
            if (industries == null) {
                return out;
            }
            for (Industry industry : industries) {
                if (industry == null || industry.getIndId() == null) {
                    continue;
                }
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("indId", industry.getIndId());
                item.put("code", industry.getCode());
                item.put("name", industry.getName());
                out.add(item);
            }
        } catch (Exception e) {
            // 能力目录是公开只读端点：DB 暂不可用时返回空行业清单，模块能力仍可发现
            return new ArrayList<>();
        }
        return out;
    }
}
