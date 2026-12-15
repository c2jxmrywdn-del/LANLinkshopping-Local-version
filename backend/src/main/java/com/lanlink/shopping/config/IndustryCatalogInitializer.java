package com.lanlink.shopping.config;

import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.mapper.IndustryMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 24 行业目录补齐（思维导图「4 端 / 24 行业」的行业维度落地）。
 *
 * <p>schema.sql 中的 INSERT IGNORE 只覆盖全新初始化库；存量库（已执行过旧版 schema.sql）
 * 由本初始化器在启动时按固定 ID 逐条探测，缺失才插入，幂等且不改动既有 1-16 数据。
 * 与 schema.sql 的第 17-24 行保持同一组 ID/编码/配置结构（双通道，重复执行无副作用）。
 *
 * <p>开关：lanlink.industry.expand-to-24（默认 true）。关闭后完全不访问数据库。
 * 日志只记录新增数量；单条失败仅告警，不阻断应用启动（行业目录是增强数据，不是启动硬依赖）。
 */
@Component
@Order(2)
public class IndustryCatalogInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(IndustryCatalogInitializer.class);

    /** 第 17-24 行业（与 schema.sql 追加段一致；煤炭矿业按 P2 起步，其余 P1）。package-private 供一致性守卫测试读取。 */
    static final List<IndustrySeed> SEEDS = List.of(
            new IndustrySeed(17L, "有色金属", "non-ferrous-metals", "P1"),
            new IndustrySeed(18L, "橡胶塑料", "rubber-plastics", "P1"),
            new IndustrySeed(19L, "仪器仪表", "instruments-meters", "P1"),
            new IndustrySeed(20L, "五金机电", "hardware-electromechanical", "P1"),
            new IndustrySeed(21L, "劳保安防", "labor-protection-security", "P1"),
            new IndustrySeed(22L, "造纸纸制品", "paper-products", "P1"),
            new IndustrySeed(23L, "煤炭矿业", "coal-mining", "P2"),
            new IndustrySeed(24L, "工业与数字化服务", "industrial-digital-services", "P1")
    );

    private final IndustryMapper industryMapper;
    private final boolean expandTo24;

    public IndustryCatalogInitializer(IndustryMapper industryMapper,
                                      @Value("${lanlink.industry.expand-to-24:true}") boolean expandTo24) {
        this.industryMapper = industryMapper;
        this.expandTo24 = expandTo24;
    }

    @Override
    public void run(String... args) {
        if (!expandTo24) {
            return;
        }
        int inserted = 0;
        for (IndustrySeed seed : SEEDS) {
            try {
                if (industryMapper.selectById(seed.indId()) != null) {
                    continue;
                }
                Industry industry = new Industry();
                industry.setIndId(seed.indId());
                industry.setName(seed.name());
                industry.setCode(seed.code());
                industry.setConfigJson(configJson(seed.priority()));
                industry.setSort(seed.indId().intValue());
                industryMapper.insert(industry);
                inserted++;
            } catch (Exception e) {
                // 表缺失/只读库等异常不阻断启动：目录补齐失败只影响新行业可见性，幂等重试在下次启动
                log.warn("[industry-catalog] 补齐行业 {} 失败: {}", seed.indId(), e.getMessage());
            }
        }
        log.info("[industry-catalog] 24 行业目录补齐完成，新增 {} 条", inserted);
    }

    /** 与 schema.sql 相同的 v1 配置结构；needQual/serviceLines 由后续行业运营配置填充。 */
    private static String configJson(String priority) {
        return "{\"version\":1,\"priority\":\"" + priority + "\",\"needQual\":[],\"serviceLines\":[]}";
    }

    record IndustrySeed(Long indId, String name, String code, String priority) {
    }
}
