package com.lanlink.shopping.module.techservice.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 技术解决方案服务工单：客户提交产线难题 → 后台发布 → 专人抢单对接。
 *
 * <p>与 {@link TechDemand} 的区别：TechDemand 是公开展示的技术需求（匿名、浏览量、需求大厅），
 * 本表是**私有工单**，含客户公司、地址与联系方式，只对工单所有者、接单专人、平台运营可见。
 *
 * <p>status 流转：SUBMITTED（已提交）→ PUBLISHED（后台已发布，可抢单）→ CLAIMED（已被接单）
 * → IN_PROGRESS（对接中）→ ACCEPTED（客户验收完成）；CANCELLED 为客户撤回。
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
    private String status;
    /** 接单专人（平台运营或指派的人员用户ID），抢单成功后写入 */
    private Long assigneeUserId;
    private String assigneeName;
    private LocalDateTime claimedAt;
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
