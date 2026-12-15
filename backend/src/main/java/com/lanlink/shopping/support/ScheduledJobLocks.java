package com.lanlink.shopping.support;

/**
 * 定时任务锁入口（可空降级，便于纯单测不启动 Spring）。
 *
 * <p>生产环境由各任务通过 {@code @Autowired(required = false)} setter 注入 {@link DbJobLock}；
 * 单测直接 new 任务时锁为 null，按原行为执行任务体，不改变既有测试语义。
 * 有副作用的任务必须走这里，由 {@code ScheduledLockCoverageTest} 静态守卫。
 */
public final class ScheduledJobLocks {

    private ScheduledJobLocks() {
    }

    /**
     * @param lock     生产环境的跨实例锁；单测可为 null
     * @param lockName 全局唯一锁名，建议 {@code lanlink:job:<任务名>}
     * @param task     任务体
     * @return true=执行完；false=其他实例持锁，本轮跳过
     */
    public static boolean run(DbJobLock lock, String lockName, Runnable task) {
        if (lock == null) {
            task.run();
            return true;
        }
        return lock.runExclusive(lockName, task);
    }
}
