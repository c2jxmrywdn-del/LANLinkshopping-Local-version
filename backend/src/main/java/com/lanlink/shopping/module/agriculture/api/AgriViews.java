package com.lanlink.shopping.module.agriculture.api;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 助农产品板块对外响应契约（DTO）。
 * 实体不离开模块：Controller 只返回本类的 record，字段与表结构对应，
 * 敏感字段（联系方式）仅在对接申请提交时由登录用户本人填写，公开展示不含联系方式。
 */
public final class AgriViews {

    private AgriViews() {
    }

    public record Product(Long productId, String productNo, String name, String category,
                          String region, String quantity, String unit, String description,
                          String status, LocalDateTime createTime) {
    }

    public record Service(Long serviceId, String name, String category, String description,
                          Integer sort) {
    }

    public record Policy(Long policyId, String title, String issuer, String region, String category,
                         LocalDate publishDate, String summary, String url, String highlight,
                         Integer sort) {
    }

    public record Consult(Long consultId, String consultNo, Long productId, String type,
                          String title, String description, String contactName, String contactPhone,
                          String status, String note, LocalDateTime createTime) {
    }

    public record ProductPage(List<Product> records, long total, long page, long size) {
    }

    public record Overview(List<Product> products, List<Service> services,
                           List<Policy> policies, Map<String, Object> stats) {
    }
}
