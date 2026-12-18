package com.lanlink.shopping.module.techservice.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/** 运营端更新服务商画像的入参；null 表示清空该画像字段。 */
@Data
public class SupplierProfileRequest {

    @Size(max = 8, message = "服务业务类型最多选择 8 项")
    private List<String> serviceBusinessTypes;

    @Size(max = 8, message = "服务标签最多 8 个")
    private List<String> serviceTags;

    @Min(value = 0, message = "响应 SLA 不能为负数")
    @Max(value = 720, message = "响应 SLA 不能超过 720 小时")
    private Integer slaResponseHours;

    @Min(value = 0, message = "到场 SLA 不能为负数")
    @Max(value = 720, message = "到场 SLA 不能超过 720 小时")
    private Integer slaOnsiteHours;

    @Min(value = 0, message = "验收周期不能为负数")
    @Max(value = 365, message = "验收周期不能超过 365 天")
    private Integer slaAcceptanceDays;

    @DecimalMin(value = "0.00", message = "服务评分不能低于 0")
    @DecimalMax(value = "5.00", message = "服务评分不能高于 5")
    private BigDecimal serviceRating;

    @Min(value = 0, message = "案例数不能为负数")
    @Max(value = 100000, message = "案例数超出可受理范围")
    private Integer caseCount;
}
