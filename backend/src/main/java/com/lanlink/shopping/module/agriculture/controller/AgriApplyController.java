package com.lanlink.shopping.module.agriculture.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.config.UserContext;
import com.lanlink.shopping.common.UserIdentity;
import com.lanlink.shopping.module.agriculture.api.AgriViews;
import com.lanlink.shopping.module.agriculture.dto.AgriConsultRequest;
import com.lanlink.shopping.module.agriculture.entity.AgriConsult;
import com.lanlink.shopping.module.agriculture.service.AgriConsultService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 助农对接申请（登录 + CSRF）。提交采购对接 / 滞销求助，查看本人申请。
 * 路径 /agri/** 需登录，由 AuthInterceptor 拦截；写操作由 CsrfInterceptor 校验。
 */
@RestController
@RequestMapping("/agri")
public class AgriApplyController {

    private final AgriConsultService consultService;

    public AgriApplyController(AgriConsultService consultService) {
        this.consultService = consultService;
    }

    /** 提交助农对接申请。 */
    @PostMapping("/consultations")
    public R<AgriViews.Consult> submit(@Valid @RequestBody AgriConsultRequest req,
                                       HttpServletRequest request) {
        Long userId = UserContext.currentUserId(request);
        if (userId == null) {
            return R.fail(401, "请先登录后提交");
        }
        AgriConsult consult = consultService.submit(userId, req);
        if (consult == null) {
            return R.fail("关联的滞销农产品不存在或已下架");
        }
        return R.ok("提交成功，平台将尽快跟进对接", toConsult(consult));
    }

    /** 我的助农对接申请。 */
    @GetMapping("/consultations/my")
    public R<List<AgriViews.Consult>> my(HttpServletRequest request) {
        Long userId = UserContext.currentUserId(request);
        if (userId == null) {
            return R.fail(401, "请先登录");
        }
        return R.ok(consultService.myConsults(userId).stream().map(AgriApplyController::toConsult).toList());
    }

    /** 对接申请详情（本人或运营可见）。 */
    @GetMapping("/consultations/{id}")
    public R<AgriViews.Consult> detail(@PathVariable Long id, HttpServletRequest request) {
        Long userId = UserContext.currentUserId(request);
        AgriConsult consult = consultService.detail(id);
        if (consult == null) {
            return R.fail("申请不存在");
        }
        if (userId != null && !userId.equals(consult.getUserId())
                && UserContext.identity(request) != UserIdentity.ADMIN) {
            return R.fail(403, "无权查看该申请");
        }
        return R.ok(toConsult(consult));
    }

    static AgriViews.Consult toConsult(AgriConsult c) {
        return new AgriViews.Consult(c.getConsultId(), c.getConsultNo(), c.getProductId(), c.getType(),
                c.getTitle(), c.getDescription(), c.getContactName(), c.getContactPhone(),
                c.getStatus(), c.getNote(), c.getCreateTime());
    }
}
