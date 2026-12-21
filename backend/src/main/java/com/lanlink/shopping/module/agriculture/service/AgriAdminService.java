package com.lanlink.shopping.module.agriculture.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.module.agriculture.entity.AgriConsult;
import com.lanlink.shopping.module.agriculture.mapper.AgriConsultMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;

/** 助农对接申请运营：平台跟进对接状态（仅运营角色使用）。 */
@Service
public class AgriAdminService {

    private final AgriConsultMapper consultMapper;

    public AgriAdminService(AgriConsultMapper consultMapper) {
        this.consultMapper = consultMapper;
    }

    public List<AgriConsult> list(String status, String type) {
        String s = text(status);
        String t = text(type);
        return consultMapper.selectList(Wrappers.<AgriConsult>lambdaQuery()
                .eq(s != null, AgriConsult::getStatus, s)
                .eq(t != null, AgriConsult::getType, t)
                .orderByDesc(AgriConsult::getConsultId));
    }

    public AgriConsult detail(Long consultId) {
        return consultMapper.selectById(consultId);
    }

    /** 跟进对接状态（审核/对接中/完成/驳回）。状态值限定，避免任意写入。 */
    @Transactional
    public AgriConsult advance(Long consultId, String status, String note) {
        AgriConsult consult = consultMapper.selectById(consultId);
        if (consult == null) return null;
        String st = normalizeStatus(status);
        consult.setStatus(st);
        consult.setNote(StringUtils.hasText(note) ? note.trim() : null);
        consultMapper.updateById(consult);
        return consult;
    }

    private static String normalizeStatus(String raw) {
        String s = raw == null ? "" : raw.trim().toUpperCase();
        switch (s) {
            case "REVIEWING", "DISPATCHED", "IN_PROGRESS", "ACCEPTED", "REJECTED", "CANCELLED":
                return s;
            default:
                return "SUBMITTED";
        }
    }

    private static String text(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
