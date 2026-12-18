package com.lanlink.shopping.support;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.SQLException;

/**
 * 服务商目录 2.0：为存量库幂等补齐 t_merchant 服务画像列。
 *
 * <p>必须早于 DataInitializer(@Order(1)) 及其它会查询 Merchant 实体的启动任务，
 * 否则 MyBatis-Plus 的整实体 SELECT 会因缺列失败。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
public class MerchantServiceProfileSchemaInitializer implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;

    public MerchantServiceProfileSchemaInitializer(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public void run(ApplicationArguments args) {
        addColumnIfMissing("service_business_types", "VARCHAR(255) NULL COMMENT '可承接的产线升级业务类型，逗号分隔'");
        addColumnIfMissing("service_tags", "VARCHAR(255) NULL COMMENT '服务标签，逗号分隔'");
        addColumnIfMissing("sla_response_hours", "INT NULL COMMENT '响应 SLA（小时）'");
        addColumnIfMissing("sla_onsite_hours", "INT NULL COMMENT '到场 SLA（小时）'");
        addColumnIfMissing("sla_acceptance_days", "INT NULL COMMENT '验收周期（天）'");
        addColumnIfMissing("service_rating", "DECIMAL(3,2) NOT NULL DEFAULT 5.00 COMMENT '服务评分（0-5）'");
        addColumnIfMissing("case_count", "INT NOT NULL DEFAULT 0 COMMENT '服务案例数'");
    }

    private void addColumnIfMissing(String column, String definition) {
        Integer exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 't_merchant' AND COLUMN_NAME = ?",
                Integer.class, column);
        if (exists != null && exists > 0) return;
        try {
            jdbcTemplate.execute("ALTER TABLE t_merchant ADD COLUMN " + column + " " + definition);
        } catch (DataAccessException ex) {
            // 并发启动/人工预加列窗口：MySQL 1060 = Duplicate column name，视为已完成
            if (!isDuplicateColumn(ex)) throw ex;
        }
    }

    private boolean isDuplicateColumn(Throwable error) {
        Throwable current = error;
        while (current != null) {
            if (current instanceof SQLException sql && sql.getErrorCode() == 1060) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }
}
