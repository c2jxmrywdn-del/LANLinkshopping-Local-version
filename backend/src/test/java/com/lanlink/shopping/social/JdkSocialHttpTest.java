package com.lanlink.shopping.social;

import com.lanlink.shopping.common.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class JdkSocialHttpTest {

    private final JdkSocialHttp http = new JdkSocialHttp();

    @Test
    void getRejectsUnapprovedHost() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> http.get("https://attacker.example/userinfo", null));
        assertTrue(ex.getMessage().contains("社交平台"));
    }

    @Test
    void postRejectsNonHttpsUrl() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> http.postForm("http://api.weixin.qq.com/token", Map.of("code", "x"), null));
        assertTrue(ex.getMessage().contains("社交平台"));
    }
}
