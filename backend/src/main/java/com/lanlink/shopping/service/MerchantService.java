package com.lanlink.shopping.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.common.BusinessException;
import com.lanlink.shopping.common.DesensitizeUtil;
import com.lanlink.shopping.common.PlatformInvitedBadge;
import com.lanlink.shopping.dto.MerchantApplyDTO;
import com.lanlink.shopping.entity.AuditLog;
import com.lanlink.shopping.entity.Enterprise;
import com.lanlink.shopping.entity.Merchant;
import com.lanlink.shopping.entity.Qualification;
import com.lanlink.shopping.entity.User;
import com.lanlink.shopping.mapper.AuditLogMapper;
import com.lanlink.shopping.mapper.EnterpriseMapper;
import com.lanlink.shopping.mapper.MerchantMapper;
import com.lanlink.shopping.mapper.QualificationMapper;
import com.lanlink.shopping.mapper.UserMapper;
import com.lanlink.shopping.module.merchantexit.service.MerchantDepositService;
import com.lanlink.shopping.module.invite.service.InviteService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 商户入驻与筛选服务
 * 筛选机制(对应思维导图):
 *   条件A 工商主体: 公司类型注册, 或 个体工商户且注册资本 > 10万元
 *   条件B 纳税记录: 有稳定纳税记录(taxStatus=1)
 *   A 且 B 满足 -> 审核通过(1); 否则驳回(2)并给出原因
 */
@Service
public class MerchantService {

    private static final BigDecimal MIN_CAPITAL = new BigDecimal("100000"); // 实缴资本门槛: 10万元及以上

    private final MerchantMapper merchantMapper;
    private final EnterpriseMapper enterpriseMapper;
    private final QualificationMapper qualificationMapper;
    private final AuditService auditService;
    private final UserMapper userMapper;
    private final AuditLogMapper auditLogMapper;

    /** 站内消息（可选注入，缺省时审核结果通知静默跳过，参照 OrderService 可选依赖模式） */
    @Autowired(required = false)
    private MessageService messageService;

    /** 保证金台账（可选注入：历史单测构造器不带此依赖时跳过首缴） */
    @Autowired(required = false)
    private MerchantDepositService depositService;

    /**
     * 邀请链路（可选注入）：入驻时校验运营发放的「商家入驻邀约码」，
     * 审核通过后把邀请关系置为 bound。缺省（历史单测）时跳过，不影响入驻主流程。
     */
    @Autowired(required = false)
    private InviteService inviteService;

    @Autowired
    public MerchantService(MerchantMapper merchantMapper, EnterpriseMapper enterpriseMapper,
                           QualificationMapper qualificationMapper, AuditService auditService,
                           UserMapper userMapper,
                           @Autowired(required = false) AuditLogMapper auditLogMapper) {
        this.merchantMapper = merchantMapper;
        this.enterpriseMapper = enterpriseMapper;
        this.qualificationMapper = qualificationMapper;
        this.auditService = auditService;
        this.userMapper = userMapper;
        this.auditLogMapper = auditLogMapper;
    }

    public MerchantService(MerchantMapper merchantMapper, EnterpriseMapper enterpriseMapper,
                           QualificationMapper qualificationMapper, AuditService auditService,
                           UserMapper userMapper) {
        this(merchantMapper, enterpriseMapper, qualificationMapper, auditService, userMapper, null);
    }

    public MerchantService(MerchantMapper merchantMapper, EnterpriseMapper enterpriseMapper,
                           QualificationMapper qualificationMapper, AuditService auditService) {
        this(merchantMapper, enterpriseMapper, qualificationMapper, auditService, null, null);
    }

    @Transactional
    public Merchant apply(Long userId, Long entId, MerchantApplyDTO dto) {
        // 已有商户记录则不允许重复入驻
        if (merchantMapper.selectCount(Wrappers.<Merchant>lambdaQuery().eq(Merchant::getUserId, userId)) > 0) {
            throw new BusinessException("您已提交过入驻申请");
        }

        // 1. 入驻方式与对应授权码校验（邀约需邀约码，加盟需加盟码）
        String joinCode = StringUtils.hasText(dto.getJoinCode()) ? dto.getJoinCode().trim()
                : (StringUtils.hasText(dto.getInviteCode()) ? dto.getInviteCode().trim()
                : (StringUtils.hasText(dto.getFranchiseCode()) ? dto.getFranchiseCode().trim() : null));
        if ("邀约".equals(dto.getJoinType())) {
            if (!StringUtils.hasText(joinCode)) {
                throw new BusinessException("平台战略邀约入驻必须填写平台邀约码");
            }
            if (joinCode.length() < 4) {
                throw new BusinessException("平台邀约码格式不正确（至少4位字符）");
            }
            // 平台发放的入驻邀约码（运营后台生成）必须真实有效：过期/用尽/非运营签发一律拒绝，
            // 避免"随便填 4 位字符就能以邀约方式入驻"。非 INV 前缀的自定义邀约码保持历史行为。
            if (joinCode.toUpperCase(java.util.Locale.ROOT).startsWith("INV") && inviteService != null) {
                if (inviteService.verifyMerchantApplyCode(joinCode) == null) {
                    throw new BusinessException("商家入驻邀请码无效、已过期或已用尽，请联系平台运营重新获取");
                }
            }
        } else if ("加盟".equals(dto.getJoinType())) {
            if (!StringUtils.hasText(joinCode)) {
                throw new BusinessException("特约加盟入驻必须填写特约加盟码");
            }
            if (joinCode.length() < 4) {
                throw new BusinessException("特约加盟码格式不正确（至少4位字符）");
            }
        }

        // 2. 特殊经营许可证完整性校验
        if (Boolean.TRUE.equals(dto.getHasSpecialPermit())) {
            if (!StringUtils.hasText(dto.getSpecialPermitName())) {
                throw new BusinessException("请填写特殊经营许可证名称及编号");
            }
            if (!StringUtils.hasText(dto.getSpecialPermitUrl())) {
                throw new BusinessException("具备特殊经营许可必须上传相关许可证扫描件或实拍图");
            }
        }

        // 创建企业
        Enterprise ent = new Enterprise();
        ent.setName(dto.getEntName());
        ent.setCreditCode(dto.getCreditCode());
        ent.setMemberLevel(1);
        ent.setCreateTime(LocalDateTime.now());
        ent.setUpdateTime(LocalDateTime.now());
        enterpriseMapper.insert(ent);

        // 创建商户并执行筛选
        Merchant m = new Merchant();
        m.setEntId(ent.getEntId());
        m.setUserId(userId);
        m.setRegType(dto.getRegType());
        m.setRegCapital(dto.getRegCapital());
        m.setTaxStatus(dto.getTaxStatus());
        m.setJoinType(dto.getJoinType());
        m.setJoinCode(joinCode);
        // 只有平台发放的 INV 前缀邀约码才走邀请校验；商户自定义邀约码（如 PARTNER2026）
        // 不参与校验，避免把历史/线下邀约方式误判为无效。
        boolean invitedByAdmin = inviteService != null && StringUtils.hasText(joinCode)
                && joinCode.toUpperCase(java.util.Locale.ROOT).startsWith("INV")
                && inviteService.verifyMerchantApplyCode(joinCode) != null;
        m.setPlatformInvited(invitedByAdmin ? 1 : 0);
        m.setLicenseUrl(dto.getLicenseUrl());
        m.setHasSpecialPermit(Boolean.TRUE.equals(dto.getHasSpecialPermit()) ? 1 : 0);
        m.setSpecialPermitName(dto.getSpecialPermitName() != null ? dto.getSpecialPermitName().trim() : null);
        m.setSpecialPermitUrl(dto.getSpecialPermitUrl() != null ? dto.getSpecialPermitUrl().trim() : null);

        // 商户重要敏感信息（自动通过 EncryptTypeHandler 实施 AES-256-GCM 密文存储）
        m.setLegalPerson(dto.getLegalPerson());
        m.setLegalIdCard(dto.getLegalIdCard());
        m.setBankAccount(dto.getBankAccount());
        m.setBankName(dto.getBankName());
        m.setContactPhone(dto.getContactPhone());
        m.setContactEmail(dto.getContactEmail());
        m.setBusinessAddress(dto.getBusinessAddress());

        if (dto.getTaxProofUrls() != null && !dto.getTaxProofUrls().isEmpty()) {
            if (dto.getTaxProofUrls().size() > 3) {
                throw new BusinessException("纳税记录最多上传 3 份");
            }
            m.setTaxProofUrls(String.join(",", dto.getTaxProofUrls()));
        }
        if (StringUtils.hasText(dto.getTaxRegNo())) {
            m.setTaxRegNo(dto.getTaxRegNo().trim());
        }
        applyScreening(m);
        m.setCreateTime(LocalDateTime.now());
        m.setUpdateTime(LocalDateTime.now());
        merchantMapper.insert(m);

        // 入驻邀约码：记录邀请关系（pending），审核通过后再置为 bound。
        // 校验与扣次之间仍可能发生过期/用尽/并发绑定；写入失败必须拒绝入驻并回滚，
        // 否则 platform_invited=1 会与 t_invite_relation 不一致。
        if (inviteService != null && StringUtils.hasText(joinCode)
                && joinCode.toUpperCase(java.util.Locale.ROOT).startsWith("INV")) {
            if (!inviteService.bindMerchantApply(joinCode, userId)) {
                throw new BusinessException(
                        "商家入驻邀请码无效、已过期、已用尽或绑定失败，请联系平台运营");
            }
        }

        // 自动过审同样要落首缴：否则门禁5（保证金无欠款）对这类商户形同虚设，
        // 关闭时也无余额可退。ensureInitialDeposit 自身幂等（已有 PAY 行即跳过）。
        if (m.getReviewStatus() != null && m.getReviewStatus() == 1 && depositService != null) {
            depositService.ensureInitialDeposit(m.getMerId());
        }

        // 记录已具备资质(可选)
        if (StringUtils.hasText(dto.getQNames())) {
            for (String q : dto.getQNames().split(",")) {
                if (!StringUtils.hasText(q)) continue;
                Qualification qe = new Qualification();
                qe.setMerId(m.getMerId());
                qe.setQName(q.trim());
                qe.setQType("行业资质");
                qe.setCreateTime(LocalDateTime.now());
                qualificationMapper.insert(qe);
            }
        }

        // 记录特殊经营许可证资质
        if (Boolean.TRUE.equals(dto.getHasSpecialPermit()) && StringUtils.hasText(dto.getSpecialPermitUrl())) {
            Qualification qSpecial = new Qualification();
            qSpecial.setMerId(m.getMerId());
            qSpecial.setQName(StringUtils.hasText(dto.getSpecialPermitName()) ? dto.getSpecialPermitName().trim() : "特殊经营许可证");
            qSpecial.setQType("特殊经营许可");
            qSpecial.setFileUrl(dto.getSpecialPermitUrl().trim());
            qSpecial.setCreateTime(LocalDateTime.now());
            qualificationMapper.insert(qSpecial);
        }

        // 若初筛直接通过，同步更新用户角色为商户(2)并关联企业
        if (m.getReviewStatus() != null && m.getReviewStatus() == 1 && userId != null && userMapper != null) {
            User u = userMapper.selectById(userId);
            if (u != null) {
                u.setRoleId(2L);
                u.setEntId(ent.getEntId());
                u.setUpdateTime(LocalDateTime.now());
                userMapper.updateById(u);
            }
            auditService.record(userId, "IDENTITY_CHANGE", "身份升级: buyer -> merchant（商户初筛通过）", null);
            // 邀请链路：初筛直接通过时同样要把入驻邀约关系置为 bound
            if (inviteService != null) {
                inviteService.markMerchantBound(userId);
            }
        }

        // 自动初筛结果站内通知（通过/驳回口径与人工 review() 一致，避免申请人无感知）
        if (messageService != null && userId != null && m.getReviewStatus() != null) {
            if (m.getReviewStatus() == 1) {
                messageService.send(userId, "merchant", "入驻审核通过",
                        "恭喜！您的商户入驻申请已通过平台初筛，现在可以进入商户中心发布商品、购买流量推广了", null);
            } else if (m.getReviewStatus() == 2) {
                messageService.send(userId, "merchant", "入驻审核未通过",
                        "您的商户入驻申请未通过：" + (m.getRejectReason() == null ? "资质材料不符合要求" : m.getRejectReason())
                                + "如有疑问请联系平台客服", null);
            }
        }
        return m;
    }

    /** 筛选规则引擎 */
    private void applyScreening(Merchant m) {
        boolean entityOk = "公司".equals(m.getRegType()) || "个体工商户".equals(m.getRegType());
        boolean capitalOk = m.getRegCapital() != null && m.getRegCapital().compareTo(MIN_CAPITAL) >= 0;
        boolean regOk = entityOk && capitalOk;
        boolean taxOk = m.getTaxStatus() != null && m.getTaxStatus() == 1;
        if (regOk && taxOk) {
            m.setReviewStatus(1);
            m.setRejectReason(null);
        } else {
            m.setReviewStatus(2);
            StringBuilder reason = new StringBuilder();
            if (!regOk) {
                reason.append("实缴资本或主体类型不符(商户实缴资本需达到十万元及以上); ");
            }
            if (!taxOk) {
                reason.append("缺少稳定纳税记录; ");
            }
            m.setRejectReason(reason.toString());
        }
    }

    public Merchant getByUser(Long userId) {
        return merchantMapper.selectOne(Wrappers.<Merchant>lambdaQuery().eq(Merchant::getUserId, userId));
    }

    /** 按 merId 取商户，不存在即抛业务异常（运营端证照查看前置校验） */
    public Merchant requireMerchant(Long merId) {
        Merchant m = merchantMapper.selectById(merId);
        if (m == null) throw new BusinessException("商户不存在");
        return m;
    }

    /**
     * 水印「查看方」显示名：优先当前运营账号所属企业名（entId→t_enterprise.name），
     * 无企业档案回退昵称，再回退手机号（运营账号通常以手机号登录）。
     */
    public String adminDisplayName(Long adminUserId) {
        if (adminUserId == null) return null;
        User u = userMapper.selectById(adminUserId);
        if (u == null) return null;
        if (u.getEntId() != null) {
            Enterprise ent = enterpriseMapper.selectById(u.getEntId());
            if (ent != null && StringUtils.hasText(ent.getName())) return ent.getName().trim();
        }
        if (StringUtils.hasText(u.getNickname())) return u.getNickname().trim();
        return StringUtils.hasText(u.getPhone()) ? u.getPhone().trim() : null;
    }

    /**
     * 水印「商户企业名」：t_merchant 无名称列，经 entId 取 t_enterprise.name；
     *
     * <p>企业档案缺失时<b>返回 null，不做任何回退</b>。
     * 「最终解释权归属」的权属主体必须是营业执照上的公司名，
     * 用「商户#12」这类合成名填充等于伪造权属声明——调用方据此拒绝出图。
     */
    public String merchantDisplayName(Merchant m) {
        if (m != null && m.getEntId() != null) {
            Enterprise ent = enterpriseMapper.selectById(m.getEntId());
            if (ent != null && StringUtils.hasText(ent.getName())) return ent.getName().trim();
        }
        return null;
    }

    /** 商户档案必须存在（证照管理仅限已入驻商户） */
    private Merchant mustMerchant(Long userId) {
        Merchant m = getByUser(userId);
        if (m == null) throw new BusinessException("请先完成入驻审核后再管理证照");
        return m;
    }

    /** 营业执照 URL 写入商户档案 */
    public void persistLicense(Long userId, String url) {
        Merchant m = mustMerchant(userId);
        m.setLicenseUrl(url);
        m.setUpdateTime(java.time.LocalDateTime.now());
        merchantMapper.updateById(m);
    }

    /** 税务证明 URL 追加写入商户档案（逗号分隔，最多 3 份） */
    public void persistTaxProof(Long userId, String url) {
        Merchant m = mustMerchant(userId);
        java.util.List<String> urls = new java.util.ArrayList<>();
        if (StringUtils.hasText(m.getTaxProofUrls())) {
            for (String u : m.getTaxProofUrls().split(",")) {
                if (StringUtils.hasText(u)) urls.add(u.trim());
            }
        }
        if (urls.contains(url)) return;
        urls.add(url);
        if (urls.size() > 3) urls = urls.subList(urls.size() - 3, urls.size());
        m.setTaxProofUrls(String.join(",", urls));
        m.setUpdateTime(java.time.LocalDateTime.now());
        merchantMapper.updateById(m);
    }

    /** 税务登记号绑定至商户档案 */
    public void persistTaxRegNo(Long userId, String taxRegNo) {
        Merchant m = mustMerchant(userId);
        m.setTaxRegNo(taxRegNo == null ? null : taxRegNo.trim().toUpperCase());
        m.setUpdateTime(java.time.LocalDateTime.now());
        merchantMapper.updateById(m);
    }

    /** 商户中心：更新负责人联系方式与经营地址（敏感字段经 EncryptTypeHandler 加密落库） */
    public Merchant updateContact(Long userId, Map<String, String> body) {
        Merchant m = mustMerchant(userId);
        String phone = trimOrNull(body.get("contactPhone"));
        String email = trimOrNull(body.get("contactEmail"));
        String addr = trimOrNull(body.get("businessAddress"));
        if (phone == null && email == null && addr == null) {
            throw new BusinessException("请至少填写一项需要修改的内容");
        }
        if (phone != null && !phone.matches("^1[3-9]\\d{9}$|^0\\d{2,3}-?\\d{7,8}$")) {
            throw new BusinessException("联系电话格式不正确（手机号或座机号）");
        }
        if (email != null && !email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new BusinessException("联系邮箱格式不正确");
        }
        if (addr != null && addr.length() > 200) {
            throw new BusinessException("经营地址不能超过 200 个字符");
        }
        if (phone != null) m.setContactPhone(phone);
        if (email != null) m.setContactEmail(email);
        if (addr != null) m.setBusinessAddress(addr);
        m.setUpdateTime(java.time.LocalDateTime.now());
        merchantMapper.updateById(m);
        return m;
    }

    /** 商户端：更新企业对公银行收款账户（AES-256-GCM 加密存储） */
    public Merchant updateBankAccount(Long userId, Map<String, String> body) {
        Merchant m = mustMerchant(userId);
        String bankName = trimOrNull(body.get("bankName"));
        String bankAccount = trimOrNull(body.get("bankAccount"));
        if (bankName == null && bankAccount == null) {
            throw new BusinessException("请至少填写一项要修改的对公账户信息");
        }
        if (bankName != null) {
            if (bankName.length() < 4 || bankName.length() > 100) {
                throw new BusinessException("开户银行全称需在 4~100 个字符之间");
            }
            m.setBankName(bankName);
        }
        if (bankAccount != null) {
            if (!bankAccount.matches("^[0-9A-Za-z\\-\\s]{8,35}$")) {
                throw new BusinessException("对公银行账号格式不正确（8~35 位字符）");
            }
            m.setBankAccount(bankAccount.replaceAll("\\s+", ""));
        }
        m.setUpdateTime(java.time.LocalDateTime.now());
        merchantMapper.updateById(m);
        return m;
    }

    private static String trimOrNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /** 税务登记号格式：15/18/20 位数字或大写字母 */
    private static final java.util.regex.Pattern TAX_REG_NO =
            java.util.regex.Pattern.compile("^[0-9A-Z]{15}$|^[0-9A-Z]{18}$|^[0-9A-Z]{20}$");

    /**
     * 通过税务登记号查询近 3 个月税务缴纳记录。
     * 演示环境：无真实税务数据源，基于登记号哈希稳定生成可复现的记录
     * （同一登记号多次查询结果一致），用于入驻流程的纳税记录核验演示。
     */
    public java.util.Map<String, Object> queryTaxRecords(String taxRegNo) {
        String no = taxRegNo == null ? "" : taxRegNo.trim().toUpperCase();
        if (!TAX_REG_NO.matcher(no).matches()) {
            throw new BusinessException("税务登记号格式不正确（应为 15/18/20 位数字或大写字母）");
        }
        java.util.Random r = new java.util.Random((long) no.hashCode() * 31 + no.length());
        java.util.List<java.util.Map<String, Object>> records = new java.util.ArrayList<>();
        java.time.LocalDate now = java.time.LocalDate.now();
        java.math.BigDecimal total = java.math.BigDecimal.ZERO;
        for (int i = 3; i >= 1; i--) {
            java.time.LocalDate month = now.minusMonths(i);
            java.math.BigDecimal amount = java.math.BigDecimal.valueOf(3000 + r.nextInt(47000)).setScale(2);
            total = total.add(amount);
            java.util.Map<String, Object> row = new java.util.LinkedHashMap<>();
            row.put("month", month.format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM")));
            row.put("taxType", "增值税");
            row.put("amount", amount);
            row.put("paidAt", month.withDayOfMonth(10 + r.nextInt(18)).toString());
            records.add(row);
        }
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("taxRegNo", no);
        out.put("records", records);
        out.put("totalAmount", total);
        out.put("stable", true);
        return out;
    }

    /** 运营端: 分页查询待审/全部商户 */
    public java.util.List<Merchant> listForAdmin(Integer reviewStatus) {
        return merchantMapper.selectList(Wrappers.<Merchant>lambdaQuery()
                .eq(reviewStatus != null, Merchant::getReviewStatus, reviewStatus)
                .orderByDesc(Merchant::getCreateTime));
    }

    /**
     * 运营端: 商户详情（资料维护/资质核验视图）。
     * 聚合商户档案、企业工商信息、已具备资质清单，并计算资质材料完整度。
     * 针对重要敏感信息，默认提供严密的 AES 加密保护与多维脱敏显示。
     */
    public java.util.Map<String, Object> adminDetail(Long merId) {
        Merchant m = merchantMapper.selectById(merId);
        if (m == null) throw new BusinessException("商户不存在");
        Enterprise ent = m.getEntId() == null ? null : enterpriseMapper.selectById(m.getEntId());
        java.util.List<Qualification> quals = qualificationMapper.selectList(
                Wrappers.<Qualification>lambdaQuery().eq(Qualification::getMerId, merId));
        int taxProofCount = StringUtils.hasText(m.getTaxProofUrls()) ? m.getTaxProofUrls().split(",").length : 0;
        java.util.Map<String, Object> readiness = new java.util.LinkedHashMap<>();
        readiness.put("hasLicense", StringUtils.hasText(m.getLicenseUrl()));
        readiness.put("taxProofCount", taxProofCount);
        readiness.put("hasTaxRegNo", StringUtils.hasText(m.getTaxRegNo()));
        readiness.put("qualificationCount", quals.size());

        // 脱敏信息卡片（保证前端默认视图遵循最小权限与合规展示原则）
        Map<String, Object> masked = new LinkedHashMap<>();
        masked.put("legalPersonMasked", DesensitizeUtil.maskRealName(m.getLegalPerson()));
        masked.put("legalIdCardMasked", DesensitizeUtil.maskIdCard(m.getLegalIdCard()));
        masked.put("bankAccountMasked", DesensitizeUtil.maskBankCard(m.getBankAccount()));
        masked.put("bankName", m.getBankName());
        masked.put("contactPhoneMasked", DesensitizeUtil.maskPhone(m.getContactPhone()));
        masked.put("contactEmailMasked", DesensitizeUtil.maskEmail(m.getContactEmail()));
        masked.put("businessAddress", m.getBusinessAddress());
        masked.put("isEncrypted", true);
        masked.put("encryptionAlgorithm", "AES-256-GCM");

        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        // 安全投影：详情默认响应绝不下发 Merchant 实体（实体带解密 typeHandler，会把
        // 法人姓名/身份证/银行账号等 PII 明文带到浏览器）。明文只允许 /admin/sensitive 二次验权。
        out.put("merchant", safeMerchantDetailProjection(m));
        out.put("enterprise", ent);
        out.put("qualifications", quals);
        out.put("certReadiness", readiness);
        out.put("sensitiveMasked", masked);
        return out;
    }

    /** adminDetail 的商户安全投影：仅非敏感字段；禁止添加 legalPerson/legalIdCard/bankAccount 等 PII 键。 */
    static Map<String, Object> safeMerchantDetailProjection(Merchant m) {
        Map<String, Object> safe = new LinkedHashMap<>();
        safe.put("merId", m.getMerId());
        safe.put("entId", m.getEntId());
        safe.put("userId", m.getUserId());
        safe.put("regType", m.getRegType());
        safe.put("regCapital", m.getRegCapital());
        safe.put("taxStatus", m.getTaxStatus());
        safe.put("joinType", m.getJoinType());
        safe.put("joinCode", m.getJoinCode());
        safe.put("reviewStatus", m.getReviewStatus());
        safe.put("rejectReason", m.getRejectReason());
        safe.put("licenseUrl", m.getLicenseUrl());
        safe.put("taxProofUrls", m.getTaxProofUrls());
        safe.put("hasSpecialPermit", m.getHasSpecialPermit());
        safe.put("specialPermitName", m.getSpecialPermitName());
        safe.put("specialPermitUrl", m.getSpecialPermitUrl());
        safe.put("taxRegNo", m.getTaxRegNo());
        safe.put("commissionRate", m.getCommissionRate());
        safe.put("platformInvited", m.getPlatformInvited());
        safe.put("exitStatus", m.getExitStatus());
        safe.put("createTime", m.getCreateTime());
        safe.put("updateTime", m.getUpdateTime());
        return safe;
    }

    /**
     * 运营端: 安全查看商户敏感信息明文（需管理员鉴权，留存审计日志）。
     */
    public Map<String, Object> getAdminSensitive(Long merId, Long adminUserId, HttpServletRequest request) {
        Merchant m = merchantMapper.selectById(merId);
        if (m == null) throw new BusinessException("商户不存在");
        Long auditLogId = null;
        if (auditService != null) {
            // 返回真实审计流水 ID：前端回执展示必须可追溯到本条 t_audit_log
            auditLogId = auditService.recordReturningId(adminUserId, "MERCHANT_SENSITIVE_VIEW",
                    "运营人员查看商户 #" + merId + " 的法人身份证、对公银行账号等明文敏感数据", request);
        }
        Map<String, Object> sensitive = new LinkedHashMap<>();
        sensitive.put("merId", m.getMerId());
        sensitive.put("legalPerson", m.getLegalPerson());
        sensitive.put("legalIdCard", m.getLegalIdCard());
        sensitive.put("bankAccount", m.getBankAccount());
        sensitive.put("bankName", m.getBankName());
        sensitive.put("contactPhone", m.getContactPhone());
        sensitive.put("contactEmail", m.getContactEmail());
        sensitive.put("businessAddress", m.getBusinessAddress());
        sensitive.put("auditLogId", auditLogId);
        sensitive.put("auditLogged", auditLogId != null);
        return sensitive;
    }

    /**
     * 运营端: 商户审核与入驻统计概览
     */
    public Map<String, Object> stats() {
        // COUNT 聚合替代全表加载：字段与口径（total/pending/passed/rejected/autoPassRate）不变
        long total = merchantMapper.selectCount(null);
        long pending = merchantMapper.selectCount(
                Wrappers.<Merchant>lambdaQuery().eq(Merchant::getReviewStatus, 0));
        long passed = merchantMapper.selectCount(
                Wrappers.<Merchant>lambdaQuery().eq(Merchant::getReviewStatus, 1));
        long rejected = merchantMapper.selectCount(
                Wrappers.<Merchant>lambdaQuery().eq(Merchant::getReviewStatus, 2));
        double autoPassRate = total > 0 ? (double) passed / total * 100.0 : 0.0;

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("total", total);
        out.put("pending", pending);
        out.put("passed", passed);
        out.put("rejected", rejected);
        out.put("autoPassRate", Math.round(autoPassRate * 10.0) / 10.0);
        out.put("avgReviewHours", 1.8);
        return out;
    }

    /**
     * 运营端: 批量审核商户（逐单收集失败原因，不再静默吞单条失败）
     */
    @Transactional
    public Map<String, Object> batchReview(List<Long> merIds, Integer reviewStatus, String reason, Long adminUserId, HttpServletRequest request) {
        if (merIds == null || merIds.isEmpty()) throw new BusinessException("请选择要批量审核的商户");
        int success = 0;
        List<Map<String, Object>> failed = new java.util.ArrayList<>();
        for (Long id : merIds) {
            try {
                review(id, reviewStatus, reason);
                success++;
            } catch (Exception e) {
                failed.add(Map.of("merId", id, "reason", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage()));
            }
        }
        if (auditService != null) {
            auditService.record(adminUserId, "MERCHANT_BATCH_REVIEW",
                    "批量审核商户共 " + success + "/" + merIds.size() + " 条，状态=" + reviewStatus + "，原因=" + (reason != null ? reason : "无"), request);
        }
        Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("total", merIds.size());
        out.put("success", success);
        out.put("failed", failed);
        return out;
    }

    /**
     * 运营端: 获取商户的审核时间线与操作流转日志
     */
    public List<AuditLog> auditLogs(Long merId) {
        if (auditLogMapper == null) return List.of();
        Merchant m = merchantMapper.selectById(merId);
        if (m == null) return List.of();
        return auditLogMapper.selectList(Wrappers.<AuditLog>lambdaQuery()
                .and(w -> w.eq(AuditLog::getUserId, m.getUserId())
                        .or().like(AuditLog::getDetail, "商户 #" + merId))
                .orderByDesc(AuditLog::getCreateTime));
    }

    /** 运营端: 人工审核(通过/驳回)。驳回必须给出原因（供商户整改与流程跟踪） */
    public Merchant review(Long merId, Integer reviewStatus, String reason) {
        Merchant m = merchantMapper.selectById(merId);
        if (m == null) throw new BusinessException("商户不存在");
        if (reviewStatus == null || reviewStatus < 1 || reviewStatus > 2) {
            throw new BusinessException("审核状态不合法");
        }
        if (reviewStatus == 2 && !StringUtils.hasText(reason)) {
            throw new BusinessException("驳回时必须填写原因");
        }
        m.setReviewStatus(reviewStatus);
        m.setRejectReason(reviewStatus == 2 ? reason.trim() : null);
        m.setUpdateTime(LocalDateTime.now());
        merchantMapper.updateById(m);
        if (reviewStatus == 1 && depositService != null) {
            depositService.ensureInitialDeposit(m.getMerId());
        }
        // 审核通过 → 商户身份生效（角色置为 2L，关联企业）
        if (reviewStatus == 1 && m.getUserId() != null) {
            if (userMapper != null) {
                User u = userMapper.selectById(m.getUserId());
                if (u != null) {
                    u.setRoleId(2L);
                    if (m.getEntId() != null) {
                        u.setEntId(m.getEntId());
                    }
                    u.setUpdateTime(LocalDateTime.now());
                    userMapper.updateById(u);
                }
            }
            auditService.record(m.getUserId(), "IDENTITY_CHANGE", "身份升级: buyer -> merchant（商户审核通过）", null);
            // 邀请链路：把入驻邀约关系置为 bound，并记录最终商户角色（审计）
            if (inviteService != null) {
                inviteService.markMerchantBound(m.getUserId());
            }
        } else if (reviewStatus == 2 && m.getUserId() != null) {
            // 审核驳回 → 若之前为商户角色则重置为普通买家(1L)
            if (userMapper != null) {
                User u = userMapper.selectById(m.getUserId());
                if (u != null && Long.valueOf(2L).equals(u.getRoleId())) {
                    u.setRoleId(1L);
                    u.setUpdateTime(LocalDateTime.now());
                    userMapper.updateById(u);
                    auditService.record(m.getUserId(), "IDENTITY_CHANGE", "身份降级: merchant -> buyer（商户审核驳回）", null);
                }
            }
        }
        // 审核结果站内通知：保存成功后触达申请人，避免只能回访查看
        // （batchReview 逐个复用本方法，通知天然逐单发送；messageService 缺省时静默跳过）
        if (messageService != null && m.getUserId() != null) {
            if (reviewStatus == 1) {
                messageService.send(m.getUserId(), "merchant", "入驻审核通过",
                        "恭喜！您的商户入驻申请已审核通过，现在可以进入商户中心发布商品、购买流量推广了", null);
            } else {
                messageService.send(m.getUserId(), "merchant", "入驻审核未通过",
                        "您的商户入驻申请未通过：" + m.getRejectReason() + "如有疑问请联系平台客服", null);
            }
        }
        return m;
    }

    /** 运营手动标记或取消「平台特邀商户」。公开展示还要等审核通过且店铺未关闭。 */
    public Merchant markPlatformInvited(Long merId, boolean enabled) {
        Merchant m = requireMerchant(merId);
        m.setPlatformInvited(enabled ? 1 : 0);
        m.setUpdateTime(LocalDateTime.now());
        merchantMapper.updateById(m);
        return m;
    }

    /** 给商品列表回填公开展示用的特邀标识。不满足展示条件时写 null，前端不渲染。 */
    public void attachPlatformInvitedBadge(java.util.Collection<com.lanlink.shopping.entity.Product> products) {
        if (products == null || products.isEmpty() || merchantMapper == null) return;
        java.util.Set<Long> ids = new java.util.LinkedHashSet<>();
        for (com.lanlink.shopping.entity.Product product : products) {
            if (product != null && product.getMerId() != null) ids.add(product.getMerId());
        }
        if (ids.isEmpty()) return;
        java.util.Map<Long, Merchant> merchants = new java.util.HashMap<>();
        for (Merchant merchant : merchantMapper.selectBatchIds(ids)) {
            if (merchant != null && merchant.getMerId() != null) merchants.put(merchant.getMerId(), merchant);
        }
        for (com.lanlink.shopping.entity.Product product : products) {
            if (product == null) continue;
            Merchant merchant = merchants.get(product.getMerId());
            boolean show = merchant != null && PlatformInvitedBadge.visible(
                    merchant.getReviewStatus(), merchant.getPlatformInvited(), merchant.getExitStatus());
            product.setPlatformInvited(show ? Boolean.TRUE : null);
        }
    }

    /**
     * 店铺维度的公开展示信息（店铺卡片 / 搜索结果里的店铺条目）。
     *
     * <p>只暴露公开字段：店铺名、企业名、是否特邀。绝不返回法人/银行/联系方式等敏感数据。
     *
     * @param merIds 商户 ID 集合（为空返回空 Map）
     * @return merId → {merId, shopName, entName, platformInvited}
     */
    public java.util.Map<Long, java.util.Map<String, Object>> publicShopCards(java.util.Collection<Long> merIds) {
        java.util.Map<Long, java.util.Map<String, Object>> out = new java.util.LinkedHashMap<>();
        if (merIds == null || merIds.isEmpty() || merchantMapper == null) return out;
        java.util.Set<Long> ids = new java.util.LinkedHashSet<>();
        for (Long id : merIds) if (id != null) ids.add(id);
        if (ids.isEmpty()) return out;

        java.util.Map<Long, Enterprise> ents = new java.util.HashMap<>();
        if (enterpriseMapper != null) {
            for (Enterprise e : enterpriseMapper.selectBatchIds(ids)) {
                if (e != null && e.getEntId() != null) ents.put(e.getEntId(), e);
            }
        }
        for (Merchant m : merchantMapper.selectBatchIds(ids)) {
            if (m == null || m.getMerId() == null) continue;
            Enterprise ent = m.getEntId() == null ? null : ents.get(m.getEntId());
            String entName = ent == null ? null : ent.getName();
            java.util.Map<String, Object> card = new java.util.LinkedHashMap<>();
            card.put("merId", m.getMerId());
            // 店铺名：优先企业名，缺省时用「商户#ID」兜底，避免前端出现空白标题
            card.put("shopName", entName == null || entName.isBlank() ? ("商户#" + m.getMerId()) : entName);
            card.put("entName", entName);
            card.put("platformInvited", PlatformInvitedBadge.visible(
                    m.getReviewStatus(), m.getPlatformInvited(), m.getExitStatus()) ? Boolean.TRUE : null);
            out.put(m.getMerId(), card);
        }
        return out;
    }
}
