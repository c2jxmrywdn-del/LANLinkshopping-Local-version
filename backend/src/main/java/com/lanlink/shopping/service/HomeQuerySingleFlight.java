package com.lanlink.shopping.service;

import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * 首页查询单飞守卫：同一 key 的并发缓存 miss 只允许一个线程回源，
 * 其余线程等待并复用结果。按实例生效；跨实例仍由各实例自行回源，
 * 与 Spring 缓存同步加载的本地锁语义一致，但不会绕过 CacheErrorHandler。
 */
@Component
public class HomeQuerySingleFlight {

    private final ConcurrentHashMap<String, CompletableFuture<Object>> inflight = new ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    public <T> T load(String key, Supplier<T> loader) {
        Objects.requireNonNull(key, "key must not be null");
        Objects.requireNonNull(loader, "loader must not be null");

        CompletableFuture<Object> future = new CompletableFuture<>();
        CompletableFuture<Object> existing = inflight.putIfAbsent(key, future);
        if (existing != null) {
            return (T) await(existing);
        }

        try {
            T value = loader.get();
            future.complete(value);
            return value;
        } catch (RuntimeException | Error e) {
            future.completeExceptionally(e);
            throw e;
        } finally {
            inflight.remove(key, future);
        }
    }

    private static Object await(CompletableFuture<Object> future) {
        try {
            return future.join();
        } catch (CompletionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof RuntimeException runtime) throw runtime;
            if (cause instanceof Error error) throw error;
            throw e;
        }
    }
}
