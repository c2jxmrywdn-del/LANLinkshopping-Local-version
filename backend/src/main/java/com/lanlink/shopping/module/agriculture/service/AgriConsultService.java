package com.lanlink.shopping.module.agriculture.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.module.agriculture.domain.AgriNoGenerator;
import com.lanlink.shopping.module.agriculture.entity.AgriConsult;
import com.lanlink.shopping.module.agriculture.entity.AgriProduct;
import com.lanlink.shopping.module.agriculture.mapper.AgriConsultMapper;
import com.lanlink.shopping.module.agriculture.mapper.AgriProductMapper;
import com.lanlink.shopping.module.agriculture.dto.AgriConsultRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;

/** 助农对接申请写入：登录用户提交采购对接 / 滞销求助，平台跟进。 */
@Service
public class AgriConsultService {

    private static final String TYPE_PURCHASE = "PURCHASE";
    private static final String TYPE_HELP = "HELP";
    private static final String STATUS_SUBMITTED = "SUBMITTED";
    private static final String STATUS_PUBLISHED = "PUBLISHED";

    private final AgriConsultMapper consultMapper;
    private final AgriProductMapper productMapper;

    public AgriConsultService(AgriConsultMapper consultMapper, AgriProductMapper productMapper) {
        this.consultMapper = consultMapper;
        this.productMapper = productMapper;
    }

    /** 提交对接申请。仅登录用户本人可提交；type 只接受 PURCHASE / HELP，非法或空按 PURCHASE。 */
    @Transactional
    public AgriConsult submit(Long userId, AgriConsultRequest req) {
        if (userId == null) {
            throw new IllegalStateException("未登录用户不能提交助农对接申请");
        }
        String type = normalizeType(req.getType());
        Long productId = req.getProductId();
        if (TYPE_PURCHASE.equals(type) && productId != null) {
            // 采购对接关联的滞销农产品必须存在且在架，避免挂到已下架或不存在的货源
            AgriProduct product = productMapper.selectById(productId);
            if (product == null || !STATUS_PUBLISHED.equals(product.getStatus())) {
                return null;
            }
        }
        AgriConsult consult = new AgriConsult();
        consult.setConsultNo(AgriNoGenerator.next("AG"));
        consult.setUserId(userId);
        consult.setProductId(productId);
        consult.setType(type);
        consult.setTitle(trim(req.getTitle(), 200));
        consult.setDescription(trim(req.getDescription(), 2000));
        consult.setContactName(trim(req.getContactName(), 60));
        consult.setContactPhone(maskPhone(trim(req.getContactPhone(), 40)));
        consult.setStatus(STATUS_SUBMITTED);
        consultMapper.insert(consult);
        return consult;
    }

    /** 我的对接申请列表。 */
    public List<AgriConsult> myConsults(Long userId) {
        return consultMapper.selectList(Wrappers.<AgriConsult>lambdaQuery()
                .eq(AgriConsult::getUserId, userId)
                .orderByDesc(AgriConsult::getConsultId));
    }

    public AgriConsult detail(Long consultId) {
        return consultMapper.selectById(consultId);
    }

    private static String normalizeType(String raw) {
        String t = raw == null ? "" : raw.trim().toUpperCase();
        if (TYPE_HELP.equals(t)) return TYPE_HELP;
        return TYPE_PURCHASE;
    }

    private static String trim(String value, int max) {
        if (!StringUtils.hasText(value)) return null;
        String s = value.trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    /** 联系电话脱敏：保留前 3 后 4，中间以 * 替代；不足 7 位不脱敏但限制长度。 */
    static String maskPhone(String phone) {
        if (!StringUtils.hasText(phone)) return null;
        String p = phone.trim();
        if (p.length() < 7) return p.length() > 40 ? p.substring(0, 40) : p;
        return p.substring(0, 3) + "****" + p.substring(p.length() - 4);
    }
}
