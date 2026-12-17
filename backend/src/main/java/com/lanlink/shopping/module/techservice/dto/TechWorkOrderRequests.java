package com.lanlink.shopping.module.techservice.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

/** 技术解决方案服务工单的入参集合。 */
public final class TechWorkOrderRequests {

    private TechWorkOrderRequests() {
    }

    /** 客户提交工单：公司、地址、联系方式、需求、预算与附件。 */
    @Data
    public static class Create {
        @NotBlank(message = "请填写公司名称")
        @Size(max = 120, message = "公司名称不能超过 120 个字符")
        private String companyName;

        @NotBlank(message = "请填写联系人姓名")
        @Size(max = 40, message = "联系人姓名不能超过 40 个字符")
        private String contactName;

        @NotBlank(message = "请填写联系电话")
        @Pattern(regexp = "^1[3-9]\\d{9}$", message = "请填写正确的 11 位手机号")
        private String contactPhone;

        @Email(message = "请填写正确的电子邮箱")
        @Size(max = 120, message = "电子邮箱不能超过 120 个字符")
        private String contactEmail;

        @NotBlank(message = "请填写公司地址")
        @Size(max = 255, message = "地址不能超过 255 个字符")
        private String address;

        @NotBlank(message = "请描述实际需求")
        @Size(max = 4000, message = "需求描述不能超过 4000 个字符")
        private String demand;

        @DecimalMin(value = "0", message = "预算不能为负数")
        @DecimalMax(value = "99999999.99", message = "预算超出可受理范围")
        private BigDecimal budget;

        @Size(max = 32, message = "业务类型不能超过 32 个字符")
        private String businessType;

        /** 附件单号列表：先调 /attachment/upload 拿到 no，再随工单提交 */
        private List<String> attachmentNos;

        /** 对接方式偏好，取值 PHONE / EMAIL / MESSAGE */
        private List<String> contactChannels;
    }

    /** 后台发布工单到抢单池。 */
    @Data
    public static class Publish {
        @Size(max = 1000, message = "发布说明不能超过 1000 个字符")
        private String publishNote;
    }

    /** 工单沟通：客户或接单专人留下的一条说明。 */
    @Data
    public static class Note {
        @NotBlank(message = "请填写沟通内容")
        @Size(max = 1000, message = "沟通内容不能超过 1000 个字符")
        private String content;
    }

    /** 专人抢单。 */
    @Data
    public static class Claim {
        @NotNull(message = "缺少接单人")
        private Long assigneeUserId;

        @NotBlank(message = "缺少接单人姓名")
        @Size(max = 60, message = "接单人姓名不能超过 60 个字符")
        private String assigneeName;
    }

    /** 平台派单：服务商 + 陪跑人。 */
    @Data
    public static class Dispatch {
        @NotNull(message = "请选择服务商")
        private Long providerUserId;

        @Size(max = 60, message = "服务商名称不能超过 60 个字符")
        private String providerName;

        @NotNull(message = "请选择陪跑人")
        private Long escortUserId;

        @Size(max = 60, message = "陪跑人名称不能超过 60 个字符")
        private String escortName;

        @Size(max = 1000, message = "派单备注不能超过 1000 个字符")
        private String dispatchNote;
    }
}
