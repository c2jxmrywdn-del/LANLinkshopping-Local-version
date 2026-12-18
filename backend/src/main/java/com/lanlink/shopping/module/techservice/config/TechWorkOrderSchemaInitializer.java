package com.lanlink.shopping.module.techservice.config;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.SQLException;

/**
 * 产线升级服务工单表（幂等建表 + 存量库补列，启动自动迁移）。
 *
 * <p>只新增表/列，不修改既有列定义。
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
              business_type VARCHAR(32) NOT NULL DEFAULT 'OTHER',
              status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED',
              assignee_user_id BIGINT NULL,
              assignee_name VARCHAR(60) NULL,
              claimed_at DATETIME NULL,
              provider_user_id BIGINT NULL,
              provider_name VARCHAR(60) NULL,
              escort_user_id BIGINT NULL,
              escort_name VARCHAR(60) NULL,
              dispatched_by BIGINT NULL,
              dispatched_at DATETIME NULL,
              dispatch_note VARCHAR(1000) NULL,
              started_at DATETIME NULL,
              accepted_at DATETIME NULL,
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
              KEY idx_tech_work_order_status (status, create_time),
              KEY idx_tech_work_order_business (business_type, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            """);
        // 存量库补列：MySQL 无 ADD COLUMN IF NOT EXISTS，先查 information_schema
        addColumnIfMissing("business_type", "VARCHAR(32) NOT NULL DEFAULT 'OTHER'");
        addColumnIfMissing("provider_user_id", "BIGINT NULL");
        addColumnIfMissing("provider_name", "VARCHAR(60) NULL");
        addColumnIfMissing("escort_user_id", "BIGINT NULL");
        addColumnIfMissing("escort_name", "VARCHAR(60) NULL");
        addColumnIfMissing("dispatched_by", "BIGINT NULL");
        addColumnIfMissing("dispatched_at", "DATETIME NULL");
        addColumnIfMissing("dispatch_note", "VARCHAR(1000) NULL");
        // 绩效口径所需的时间锚点；历史 IN_PROGRESS/ACCEPTED 数据用 update_time 回填
        addColumnIfMissing("started_at", "DATETIME NULL");
        addColumnIfMissing("accepted_at", "DATETIME NULL");
        jdbcTemplate.update("UPDATE t_tech_work_order SET started_at = update_time "
                + "WHERE status = 'IN_PROGRESS' AND started_at IS NULL");
        jdbcTemplate.update("UPDATE t_tech_work_order SET accepted_at = update_time "
                + "WHERE status = 'ACCEPTED' AND accepted_at IS NULL");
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

    /** 幂等补列：information_schema 检查后才 ALTER（MySQL 8.4 不支持 ADD COLUMN IF NOT EXISTS）。 */
    private void addColumnIfMissing(String column, String definition) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 't_tech_work_order' AND COLUMN_NAME = ?",
                Integer.class, column);
        if (count == null || count == 0) {
            try {
                jdbcTemplate.execute("ALTER TABLE t_tech_work_order ADD COLUMN " + column + " " + definition);
            } catch (DataAccessException ex) {
                // 并发启动/人工预加列窗口：MySQL 1060 = Duplicate column name，视为已完成
                if (!isDuplicateColumn(ex)) throw ex;
            }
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
