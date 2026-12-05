package com.lanlink.shopping.module.pricemonitor.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 网络资讯入站闸门单测：去重 + 降噪 + 商品相关性。
 *
 * <p>覆盖的实测缺陷（均来自真实 Bing 网页搜索 RSS 样本）：
 * <ul>
 *   <li>同一篇稿以 http/https 两个 URL 重复出现（index.mysteel.com），仅靠 URL 去重抓不到；</li>
 *   <li>结果里混着百度百科、钢材价格表、导购榜单页，对商品影响分析零信息量；</li>
 *   <li>webInfo 完全没有商品相关性闸门，无关行业稿直接进快照。</li>
 * </ul>
 */
class MarketWebSearchServiceTest {

    private AnalysisSafetyFilter safetyFilter;
    private ProductCatalogTerms catalogTerms;
    private MarketWebSearchService service;

    @BeforeEach
    void setUp() {
        safetyFilter = mock(AnalysisSafetyFilter.class);
        when(safetyFilter.checkText(org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(new AnalysisSafetyFilter.SafetyVerdict(true, ""));
        catalogTerms = mock(ProductCatalogTerms.class);
        service = new MarketWebSearchService(safetyFilter);
        service.setCatalogTerms(catalogTerms);
    }

    /** 注入词表；空词表时商品闸门跳过（与生产「新库无商品」行为一致）。 */
    private void withTerms(String... terms) {
        when(catalogTerms.terms()).thenReturn(List.of(terms));
    }

    private static MarketWebSearchService.RawCandidate raw(String title, String url, String snippet) {
        return new MarketWebSearchService.RawCandidate(title, url, snippet, null);
    }

    private static MarketWebSearchService.RawCandidate raw(String title, String url, String snippet, String pubDate) {
        return new MarketWebSearchService.RawCandidate(title, url, snippet, pubDate);
    }

    // ==================== 去重 ====================

    @Test
    void duplicateNormalizedTitleInSameBatchKeepsOnlyOne() {
        withTerms("螺纹钢");
        // 同一篇稿以 https 与 http 两个 URL 出现，标题完全相同。
        // 标题必须避开 PROMO_SIGNALS（「今日价格/最新报价/免费查询」会先被判为价格表聚合页），
        // 否则测到的是 promo 闸门而不是去重闸门。
        String dupTitle = "上海螺纹钢社会库存连续三周下降";
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw(dupTitle,
                        "https://index.mysteel.com/price/getChartMultiCity_1_0.html",
                        "Mysteel日报：市场出货一般 上海建筑钢材价格盘整运行，期螺表现尚可。"),
                raw(dupTitle,
                        "http://index.mysteel.com/price/getChartMultiCity_1_0.html",
                        "Mysteel日报：市场出货一般 上海建筑钢材价格盘整运行，期螺表现尚可。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(2, r.fetched());
        assertEquals(1, r.items().size(), "归一化标题相同的重发稿必须只保留 1 条");
        assertEquals(1, r.filtered());
        assertEquals(1, r.reasons().get("duplicate"));
    }

    @Test
    void duplicateAcrossBatchesIsRejectedBySeenCache() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> first = List.of(
                raw("螺纹钢社会库存连续三周下降 贸易商补库意愿增强",
                        "https://gc.mysteel.com/a1",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。"));
        MarketWebSearchService.MarketInfoResult r1 = service.applyGates(first, 5);
        assertEquals(1, r1.items().size());

        // 第二批出现同一篇稿（不同 URL）：跨批 TTL 缓存必须拦下
        List<MarketWebSearchService.RawCandidate> second = List.of(
                raw("螺纹钢社会库存连续三周下降 贸易商补库意愿增强",
                        "https://other.com/repost",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。"));
        MarketWebSearchService.MarketInfoResult r2 = service.applyGates(second, 5);

        assertEquals(0, r2.items().size(), "跨批重复必须被 TTL 缓存拦下");
        assertEquals(1, r2.reasons().get("duplicate"));
    }

    @Test
    void urlKeyStripsProtocolWwwAndTrackingParams() {
        assertEquals("example.com/a",
                MarketWebSearchService.urlKey("https://www.example.com/a/?utm_source=x&spm=1"));
        assertEquals("example.com/a", MarketWebSearchService.urlKey("http://example.com/a"));
    }

    // ==================== 降噪 ====================

    @Test
    void shoppingGuideTitleIsDroppedAsPromo() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("2026 年扫地机器人哪个牌子好？选购指南",
                        "https://www.example.com/guide",
                        "扫地机器人哪个牌子好？本文从吸力、续航、避障三个维度对比，帮你选出最适合的机型。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size(), "导购/榜单类软文必须被丢弃");
        assertEquals(1, r.reasons().get("promo"));
    }

    @Test
    void priceTablePageIsDroppedAsPromo() {
        withTerms("钢材");
        // 实测样本原样：钢材价格今日报价表
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("钢材价格今日报价表_钢材价格最新行情走势-我的钢铁网",
                        "https://gc.mysteel.com/",
                        "Mysteel早报：黑龙江建筑钢材预计持稳运行，福建建筑钢材早盘价格预计平稳运行。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size(), "价格表/报价表聚合页不是资讯，必须丢弃");
        assertEquals(1, r.reasons().get("promo"));
    }

    @Test
    void encyclopediaHostIsDroppedAsNonNewsSite() {
        withTerms("钢材");
        // 实测样本：钢材_百度百科。标题须 ≥ MIN_TITLE_CHARS(8)，
        // 否则会先命中 tooShort 闸门，测不到 nonNewsSite。
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("钢材的化学成分与力学性能详解_百度百科",
                        "https://baike.baidu.com/item/%E9%92%A2%E6%9D%90/1291551",
                        "钢材是钢锭、钢坯或钢材通过压力加工制成的一定形状、尺寸和性能的材料。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size());
        assertEquals(1, r.reasons().get("nonNewsSite"));
    }

    @Test
    void tooShortTitleOrBodyIsDropped() {
        withTerms("钢材");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("钢材", "https://example.com/a", "涨"),          // 标题 2 字
                raw("钢材社会库存持续下降", "https://example.com/b", "涨")); // 标题够长但正文只有 1 字

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size());
        assertEquals(2, r.reasons().get("tooShort"));
    }

    @Test
    void harmfulContentIsDropped() {
        withTerms("钢材");
        when(safetyFilter.checkText(org.mockito.ArgumentMatchers.contains("赌博")))
                .thenReturn(new AnalysisSafetyFilter.SafetyVerdict(false, "命中有害关键词：赌博"));
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("钢材市场周报：社会库存延续去化",
                        "https://example.com/a",
                        "某地钢材市场周报显示社会库存延续去化，另有赌博网站推广混入正文。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size());
        assertEquals(1, r.reasons().get("harmful"));
    }

    @Test
    void staleItemIsDroppedButUnparseableDateIsKept() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("螺纹钢社会库存连续三周下降 贸易商补库意愿增强",
                        "https://example.com/old",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。",
                        "周一, 01 1月 2024 08:00:00 GMT"),
                raw("螺纹钢社会库存连续三周下降 华东报价小幅上调",
                        "https://example.com/nodate",
                        "螺纹钢社会库存连续三周下降，华东地区报价小幅上调，成交有所放量。",
                        null));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(1, r.items().size(), "过期条目丢弃，解析不出日期的条目保留");
        assertEquals(1, r.reasons().get("stale"));
        assertNull(r.items().get(0).publishedAt(), "解析不出发布时间时不得伪造时效");
    }

    // ==================== 商品相关性 ====================

    @Test
    void catalogRelevantItemIsKeptWithPositiveRelevance() {
        withTerms("螺纹钢", "钢材");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("螺纹钢社会库存连续三周下降",
                        "https://gc.mysteel.com/a1",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(1, r.items().size(), "命中在售词表的真实行情必须保留");
        MarketWebSearchService.WebInfoItem item = r.items().get(0);
        assertNotNull(item.relevance());
        assertTrue(item.relevance() > 0, "命中商品词必须给出正相关度，实际=" + item.relevance());
    }

    @Test
    void catalogIrrelevantItemIsDropped() {
        withTerms("螺纹钢", "水泥");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("工业机器人产量同比增长 制造业投资提速",
                        "https://example.com/a",
                        "工业机器人产量同比增长，制造业投资提速，装备制造业景气度回升。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size(), "与在售商品无关的行业稿必须被商品闸门拦下");
        assertEquals(1, r.reasons().get("notCatalogRelevant"));
    }

    @Test
    void emptyCatalogSkipsProductGate() {
        when(catalogTerms.terms()).thenReturn(List.of());
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("宏观数据点评：制造业 PMI 重回扩张区间",
                        "https://example.com/a",
                        "制造业 PMI 重回扩张区间，新订单指数回升，企业补库存意愿增强。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(1, r.items().size(), "词表为空时跳过商品闸门，避免新库整块空白");
        assertNull(r.reasons().get("notCatalogRelevant"));
    }

    // ==================== 新字段与排序 ====================

    @Test
    void sourceFieldIsParsedHostnameWithoutWww() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("螺纹钢社会库存连续三周下降 贸易商补库意愿增强",
                        "https://www.gc.mysteel.com/a1",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(1, r.items().size());
        assertEquals("gc.mysteel.com", r.items().get(0).source(), "source 必须是去掉 www. 的域名");
    }

    @Test
    void authoritativeHostsSortBeforeUnknownHosts() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("螺纹钢社会库存连续三周下降 贸易商补库意愿增强",
                        "https://unknown-blog.com/a",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。"),
                raw("螺纹钢社会库存连续三周下降 华东报价上调",
                        "https://www.mysteel.com/b",
                        "螺纹钢社会库存连续三周下降，华东地区报价上调，贸易商补库意愿增强。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(2, r.items().size());
        assertEquals("mysteel.com", r.items().get(0).source(), "权威行业域名必须排在未知域名前");
        assertEquals("unknown-blog.com", r.items().get(1).source());
    }

    @Test
    void limitTruncatesAfterSorting() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("螺纹钢社会库存连续三周下降 贸易商补库意愿增强",
                        "https://unknown-a.com/a",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强，报价小幅上调。"),
                raw("螺纹钢社会库存连续三周下降 华东报价上调",
                        "https://www.mysteel.com/b",
                        "螺纹钢社会库存连续三周下降，华东地区报价上调，贸易商补库意愿增强。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 1);

        assertEquals(1, r.items().size());
        assertEquals("mysteel.com", r.items().get(0).source(), "截断必须发生在权威排序之后");
    }

    // ==================== 解析与归一化 ====================

    @Test
    void normalizeTitleStripsPunctuationAndCase() {
        assertEquals("螺纹钢报价4120元吨",
                MarketWebSearchService.normalizeTitle("螺纹钢报价 4,120 元／吨！"));
        assertEquals("abc", MarketWebSearchService.normalizeTitle("A-B_C"));
    }

    @Test
    void parsePubDateHandlesChineseLocaleAndRfc1123() {
        // 实测 Bing RSS 形态：中文星期 + 英文月份缩写 + GMT
        assertEquals("2026-12-03",
                MarketWebSearchService.parsePubDate("周四, 03 12月 2026 17:16:00 GMT"));
        assertEquals("2026-12-04",
                MarketWebSearchService.parsePubDate("Fri, 04 Dec 2026 05:12:00 GMT"));
        assertNull(MarketWebSearchService.parsePubDate("无法解析的日期"));
        assertNull(MarketWebSearchService.parsePubDate(null));
    }

    @Test
    void parseRssRawReadsAllItemsRegardlessOfLimit() {
        String xml = """
                <?xml version="1.0" encoding="utf-8"?>
                <rss version="2.0"><channel>
                  <item><title>螺纹钢社会库存连续三周下降</title>
                    <link>https://gc.mysteel.com/a1</link>
                    <description>螺纹钢社会库存连续三周下降。</description>
                    <pubDate>周五, 04 12月 2026 05:12:00 GMT</pubDate></item>
                  <item><title>水泥价格上调二十元</title>
                    <link>https://example.com/b</link>
                    <description>水泥价格上调二十元。</description></item>
                </channel></rss>
                """;

        List<MarketWebSearchService.RawCandidate> raw = service.parseRssRaw(xml);

        assertEquals(2, raw.size(), "原始解析不得受 limit 约束");
        assertEquals("螺纹钢社会库存连续三周下降", raw.get(0).title());
        assertEquals("https://gc.mysteel.com/a1", raw.get(0).url());
        assertEquals("周五, 04 12月 2026 05:12:00 GMT", raw.get(0).pubDate());
        assertEquals("水泥价格上调二十元", raw.get(1).title());
    }

    @Test
    void relevanceCountsTitleHitsHigherThanBodyHits() {
        List<String> terms = List.of("螺纹钢", "钢材", "水泥");
        double titleHit = MarketWebSearchService.relevanceOf("螺纹钢社会库存下降", "无关正文", terms);
        double bodyHit = MarketWebSearchService.relevanceOf("市场综述", "正文提到螺纹钢", terms);
        double none = MarketWebSearchService.relevanceOf("宏观点评", "无关正文", terms);

        assertTrue(titleHit > bodyHit, "标题命中权重必须高于仅正文命中");
        assertTrue(bodyHit > 0);
        assertEquals(0.0, none);
        assertTrue(titleHit <= 5.0, "相关度上限 5.0");
    }

    @Test
    void reasonsMapIsImmutableAndCountsAddUp() {
        withTerms("螺纹钢");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("2026 年扫地机器人哪个牌子好？选购指南", "https://example.com/a",
                        "扫地机器人哪个牌子好？本文从吸力、续航、避障三个维度对比。"),
                raw("螺纹钢社会库存连续三周下降", "https://gc.mysteel.com/b",
                        "螺纹钢社会库存连续三周下降，贸易商补库意愿增强。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(2, r.fetched());
        assertEquals(r.fetched(), r.items().size() + r.filtered(), "fetched = items + filtered");
        assertThrows(UnsupportedOperationException.class, () -> r.reasons().put("x", 1));
        Map<String, Integer> reasons = r.reasons();
        assertEquals(1, reasons.get("promo"));
    }

    /**
     * Bing 中文 RSS 的日期实测有「12月 03, 2026」（月在前）与「03 12月 2026」（日在前）
     * 两种写法，任一解析失败都会被当成「无时效」或误判为过期。
     */
    @Test
    void parsePubDateSupportsBothChineseMonthOrders() {
        assertEquals("2026-12-03", MarketWebSearchService.parsePubDate("12月 03, 2026"));
        assertEquals("2026-12-03", MarketWebSearchService.parsePubDate("03 12月 2026 17:16:00 GMT"));
    }

    /**
     * 实测污染：检索「涤纶」拿回「涤纶是什么面料，优缺点全解析」「涤纶_化工百科」
     * 「化纤全解：涤纶、氨纶…」——纯科普词条，对行情判断零信息量，却挤掉了真实行情稿。
     */
    @Test
    void knowledgeEntryPagesAreDropped() {
        withTerms("涤纶");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("涤纶是什么面料，优缺点全解析，买衣服选对不踩坑",
                        "https://www.toutiao.com/a1", "涤纶是聚酯纤维的商品名称，用途广泛，成分为聚酯。"),
                raw("涤纶_化工百科 - ChemBK", "https://www.chembk.com/cn/chem/a2",
                        "涤纶是一种合成纤维，特性为强度高、耐磨。"),
                raw("化纤全解：涤纶、氨纶、腈纶、锦纶、莫代尔、莱赛尔、冰丝",
                        "https://www.wanyr.com/a3", "各种化纤的用途与区别。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(0, r.items().size(), "科普/词条类内容必须全部丢弃");
        assertEquals(3, r.reasons().get("knowledge"));
    }

    /** 科普闸门不得误杀真实行情稿。 */
    @Test
    void knowledgeGateDoesNotDropMarketNews() {
        withTerms("涤纶");
        List<MarketWebSearchService.RawCandidate> raw = List.of(
                raw("涤纶长丝产销回落 聚酯工厂降负运行", "https://www.ccin.com.cn/a1",
                        "涤纶长丝产销率降至 65%，聚酯工厂开工负荷下调，现货价格小幅走弱。"));

        MarketWebSearchService.MarketInfoResult r = service.applyGates(raw, 5);

        assertEquals(1, r.items().size(), "真实行情稿不得被科普闸门误杀");
    }

    /**
     * 实测缺陷：跨批去重缓存是全局的，批量重建时 379 个商品依次检索，
     * 第 2 个商品起只要和前面商品搜到过同一篇稿就被当重复丢弃
     * （实测批量重建后只有 4/379 个商品拿到 webInfo，而单商品重建是 51）。
     * 不同商品必须各自拿到同一篇稿作为证据。
     */
    @Test
    void sameArticleIsKeptAcrossDifferentProductScopes() {
        withTerms("螺纹钢", "水泥");
        MarketWebSearchService.RawCandidate article = raw(
                "11月下旬钢材社会库存监测旬报", "https://gc.mysteel.com/a1",
                "螺纹钢与水泥社会库存同步下降，贸易商补库意愿增强。");

        // 商品 A
        service.beginSearchBatch("prod:1001");
        MarketWebSearchService.MarketInfoResult a = service.applyGates(List.of(article), 5);
        assertEquals(1, a.items().size(), "商品 A 应拿到该证据");

        // 商品 B：同一篇稿必须同样拿到，不能被商品 A 的去重缓存吞掉
        service.beginSearchBatch("prod:1002");
        MarketWebSearchService.MarketInfoResult b = service.applyGates(List.of(article), 5);
        assertEquals(1, b.items().size(), "商品 B 也必须拿到同一篇证据");

        // 同一商品内的第二轮检索仍应去重
        MarketWebSearchService.MarketInfoResult a2 = service.applyGates(List.of(article), 5);
        assertEquals(0, a2.items().size(), "同一商品作用域内重复稿仍需去重");
    }
}
