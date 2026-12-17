package com.lanlink.shopping.platform;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 平台能力配置（lanlink.platform.*）。
 *
 * <p>这是「模块化插件 + 配置化能力」的注册面：每个业务域在 application.yml 登记
 * code（Map 键）/enabled/version/description，能力目录接口按此输出可发现清单。
 * 下线一个模块只需置 enabled=false，无需删除代码或改造调用方。
 */
@Data
@Component
@ConfigurationProperties(prefix = "lanlink.platform")
public class PlatformProperties {

    /** 对外 API 主版本（能力目录/集成方据此做兼容探测）。 */
    private String apiVersion = "v1";

    /** 平台技术 slug；域名/包名/DB 切换前先保持单一标识入口。 */
    private String slug = "b2b-platform";

    /** 后续公开基址预留；为空时沿用现有部署域名，不改变任何回调/OG URL。 */
    private String publicBaseUrl = "";

    /** 模块注册表：code → 模块描述（保持 YAML 声明顺序，输出侧再按 code 排序）。 */
    private Map<String, Module> modules = new LinkedHashMap<>();

    @Data
    public static class Module {
        private boolean enabled = true;
        private String version = "v1";
        private String description;
    }
}
