package com.lanlink.shopping.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * API-08 阶段 2：为既有数据库补齐独立运营角色（7–10）。
 *
 * <p>schema.sql 的 INSERT IGNORE 只在全新库执行；存量库由本 Initializer 幂等补齐，
 * 不覆盖已有角色名称/编码之外的数据。角色仅建立身份与权限，具体人员由
 * /admin/users/{userId}/role 分配。
 */
@Component
public class PlatformRoleInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(PlatformRoleInitializer.class);

    private final JdbcTemplate jdbc;

    public PlatformRoleInitializer(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            int inserted = 0;
            inserted += upsert(7L, "客服运营", "support");
            inserted += upsert(8L, "财务运营", "finance");
            inserted += upsert(9L, "审核运营", "auditor");
            inserted += upsert(10L, "技服运营", "techops");
            if (inserted > 0) log.info("[role-catalog] 补齐独立运营角色 {} 个", inserted);
        } catch (Exception e) {
            // 角色表异常不能阻断启动；权限校验会继续 fail-closed
            log.warn("[role-catalog] 独立运营角色补齐失败: {}", e.getMessage());
        }
    }

    private int upsert(Long id, String name, String code) {
        return jdbc.update("INSERT IGNORE INTO t_role(role_id, role_name, role_code) VALUES (?, ?, ?)",
                id, name, code);
    }
}
