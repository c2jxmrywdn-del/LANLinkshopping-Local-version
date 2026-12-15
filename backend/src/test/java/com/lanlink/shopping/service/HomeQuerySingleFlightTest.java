package com.lanlink.shopping.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class HomeQuerySingleFlightTest {

    @Test
    void coalescesConcurrentLoadsForSameKey() throws Exception {
        HomeQuerySingleFlight singleFlight = new HomeQuerySingleFlight();
        AtomicInteger calls = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<String>> futures = new ArrayList<>();
        try {
            for (int i = 0; i < 8; i++) {
                futures.add(pool.submit(() -> {
                    start.await();
                    return singleFlight.load("hot:8", () -> {
                        calls.incrementAndGet();
                        try {
                            Thread.sleep(200);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                            throw new IllegalStateException(e);
                        }
                        return "value";
                    });
                }));
            }
            start.countDown();
            for (Future<String> future : futures) {
                assertEquals("value", future.get(2, TimeUnit.SECONDS));
            }
            assertEquals(1, calls.get(), "同一 key 的并发 miss 只应回源一次");
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void failedLoadIsRemovedAndNextCallRetries() {
        HomeQuerySingleFlight singleFlight = new HomeQuerySingleFlight();

        assertThrows(IllegalStateException.class,
                () -> singleFlight.load("hot:8", () -> {
                    throw new IllegalStateException("boom");
                }));
        assertEquals("ok", singleFlight.load("hot:8", () -> "ok"));
    }
}
