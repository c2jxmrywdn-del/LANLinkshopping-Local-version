package com.lanlink.shopping.module.agriculture.config;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 助农产品板块表结构：滞销农产品、助农服务、助农政策、助农对接申请（幂等建表）。
 * 只建表不删改既有列，保证升级不破坏既有数据。
 */
@Component
@Order(1)
public class AgriSchemaInitializer implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;

    public AgriSchemaInitializer(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Override
    public void run(ApplicationArguments args) {
        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS t_agri_product (
              product_id BIGINT NOT NULL AUTO_INCREMENT,
              product_no VARCHAR(40) NOT NULL,
              name VARCHAR(120) NOT NULL,
              category VARCHAR(40) NULL,
              region VARCHAR(60) NULL,
              quantity VARCHAR(40) NULL,
              unit VARCHAR(20) NULL,
              description VARCHAR(2000) NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'PUBLISHED',
              create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              PRIMARY KEY (product_id),
              UNIQUE KEY ux_agri_product_no (product_no),
              KEY idx_agri_product_status (status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS t_agri_service (
              service_id BIGINT NOT NULL AUTO_INCREMENT,
              name VARCHAR(120) NOT NULL,
              category VARCHAR(40) NULL,
              description VARCHAR(2000) NULL,
              sort INT NOT NULL DEFAULT 0,
              status TINYINT NOT NULL DEFAULT 1,
              create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              PRIMARY KEY (service_id),
              KEY idx_agri_service_status (status, sort)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS t_agri_policy (
              policy_id BIGINT NOT NULL AUTO_INCREMENT,
              title VARCHAR(200) NOT NULL,
              issuer VARCHAR(120) NULL,
              region VARCHAR(60) NULL,
              category VARCHAR(40) NULL,
              publish_date DATE NULL,
              summary VARCHAR(2000) NULL,
              url VARCHAR(500) NULL,
              highlight VARCHAR(200) NULL,
              sort INT NOT NULL DEFAULT 0,
              status TINYINT NOT NULL DEFAULT 1,
              create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              PRIMARY KEY (policy_id),
              KEY idx_agri_policy_status (status, sort)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);

        jdbcTemplate.execute("""
            CREATE TABLE IF NOT EXISTS t_agri_consult (
              consult_id BIGINT NOT NULL AUTO_INCREMENT,
              consult_no VARCHAR(40) NOT NULL,
              user_id BIGINT NULL,
              product_id BIGINT NULL,
              type VARCHAR(24) NOT NULL DEFAULT 'PURCHASE',
              title VARCHAR(200) NULL,
              description VARCHAR(2000) NULL,
              contact_name VARCHAR(60) NULL,
              contact_phone VARCHAR(40) NULL,
              status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
              note VARCHAR(500) NULL,
              create_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              update_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              PRIMARY KEY (consult_id),
              UNIQUE KEY ux_agri_consult_no (consult_no),
              KEY idx_agri_consult_user (user_id, status),
              KEY idx_agri_consult_product (product_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);
    }
}
