package com.lanlink.shopping.module.agriculture.domain;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.concurrent.ThreadLocalRandom;

/** 助农业务单号生成（前缀 + 秒级时间戳 + 3 位随机数），与技术服务单号同口径。 */
public final class AgriNoGenerator {

    private static final DateTimeFormatter NO_FORMAT = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    private AgriNoGenerator() {
    }

    public static String next(String prefix) {
        return prefix + NO_FORMAT.format(LocalDateTime.now())
                + String.format("%03d", ThreadLocalRandom.current().nextInt(1000));
    }
}
