package com.lanlink.shopping.platform;

import com.lanlink.shopping.common.R;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 平台能力目录（公开只读）：GET /api/platform/capabilities。
 *
 * <p>给前端/集成方/智能体做能力发现：API 主版本、启用模块清单、行业目录。
 * 已在 AuthInterceptor 白名单放行（匿名可读），不返回任何配置原始串或凭据。
 */
@RestController
public class PlatformCapabilityController {

    private final PlatformCapabilityRegistry registry;

    public PlatformCapabilityController(PlatformCapabilityRegistry registry) {
        this.registry = registry;
    }

    @GetMapping("/platform/capabilities")
    public R<?> capabilities() {
        return R.ok(registry.snapshot());
    }
}
