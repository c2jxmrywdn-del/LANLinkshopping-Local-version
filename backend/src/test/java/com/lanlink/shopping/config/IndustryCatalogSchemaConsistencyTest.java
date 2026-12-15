package com.lanlink.shopping.config;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 双写一致性守卫（Phase A+）：IndustryCatalogInitializer.SEEDS 与 schema.sql 第 17-24 行业
 * 必须使用同一组固定 ind_id/code。两处任一改动而另一处漏改时，本测试立即失败。
 */
class IndustryCatalogSchemaConsistencyTest {

    private static final Pattern INDUSTRY_ROW = Pattern.compile("\\((\\d+),'([^']*)','([^']*)'");

    @Test
    void seedsMatchSchemaSqlIndustry17To24() throws Exception {
        String sql;
        try (InputStream in = new ClassPathResource("sql/schema.sql").getInputStream()) {
            sql = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }

        int marker = sql.indexOf("24 行业目录（第 17-24 行业）");
        assertTrue(marker > 0, "schema.sql 必须包含「24 行业目录（第 17-24 行业）」段");
        int end = sql.indexOf("INSERT IGNORE INTO t_category", marker);
        assertTrue(end > marker, "行业段必须以分类 INSERT 作为段落边界");
        String section = sql.substring(marker, end);

        Map<Long, String> schemaSeeds = new LinkedHashMap<>();
        Matcher matcher = INDUSTRY_ROW.matcher(section);
        while (matcher.find()) {
            schemaSeeds.put(Long.parseLong(matcher.group(1)), matcher.group(3));
        }
        assertEquals(8, schemaSeeds.size(), "schema.sql 17-24 应恰好 8 条行业");

        Map<Long, String> initializerSeeds = new LinkedHashMap<>();
        for (IndustryCatalogInitializer.IndustrySeed seed : IndustryCatalogInitializer.SEEDS) {
            initializerSeeds.put(seed.indId(), seed.code());
        }
        assertEquals(initializerSeeds, schemaSeeds,
                "IndustryCatalogInitializer.SEEDS 与 schema.sql 17-24 的 ind_id/code 必须一致");
    }
}
