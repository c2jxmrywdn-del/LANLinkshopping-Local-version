package com.lanlink.shopping.module.agriculture.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 助农服务（产销对接/冷链物流/电商渠道/品牌包装/直播带货/政策申报等）。
 * 服务条目由平台维护，公开展示供农户与采购方了解可对接的能力。
 */
@Data
@TableName("t_agri_service")
public class AgriService {
    @TableId(type = IdType.AUTO)
    private Long serviceId;
    private String name;
    private String category;
    private String description;
    private Integer sort;
    private Integer status;
    private LocalDateTime createTime;
}
