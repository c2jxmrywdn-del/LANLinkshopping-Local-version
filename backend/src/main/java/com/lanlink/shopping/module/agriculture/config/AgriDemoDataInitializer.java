package com.lanlink.shopping.module.agriculture.config;

import com.lanlink.shopping.module.agriculture.domain.AgriNoGenerator;
import com.lanlink.shopping.module.agriculture.entity.AgriPolicy;
import com.lanlink.shopping.module.agriculture.entity.AgriProduct;
import com.lanlink.shopping.module.agriculture.entity.AgriService;
import com.lanlink.shopping.module.agriculture.mapper.AgriPolicyMapper;
import com.lanlink.shopping.module.agriculture.mapper.AgriProductMapper;
import com.lanlink.shopping.module.agriculture.mapper.AgriServiceMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.time.LocalDate;

/**
 * 助农产品板块演示数据（仅 lanlink.demo-data.enabled=true 时写入，幂等：按名称/单号判重）。
 * 滞销农产品、助农服务、助农政策三类演示条目，供本地与演示环境展示。
 */
@Component
@Order(2)
public class AgriDemoDataInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(AgriDemoDataInitializer.class);

    @Value("${lanlink.demo-data.enabled:false}")
    private boolean enabled;

    private final AgriProductMapper productMapper;
    private final AgriServiceMapper serviceMapper;
    private final AgriPolicyMapper policyMapper;

    public AgriDemoDataInitializer(AgriProductMapper productMapper,
                                   AgriServiceMapper serviceMapper,
                                   AgriPolicyMapper policyMapper) {
        this.productMapper = productMapper;
        this.serviceMapper = serviceMapper;
        this.policyMapper = policyMapper;
    }

    @Override
    public void run(String... args) {
        if (!enabled) return;
        seedProducts();
        seedServices();
        seedPolicies();
        log.info("[agri] 演示数据完成：滞销农产品 {} 条、助农服务 {} 条、助农政策 {} 条",
                productMapper.selectCount(null), serviceMapper.selectCount(null), policyMapper.selectCount(null));
    }

    private void seedProducts() {
        insertProduct("重庆 高山脆李", "水果", "重庆", "约 20 吨", "吨",
                "重庆山区高山脆李，果脆多汁，正值采收期，寻求批量采购与渠道对接。");
        insertProduct("四川 晚秋蜜柑", "水果", "四川", "约 30 吨", "吨",
                "晚秋蜜柑成熟上市，果形饱满、糖度稳定，支持整车与零担对接。");
        insertProduct("湖北 鲜藕", "蔬菜", "湖北", "约 15 吨", "吨",
                "新鲜莲藕，产地直供，品相良好，寻求餐饮与商超采购对接。");
        insertProduct("广西 砂糖橘", "水果", "广西", "约 25 吨", "吨",
                "砂糖橘集中上市，产量稳定，寻求电商与批发渠道对接。");
        insertProduct("云南 高山土豆", "蔬菜", "云南", "约 40 吨", "吨",
                "高山土豆耐储耐运，适合批量采购与深加工对接。");
        insertProduct("陕西 红富士苹果", "水果", "陕西", "约 35 吨", "吨",
                "红富士苹果品质稳定，果径均匀，寻求大宗采购与分销渠道。");
    }

    private void seedServices() {
        insertService("产销对接", "对接", "连接滞销农产品与采购方、商超、电商渠道，撮合批量成交。", 1);
        insertService("冷链物流", "物流", "对接产地冷链与干线运输，保障生鲜农产品储运品质与时效。", 2);
        insertService("电商渠道", "渠道", "协助农产品上线电商与直播渠道，拓展线上销售通路。", 3);
        insertService("品牌包装", "品牌", "提供农产品品牌化与包装设计辅导，提升产品附加值。", 4);
        insertService("直播带货", "渠道", "组织产地直播与达人带货，帮助农产品直接触达消费者。", 5);
        insertService("政策申报", "政策", "辅导惠农与产销对接政策申报，协助对接政策资源。", 6);
    }

    private void seedPolicies() {
        insertPolicy("《关于扎实推进农产品产销对接的指导意见》", "农业农村部", "全国", "产销对接",
                LocalDate.of(2024, 3, 1),
                "鼓励搭建产销对接平台，推动滞销农产品与采购方、商超、电商精准对接，拓宽销售渠道。",
                "https://www.gov.cn/zhengce/zhengceku/2024-03/01/content_6940000.htm", "产销对接", 1);
        insertPolicy("《农产品冷链物流发展规划》", "农业农村部", "全国", "冷链物流",
                LocalDate.of(2021, 11, 15),
                "完善农产品冷链物流体系，提升产地预冷、冷藏运输与销地冷链配送能力，降低流通损耗。",
                "https://www.gov.cn/zhengce/zhengceku/2021-11/15/content_6248900.htm", "冷链物流", 2);
        insertPolicy("《重庆市促进农产品流通实施方案》", "重庆市农业农村委", "重庆", "产销对接",
                LocalDate.of(2023, 6, 20),
                "支持产地与销地产销对接，鼓励电商、商超、直播等渠道采购本地农产品，畅通流通链路。",
                "https://nyncw.cq.gov.cn/zwgk_254/fdzdgknr/zcwj/202306/t20230620_12100000.html", "产销对接", 3);
    }

    private void insertProduct(String name, String category, String region, String quantity, String unit, String description) {
        if (productMapper.selectCount(null) > 0 && productMapper.selectOne(
                com.baomidou.mybatisplus.core.toolkit.Wrappers.<AgriProduct>lambdaQuery()
                        .eq(AgriProduct::getName, name)) != null) {
            return;
        }
        AgriProduct p = new AgriProduct();
        p.setProductNo(AgriNoGenerator.next("AG"));
        p.setName(name);
        p.setCategory(category);
        p.setRegion(region);
        p.setQuantity(quantity);
        p.setUnit(unit);
        p.setDescription(description);
        p.setStatus("PUBLISHED");
        productMapper.insert(p);
    }

    private void insertService(String name, String category, String description, int sort) {
        if (serviceMapper.selectOne(com.baomidou.mybatisplus.core.toolkit.Wrappers.<AgriService>lambdaQuery()
                .eq(AgriService::getName, name)) != null) {
            return;
        }
        AgriService s = new AgriService();
        s.setName(name);
        s.setCategory(category);
        s.setDescription(description);
        s.setSort(sort);
        s.setStatus(1);
        serviceMapper.insert(s);
    }

    private void insertPolicy(String title, String issuer, String region, String category,
                              LocalDate publishDate, String summary, String url, String highlight, int sort) {
        if (policyMapper.selectOne(com.baomidou.mybatisplus.core.toolkit.Wrappers.<AgriPolicy>lambdaQuery()
                .eq(AgriPolicy::getTitle, title)) != null) {
            return;
        }
        AgriPolicy pol = new AgriPolicy();
        pol.setTitle(title);
        pol.setIssuer(issuer);
        pol.setRegion(region);
        pol.setCategory(category);
        pol.setPublishDate(publishDate);
        pol.setSummary(summary);
        pol.setUrl(url);
        pol.setHighlight(highlight);
        pol.setSort(sort);
        pol.setStatus(1);
        policyMapper.insert(pol);
    }
}
