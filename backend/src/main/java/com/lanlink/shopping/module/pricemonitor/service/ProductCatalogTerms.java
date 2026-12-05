package com.lanlink.shopping.module.pricemonitor.service;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.lanlink.shopping.entity.Category;
import com.lanlink.shopping.entity.Industry;
import com.lanlink.shopping.entity.Product;
import com.lanlink.shopping.mapper.CategoryMapper;
import com.lanlink.shopping.mapper.IndustryMapper;
import com.lanlink.shopping.mapper.ProductMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 在售商品词表（资讯相关性闸门的唯一数据源）。
 *
 * <p>写入侧（{@code ExternalInfoFetchService} 入库前）与读取侧（{@code MarketNewsService}
 * 首页每日资讯）共用同一份词表，避免"写入过滤一套、展示另一套"导致口径漂移。
 *
 * <p>词表来自「在售 + 审核通过」商品的标题/品牌/规格/分类/行业，10 分钟缓存；
 * 商品增删改后最多滞后 10 分钟，抓取周期（15 分钟）内必然收敛。
 */
@Service
public class ProductCatalogTerms {

    private static final Logger log = LoggerFactory.getLogger(ProductCatalogTerms.class);

    /** 过宽词不参与判定，否则几乎所有商业稿都会命中。 */
    static final java.util.Set<String> STOP = java.util.Set.of(
            "价格", "行情", "市场", "行业", "商品", "采购", "供应", "供给", "需求", "政策",
            "订单", "公司", "中国", "电子", "产品", "设备", "材料", "型号", "规格");

    /** 单字品类词信息量足够，允许参与匹配。 */
    private static final java.util.Set<String> SINGLE_CHAR =
            java.util.Set.of("钢", "铜", "铝", "锂", "锡", "镍", "锌", "煤", "油", "硅", "铁", "纸");

    /**
     * 规格/型号碎片：纯数字+单位、纯符号组合（0.8mm、10KΩ、12V、Φ20*9m、133*72）。
     *
     * <p>这类词在商品标题/规格里极多（实测在售 379 件商品可切出上千个），
     * 但对资讯判定零区分度且高频误命中：新闻里的「10 颗芯片」「5nm 制程」「26% 增长」
     * 都会命中，从而把消费电子/机器人软文放进闸门。必须整类剔除。
     */
    private static final java.util.regex.Pattern SPEC_FRAGMENT =
            java.util.regex.Pattern.compile("^[0-9A-Za-z.\\-#×*Φφ°%]+"
                    + "(mm|cm|m|kg|g|t|ml|L|kv|kV|KV|v|V|Ω|ohm|A|ah|Ah|Wh|kWh|kW|MPa|Pa|℃|°C|nF|uF|pF|d|D|寸|英寸|米|吨|公斤|克)?$");

    /** 纯中文片段里不允许作为独立词参与判定的通用词（命中即等于「所有商业稿都相关」）。 */
    private static final java.util.Set<String> GENERIC_CJK = java.util.Set.of(
            "价格", "行情", "市场", "行业", "商品", "采购", "供应", "供给", "需求", "政策",
            "订单", "公司", "中国", "电子", "产品", "设备", "材料", "型号", "规格", "企业",
            "集团", "项目", "技术", "产业", "产能", "产量", "销量", "增长", "下降", "提升",
            "发布", "推出", "上市", "销售", "营收", "利润", "投资", "合作", "签约", "启动",
            "全球", "国内", "国际", "海外", "出口", "进口", "贸易", "经济", "金融", "制造",
            "生产线", "产业链", "供应链", "上下游", "原材料", "成本", "涨价", "降价", "报价",
            "芯片", "半导体", "电池", "新能源", "汽车", "机器人", "算力",
            "能源", "电力", "电网", "机械", "装备", "零部件", "工业", "消费", "智能", "数字",
            // 科技/互联网公司名与消费品牌：命中不代表任何在售工业品受影响
            "华为", "小米", "苹果", "三星", "联想", "英伟达", "特斯拉", "比亚迪", "奔驰", "宝马",
            "奥迪", "大众", "丰田", "本田", "蔚来", "小鹏", "理想", "腾讯", "阿里", "字节",
            "百度", "京东", "美团", "拼多多", "微软", "谷歌", "亚马逊", "英特尔", "高通",
            "台积电", "中芯", "宁德时代", "隆基", "通威", "晶科", "天合");

    /**
     * 商品名/规格切分产生的「形容词性碎片」：不是品类，却会被子串匹配命中。
     *
     * <p>实测污染源：商品标题「建筑钢材」「全棉坯布」「工业级碳酸钠」按标点切分后，
     * 整段中文被当成一个 token 入表，于是「系统」「绿色」「定制」「日均」「上下」「单列」
     * 「一等品」「二等品」等描述性词进入词表，导致「防范非法集资」命中「系统」、
     * 「建筑业绿色出海」命中「绿色」这类毫无商品含义的放行。
     */
    static final java.util.Set<String> DESCRIPTIVE_FRAGMENTS = java.util.Set.of(
            "系统", "绿色", "定制", "日均", "上下", "单列", "一体", "一体机", "智能", "数字",
            "高端", "优质", "新型", "标准", "通用", "专用", "常规", "普通", "精密", "重型",
            "轻型", "小型", "大型", "中型", "微型", "超薄", "加厚", "耐磨", "耐高温", "防腐",
            "一等品", "二等品", "三级", "一级", "二级", "合格", "工业级", "食品级", "医药级",
            "袋装", "散装", "桶装", "箱装", "瓶装", "卷装", "定制化", "非标", "国标", "企标",
            // 实测污染：螺纹钢商品标题「三级螺纹钢 HRB400E Φ16mm×9m 定尺」切出「定尺」，
            // 让「房地产市场出现积极变化」这类稿件被当成该商品的 3.0 强相关证据。
            "定尺", "不定尺", "全铜", "单晶", "多晶", "水平轴", "垂直轴", "单冻", "减重",
            "步态", "装", "型", "级", "档");

    private static final long TTL_MS = 10 * 60_000L;
    /**
     * 词表上限。原 400 在加入「核心品类词」扩张后会在遍历前几十个商品时就被填满，
     * 导致后面的行业（纺织/电子/机械）一个词都进不来。提到 1200 覆盖 16 个行业。
     */
    private static final int MAX_TERMS = 1200;

    private final ProductMapper productMapper;
    private final IndustryMapper industryMapper;
    private final CategoryMapper categoryMapper;

    private volatile List<String> cached = List.of();
    private volatile long loadedAt;

    public ProductCatalogTerms(ProductMapper productMapper, IndustryMapper industryMapper,
                               CategoryMapper categoryMapper) {
        this.productMapper = productMapper;
        this.industryMapper = industryMapper;
        this.categoryMapper = categoryMapper;
    }

    /** 在售商品词表（带缓存）；查询失败返回空表，调用方按"无法判断"处理。 */
    public List<String> terms() {
        long now = System.currentTimeMillis();
        List<String> snapshot = cached;
        if (!snapshot.isEmpty() && now - loadedAt < TTL_MS) return snapshot;
        try {
            List<String> built = build();
            cached = built;
            loadedAt = now;
            return built;
        } catch (Exception e) {
            log.warn("[catalog-terms] load failed: {}", e.getMessage());
            return snapshot == null ? List.of() : snapshot;
        }
    }

    /**
     * 资讯是否可能影响在售商品：标题/摘要命中任一「具体商品词」即算相关。
     *
     * <p>与 {@link #affects(String, String, List)} 同口径。
     */
    public boolean affects(String title, String summary) {
        return affects(title, summary, terms());
    }

    /**
     * 判定命中的词是否「具体到品类/型号」。
     *
     * <p>历史缺陷：只要词表里有任一词被文本包含就判相关，而词表混入了
     * 「能源/电子/零部件/芯片/电池」等行业大类词与「增长/产量/价格」等通用词，
     * 结果「工业机器人产量同比增长」「内存短缺」这类与在售钢材/水泥毫无关系的
     * 资讯大量通过闸门（实测 367 个商品的 2234 条因子证据中 475 条被污染）。
     *
     * <p>现规则：命中词必须是具体品类（≥3 字中文，或白名单内的 2 字品类名，
     * 或大宗单字）；行业大类词与通用词一律不算。
     */
    private static boolean isSpecificTerm(String term) {
        if (term == null || term.isEmpty()) return false;
        if (STOP.contains(term) || GENERIC_CJK.contains(term)) return false;
        if (BROAD_TERMS.contains(term)) return false;
        if (DESCRIPTIVE_FRAGMENTS.contains(term)) return false;
        if (term.length() == 1) return SINGLE_CHAR.contains(term);
        if (term.length() == 2) return STRONG_TWO_CHAR.contains(term);
        return true;
    }

    /** 是否为商品名/规格切分产生的描述性碎片（非品类）。供因子相关性判定复用。 */
    static boolean isDescriptiveFragment(String term) {
        return term != null && DESCRIPTIVE_FRAGMENTS.contains(term.trim());
    }

    /** 行业大类词：命中只说明「同属某个行业」，不代表这件商品受影响。 */
    private static final java.util.Set<String> BROAD_TERMS = java.util.Set.of(
            "建筑", "建筑行业", "建材", "能源", "电力能源", "电力", "电子", "电子行业",
            "机械", "机械装备", "化工", "石化", "纺织", "包装", "印刷", "新能源",
            "钢铁", "钢铁冶金", "汽车", "汽车及零部件", "物流", "物流仓储",
            "食品", "食品饮料", "医药", "医药医疗", "环保", "环保水务", "农业",
            // 实测误放：词表含「农产品」，导致「芝加哥农产品期价涨跌不一」这类与在售工业品
            // 无关的农产品期货稿通过商品闸门。农产品是行业大类，不是具体品类。
            "农产品", "农副", "农副食品", "期价",
            "家居", "家居家装", "工业", "制造业", "行业", "产业");

    /** 允许作为具体品类的 2 字词（其余 2 字词只当弱信号，避免子串劫持）。 */
    private static final java.util.Set<String> STRONG_TWO_CHAR = java.util.Set.of(
            "水泥", "钢材", "螺纹", "生铁", "焦炭", "纯碱", "塑料", "树脂", "涤纶", "坯布",
            "纱线", "面料", "织造", "玻璃", "纸浆", "瓦楞", "轴承", "齿轮", "液压", "机床",
            "电缆", "变压", "光伏", "储能", "逆变", "铝材", "铜材", "锌材", "线材", "管材",
            "钢坯", "连铸", "化肥", "农药", "油墨", "印版", "标签", "货架", "轮胎", "涂料",
            "瓷砖", "板材", "泵阀", "电控", "电机",
            // 大宗能源与钢铁冶炼环节（实测漏放：原油进口下降、废钢铁回收、钢铁产能变动）
            "原油", "油价", "煤炭", "废钢", "钢铁", "钢格", "矿砂", "铁矿", "焦煤", "动力煤",
            "热轧", "冷轧", "镀锌", "无缝", "焊管", "方管", "圆钢", "角钢", "槽钢", "工字",
            // 电子元器件具体品类（本站有在售显示面板/电容/连接器，不能当泛词）
            "面板", "电容", "电感", "晶圆", "封装", "电阻", "线束", "模组");

    /**
     * 品类核心词：从商品全称里剥离规格后得到的「行业通用品类名」。
     *
     * <p>实测漏放：在售商品叫「涤纶短纤 1.56D×38mm」「涤纶缝纫线 40S/2」，
     * 而新闻写「涤纶长丝」「纯涤纱」——字面都不包含商品全称，于是被商品闸门拦掉。
     * 这里按核心词建立等价：只要商品名含「涤纶」，新闻出现「涤纶长丝/纯涤纱/涤纶短纤」
     * 都算同一品类。
     */
    private static final java.util.Set<String> CATEGORY_CORES = java.util.Set.of(
            "涤纶", "锦纶", "腈纶", "氨纶", "棉纱", "坯布", "面料", "纱线",
            "螺纹钢", "热轧", "冷轧", "镀锌", "无缝管", "焊管", "型钢", "钢坯", "生铁", "焦炭", "铁矿石",
            "水泥", "混凝土", "砂石", "玻璃", "陶瓷", "涂料", "防水",
            "纯碱", "烧碱", "碳酸钠", "树脂", "塑料", "橡胶", "颜料", "溶剂",
            "电阻", "电容", "电感", "二极管", "三极管", "连接器", "线束", "晶圆", "封装", "面板",
            "轴承", "齿轮", "泵", "阀门", "机床", "液压", "电机", "减速机",
            "纸浆", "瓦楞", "箱板纸", "包装",
            "光伏", "组件", "储能", "逆变器", "正极材料", "负极材料", "电解液",
            "润滑油", "液压油", "齿轮油", "机油");

    /**
     * 核心品类词的行业别名：新闻常写简称或商品名，字面不含核心词本身。
     *
     * <p>「纯涤纱」「涤塔夫」都是涤纶制品，但字面不含「涤纶」；若不建别名，
     * 纺织类商品永远拿不到这类行情稿。
     */
    private static final java.util.Map<String, java.util.List<String>> CATEGORY_ALIASES = java.util.Map.of(
            "涤纶", java.util.List.of("纯涤", "涤塔夫", "涤棉", "聚酯", "涤纶长丝", "涤纶短纤"),
            "棉纱", java.util.List.of("纯棉纱", "精梳棉", "普梳棉"),
            "坯布", java.util.List.of("平纹布", "斜纹布", "牛津布"),
            "螺纹钢", java.util.List.of("螺纹", "盘螺"),
            "铁矿石", java.util.List.of("铁矿", "矿砂", "澳矿", "巴西矿"),
            "纯碱", java.util.List.of("碳酸钠", "苏打"),
            "纸浆", java.util.List.of("木浆", "浆价"),
            "光伏", java.util.List.of("组件", "硅片", "电池片"),
            "润滑油", java.util.List.of("机油", "液压油", "齿轮油"));

    /**
     * 词表匹配（纯函数）。
     *
     * @return 词表为空返回 false（无法判断相关性，由调用方决定兜底策略）
     */
    public static boolean affects(String title, String summary, List<String> terms) {
        if (terms == null || terms.isEmpty()) return false;
        String raw = (title == null ? "" : title) + " " + (summary == null ? "" : summary);
        String text = raw.toLowerCase(Locale.ROOT);
        if (text.isBlank()) return false;
        String titleText = (title == null ? "" : title).toLowerCase(Locale.ROOT);
        // 「具体品类」必须出现在标题，或在正文里作为主语（紧跟价格/供给类动词），
        // 避免「新能源汽车产量增长」这类只在正文顺带提一句的稿件通过。
        for (String term : terms) {
            if (term == null) continue;
            String needle = term.trim();
            if (needle.isEmpty()) continue;
            String lower = needle.toLowerCase(Locale.ROOT);
            if (!isSpecificTerm(needle)) continue;
            if (titleText.contains(lower)) return true;
            // 核心词的行业别名也算标题命中：「涤纶」↔「纯涤纱/涤塔夫」
            for (String alias : aliasesOf(needle)) {
                if (titleText.contains(alias.toLowerCase(Locale.ROOT))) return true;
            }
        }
        // 正文：要求命中具体品类且紧邻价格/供给动作词，否则只算背景提及
        for (String term : terms) {
            if (term == null) continue;
            String needle = term.trim();
            if (needle.isEmpty() || !isSpecificTerm(needle)) continue;
            String lower = needle.toLowerCase(Locale.ROOT);
            int idx = text.indexOf(lower);
            while (idx >= 0) {
                // 以命中词所在的「句子」为窗口（按句读切分），而不是固定 ±12 字符：
                // 实测「9 月我国钢材出口量同比增长 12%，其中螺纹钢…」这类长句，
                // 品类词与动作词相隔远超 12 字符，固定窗口会漏放真实行情稿。
                int from = Math.max(0, idx - 40);
                int to = Math.min(text.length(), idx + lower.length() + 40);
                String window = text.substring(from, to);
                // 句读切分只允许切「命中词之前」的边界；命中词之后的句号是句末，不能用来截断，
                // 否则「…我国钢材出口量增长 12%…。」整句会被截成空串，真实行情稿被漏放。
                int termInWindow = idx - from;
                int before = window.substring(0, Math.max(0, termInWindow)).lastIndexOf('。');
                int before2 = window.substring(0, Math.max(0, termInWindow)).lastIndexOf('；');
                int before3 = window.substring(0, Math.max(0, termInWindow)).lastIndexOf('！');
                int cutFrom = Math.max(before, Math.max(before2, before3));
                if (cutFrom >= 0) window = window.substring(cutFrom + 1);
                int afterTerm = Math.max(0, window.length() - (termInWindow - (cutFrom + 1)));
                int cutTo = window.indexOf('。', Math.max(0, afterTerm));
                if (cutTo >= 0) window = window.substring(0, cutTo);
                if (containsActionWord(window)) return true;
                idx = text.indexOf(lower, idx + 1);
            }
        }
        return false;
    }

    /** 取某核心品类词的行业别名（无别名返回空列表）。 */
    static java.util.List<String> aliasesOf(String term) {
        if (term == null) return java.util.List.of();
        return CATEGORY_ALIASES.getOrDefault(term.trim(), java.util.List.of());
    }

    /** 价格/供给/需求类动作词：品类词紧邻这些词才说明该品类本身在发生变动。 */
    private static final java.util.List<String> ACTION_WORDS = java.util.List.of(
            "价格", "报价", "涨价", "跌价", "上调", "下调", "上涨", "下跌", "行情",
            "库存", "供给", "供应", "需求", "产能", "产量", "限产", "停产", "减产",
            "开工", "检修", "复产", "投产", "扩产", "采购", "订单", "交期", "缺货",
            "出口", "进口", "关税", "反倾销", "补贴", "环保", "督察", "成本", "利润");

    private static boolean containsActionWord(String window) {
        for (String word : ACTION_WORDS) {
            if (window.contains(word)) return true;
        }
        return false;
    }

    private List<String> build() {
        List<Product> products = productMapper.selectList(Wrappers.<Product>lambdaQuery()
                .eq(Product::getStatus, 1)
                .eq(Product::getReviewStatus, 1)
                .select(Product::getTitle, Product::getBrand, Product::getSpec, Product::getIndId, Product::getCatId)
                .last("LIMIT 500"));
        if (products == null || products.isEmpty()) return List.of();
        Map<Long, String> industries = new LinkedHashMap<>();
        if (industryMapper != null) {
            for (Industry industry : industryMapper.selectList(null)) {
                if (industry != null && industry.getIndId() != null && industry.getName() != null) {
                    industries.put(industry.getIndId(), industry.getName());
                }
            }
        }
        Map<Long, String> categories = new LinkedHashMap<>();
        if (categoryMapper != null) {
            for (Category category : categoryMapper.selectList(null)) {
                if (category != null && category.getCatId() != null && category.getName() != null) {
                    categories.put(category.getCatId(), category.getName());
                }
            }
        }
        java.util.LinkedHashSet<String> terms = new LinkedHashSet<>();
        for (Product product : products) {
            String industryName = product.getIndId() == null ? "" : industries.getOrDefault(product.getIndId(), "");
            String categoryName = product.getCatId() == null ? "" : categories.getOrDefault(product.getCatId(), "");
            ProductFactorProfile profile = ProductFactorProfile.of(product, industryName, categoryName);
            for (String word : profile.productKeywords()) add(terms, word);
            for (String word : profile.industryKeywords()) add(terms, word);
            if (terms.size() >= MAX_TERMS) break;
        }
        return List.copyOf(terms);
    }

    private static void add(java.util.Set<String> terms, String word) {
        if (word == null) return;
        String term = word.trim();
        if (term.length() < 2 || STOP.contains(term)) return;
        if (GENERIC_CJK.contains(term)) return;
        if (DESCRIPTIVE_FRAGMENTS.contains(term)) return;
        // 规格/型号碎片零区分度，直接剔除（否则「10 颗芯片」「5nm」这类数字会命中商品规格）
        if (SPEC_FRAGMENT.matcher(term).matches()) return;
        // 纯数字、纯符号片段（"10"、"5000"、"40*40"）不是商品语义
        if (term.matches("[0-9.]+") || term.matches("[\\p{Punct}\\s]+")) return;
        terms.add(term);
        // 商品全称里包含的行业核心品类词也入表：
        // 「涤纶短纤」→ 额外登记「涤纶」，这样新闻里的「涤纶长丝/纯涤纱」也能命中。
        for (String core : CATEGORY_CORES) {
            if (!core.equals(term) && term.contains(core)) {
                terms.add(core);
            }
        }
    }
}
