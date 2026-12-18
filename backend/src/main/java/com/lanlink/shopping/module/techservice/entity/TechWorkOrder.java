package com.lanlink.shopping.module.techservice.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 产线升级服务工单：客户提交产线难题 → 平台审核/发布 → 平台派单（服务商 + 陪跑人）→ 对接验收。
 *
 * <p>与 {@link TechDemand} 的区别：TechDemand 是公开展示的技术需求（匿名、浏览量、需求大厅），
 * 本表是**私有工单**，含客户公司、地址与联系方式，只对工单所有者、服务商、陪跑人、平台运营可见。
 *
 * <p>status 流转：SUBMITTED/PUBLISHED → DISPATCHED（平台已派单）→ IN_PROGRESS → ACCEPTED；
 * CLAIMED 为旧抢单路径兼容状态，可直接进入 IN_PROGRESS；CANCELLED 为客户撤回。
 */
@Data
@TableName("t_tech_work_order")
public class TechWorkOrder {
    @TableId(type = IdType.AUTO)
    private Long orderId;
    private String orderNo;
    private Long userId;
    private String companyName;
    private String contactName;
    private String contactPhone;
    private String contactEmail;
    private String address;
    private String demand;
    private BigDecimal budget;
    /** 产线升级业务类型；历史数据默认 OTHER */
    private String businessType;
    private String status;
    /** 旧抢单路径的接单人；历史 CLAIMED 数据按 provider 展示兜底 */
    private Long assigneeUserId;
    private String assigneeName;
    private LocalDateTime claimedAt;
    /** 平台派单后的服务商 */
    private Long providerUserId;
    private String providerName;
    /** 平台派单后的陪跑人 */
    private Long escortUserId;
    private String escortName;
    private Long dispatchedBy;
    private LocalDateTime dispatchedAt;
    private String dispatchNote;
    /** 开始对接（DISPATCHED/CLAIMED → IN_PROGRESS）时间，用于绩效口径 */
    private LocalDateTime startedAt;
    /** 验收完成（IN_PROGRESS → ACCEPTED）时间，用于绩效口径 */
    private LocalDateTime acceptedAt;
    /** 非持久化：服务商画像覆盖提示（派单时返回，不写库） */
    @TableField(exist = false)
    private String serviceProfileWarning;
    /** 后台发布时的补充说明（面向抢单方） */
    private String publishNote;
    private Long publishedBy;
    private LocalDateTime publishedAt;
    /** 对接方式偏好（PHONE / EMAIL / MESSAGE），可多选，逗号分隔 */
    private String contactChannels;
    private LocalDateTime createTime;
    private LocalDateTime updateTime;
    @TableLogic
    private Integer deleted;
}
