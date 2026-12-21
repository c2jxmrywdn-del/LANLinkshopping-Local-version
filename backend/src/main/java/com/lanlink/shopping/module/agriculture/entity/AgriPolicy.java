package com.lanlink.shopping.module.agriculture.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * 助农政策（惠农/产销对接/冷链物流/电商助农等政策资讯）。
 * 公开展示，仅作业务对齐与申报参考，不代表政府对本平台的认定或背书。
 */
@Data
@TableName("t_agri_policy")
public class AgriPolicy {
    @TableId(type = IdType.AUTO)
    private Long policyId;
    private String title;
    private String issuer;
    private String region;
    private String category;
    private LocalDate publishDate;
    private String summary;
    private String url;
    private String highlight;
    private Integer sort;
    private Integer status;
    private LocalDateTime createTime;
}
