package com.lanlink.shopping.module.agriculture.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 滞销农产品（助农专区展示的货源）。
 * 由农民/合作社/产地端发布，公开展示供采购方对接；状态控制上下架。
 */
@Data
@TableName("t_agri_product")
public class AgriProduct {
    @TableId(type = IdType.AUTO)
    private Long productId;
    private String productNo;
    private String name;
    private String category;
    private String region;
    private String quantity;
    private String unit;
    private String description;
    private String status;
    private LocalDateTime createTime;
    private LocalDateTime updateTime;
}
