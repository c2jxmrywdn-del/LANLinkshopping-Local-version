package com.lanlink.shopping.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.dto.MarketingEmailCampaignDTO;
import com.lanlink.shopping.service.MarketingEmailService;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Platform-operations endpoint for promotional email campaigns.
 * AuthInterceptor restricts /admin/** to platform operators; WebConfig also
 * applies the session CSRF check before this endpoint can queue email.
 */
@RestController
@RequestMapping("/admin/marketing-email")
@com.lanlink.shopping.integration.security.RequirePerm("support:manage")
public class MarketingEmailController {
    private final MarketingEmailService marketingEmailService;

    public MarketingEmailController(MarketingEmailService marketingEmailService) {
        this.marketingEmailService = marketingEmailService;
    }

    @GetMapping("/config")
    public R<Map<String, Object>> config(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        response.setHeader("Pragma", "no-cache");
        return R.ok(marketingEmailService.config());
    }

    @PostMapping("/send")
    public R<Map<String, Object>> send(@Valid @RequestBody MarketingEmailCampaignDTO campaign) {
        return R.ok(marketingEmailService.sendCampaign(campaign));
    }
}
