package com.lanlink.shopping.module.agriculture.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 助农对接申请（采购方/渠道对接滞销农产品，或农户发布滞销求助）。
 * 提交需登录；平台审核后跟进对接。
 */
@Data
@TableName("t_agri_consult")
public class AgriConsult {
    @TableId(type = IdType.AUTO)
    private Long consultId;
    private String consultNo;
    private Long userId;
    private Long productId;
    private String type;
    private String title;
    private String description;
    private String contactName;
    private String contactPhone;
    private String status;
    private String note;
    private LocalDateTime createTime;
    private LocalDateTime updateTime;
}
