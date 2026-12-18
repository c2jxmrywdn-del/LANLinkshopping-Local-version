package com.lanlink.shopping.module.techservice.config;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.SQLException;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 工单新增列必须幂等补齐；已有列不得重复 ALTER。 */
class TechWorkOrderSchemaInitializerTest {

    @Test
    void addsAllMissingColumnsForLegacyTable() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(0);
        new TechWorkOrderSchemaInitializer(jdbc).run(null);

        verify(jdbc, times(10)).execute(contains("ALTER TABLE t_tech_work_order ADD COLUMN"));
        verify(jdbc).execute(contains("ADD COLUMN business_type VARCHAR(32) NOT NULL DEFAULT 'OTHER'"));
        verify(jdbc).execute(contains("ADD COLUMN provider_user_id BIGINT NULL"));
        verify(jdbc).execute(contains("ADD COLUMN dispatched_at DATETIME NULL"));
        verify(jdbc).execute(contains("ADD COLUMN started_at DATETIME NULL"));
        verify(jdbc).execute(contains("ADD COLUMN accepted_at DATETIME NULL"));
    }

    @Test
    void doesNotAlterWhenColumnsAlreadyExist() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(1);
        new TechWorkOrderSchemaInitializer(jdbc).run(null);

        verify(jdbc, never()).execute(contains("ALTER TABLE t_tech_work_order ADD COLUMN"));
    }

    @Test
    void duplicateColumnRaceIsIgnored() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(0);
        SQLException duplicate = new SQLException("Duplicate column name", "42S21", 1060);
        doThrow(new DataIntegrityViolationException("duplicate", duplicate))
                .when(jdbc).execute(contains("ADD COLUMN business_type"));

        assertDoesNotThrow(() -> new TechWorkOrderSchemaInitializer(jdbc).run(null));
        verify(jdbc).execute(contains("ADD COLUMN provider_user_id BIGINT NULL"));
    }
}
