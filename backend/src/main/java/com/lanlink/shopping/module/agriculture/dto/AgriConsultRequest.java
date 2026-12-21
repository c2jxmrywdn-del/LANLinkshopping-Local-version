package com.lanlink.shopping.module.agriculture.dto;

import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 助农对接申请提交请求（登录用户本人提交，需 CSRF）。
 */
@Data
public class AgriConsultRequest {
    /** 对接类型：PURCHASE 采购对接 / HELP 滞销求助 */
    private String type;
    /** 关联滞销农产品 ID（采购对接时可关联） */
    private Long productId;
    @Size(max = 200, message = "标题不能超过 200 字")
    private String title;
    @Size(max = 2000, message = "描述不能超过 2000 字")
    private String description;
    @Size(max = 60, message = "联系人不能超过 60 字")
    private String contactName;
    @Size(max = 40, message = "联系电话不能超过 40 字")
    private String contactPhone;
}
