package com.lanlink.shopping.support;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;

/**
 * 定时任务锁覆盖静态守卫（Phase C 1b 硬化版）。
 *
 * <p>与初版的关键差别：初版只证明「类文件里出现过锁字符串」，同一类两个 {@code @Scheduled}
 * 只要一处接锁两条都会通过，锁调用写在注释或别的非调度方法里也能通过。现在改为：
 * <ul>
 *   <li>按注解定位方法，使用括号平衡提取<b>方法体</b>，只在该方法体内匹配锁调用；</li>
 *   <li>注释先按长度保留地抹空，字符串字面量保留（锁名在字符串里），注释里的锁字符串不算；</li>
 *   <li>注解支持全限定写法 {@code @org.springframework.scheduling.annotation.Scheduled(}；</li>
 *   <li>遇到 {@code @Schedules} 容器直接失败，提示「不支持的调度注解写法」；</li>
 *   <li>清单与源码双向一致：新增未登记失败、陈旧条目也失败；</li>
 *   <li>DB_LOCK 任务还必须可注入 {@link DbJobLock}：构造器参数或必需 {@code @Autowired}
 *       setter，不允许 {@code @Autowired(required = false)} 静默退化为无锁。</li>
 * </ul>
 */
class ScheduledLockCoverageTest {

    /** 行首 @Scheduled(...) 或全限定 @org.springframework.scheduling.annotation.Scheduled(...) */
    private static final Pattern SCHEDULED = Pattern.compile(
            "^\\s*@(?:[A-Za-z_$][\\w$]*\\.)*Scheduled\\s*\\(");
    /** 可重复注解容器：本轮不支持，识别后失败提示 */
    private static final Pattern SCHEDULES = Pattern.compile(
            "^\\s*@(?:[A-Za-z_$][\\w$]*\\.)*Schedules\\s*\\(");
    private static final Pattern METHOD = Pattern.compile(
            "^\\s*(?:public|protected|private)\\s+(?:synchronized\\s+)?(?:[\\w.$<>\\[\\],?]+\\s+)+(\\w+)\\s*\\(");
    /** @Autowired（允许全限定名）直接标注在 void setJobLock(DbJobLock ...) 上 */
    private static final Pattern AUTOWIRED_SETTER = Pattern.compile(
            "@(?:[A-Za-z_$][\\w$]*\\.)*Autowired\\s*(\\([^)]*\\))?\\s*"
                    + "void\\s+setJobLock\\s*\\(\\s*DbJobLock\\s+\\w+\\s*\\)");
    private static final Pattern CTOR_WITH_LOCK = Pattern.compile(
            "public\\s+\\w+\\s*\\([^)]{0,4000}?DbJobLock\\s+jobLock", Pattern.DOTALL);

    private enum Protection {
        DB_LOCK,
        CAS_OR_UNIQUE,
        LOCAL_ONLY
    }

    private record Job(Protection protection, String lockName, String reason) {
    }

    private record ScheduledMethod(String className, String key, String body, int annotationLine) {
    }

    /** 全量清单：31 个真实 @Scheduled（含 2 个全限定写法）；新增/删除任务必须同步更新这里。 */
    private static final Map<String, Job> JOBS = jobs();

    private static Map<String, Job> jobs() {
        Map<String, Job> m = new LinkedHashMap<>();
        // 已锁（Phase C 新增 11 个 + Phase A/B 既有 4 个）
        m.put("UserRfmService#rebuild", lock("lanlink:job:rfm-rebuild", "RFM clear→rebuild 非幂等"));
        m.put("RecommendMaterializeJob#rebuildCooccur", lock("lanlink:job:recommend-cooccur", "共现矩阵 clear→rebuild"));
        m.put("RecommendMaterializeJob#rebuildHotStat", lock("lanlink:job:recommend-hot", "热度榜 clear→rebuild"));
        m.put("ProductIndexJob#hourly", lock("lanlink:job:product-index", "向量索引全量覆盖"));
        m.put("ExternalInfoFetchService#scheduledFetch",
                lock("lanlink:job:external-info-fetch", "外部资讯抓取/入库；管理端手动 fetchNow 仍绕过命名锁（登记 Phase C 切片 2）"));
        m.put("KnowledgeIngestService#scheduledNewsIngest",
                lock("lanlink:job:aikb-ingest", "知识库灌装；管理端手动 ingest* 仍绕过命名锁（登记 Phase C 切片 2）"));
        m.put("KnowledgeIngestService#scheduledProductIngest",
                lock("lanlink:job:aikb-ingest", "商品知识灌装；管理端手动 ingest* 仍绕过命名锁（登记 Phase C 切片 2）"));
        m.put("AttachmentThumbSweeper#scheduledSweep", lock("lanlink:job:attachment-thumb-sweep", "缩略图任务重复投递"));
        m.put("SubscriptionRenewScheduler#dailyRenew", lock("lanlink:job:subscription-renew", "续费/提醒检查后写入"));
        m.put("PriceMonitorService#scheduledRefresh", lock("lanlink:job:price-benchmark-refresh", "基准插入/波动摘要"));
        m.put("ProductFactorAutoService#hourly", lock("lanlink:job:product-factor-auto", "AI 因子快照重复生成"));
        m.put("RiskSummaryJob#detectAndSummarize", lock("lanlink:job:risk-summary", "风控汇总 clear→rebuild"));
        m.put("TrackingExceptionService#scheduledExceptionSweep", lock("lanlink:job:tracking-exception-sweep", "告警 count→insert"));
        m.put("LogisticsSlaWatchdogService#scheduledWatchdogJob", lock("lanlink:job:logistics-sla-watchdog", "告警 count→insert"));
        m.put("PaymentReconciliationWatchdog#scanAndReconcile", lock("lanlink:job:payment-reconciliation-watchdog", "渠道对账重复调用"));
        m.put("OrderOutboxWorker#scheduledDrain",
                lock("lanlink:job:order-outbox", "订单事件重复投递；@Transactional 提到调度入口属事务语义变更，发布说明需标注并回归消费者 orderNo 幂等（登记）"));

        // 已有跨实例 CAS/行锁/唯一键/SKIP LOCKED：不再叠加命名锁
        m.put("CreditTermService#overdueCheck", cas("markOverdueIfUnpaid 条件流转 UNPAID→OVERDUE；仅赢家发催收站内信"));
        m.put("OrderService#autoCompleteReceipt", cas("autoCompleteShipped 批量条件 UPDATE，状态只流转一次；审计仅在影响行>0 时落库"));
        m.put("KbOutboxWorker#tick", cas("claimBatch: FOR UPDATE SKIP LOCKED 事务认领"));
        m.put("NotifyOutboxWorker#scheduledDrain", cas("claimOne: status 0→3 条件认领"));
        m.put("TrackingSyncWorker#scheduledPoll", cas("tracking_sync_task 行级 CAS 认领"));
        m.put("PaymentConflictCompensator#sweep", cas("claimForCompensation 条件抢占"));
        m.put("AdCampaignService#expireCheck", cas("claimSettle 条件结算"));
        m.put("OrderTimeoutCloser#sweep", cas("closeUnpaid 原子关单"));
        m.put("MerchantExitNoticeJob#run", cas("freezeDue 条件更新"));
        m.put("RfqService#scheduledExpire", cas("expireOverdue 单条条件 UPDATE"));
        m.put("SupportMediaOutboxWorker#scheduledPump", cas("lockOutbox 行级 CAS"));
        m.put("AttachmentMaintenance#scheduledReclaim", cas("PENDING→EXPIRED 条件更新，输家不删对象"));
        m.put("SupportMediaReconcileJob#scheduledReconcile",
                cas("markExpiredById CAS + outbox 唯一键；已知低概率：ON DUPLICATE KEY UPDATE locked_at=NULL 可能清掉处理中认领标记（登记 Phase C 切片 2）"));
        m.put("SupportMediaRetentionJob#scheduledRetention", cas("markExpiredById CAS；S3 删除/行删除幂等"));

        // 仅进程内健康态：锁会让单个实例的状态与其他实例不一致
        m.put("SupportFallbackService#healthCheck", local("每实例探测本地知识库健康并切换本实例 fallback 标记"));
        return m;
    }

    private static Job lock(String lockName, String reason) {
        return new Job(Protection.DB_LOCK, lockName, reason);
    }

    private static Job cas(String reason) {
        return new Job(Protection.CAS_OR_UNIQUE, null, reason);
    }

    private static Job local(String reason) {
        return new Job(Protection.LOCAL_ONLY, null, reason);
    }

    @Test
    void everyScheduledMethodIsClassifiedAndSideEffectJobsAreProtected() throws IOException {
        List<String> violations = validate(JOBS, readSources());
        assertTrue(violations.isEmpty(),
                () -> "定时任务锁守卫失败:\n - " + String.join("\n - ", violations));
    }

    @Test
    void dbLockNamesFollowNamespace() {
        for (Map.Entry<String, Job> e : JOBS.entrySet()) {
            if (e.getValue().protection() != Protection.DB_LOCK) {
                continue;
            }
            assertTrue(e.getValue().lockName().startsWith("lanlink:job:"),
                    e.getKey() + " 锁名必须使用 lanlink:job: 命名空间");
        }
    }

    /**
     * 负向用例：同一类两个 {@code @Scheduled}，只有一个方法体接锁。
     * 未接锁方法必须被点名；已接锁方法不得误报。
     *
     * <p>同时覆盖两个容易漏的写法：第二个方法用全限定注解（必须能识别）；
     * 未接锁方法里有一行包含锁字符串的注释（注释不能当保护）。
     */
    @Test
    void twoScheduledMethodsWithOnlyOneLockedIsRejected() {
        String source = """
                package probe;

                import org.springframework.scheduling.annotation.Scheduled;

                class TwoJobs {
                    private DbJobLock jobLock;

                    @Autowired
                    void setJobLock(DbJobLock jobLock) { this.jobLock = jobLock; }

                    @Scheduled(fixedDelay = 1)
                    public void locked() {
                        ScheduledJobLocks.run(jobLock, "lanlink:job:one", () -> { });
                    }

                    @org.springframework.scheduling.annotation.Scheduled(fixedDelay = 2)
                    public void unlocked() {
                        // ScheduledJobLocks.run(jobLock, "lanlink:job:two", () -> { }) 只是注释，不构成保护
                        helper();
                    }
                }
                """;
        Map<String, Job> registry = new LinkedHashMap<>();
        registry.put("TwoJobs#locked", lock("lanlink:job:one", "负向用例：已接锁"));
        registry.put("TwoJobs#unlocked", lock("lanlink:job:two", "负向用例：未接锁"));

        List<String> violations = validate(registry, Map.of("TwoJobs", source));

        assertTrue(violations.stream().anyMatch(v -> v.contains("TwoJobs#unlocked") && v.contains("方法体内未找到")),
                "同一类中未接锁的方法必须被点名: " + violations);
        assertFalse(violations.stream().anyMatch(v -> v.contains("TwoJobs#locked") && v.contains("方法体内未找到")),
                "已接锁的方法不得误报: " + violations);
    }

    /** {@code @Schedules} 容器本轮不支持：必须失败并给出明确提示，不能静默漏扫。 */
    @Test
    void schedulesContainerFailsLoudly() {
        String source = """
                class Repeatable {
                    @Schedules({@Scheduled(fixedDelay = 1), @Scheduled(fixedDelay = 2)})
                    public void twice() { }
                }
                """;

        AssertionError error = assertThrows(AssertionError.class,
                () -> validate(Map.of(), Map.of("Repeatable", source)));

        assertTrue(error.getMessage().contains("不支持的调度注解写法"), error.getMessage());
    }

    // ==================== 校验核心（提取为纯函数便于负向测试） ====================

    private static List<String> validate(Map<String, Job> registry, Map<String, String> sources) {
        Map<String, ScheduledMethod> discovered = new LinkedHashMap<>();
        for (Map.Entry<String, String> source : sources.entrySet()) {
            for (ScheduledMethod method : scanSource(source.getKey(), source.getValue())) {
                discovered.put(method.key(), method);
            }
        }

        List<String> violations = new ArrayList<>();
        for (String key : minus(registry.keySet(), discovered.keySet())) {
            violations.add(key + ": 清单登记的 @Scheduled 在源码中不存在（清单陈旧，需删除）");
        }
        for (String key : minus(discovered.keySet(), registry.keySet())) {
            violations.add(key + ": 发现未登记的 @Scheduled（新增任务必须明确选择 DbJobLock 或显式豁免）");
        }

        for (Map.Entry<String, Job> entry : registry.entrySet()) {
            String key = entry.getKey();
            Job job = entry.getValue();
            if (job.protection() == null) {
                violations.add(key + ": 缺少保护分类");
                continue;
            }
            if (job.protection() != Protection.DB_LOCK) {
                if (job.reason() == null || job.reason().isBlank()) {
                    violations.add(key + ": 显式豁免/等效保护必须写明理由");
                }
                continue;
            }
            if (!job.lockName().startsWith("lanlink:job:")) {
                violations.add(key + ": 锁名必须使用 lanlink:job: 命名空间");
            }
            ScheduledMethod method = discovered.get(key);
            if (method == null) {
                continue; // 已在双向一致性检查中报告
            }
            if (!bodyContainsLock(method.body(), job.lockName())) {
                violations.add(key + ": 标注为 DB_LOCK，但第 " + method.annotationLine()
                        + " 行 @Scheduled 的方法体内未找到锁调用"
                        + "（必须为 ScheduledJobLocks.run(jobLock, \"" + job.lockName() + "\")"
                        + " 或 jobLock.runExclusive(\"" + job.lockName() + "\")；注释/其他方法中的字符串不算）");
            }
            String classSource = sources.get(method.className());
            if (classSource != null) {
                String wiringIssue = wiringIssue(key, classSource);
                if (wiringIssue != null) {
                    violations.add(wiringIssue);
                }
            }
        }
        return violations;
    }

    private static boolean bodyContainsLock(String body, String lockName) {
        return body.contains("ScheduledJobLocks.run(jobLock, \"" + lockName + "\"")
                || body.contains("jobLock.runExclusive(\"" + lockName + "\"");
    }

    /** 注入必须可靠：构造器参数，或必需 @Autowired 的 setter；禁止 required=false 静默退化。 */
    private static String wiringIssue(String key, String classSource) {
        if (!classSource.contains("DbJobLock jobLock")) {
            return key + ": 标注为 DB_LOCK，但类中没有 DbJobLock jobLock 字段/构造参数";
        }
        Matcher setter = AUTOWIRED_SETTER.matcher(classSource);
        if (setter.find()) {
            String args = setter.group(1);
            if (args != null && args.replaceAll("\\s+", "").contains("required=false")) {
                return key + ": setJobLock 不得使用 @Autowired(required = false)"
                        + "（注入缺失会静默退化为无锁）";
            }
            return null;
        }
        if (CTOR_WITH_LOCK.matcher(classSource).find()) {
            return null;
        }
        return key + ": DbJobLock 注入不可靠（应为构造器参数或 @Autowired 必需 setter）";
    }

    // ==================== 源码解析 ====================

    private static Map<String, String> readSources() throws IOException {
        Path root = Path.of("src/main/java");
        if (!Files.isDirectory(root)) {
            root = Path.of("backend/src/main/java");
        }
        assertTrue(Files.isDirectory(root), "找不到源码目录: " + root.toAbsolutePath());

        Map<String, String> sources = new LinkedHashMap<>();
        try (Stream<Path> files = Files.walk(root)) {
            for (Path file : files.filter(p -> p.toString().endsWith(".java")).sorted().toList()) {
                sources.put(file.getFileName().toString().replace(".java", ""), Files.readString(file));
            }
        }
        return sources;
    }

    /**
     * 定位一个源码文件里的全部真实 @Scheduled 方法。
     *
     * <p>先抹空注释（保留换行与长度，字符串字面量不动），因此 Javadoc/注释里的
     * {@code @Scheduled} 文本不会被当成注解；再从注解行向下找方法签名，用括号平衡
     * 截取整个方法体。无法解析、{@code @Schedules} 容器都直接失败（fail loud）。
     */
    private static List<ScheduledMethod> scanSource(String className, String rawSource) {
        String source = blankComments(rawSource);
        String[] lines = source.split("\n", -1);
        int[] offsets = new int[lines.length + 1];
        for (int i = 0; i < lines.length; i++) {
            offsets[i + 1] = offsets[i] + lines[i].length() + 1;
        }

        List<ScheduledMethod> found = new ArrayList<>();
        for (int i = 0; i < lines.length; i++) {
            if (SCHEDULES.matcher(lines[i]).find()) {
                throw new AssertionError("不支持的调度注解写法: " + className + ":" + (i + 1)
                        + " 使用了 @Schedules 容器；请展开为独立 @Scheduled 方法后登记保护分类");
            }
            if (!SCHEDULED.matcher(lines[i]).find()) {
                continue;
            }

            int signatureLine = -1;
            for (int j = i + 1; j < Math.min(lines.length, i + 30); j++) {
                if (lines[j].isBlank()) {
                    continue;
                }
                if (METHOD.matcher(lines[j]).find()) {
                    signatureLine = j;
                    break;
                }
            }
            if (signatureLine < 0) {
                throw new AssertionError("无法解析 @Scheduled 方法（30 行内未找到方法签名）: "
                        + className + ":" + (i + 1));
            }

            Matcher method = METHOD.matcher(lines[signatureLine]);
            method.find();
            String body = bracedBody(source, offsets[signatureLine]);
            if (body == null) {
                throw new AssertionError("无法定位 @Scheduled 方法体（花括号不平衡）: "
                        + className + "#" + method.group(1));
            }
            found.add(new ScheduledMethod(className, className + "#" + method.group(1), body, i + 1));
        }
        return found;
    }

    /** 注释抹成空格、长度与换行不变；字符串/字符字面量保持原样（锁名在字符串里）。 */
    private static String blankComments(String source) {
        char[] out = source.toCharArray();
        int i = 0;
        int n = out.length;
        while (i < n) {
            char c = out[i];
            if (c == '"') {
                if (i + 2 < n && out[i + 1] == '"' && out[i + 2] == '"') {
                    i += 3; // Java 文本块：内容原样跳过
                    while (i < n) {
                        if (out[i] == '\\') {
                            i += 2;
                            continue;
                        }
                        if (out[i] == '"' && i + 2 < n && out[i + 1] == '"' && out[i + 2] == '"') {
                            i += 3;
                            break;
                        }
                        i++;
                    }
                    continue;
                }
                i++;
                while (i < n) {
                    char sc = out[i];
                    if (sc == '\\') {
                        i += 2;
                        continue;
                    }
                    if (sc == '"') {
                        i++;
                        break;
                    }
                    i++;
                }
                continue;
            }
            if (c == '\'') {
                i++;
                while (i < n) {
                    char sc = out[i];
                    if (sc == '\\') {
                        i += 2;
                        continue;
                    }
                    if (sc == '\'') {
                        i++;
                        break;
                    }
                    i++;
                }
                continue;
            }
            if (c == '/' && i + 1 < n && out[i + 1] == '/') {
                while (i < n && out[i] != '\n') {
                    out[i] = ' ';
                    i++;
                }
                continue;
            }
            if (c == '/' && i + 1 < n && out[i + 1] == '*') {
                while (i < n && !(out[i] == '*' && i + 1 < n && out[i + 1] == '/')) {
                    if (out[i] != '\n' && out[i] != '\r') {
                        out[i] = ' ';
                    }
                    i++;
                }
                if (i < n) {
                    out[i] = ' ';
                    i++;
                }
                if (i < n && out[i] == '/') {
                    out[i] = ' ';
                    i++;
                }
                continue;
            }
            i++;
        }
        return new String(out);
    }

    /** 从方法签名处开始做括号平衡，返回最外层花括号内的文本；不闭合返回 null。 */
    private static String bracedBody(String source, int from) {
        int depth = 0;
        boolean started = false;
        StringBuilder body = new StringBuilder();
        int i = from;
        int n = source.length();
        while (i < n) {
            char c = source.charAt(i);
            if (c == '"' || c == '\'') {
                char quote = c;
                if (started) {
                    body.append(c);
                }
                if (quote == '"' && i + 2 < n && source.charAt(i + 1) == '"' && source.charAt(i + 2) == '"') {
                    if (started) {
                        body.append("\"\"");
                    }
                    i += 3;
                    while (i < n) {
                        char sc = source.charAt(i);
                        if (sc == '\\') {
                            if (started) {
                                body.append(source, i, Math.min(i + 2, n));
                            }
                            i += 2;
                            continue;
                        }
                        if (sc == '"' && i + 2 < n && source.charAt(i + 1) == '"' && source.charAt(i + 2) == '"') {
                            if (started) {
                                body.append("\"\"\"");
                            }
                            i += 3;
                            break;
                        }
                        if (started) {
                            body.append(sc);
                        }
                        i++;
                    }
                    continue;
                }
                i++;
                while (i < n) {
                    char sc = source.charAt(i);
                    if (started) {
                        body.append(sc);
                    }
                    if (sc == '\\') {
                        if (i + 1 < n) {
                            if (started) {
                                body.append(source.charAt(i + 1));
                            }
                            i += 2;
                            continue;
                        }
                    }
                    if (sc == quote) {
                        i++;
                        break;
                    }
                    i++;
                }
                continue;
            }
            if (c == '{') {
                if (started) {
                    depth++;
                } else {
                    started = true;
                    depth = 1;
                }
                if (started) {
                    body.append(c);
                }
                i++;
                continue;
            }
            if (c == '}') {
                if (started) {
                    depth--;
                    if (depth == 0) {
                        return body.toString();
                    }
                    body.append(c);
                }
                i++;
                continue;
            }
            if (started) {
                body.append(c);
            }
            i++;
        }
        return null;
    }

    private static Set<String> minus(Set<String> left, Set<String> right) {
        Set<String> out = new LinkedHashSet<>(left);
        out.removeAll(right);
        return out;
    }
}
