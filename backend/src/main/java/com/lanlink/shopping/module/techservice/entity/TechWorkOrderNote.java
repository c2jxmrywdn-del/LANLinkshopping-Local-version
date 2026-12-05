package com.lanlink.shopping.module.techservice.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 服务工单沟通记录。客户和接单专人看到的是同一条时间线。
 */
@Data
@TableName("t_tech_work_order_note")
public class TechWorkOrderNote {
    @TableId(type = IdType.AUTO)
    private Long noteId;
    private Long orderId;
    private Long senderUserId;
    private String senderName;
    private String content;
    private LocalDateTime createTime;
    @TableLogic
    private Integer deleted;
}
