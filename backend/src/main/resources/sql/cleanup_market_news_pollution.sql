-- ============================================================================
-- t_market_news 历史污染清理脚本（只读统计 + A/B/C 三档清理）
-- 目标库：lanlink_shopping    字符集：utf8mb4    生成日期：2026-12-05
--
-- 【安全约定】
--   1. 本文件默认不执行任何写操作：统计段全部是 SELECT / SET（仅会话变量），
--      A/B/C 三档 DELETE 全部以 "-- " 前缀注释，必须手工取消注释才会生效。
--   2. 执行任何一档之前，必须先备份：
--        CREATE TABLE t_market_news_bak_YYYYMMDD AS SELECT * FROM t_market_news;
--      （第 2 节给出可直接取消注释的完整语句）
--   3. 三档互斥，只选一档；顺序：备份 → 预检 → 取消注释 → 执行 → 核对剩余量。
--   4. DELETE 一律写成 "WHERE id IN (SELECT id FROM (...) AS t)" 的派生表形式，
--      规避 MySQL 1093（You can't specify target table for update in FROM clause）。
--      已用 EXPLAIN 验证：走 PRIMARY 主键等值删除，不触发 1093。
--
-- 【为什么默认词表不是任务书原词】
--   任务书原词（手机/耳机/显卡/游戏/开箱/评测/发布会/会员/促销/新车/试驾/明星）
--   在 2286 条标题中命中 0 行（逐词 LIKE 与 HEX 字节检索均为 0，非编码问题）。
--   入库标题的实际写法是「开售 / 预售 / 国补 / 元起 / 到手价 / 新低」+ 具体品类
--   （手环、显示器、微单、键盘、鼠标）与品牌型号（小米 REDMI Turbo 6 Max、
--   三星 Galaxy Fit4）。因此本文件提供三套 @cl：
--     @cl_literal  任务书原词        → A 档删除 0 行（仅作对照）
--     @cl          校准窄口径（默认）→ A 档删除 245 行（全量）/ 144 行（近 30 天）
--     @cl_brand    窄口径 + 品牌词    → A 档删除 673 行，但会连带删除
--                                     「华为 5G-A 基站」「蔚来渗透率」「比亚迪销量」
--                                     等产业链稿，误删面 428 行，不推荐
--   @il 工业品类词表三套口径完全一致，因此 B / C 两档结果不随 @cl 变化。
--
-- 【实测背景（2026-12-05 只读查询）】
--   全量 2286 行，fingerprint 为空 2259 行，指纹非空 27 行；
--   IT之家 1281 / 36氪 768 / 虎嗅 104 / 中国新闻网 45（四源合计 2198，96.2%）；
--   近 30 天 1452 行（任务书的 1455 随 NOW() 前移已自然收窄 3 行）。
-- ============================================================================


-- ============================================================================
-- 0. 词表定义（仅会话变量，不写库）
-- ============================================================================

-- 0.1 消费/娱乐特征词 —— 任务书原词（对照用，实测命中 0）
SET @cl_literal := '手机|耳机|显卡|游戏|开箱|评测|发布会|会员|促销|新车|试驾|明星';

-- 0.2 消费/娱乐特征词 —— 校准窄口径（默认生效）
--     品类：手环/手表/平板/笔记本/键盘/鼠标/音箱/微单/相机/电视/显示器/路由/移动电源/游戏机/主机
--     零售动作：开售/预售/到手价/国补/直降/秒杀/券后/新低/元起
--     营销娱乐：视频/直播/电影/票房/综艺/电竞/联名/代言/潮玩/盲盒/数码/智能家居
--     型号系列：PlayStation/Xbox/Switch/iPhone/iPad/MacBook/REDMI/iQOO/realme/一加/魅族
SET @cl := '手机|耳机|显卡|游戏|开箱|评测|发布会|会员|促销|新车|试驾|明星|视频|直播|电影|票房|综艺|电竞|手环|手表|平板|笔记本|键盘|鼠标|音箱|微单|相机|电视|显示器|路由|移动电源|充电宝|开售|预售|到手价|国补|直降|秒杀|券后|新低|元起|联名|代言|潮玩|盲盒|数码|智能家居|游戏机|主机|PlayStation|Xbox|Switch|iPhone|iPad|MacBook|REDMI|iQOO|realme|一加|魅族';

-- 0.3 品牌扩展口径（不推荐，仅供误删评估）
--     命中即删会把「华为基站」「蔚来渗透率」「比亚迪月销」「长安海外销量」等
--     产业链/销量稿一并删除，实测多删 428 行。
SET @cl_brand := CONCAT(@cl, '|小米|华为|苹果|三星|联想|戴尔|惠普|华硕|宏碁|索尼|任天堂|英伟达|特斯拉|比亚迪|蔚来|理想|小鹏|问界|极氪|零跑|哪吒|智己|岚图|领克|奇瑞|吉利|长安|哈弗|五菱|宝骏|荣威|名爵|欧拉|深蓝|埃安|阿维塔|仰望|坦克|宝马|奔驰|奥迪|大众|丰田|本田|日产|保时捷|沃尔沃|凯迪拉克|路虎|捷豹|兰博基尼|法拉利');

-- 0.4 工业品类词 —— 「应当保留」的白名单（任务书原词，三档共用）
SET @il := '钢|水泥|螺纹|化工|涤纶|坯布|碳酸钠|液压油|电阻|变压器|轴承|泵阀|机床|面板|电容|连接器|铝材|铜材|纸浆|玻璃|焦炭|纯碱';


-- ============================================================================
-- 1. 只读统计段 —— 可直接整段执行，输出污染量化报告，不做任何修改
-- ============================================================================

-- 1.1 总量与指纹空缺
SELECT COUNT(*)                                        AS total_rows,
       SUM(fingerprint IS NULL OR fingerprint='')      AS fingerprint_empty,
       SUM(fingerprint IS NOT NULL AND fingerprint<>'') AS fingerprint_filled,
       MIN(published_at)                               AS min_published_at,
       MAX(published_at)                               AS max_published_at
FROM t_market_news;

-- 1.2 按 source：全量 vs 近 30 天，含时间范围
SELECT 'FULL' AS scope, source, COUNT(*) AS cnt,
       MIN(published_at) AS min_pub, MAX(published_at) AS max_pub
FROM t_market_news GROUP BY source
UNION ALL
SELECT '30D', source, COUNT(*), MIN(published_at), MAX(published_at)
FROM t_market_news WHERE published_at >= NOW() - INTERVAL 30 DAY GROUP BY source
ORDER BY scope DESC, cnt DESC;

-- 1.3 按 category：全量 vs 近 30 天，含时间范围
SELECT 'FULL' AS scope, category, COUNT(*) AS cnt,
       MIN(published_at) AS min_pub, MAX(published_at) AS max_pub
FROM t_market_news GROUP BY category
UNION ALL
SELECT '30D', category, COUNT(*), MIN(published_at), MAX(published_at)
FROM t_market_news WHERE published_at >= NOW() - INTERVAL 30 DAY GROUP BY category
ORDER BY scope DESC, cnt DESC;

-- 1.4 消费/娱乐词命中：原词 / 校准窄口径 / 品牌扩展，按 source 分组
SELECT source,
       COUNT(*)                                          AS total,
       SUM(title REGEXP @cl_literal)                     AS literal_hit,
       SUM(title REGEXP @cl)                             AS calibrated_hit,
       SUM(title REGEXP @cl_brand)                       AS brand_hit,
       SUM(title REGEXP @il)                             AS industrial_hit,
       SUM(title REGEXP @cl AND NOT title REGEXP @il)    AS a_tier_would_delete
FROM t_market_news
GROUP BY source
ORDER BY total DESC;

-- 1.5 任务书原词逐词命中（用于核对「为什么是 0」）
SELECT '手机' AS kw, COUNT(*) AS cnt FROM t_market_news WHERE title LIKE '%手机%'
UNION ALL SELECT '耳机',   COUNT(*) FROM t_market_news WHERE title LIKE '%耳机%'
UNION ALL SELECT '显卡',   COUNT(*) FROM t_market_news WHERE title LIKE '%显卡%'
UNION ALL SELECT '游戏',   COUNT(*) FROM t_market_news WHERE title LIKE '%游戏%'
UNION ALL SELECT '开箱',   COUNT(*) FROM t_market_news WHERE title LIKE '%开箱%'
UNION ALL SELECT '评测',   COUNT(*) FROM t_market_news WHERE title LIKE '%评测%'
UNION ALL SELECT '发布会', COUNT(*) FROM t_market_news WHERE title LIKE '%发布会%'
UNION ALL SELECT '会员',   COUNT(*) FROM t_market_news WHERE title LIKE '%会员%'
UNION ALL SELECT '促销',   COUNT(*) FROM t_market_news WHERE title LIKE '%促销%'
UNION ALL SELECT '新车',   COUNT(*) FROM t_market_news WHERE title LIKE '%新车%'
UNION ALL SELECT '试驾',   COUNT(*) FROM t_market_news WHERE title LIKE '%试驾%'
UNION ALL SELECT '明星',   COUNT(*) FROM t_market_news WHERE title LIKE '%明星%'
ORDER BY cnt DESC;

-- 1.6 校准口径逐词命中（实际出现的消费/零售写法）
SELECT '上市' AS kw, COUNT(*) AS cnt FROM t_market_news WHERE title LIKE '%上市%'
UNION ALL SELECT '元起',   COUNT(*) FROM t_market_news WHERE title LIKE '%元起%'
UNION ALL SELECT '国补',   COUNT(*) FROM t_market_news WHERE title LIKE '%国补%'
UNION ALL SELECT '新低',   COUNT(*) FROM t_market_news WHERE title LIKE '%新低%'
UNION ALL SELECT '预售',   COUNT(*) FROM t_market_news WHERE title LIKE '%预售%'
UNION ALL SELECT '开售',   COUNT(*) FROM t_market_news WHERE title LIKE '%开售%'
UNION ALL SELECT '显示器', COUNT(*) FROM t_market_news WHERE title LIKE '%显示器%'
UNION ALL SELECT '直降',   COUNT(*) FROM t_market_news WHERE title LIKE '%直降%'
UNION ALL SELECT '到手价', COUNT(*) FROM t_market_news WHERE title LIKE '%到手价%'
UNION ALL SELECT '联名',   COUNT(*) FROM t_market_news WHERE title LIKE '%联名%'
UNION ALL SELECT '代言',   COUNT(*) FROM t_market_news WHERE title LIKE '%代言%'
UNION ALL SELECT '手环',   COUNT(*) FROM t_market_news WHERE title LIKE '%手环%'
UNION ALL SELECT '微单',   COUNT(*) FROM t_market_news WHERE title LIKE '%微单%'
ORDER BY cnt DESC;

-- 1.7 工业品类词逐词命中（即「应当保留」的量级）
SELECT '钢' AS kw, COUNT(*) AS cnt FROM t_market_news WHERE title LIKE '%钢%'
UNION ALL SELECT '水泥',   COUNT(*) FROM t_market_news WHERE title LIKE '%水泥%'
UNION ALL SELECT '螺纹',   COUNT(*) FROM t_market_news WHERE title LIKE '%螺纹%'
UNION ALL SELECT '化工',   COUNT(*) FROM t_market_news WHERE title LIKE '%化工%'
UNION ALL SELECT '涤纶',   COUNT(*) FROM t_market_news WHERE title LIKE '%涤纶%'
UNION ALL SELECT '坯布',   COUNT(*) FROM t_market_news WHERE title LIKE '%坯布%'
UNION ALL SELECT '碳酸钠', COUNT(*) FROM t_market_news WHERE title LIKE '%碳酸钠%'
UNION ALL SELECT '液压油', COUNT(*) FROM t_market_news WHERE title LIKE '%液压油%'
UNION ALL SELECT '电阻',   COUNT(*) FROM t_market_news WHERE title LIKE '%电阻%'
UNION ALL SELECT '变压器', COUNT(*) FROM t_market_news WHERE title LIKE '%变压器%'
UNION ALL SELECT '轴承',   COUNT(*) FROM t_market_news WHERE title LIKE '%轴承%'
UNION ALL SELECT '泵阀',   COUNT(*) FROM t_market_news WHERE title LIKE '%泵阀%'
UNION ALL SELECT '机床',   COUNT(*) FROM t_market_news WHERE title LIKE '%机床%'
UNION ALL SELECT '面板',   COUNT(*) FROM t_market_news WHERE title LIKE '%面板%'
UNION ALL SELECT '电容',   COUNT(*) FROM t_market_news WHERE title LIKE '%电容%'
UNION ALL SELECT '连接器', COUNT(*) FROM t_market_news WHERE title LIKE '%连接器%'
UNION ALL SELECT '铝材',   COUNT(*) FROM t_market_news WHERE title LIKE '%铝材%'
UNION ALL SELECT '铜材',   COUNT(*) FROM t_market_news WHERE title LIKE '%铜材%'
UNION ALL SELECT '纸浆',   COUNT(*) FROM t_market_news WHERE title LIKE '%纸浆%'
UNION ALL SELECT '玻璃',   COUNT(*) FROM t_market_news WHERE title LIKE '%玻璃%'
UNION ALL SELECT '焦炭',   COUNT(*) FROM t_market_news WHERE title LIKE '%焦炭%'
UNION ALL SELECT '纯碱',   COUNT(*) FROM t_market_news WHERE title LIKE '%纯碱%'
ORDER BY cnt DESC;

-- 1.8 归一化标题重复组
--     title 有唯一键，原始重复不存在；但「空格 / 全角逗号」差异可绕过唯一键。
SELECT LOWER(REPLACE(REPLACE(title,' ',''),'，','')) AS normalized_title,
       COUNT(*)  AS dup_count,
       MIN(id)   AS min_id,
       MAX(id)   AS max_id,
       MIN(source) AS source
FROM t_market_news
WHERE fingerprint IS NULL OR fingerprint = ''
GROUP BY normalized_title
HAVING COUNT(*) > 1
ORDER BY dup_count DESC, min_id;

-- 1.9 重复组汇总（组数 / 组内行数 / 冗余行数）
SELECT COUNT(*)           AS dup_groups,
       SUM(dup_count)     AS rows_in_groups,
       SUM(dup_count - 1) AS redundant_rows
FROM (
    SELECT COUNT(*) AS dup_count
    FROM t_market_news
    WHERE fingerprint IS NULL OR fingerprint = ''
    GROUP BY LOWER(REPLACE(REPLACE(title,' ',''),'，',''))
    HAVING COUNT(*) > 1
) AS g;

-- 1.10 三档预演：全量 vs 近 30 天（不写库）
SELECT 'FULL' AS scope, COUNT(*) AS total,
       SUM(title REGEXP @cl_literal)                  AS literal_consumer_hit,
       SUM(title REGEXP @cl)                          AS consumer_hit,
       SUM(title REGEXP @il)                          AS industrial_hit,
       SUM(title REGEXP @cl_literal AND NOT title REGEXP @il) AS a_literal_delete,
       SUM(title REGEXP @cl AND NOT title REGEXP @il)         AS a_delete,
       SUM(title REGEXP @cl_brand AND NOT title REGEXP @il)   AS a_brand_delete,
       SUM((title REGEXP @cl AND NOT title REGEXP @il)
           OR (source IN ('IT之家','36氪','虎嗅') AND NOT title REGEXP @il)) AS b_delete,
       SUM(NOT title REGEXP @il)                      AS c_delete
FROM t_market_news
UNION ALL
SELECT '30D', COUNT(*),
       SUM(title REGEXP @cl_literal),
       SUM(title REGEXP @cl),
       SUM(title REGEXP @il),
       SUM(title REGEXP @cl_literal AND NOT title REGEXP @il),
       SUM(title REGEXP @cl AND NOT title REGEXP @il),
       SUM(title REGEXP @cl_brand AND NOT title REGEXP @il),
       SUM((title REGEXP @cl AND NOT title REGEXP @il)
           OR (source IN ('IT之家','36氪','虎嗅') AND NOT title REGEXP @il)),
       SUM(NOT title REGEXP @il)
FROM t_market_news
WHERE published_at >= NOW() - INTERVAL 30 DAY;

-- 1.11 三档执行后按 category 的剩余分布（预演）
SELECT category,
       COUNT(*)                                                     AS now_cnt,
       SUM(title REGEXP @cl AND NOT title REGEXP @il)               AS a_delete,
       SUM(NOT (title REGEXP @cl AND NOT title REGEXP @il))         AS a_remain,
       SUM(NOT ((title REGEXP @cl AND NOT title REGEXP @il)
                OR (source IN ('IT之家','36氪','虎嗅') AND NOT title REGEXP @il))) AS b_remain,
       SUM(title REGEXP @il)                                        AS c_remain
FROM t_market_news
GROUP BY category
ORDER BY now_cnt DESC;

-- 1.12 三档执行后按 source 的剩余分布（预演）
SELECT source,
       COUNT(*)                                                     AS now_cnt,
       SUM(title REGEXP @cl AND NOT title REGEXP @il)               AS a_delete,
       SUM(NOT ((title REGEXP @cl AND NOT title REGEXP @il)
                OR (source IN ('IT之家','36氪','虎嗅') AND NOT title REGEXP @il))) AS b_remain,
       SUM(title REGEXP @il)                                        AS c_remain
FROM t_market_news
GROUP BY source
ORDER BY now_cnt DESC;

-- 1.13 抽样核对：A 档将删除的行（人工确认无产业链误删）
SELECT id, LEFT(title, 70) AS title, category, source
FROM t_market_news
WHERE title REGEXP @cl AND NOT title REGEXP @il
ORDER BY id DESC
LIMIT 30;

-- 1.14 抽样核对：B / C 档执行后剩余的行
SELECT id, LEFT(title, 70) AS title, category, source
FROM t_market_news
WHERE title REGEXP @il
ORDER BY id DESC
LIMIT 30;


-- ============================================================================
-- 2. 备份（执行任一档之前必须先跑）
-- ============================================================================

-- 执行前请先备份（把 YYYYMMDD 换成当天日期，例如 20261205）：
-- CREATE TABLE t_market_news_bak_YYYYMMDD AS SELECT * FROM t_market_news;
--
-- 备份后立即核对行数（应等于 2286）：
-- SELECT COUNT(*) AS backup_rows FROM t_market_news_bak_YYYYMMDD;


-- ============================================================================
-- 3. A 档（保守）
--    口径：标题命中消费/娱乐词 且 标题不含任何工业品类词
--    影响：全量删除 245 行，剩余 2041 行；近 30 天删除 144 行
--          若改用 @cl_literal（任务书原词）则删除 0 行
--          若改用 @cl_brand（含品牌词）则删除 673 行，多删 428 行产业链稿
--    特点：不动 36氪/虎嗅 的产业与财经稿，只清纯消费零售内容，误删面最小。
-- ============================================================================

-- ==== A 档 ====
-- 预检（先跑这条，确认输出 245 再取消下面 DELETE 的注释）
-- SELECT COUNT(*) AS a_would_delete FROM t_market_news
-- WHERE title REGEXP @cl AND NOT title REGEXP @il;
--
-- DELETE FROM t_market_news
-- WHERE id IN (
--     SELECT id FROM (
--         SELECT id FROM t_market_news
--         WHERE title REGEXP @cl AND NOT title REGEXP @il
--     ) AS a_ids
-- );
--
-- 执行后核对（应为 2041）：
-- SELECT COUNT(*) AS remain_after_a FROM t_market_news;


-- ============================================================================
-- 4. B 档（中等）
--    口径：A 档 + 删除 IT之家/36氪/虎嗅 中标题不含工业品类词的行
--    影响：全量删除 2123 行，剩余 163 行；近 30 天删除 1386 行，剩余 66 行
--    特点：三个消费/创投源整体清空（仅留其工业稿），保留中国新闻网、新华网、
--          WSJ 等宏观与政策源。适合「先止血再逐步回补」。
-- ============================================================================

-- ==== B 档 ====
-- 预检（应为 2123）
-- SELECT COUNT(*) AS b_would_delete FROM t_market_news
-- WHERE (title REGEXP @cl AND NOT title REGEXP @il)
--    OR (source IN ('IT之家','36氪','虎嗅') AND NOT title REGEXP @il);
--
-- DELETE FROM t_market_news
-- WHERE id IN (
--     SELECT id FROM (
--         SELECT id FROM t_market_news
--         WHERE (title REGEXP @cl AND NOT title REGEXP @il)
--            OR (source IN ('IT之家','36氪','虎嗅') AND NOT title REGEXP @il)
--     ) AS b_ids
-- );
--
-- 执行后核对（应为 163）：
-- SELECT COUNT(*) AS remain_after_b FROM t_market_news;


-- ============================================================================
-- 5. C 档（激进）
--    口径：只保留「标题含工业品类词」的行
--    影响：全量删除 2249 行，剩余 37 行；近 30 天删除 1431 行，剩余 21 行
--    特点：口径最纯，但会连「财政部将在香港发行 90 亿国债」这类无品类词的
--          政策/宏观稿一起清掉，剩余量不足以支撑首页。仅建议在确认要重建
--          整个资讯源时使用。
-- ============================================================================

-- ==== C 档 ====
-- 预检（应为 2249）
-- SELECT COUNT(*) AS c_would_delete FROM t_market_news
-- WHERE NOT title REGEXP @il;
--
-- DELETE FROM t_market_news
-- WHERE id IN (
--     SELECT id FROM (
--         SELECT id FROM t_market_news
--         WHERE NOT title REGEXP @il
--     ) AS c_ids
-- );
--
-- 执行后核对（应为 37）：
-- SELECT COUNT(*) AS remain_after_c FROM t_market_news;


-- ============================================================================
-- 6. 回滚（任一档执行后如需恢复）
-- ============================================================================

-- 方式一：整表回灌（先清空再灌回）
-- DELETE FROM t_market_news;
-- INSERT INTO t_market_news
--     (id, title, summary, category, source, url, tags, importance,
--      published_at, created_at, origin_url, fingerprint)
-- SELECT id, title, summary, category, source, url, tags, importance,
--        published_at, created_at, origin_url, fingerprint
-- FROM t_market_news_bak_YYYYMMDD;
--
-- 方式二：只补回被误删的行（推荐，不触碰未删除数据）
-- INSERT INTO t_market_news
--     (id, title, summary, category, source, url, tags, importance,
--      published_at, created_at, origin_url, fingerprint)
-- SELECT b.id, b.title, b.summary, b.category, b.source, b.url, b.tags, b.importance,
--        b.published_at, b.created_at, b.origin_url, b.fingerprint
-- FROM t_market_news_bak_YYYYMMDD b
-- LEFT JOIN t_market_news n ON n.id = b.id
-- WHERE n.id IS NULL;
--
-- 回滚后核对：
-- SELECT COUNT(*) AS now_rows FROM t_market_news;
-- SELECT COUNT(*) AS backup_rows FROM t_market_news_bak_YYYYMMDD;


-- ============================================================================
-- 7. 清理后必须联动：五维因子快照重建
-- ============================================================================
-- t_product_factor_auto.payload 的 webInfo 与五维 factors 以 t_market_news 为证据源，
-- 清理资讯后旧快照会引用已删除行，需重建：
--   POST /api/price-monitor/admin/factor-auto/rebuild
-- 注意：该接口内部先 DELETE 全表快照，再走 analyzeMissing()，而后者每轮只取
--       「无快照商品 LIMIT 100」，因此单次 POST 最多重建 100 个商品。
--       重建 379 个商品需连续触发 4 次（第 4 次只补 79 个），每次之间需等待
--       上一轮跑完（synchronized + running CAS 守卫，重叠调用返回 skipped=-2）。
-- 进度观测：GET /api/price-monitor/auto-profile/index
