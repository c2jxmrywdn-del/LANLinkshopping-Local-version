package com.lanlink.shopping.module.techservice.config;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 技术解决方案服务工单表（幂等建表，启动自动迁移）。
 *
 * <p>只新增表，不修改既有表结构。
 */
@Component
@Order(3)
public class TechWorkOrderSchemaInitializer implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;

    public TechWorkOrderSchemaInitializer(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public void run(ApplicationArguments args) {
        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS t_tech_work_order (
              order_id BIGINT NOT NULL AUTO_INCREMENT,
              order_no VARCHAR(40) NOT NULL,
              user_id BIGINT NOT NULL,
              company_name VARCHAR(120) NOT NULL,
              contact_name VARCHAR(40) NOT NULL,
              contact_phone VARCHAR(30) NOT NULL,
              contact_email VARCHAR(120) NULL,
              address VARCHAR(255) NOT NULL,
              demand VARCHAR(4000) NOT NULL,
              budget DECIMAL(14,2) NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
              assignee_user_id BIGINT NULL,
              assignee_name VARCHAR(60) NULL,
              claimed_at DATETIME NULL,
              publish_note VARCHAR(1000) NULL,
              published_by BIGINT NULL,
              published_at DATETIME NULL,
              contact_channels VARCHAR(60) NULL,
              create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              deleted TINYINT NOT NULL DEFAULT 0,
              PRIMARY KEY (order_id),
              UNIQUE KEY ux_tech_work_order_no (order_no),
              KEY idx_tech_work_order_user (user_id, status),
              KEY idx_tech_work_order_status (status, create_time)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);
        // 工单沟通记录：客户与接单专人共用一条时间线，不按收件箱拆开
        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS t_tech_work_order_note (
              note_id BIGINT NOT NULL AUTO_INCREMENT,
              order_id BIGINT NOT NULL,
              sender_user_id BIGINT NOT NULL,
              sender_name VARCHAR(60) NOT NULL,
              content VARCHAR(1000) NOT NULL,
              create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              deleted TINYINT NOT NULL DEFAULT 0,
              PRIMARY KEY (note_id),
              KEY idx_tech_work_order_note_order (order_id, note_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);
    }
}
