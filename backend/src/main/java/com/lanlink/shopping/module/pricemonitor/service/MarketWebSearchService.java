package com.lanlink.shopping.module.pricemonitor.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import javax.xml.parsers.DocumentBuilderFactory;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 市场资讯网络检索（Bing RSS，免 key、国内可达——与图片爬取同源已验证路线）。
 *
 * <p>按"类目名 + 行情"等关键词检索外部市场信息，经 {@link AnalysisSafetyFilter} 过滤有害
 * 内容后返回结构化条目，供五维因子自动分析做信息增强。任何失败返回空列表，绝不抛出。
 */
@Slf4j
@Service
public class MarketWebSearchService {

    /**
     * 网络资讯条目。
     *
     * <p>字段是**追加**的：{@code title/url/snippet} 保持原契约（前端
     * {@code FactorSnapshotPanel.vue} 只读这三个键），新增 {@code source/publishedAt/relevance}
     * 供审计与后续影响分析使用。存量 payload（只有 3 个键）反序列化后新字段为 null，不破坏消费方。
     */
    public record WebInfoItem(String title, String url, String snippet,
                              String source, String publishedAt, Double relevance) {}

    /** 实时新闻条目：标题、原文链接、摘要、媒体名、发布时间。 */
    public record LiveNewsItem(String title, String url, String snippet, String source, String publishedAt) {}

    /**
     * 一次检索的完整结果与降噪审计。
     *
     * @param items    通过全部闸门（有害/长度/软文/时效/去重/商品相关性）的条目，已按权威性与相关度排序
     * @param fetched  RSS 原始候选条数
     * @param filtered 被丢弃的总条数（= fetched - items.size()，跨批去重兜底时可能小于实际丢弃数）
     * @param reasons  各丢弃原因的计数（有害/过短/软文/非资讯站/过期/重复/商品无关），便于观测降噪强度
     */
    public record MarketInfoResult(List<WebInfoItem> items, int fetched, int filtered,
                                   Map<String, Integer> reasons) {}

    /** RSS 原始候选（未过任何闸门）：过滤逻辑与网络解耦，便于单测直接喂样本。 */
    record RawCandidate(String title, String url, String snippet, String pubDate) {}

    private static final String UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36";
    private static final int TIMEOUT_SECONDS = 12;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .build();
    private final AnalysisSafetyFilter safetyFilter;
    /**
     * 在售商品词表（可选依赖，单测不注入）：与入库侧、首页读取侧共用同一套商品相关性口径，
     * 避免「网络检索一套、商品闸门另一套」导致 webInfo 继续被无关行业稿污染。
     */
    private ProductCatalogTerms catalogTerms;

    public MarketWebSearchService(AnalysisSafetyFilter safetyFilter) {
        this.safetyFilter = safetyFilter;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setCatalogTerms(ProductCatalogTerms catalogTerms) {
        this.catalogTerms = catalogTerms;
    }

    private static final Set<String> QUERY_STOP = Set.of("价格", "行情", "市场", "行业", "商品", "袋装", "散装");
    private static final Pattern CJK_RUN = Pattern.compile("[\\u4e00-\\u9fff]{2,8}");
    private static final Pattern LATIN = Pattern.compile("[A-Za-z]{2,8}");

    // ==================== 入站降噪 / 去重规则 ====================

    /** 标题最短长度（字符）：过短必然是聚合页/标签页而非资讯。 */
    private static final int MIN_TITLE_CHARS = 8;
    /** 标题 + 摘要最短长度（字符）：只有标题没有实质内容的条目无法作为影响分析证据。 */
    private static final int MIN_BODY_CHARS = 30;
    /** 时效窗（天）：能解析出发布时间的条目，超过 30 天视为旧闻丢弃。 */
    private static final int MAX_AGE_DAYS = 30;

    /**
     * 广告/导购/榜单类信号：命中即丢弃。
     *
     * <p>Bing 网页搜索 RSS 的实测样本里，这类页面占了大半（「钢材价格今日报价表」「哪个牌子好」
     * 「选购指南」），它们对商品价格/供给判断零信息量，却是污染 webInfo 的主因。
     */
    private static final List<String> PROMO_SIGNALS = List.of(
            "推荐", "排行榜", "榜单", "哪个牌子好", "哪个品牌好", "怎么选", "如何选", "选购指南",
            "选购攻略", "避坑", "多少钱", "优惠", "折扣", "打折", "特价", "秒杀", "促销",
            "报价单下载", "报价表", "价格表", "今日报价", "今日价格", "最新报价", "最新价格",
            "旗舰店", "官网", "官方网站", "免费查询", "免费看", "免费下载", "点击查看",
            "购买", "下单", "加微信", "客服微信", "广告", "推广", "赞助");

    /**
     * 科普/词条/百科类信号：命中即丢弃。
     *
     * <p>实测污染：商品「涤塔夫 190T」检索到的是「涤纶是什么面料，优缺点全解析」
     * 「涤纶_化工百科」「化纤全解：涤纶、氨纶、腈纶…」——这些是产品科普词条，
     * 不含任何价格/供给/需求变化，对商品影响判断零信息量，却因命中品类词被判定为高相关。
     * 它们挤掉了真正有用的行情报道。
     */
    private static final List<String> KNOWLEDGE_SIGNALS = List.of(
            "是什么", "什么是", "全解析", "全解", "详解", "百科", "词条", "基础知识",
            "优缺点", "用途", "区别", "怎么读", "成分", "性能参数", "入门", "科普",
            "选购技巧", "使用技巧", "保养", "清洗方法", "定义");

    /**
     * 非资讯站域名：百科/问答/电商/视频/文库等聚合页，不含可引用的行情报道。
     *
     * <p>实测样本里 baike.baidu.com（钢材_百度百科）会占用一个 webInfo 名额。
     */
    private static final List<String> NON_NEWS_HOSTS = List.of(
            "baike.baidu.com", "zhidao.baidu.com", "wenku.baidu.com", "b2b.baidu.com",
            "taobao.com", "tmall.com", "jd.com", "pinduoduo.com", "alibaba.com",
            "1688.com", "amazon.com", "bilibili.com", "youtube.com", "douyin.com",
            "kuaishou.com", "zhihu.com", "tieba.baidu.com", "weibo.com", "xiaohongshu.com");

    /**
     * 权威财经/行业媒体域名：优先排序（不是白名单，权威域名同样要过全部降噪闸门）。
     *
     * <p>含行业垂直站：mysteel/steelhome/中钢网等钢铁行情站是本站钢材类商品的主要行情来源。
     */
    private static final List<String> AUTHORITATIVE_HOSTS = List.of(
            "news.cn", "chinanews.com.cn", "people.com.cn", "eastmoney.com", "smm.cn",
            "mysteel.com", "cnmn.com.cn", "ccin.com.cn", "stcn.com", "cnstock.com",
            "yicai.com", "steelhome.com", "steelhome.cn", "zgw.com", "steelcn.cn",
            "cnfeol.com", "metal.com", "100ppi.com", "chem365.net", "sinopec.com");

    /** 无法解析域名（如 bing.com 自身跳转页）时的权威度。 */
    private static final int AUTHORITY_UNKNOWN = 1;

    /**
     * 跨批去重缓存：归一化标题 → 首次命中时间（epoch ms）。
     *
     * <p><b>单实例去重</b>：进程内 LinkedHashMap + TTL。多实例部署时各实例互不可见，
     * 同一篇稿可能被两个实例各采纳一次——若要严格跨实例去重，需换成 Redis
     * （{@code StringRedisTemplate} + {@code SETNX EX}），接口与本类一致。
     */
    private static final int SEEN_CAPACITY = 2000;
    private static final long SEEN_TTL_MS = 24L * 3600 * 1000;
    /**
     * 跨批去重缓存的「作用域」键。
     *
     * <p>历史缺陷：缓存是全局的，批量重建时 379 个商品依次检索，第 2 个商品起只要和前面
     * 某个商品搜到过同一篇稿（如「钢材社会库存旬报」对螺纹钢/热卷/钢坯都相关），就会被
     * 当成「重复」直接丢弃——实测批量重建后只有 4/379 个商品拿到 webInfo（单商品手动重建时是 51）。
     *
     * <p>现在按「检索主体」分作用域：商品重建时每次重建开始都换一个新的作用域键，
     * 同一商品内部的多次检索（web/news/news-all 兜底）仍然去重，但不同商品之间互不影响。
     */
    private String seenScope = "global";

    /** 开始一次新的检索批次：重置跨批去重作用域，使不同商品之间不互相吞掉证据。 */
    public void beginSearchBatch(String scopeKey) {
        synchronized (seenTitles) {
            seenScope = scopeKey == null ? "global" : scopeKey;
        }
    }
    private final Map<String, Long> seenTitles = Collections.synchronizedMap(
            new LinkedHashMap<>(256, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Long> eldest) {
                    return size() > SEEN_CAPACITY;
                }
            });

    /**
     * 标题归一化（去重键）：NFKC → 小写 → 去掉全部标点与空白。
     *
     * <p>实测样本里「钢材今日价格_钢材价格最新报价_钢材行情走势免费查询_我 ...」出现两次
     * （index.mysteel.com 与 http 版），仅靠 URL 去重抓不到，必须按归一化标题去重。
     */
    static String normalizeTitle(String title) {
        if (title == null) return "";
        String nfkc = Normalizer.normalize(title, Normalizer.Form.NFKC);
        return nfkc.toLowerCase(Locale.ROOT).replaceAll("[\\p{Punct}\\p{IsPunctuation}\\s\\u3000-\\u303F]+", "");
    }

    /** URL 去重键：去掉协议、www.、tracking 参数与末尾斜杠。 */
    static String urlKey(String url) {
        if (url == null) return "";
        String u = url.trim().toLowerCase(Locale.ROOT);
        u = u.replaceFirst("^https?://", "").replaceFirst("^www\\.", "");
        int q = u.indexOf('?');
        if (q > 0) {
            String base = u.substring(0, q);
            StringBuilder kept = new StringBuilder();
            for (String pair : u.substring(q + 1).split("&")) {
                String name = pair.split("=", 2)[0];
                if (name.startsWith("utm_") || name.startsWith("spm") || name.equals("from")
                        || name.equals("ref") || name.equals("source")) continue;
                if (kept.length() > 0) kept.append('&');
                kept.append(pair);
            }
            u = kept.length() == 0 ? base : base + "?" + kept;
        }
        return u.endsWith("/") ? u.substring(0, u.length() - 1) : u;
    }

    /** 域名（去掉 www. 前缀）；解析不出返回空串。 */
    static String hostOf(String url) {
        if (url == null || url.isBlank()) return "";
        try {
            String host = URI.create(url.trim()).getHost();
            if (host == null) return "";
            String lower = host.toLowerCase(Locale.ROOT);
            return lower.startsWith("www.") ? lower.substring(4) : lower;
        } catch (Exception e) {
            return "";
        }
    }

    /** 域名是否命中权威财经/行业媒体表（按后缀匹配，覆盖 gc.mysteel.com 这类子域）。 */
    static boolean isAuthoritative(String host) {
        if (host == null || host.isBlank()) return false;
        for (String auth : AUTHORITATIVE_HOSTS) {
            if (host.equals(auth) || host.endsWith("." + auth)) return true;
        }
        return false;
    }

    /** 域名是否属于非资讯聚合站。 */
    static boolean isNonNewsHost(String host) {
        if (host == null || host.isBlank()) return false;
        for (String bad : NON_NEWS_HOSTS) {
            if (host.equals(bad) || host.endsWith("." + bad)) return true;
        }
        return false;
    }

    /** 标题或摘要是否命中广告/导购/榜单类信号。 */
    static boolean isPromo(String title, String snippet) {
        String blob = ((title == null ? "" : title) + " " + (snippet == null ? "" : snippet))
                .toLowerCase(Locale.ROOT);
        for (String word : PROMO_SIGNALS) {
            if (blob.contains(word)) return true;
        }
        return false;
    }

    /**
     * 是否为科普/词条/百科类内容。
     *
     * <p>只以标题判定（摘要里出现「是什么」往往是正文顺带解释，不代表整篇是词条），
     * 并额外识别百科站域名，避免「涤纶_化工百科」这类漏网。
     */
    static boolean isKnowledgeEntry(String title, String snippet) {
        String t = (title == null ? "" : title).toLowerCase(Locale.ROOT);
        for (String word : KNOWLEDGE_SIGNALS) {
            if (t.contains(word)) return true;
        }
        String s = (snippet == null ? "" : snippet).toLowerCase(Locale.ROOT);
        // 摘要同时出现「定义 + 用途/成分」这类词条结构时也判为词条
        return (s.contains("是指") || s.contains("是一种") || s.contains("属于"))
                && (s.contains("用途") || s.contains("成分") || s.contains("特性"));
    }

    /**
     * 解析 Bing RSS 的 {@code pubDate}，返回 {@code yyyy-MM-dd}；解析不出返回 null。
     *
     * <p>实测形态是中文星期 + 英文月份缩写（{@code 周四, 03 12月 2026 17:16:00 GMT}），
     * 与 {@code LiveNewsItem} 直接透传的原始串不同，这里统一转成 ISO 日期。
     */
    static String parsePubDate(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String s = raw.trim();
        // 形态一：中文月名。Bing 中文 RSS 实测两种写法都要支持：
        //   "12月 03, 2026"（月在前）与 "03 12月 2026"（日在前）
        Matcher cn = Pattern.compile("(\\d{1,2})月\\s*(\\d{1,2}),?\\s*(\\d{4})").matcher(s);
        if (cn.find()) {
            try {
                int month = Integer.parseInt(cn.group(1));
                int day = Integer.parseInt(cn.group(2));
                int year = Integer.parseInt(cn.group(3));
                return LocalDate.of(year, month, day).toString();
            } catch (Exception ignored) { /* 落到下面继续尝试 */ }
        }
        Matcher cn2 = Pattern.compile("(\\d{1,2})\\s*(\\d{1,2})月\\s*(\\d{4})").matcher(s);
        if (cn2.find()) {
            try {
                int day = Integer.parseInt(cn2.group(1));
                int month = Integer.parseInt(cn2.group(2));
                int year = Integer.parseInt(cn2.group(3));
                return LocalDate.of(year, month, day).toString();
            } catch (Exception ignored) { /* 落到下面继续尝试 */ }
        }
        // 形态二：RFC1123（"Thu, 03 Dec 2026 17:16:00 GMT"）
        for (String pattern : new String[]{"EEE, dd MMM yyyy HH:mm:ss zzz", "dd MMM yyyy HH:mm:ss zzz",
                "yyyy-MM-dd'T'HH:mm:ssXXX", "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd"}) {
            try {
                if (pattern.contains("EEE")) {
                    return java.time.ZonedDateTime.parse(s, java.time.format.DateTimeFormatter
                            .ofPattern(pattern, Locale.ENGLISH)).toLocalDate().toString();
                }
                if (pattern.contains("'T'") || pattern.contains("XXX")) {
                    return java.time.OffsetDateTime.parse(s).toLocalDate().toString();
                }
                if (pattern.length() == 10) return LocalDate.parse(s).toString();
                return LocalDateTime.parse(s, java.time.format.DateTimeFormatter.ofPattern(pattern))
                        .toLocalDate().toString();
            } catch (Exception ignored) { /* 试下一个格式 */ }
        }
        return null;
    }

    /** 用商品标题和行业名收检索词。过宽词丢掉，避免搜出无关稿。 */
    public static List<String> productTerms(String title, String industry) {
        LinkedHashSet<String> terms = new LinkedHashSet<>();
        String raw = title == null ? "" : title;
        Matcher latin = LATIN.matcher(raw);
        while (latin.find()) terms.add(latin.group());
        Matcher cjk = CJK_RUN.matcher(raw);
        while (cjk.find()) {
            String run = cjk.group();
            if (run.length() <= 6 && !QUERY_STOP.contains(run)) terms.add(run);
            if (run.contains("水泥")) terms.add("水泥");
            if (run.contains("水管")) terms.add("水管");
            if (run.contains("管材")) terms.add("管材");
            if (run.contains("钢材") || run.contains("螺纹")) terms.add("钢材");
        }
        if (industry != null) {
            String core = industry.replace("行业", "").replace("产业", "").trim();
            if (core.length() >= 2 && !QUERY_STOP.contains(core)) terms.add(core);
        }
        terms.removeIf(t -> t == null || t.length() < 2 || QUERY_STOP.contains(t));
        return List.copyOf(terms);
    }

    /** 实时新闻：必应资讯 RSS。条目必须命中商品词，否则丢弃。 */
    public List<LiveNewsItem> searchLiveNews(String query, List<String> mustHit, int limit) {
        String q = query == null ? "" : query.trim();
        if (q.isEmpty()) return List.of();
        int size = Math.min(Math.max(limit, 1), 8);
        try {
            String encoded = java.net.URLEncoder.encode(q, StandardCharsets.UTF_8);
            List<LiveNewsItem> recent = fetchLiveRss(
                    "https://www.bing.com/news/search?format=rss&setlang=zh-cn&qft=interval%3d%227%22&q=" + encoded,
                    mustHit, size);
            if (!recent.isEmpty()) return recent;
            return fetchLiveRss(
                    "https://www.bing.com/news/search?format=rss&setlang=zh-cn&q=" + encoded,
                    mustHit, size);
        } catch (Exception e) {
            log.warn("[market-news-live] '{}' failed: {}", q, e.getMessage());
            return List.of();
        }
    }

    private List<LiveNewsItem> fetchLiveRss(String url, List<String> mustHit, int size) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(TIMEOUT_SECONDS))
                .header("User-Agent", UA)
                .GET().build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() != 200) {
            log.warn("[market-news-live] HTTP {} ", resp.statusCode());
            return List.of();
        }
        return parseLiveRss(resp.body(), mustHit, size);
    }
    /**
     * 市场资讯检索（已过入站去重 + 降噪 + 商品相关性闸门）。
     *
     * <p>保留原签名与语义（返回通过闸门的条目，失败返回空列表不抛异常），供既有调用方无感升级；
     * 需要降噪审计数据时用 {@link #searchMarketInfoDetailed(String, int)}。
     */
    public List<WebInfoItem> searchMarketInfo(String query, int limit) {
        return searchMarketInfoDetailed(query, limit).items();
    }

    /**
     * 市场资讯检索（带降噪审计）。
     *
     * <p>闸门顺序（先便宜后昂贵，尽早丢弃）：
     * <ol>
     *   <li>有害内容（{@link AnalysisSafetyFilter}）；</li>
     *   <li>长度：标题 &lt; 8 字符或 标题+摘要 &lt; 30 字符 → 丢弃；</li>
     *   <li>非资讯站域名（百科/电商/问答/视频）→ 丢弃；</li>
     *   <li>广告/导购/榜单/价格表类软文 → 丢弃；</li>
     *   <li>时效：能解析出发布时间的，超过 30 天 → 丢弃（解析不出则保留且 publishedAt=null）；</li>
     *   <li>去重：同批内按归一化标题与 URL 去重；跨批按进程内 TTL 缓存去重；</li>
     *   <li>商品相关性：{@link ProductCatalogTerms#affects}（词表为空时跳过，避免新库整块空白）。</li>
     * </ol>
     * 通过的条目按「权威域名优先 → 商品相关度降序」排序，无法识别域名的排在权威条目之后
     * 而不是直接丢弃（避免检索结果全为未知域名时整块空白）。
     */
    public MarketInfoResult searchMarketInfoDetailed(String query, int limit) {
        String q = (query == null ? "" : query.trim());
        if (q.isEmpty()) return new MarketInfoResult(List.of(), 0, 0, Map.of());
        // 拉取量放大：闸门会筛掉大半（实测 10 条样本全是百科/价格表/重复稿），
        // 若按需条数去拉，降噪后往往一条不剩。count 上限 20（Bing 单页上限）。
        int fetchCount = Math.min(Math.max(limit, 1) * 3, 20);
        // 先试网页搜索（覆盖面广，含行业站行情页）；实测它对中文工业品类词经常返回 0 条
        // （「螺纹钢 价格」「水泥 价格 行情」「碳酸钠 市场」均为 0），此时必须回退新闻搜索，
        // 否则 webInfo 会长期为空——这正是「商品影响分析没有外部证据」的直接原因。
        List<RawCandidate> raw = fetchBingRaw(
                "https://cn.bing.com/search?format=rss&count=" + fetchCount + "&q=", q + " 行情", "web");
        if (raw.isEmpty()) {
            raw = fetchBingRaw(
                    "https://www.bing.com/news/search?format=rss&qft=interval%3d%227%22&q=", q, "news");
        }
        if (raw.isEmpty()) {
            raw = fetchBingRaw("https://www.bing.com/news/search?format=rss&q=", q, "news-all");
        }
        if (raw.isEmpty()) return new MarketInfoResult(List.of(), 0, 0, Map.of());
        return applyGates(raw, Math.max(limit, 1));
    }

    /** 拉取并解析单个 Bing RSS（失败/非 200 返回空列表，不抛出）。 */
    private List<RawCandidate> fetchBingRaw(String urlPrefix, String query, String kind) {
        // 批量重建时每个商品要打 1~3 次 Bing，379 个商品会在几分钟内打出上千请求，
        // 实测触发限流与连接重置（日志里大量 "rss parse failed: Premature end of file"
        // 与 "request timed out"）。这里做两点节流：
        //   1) 请求间最小间隔，避免瞬时并发；
        //   2) 连续失败熔断，本进程后续请求直接跳过，避免拖慢整轮重建。
        if (bingBreakerOpen()) {
            return List.of();
        }
        try {
            throttleBing();
            String url = urlPrefix + java.net.URLEncoder.encode(query, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                    .timeout(Duration.ofSeconds(TIMEOUT_SECONDS))
                    .header("User-Agent", UA)
                    .GET().build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) {
                log.warn("[market-search] {} HTTP {} for '{}'", kind, resp.statusCode(), query);
                recordBingFailure();
                return List.of();
            }
            List<RawCandidate> parsed = parseRssRaw(resp.body());
            if (parsed.isEmpty()) {
                log.debug("[market-search] {} returned 0 items for '{}'", kind, query);
                recordBingEmpty();
            } else {
                resetBingFailures();
            }
            return parsed;
        } catch (Exception e) {
            log.warn("[market-search] {} '{}' failed: {}", kind, query, e.getMessage());
            recordBingFailure();
            return List.of();
        }
    }

    /** 请求最小间隔（毫秒）：同一 JVM 内串行化对 Bing 的访问。 */
    private static final long BING_MIN_INTERVAL_MS = 350L;
    /** 连续失败达到该次数后熔断，直到冷却期结束。 */
    private static final int BING_FAILURE_THRESHOLD = 6;
    /** 熔断冷却时长。 */
    private static final long BING_COOLDOWN_MS = 90_000L;

    private final Object bingLock = new Object();
    private long lastBingCallAt;
    private int bingConsecutiveFailures;
    private long bingCooldownUntil;

    private boolean bingBreakerOpen() {
        synchronized (bingLock) {
            return System.currentTimeMillis() < bingCooldownUntil;
        }
    }

    private void throttleBing() {
        synchronized (bingLock) {
            long wait = lastBingCallAt + BING_MIN_INTERVAL_MS - System.currentTimeMillis();
            if (wait > 0) {
                try {
                    bingLock.wait(wait);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            lastBingCallAt = System.currentTimeMillis();
        }
    }

    private void recordBingFailure() {
        synchronized (bingLock) {
            if (++bingConsecutiveFailures >= BING_FAILURE_THRESHOLD) {
                bingCooldownUntil = System.currentTimeMillis() + BING_COOLDOWN_MS;
                log.warn("[market-search] Bing 连续失败 {} 次，熔断 {}s", bingConsecutiveFailures,
                        BING_COOLDOWN_MS / 1000);
            }
        }
    }

    /** 空结果不算失败（查询词可能确实没新闻），但也不重置失败计数。 */
    private void recordBingEmpty() {
    }

    private void resetBingFailures() {
        synchronized (bingLock) {
            bingConsecutiveFailures = 0;
        }
    }

    /**
     * RSS XML 解析为原始候选（不做任何过滤，便于单测直接验证闸门）。
     *
     * <p>解析出的条数不受 {@code limit} 约束——拉多少收多少，闸门在
     * {@link #applyGates} 里统一施加。
     */
    List<RawCandidate> parseRssRaw(String xml) {
        List<RawCandidate> out = new ArrayList<>();
        try {
            var factory = DocumentBuilderFactory.newInstance();
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setExpandEntityReferences(false);
            var doc = factory.newDocumentBuilder()
                    .parse(new org.xml.sax.InputSource(new java.io.StringReader(xml)));
            NodeList items = doc.getElementsByTagName("item");
            for (int i = 0; i < items.getLength(); i++) {
                Element el = (Element) items.item(i);
                out.add(new RawCandidate(
                        textOf(el, "title"),
                        textOf(el, "link"),
                        textOf(el, "description").replaceAll("<[^>]+>", " "),
                        textOf(el, "pubDate")));
            }
        } catch (Exception e) {
            log.warn("[market-search] rss parse failed: {}", e.getMessage());
        }
        return out;
    }

    /**
     * 对原始候选依次施加全部入站闸门，返回通过条目与降噪审计。
     *
     * @param limit 通过条目上限
     */
    MarketInfoResult applyGates(List<RawCandidate> raw, int limit) {
        Map<String, Integer> reasons = new LinkedHashMap<>();
        if (raw == null || raw.isEmpty()) return new MarketInfoResult(List.of(), 0, 0, Map.of());

        List<String> terms = catalogTerms == null ? List.of() : catalogTerms.terms();
        List<Scored> kept = new ArrayList<>();
        Set<String> batchTitles = new LinkedHashSet<>();
        Set<String> batchUrls = new LinkedHashSet<>();
        long now = System.currentTimeMillis();
        long cutoff = now - MAX_AGE_DAYS * 24L * 3600 * 1000;

        for (RawCandidate c : raw) {
            String title = c.title() == null ? "" : c.title().trim();
            String url = c.url() == null ? "" : c.url().trim();
            String snippet = c.snippet() == null ? "" : c.snippet().replaceAll("\\s+", " ").trim();
            if (title.isEmpty() || url.isEmpty()) {
                bump(reasons, "empty");
                continue;
            }
            // ① 有害内容
            var verdict = safetyFilter.checkText(title + "\n" + snippet);
            if (!verdict.clean()) {
                log.info("[market-search] dropped harmful item: {}", verdict.reason());
                bump(reasons, "harmful");
                continue;
            }
            // ② 长度
            if (title.length() < MIN_TITLE_CHARS || title.length() + snippet.length() < MIN_BODY_CHARS) {
                bump(reasons, "tooShort");
                continue;
            }
            String host = hostOf(url);
            // ③ 非资讯站
            if (isNonNewsHost(host)) {
                bump(reasons, "nonNewsSite");
                continue;
            }
            // ④ 软文/导购/价格表
            if (isPromo(title, snippet)) {
                bump(reasons, "promo");
                continue;
            }
            // ④b 科普/词条/百科：不含任何行情变化，命中品类词只会挤掉真正的行情报道
            if (isKnowledgeEntry(title, snippet)) {
                bump(reasons, "knowledge");
                continue;
            }
            // ⑤ 时效（解析不出发布时间则保留，不假装有时效）
            String publishedAt = parsePubDate(c.pubDate());
            if (publishedAt != null) {
                try {
                    long epoch = LocalDate.parse(publishedAt)
                            .atStartOfDay(java.time.ZoneId.systemDefault())
                            .toInstant().toEpochMilli();
                    if (epoch < cutoff) {
                        bump(reasons, "stale");
                        continue;
                    }
                } catch (Exception ignored) { /* 解析失败按无时效处理，保留 */ }
            }
            // ⑥ 去重（同批 + 跨批）
            String titleKey = normalizeTitle(title);
            String linkKey = urlKey(url);
            if (titleKey.isEmpty() || !batchTitles.add(titleKey) || !batchUrls.add(linkKey)) {
                bump(reasons, "duplicate");
                continue;
            }
            // 跨批去重键带作用域前缀：不同商品之间互不吞掉证据，同一商品的多轮检索仍去重。
            String scopedKey = seenScope + "\u0000" + titleKey;
            Long firstSeen = seenTitles.get(scopedKey);
            if (firstSeen != null && now - firstSeen < SEEN_TTL_MS) {
                bump(reasons, "duplicate");
                continue;
            }
            // ⑦ 商品相关性（词表为空/未注入时跳过，避免新库或单测环境整块空白）
            if (!terms.isEmpty() && !ProductCatalogTerms.affects(title, snippet, terms)) {
                bump(reasons, "notCatalogRelevant");
                continue;
            }
            kept.add(new Scored(
                    new WebInfoItem(clip(title, 160), url, clip(snippet, 300),
                            host.isEmpty() ? null : host, publishedAt,
                            relevanceOf(title, snippet, terms)),
                    isAuthoritative(host) ? 2 : AUTHORITY_UNKNOWN,
                    kept.size()));
        }

        // 权威域名优先 → 相关度降序 → 保持原顺序（稳定排序）
        kept.sort(Comparator
                .comparingInt((Scored s) -> -s.authority())
                .thenComparingDouble(s -> -(s.item().relevance() == null ? 0.0 : s.item().relevance()))
                .thenComparingInt(Scored::order));

        List<WebInfoItem> out = new ArrayList<>(Math.min(limit, kept.size()));
        for (Scored s : kept) {
            if (out.size() >= limit) break;
            out.add(s.item());
        }
        // 登记跨批去重键（只登记真正被采纳的，避免「先到先丢」把后续同类稿全拒）
        for (WebInfoItem item : out) {
            String key = normalizeTitle(item.title());
            if (!key.isEmpty()) seenTitles.put(seenScope + "\u0000" + key, now);
        }
        return new MarketInfoResult(List.copyOf(out), raw.size(), raw.size() - out.size(),
                Collections.unmodifiableMap(reasons));
    }

    /** 闸门内部排序用的包装（条目 + 权威度 + 原始顺序）。 */
    private record Scored(WebInfoItem item, int authority, int order) {}

    private static void bump(Map<String, Integer> reasons, String key) {
        reasons.merge(key, 1, Integer::sum);
    }

    /**
     * 商品相关度（0~5），供排序与展示。
     *
     * <p>换算方式（与 {@code ProductFactorProfile.relevanceOf} 的分档同思路，但输入是
     * 检索条目而非 {@code MarketNews}，故按命中词数换算）：
     * <ul>
     *   <li>标题命中具体品类词：2.0 起，每多命中一个不同词 +1.0，上限 5.0；</li>
     *   <li>仅摘要命中：0.5 起，同样按命中词数累加，上限 5.0；</li>
     *   <li>词表为空或无命中：0.0。</li>
     * </ul>
     */
    static double relevanceOf(String title, String snippet, List<String> terms) {
        if (terms == null || terms.isEmpty()) return 0.0;
        String t = (title == null ? "" : title).toLowerCase(Locale.ROOT);
        String s = (snippet == null ? "" : snippet).toLowerCase(Locale.ROOT);
        int titleHits = 0;
        int bodyHits = 0;
        for (String term : terms) {
            if (term == null) continue;
            String needle = term.trim().toLowerCase(Locale.ROOT);
            if (needle.length() < 2) continue;
            if (t.contains(needle)) titleHits++;
            else if (s.contains(needle)) bodyHits++;
        }
        if (titleHits > 0) return Math.min(5.0, 2.0 + titleHits);
        if (bodyHits > 0) return Math.min(5.0, 0.5 + bodyHits);
        return 0.0;
    }

    private List<LiveNewsItem> parseLiveRss(String xml, List<String> mustHit, int limit) {
        List<LiveNewsItem> out = new ArrayList<>();
        List<String> hits = mustHit == null ? List.of() : mustHit.stream()
                .filter(t -> t != null && t.length() >= 2)
                .toList();
        try {
            var factory = DocumentBuilderFactory.newInstance();
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setExpandEntityReferences(false);
            var doc = factory.newDocumentBuilder()
                    .parse(new org.xml.sax.InputSource(new java.io.StringReader(xml)));
            NodeList items = doc.getElementsByTagName("item");
            for (int i = 0; i < items.getLength() && out.size() < limit; i++) {
                Element el = (Element) items.item(i);
                String title = textOf(el, "title");
                String link = textOf(el, "link");
                String snippet = textOf(el, "description").replaceAll("<[^>]+>", " ");
                String source = textOf(el, "Source");
                if (source.isBlank()) {
                    NodeList children = el.getChildNodes();
                    for (int c = 0; c < children.getLength(); c++) {
                        if (!(children.item(c) instanceof Element child)) continue;
                        String name = child.getNodeName();
                        if (name != null && (name.equals("Source") || name.endsWith(":Source"))) {
                            source = StringUtils.trimWhitespace(child.getTextContent());
                            break;
                        }
                    }
                }
                if (source.isBlank()) source = "必应资讯";
                String blob = title.toLowerCase(Locale.ROOT);
                boolean matched = hits.isEmpty() || hits.stream().anyMatch(t -> blob.contains(t.toLowerCase(Locale.ROOT)));
                if (!matched || title.isBlank() || link.isBlank()) continue;
                var verdict = safetyFilter.checkText(title + "\n" + snippet);
                if (!verdict.clean()) continue;
                out.add(new LiveNewsItem(clip(title, 160), link, clip(snippet, 300), source, textOf(el, "pubDate")));
            }
        } catch (Exception e) {
            log.warn("[market-news-live] rss parse failed: {}", e.getMessage());
        }
        return out;
    }

    private static String textOf(Element el, String tag) {
        NodeList nl = el.getElementsByTagName(tag);
        return nl.getLength() > 0 ? StringUtils.trimWhitespace(nl.item(0).getTextContent()) : "";
    }

    private static String clip(String s, int n) {
        if (s == null) return "";
        return s.length() > n ? s.substring(0, n) + "…" : s;
    }
}
