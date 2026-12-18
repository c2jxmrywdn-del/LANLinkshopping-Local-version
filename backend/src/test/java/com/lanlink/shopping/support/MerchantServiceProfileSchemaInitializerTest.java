package com.lanlink.shopping.support;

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

/** 服务商画像列必须幂等补齐，冲突 1060 视为已完成。 */
class MerchantServiceProfileSchemaInitializerTest {

    @Test
    void addsAllMissingProfileColumnsForLegacyMerchantTable() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(0);

        new MerchantServiceProfileSchemaInitializer(jdbc).run(null);

        verify(jdbc, times(7)).execute(contains("ALTER TABLE t_merchant ADD COLUMN"));
        verify(jdbc).execute(contains("ADD COLUMN service_business_types VARCHAR(255)"));
        verify(jdbc).execute(contains("ADD COLUMN service_rating DECIMAL(3,2) NOT NULL DEFAULT 5.00"));
        verify(jdbc).execute(contains("ADD COLUMN case_count INT NOT NULL DEFAULT 0"));
    }

    @Test
    void doesNotAlterWhenColumnsAlreadyExist() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(1);

        new MerchantServiceProfileSchemaInitializer(jdbc).run(null);

        verify(jdbc, never()).execute(contains("ALTER TABLE t_merchant ADD COLUMN"));
    }

    @Test
    void duplicateColumnRaceIsIgnored() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(0);
        SQLException duplicate = new SQLException("Duplicate column name", "42S21", 1060);
        doThrow(new DataIntegrityViolationException("duplicate", duplicate))
                .when(jdbc).execute(contains("ADD COLUMN service_business_types"));

        assertDoesNotThrow(() -> new MerchantServiceProfileSchemaInitializer(jdbc).run(null));
        verify(jdbc).execute(contains("ADD COLUMN service_tags"));
    }
}
