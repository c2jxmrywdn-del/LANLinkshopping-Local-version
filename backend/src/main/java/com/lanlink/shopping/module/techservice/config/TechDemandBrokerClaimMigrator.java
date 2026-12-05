package com.lanlink.shopping.module.techservice.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 技术服务需求「经纪人抢单」字段迁移（幂等）。
 *
 * <p>t_tech_demand 建表时没有接单字段，这里按列存在性判断后补列，
 * 不依赖 ALTER TABLE ... ADD COLUMN IF NOT EXISTS（MySQL 8.4 不支持该语法）。
 */
@Component
@Order(4)
public class TechDemandBrokerClaimMigrator implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(TechDemandBrokerClaimMigrator.class);

    private final JdbcTemplate jdbcTemplate;

    public TechDemandBrokerClaimMigrator(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public void run(ApplicationArguments args) {
        addColumnIfMissing("broker_user_id", "BIGINT NULL COMMENT '抢单的技术经纪人用户ID'");
        addColumnIfMissing("broker_name", "VARCHAR(60) NULL COMMENT '抢单经纪人展示名'");
        addColumnIfMissing("claimed_at", "DATETIME NULL COMMENT '经纪人接单时间'");
    }

    private void addColumnIfMissing(String column, String definition) {
        List<String> exists = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = DATABASE() AND table_name = 't_tech_demand' AND column_name = ?",
                String.class, column);
        if (!exists.isEmpty()) {
            return;
        }
        jdbcTemplate.execute("ALTER TABLE t_tech_demand ADD COLUMN " + column + " " + definition);
        log.info("[tech-demand] 已补充经纪人抢单字段 {}", column);
    }
}
