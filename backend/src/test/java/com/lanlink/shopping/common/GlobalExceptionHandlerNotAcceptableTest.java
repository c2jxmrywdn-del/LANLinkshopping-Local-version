package com.lanlink.shopping.common;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * SSE 端点收到不兼容 Accept 时：必须 406（R 信封 code=406），不能落到 Exception 兜底成 500。
 */
class GlobalExceptionHandlerNotAcceptableTest {

    @RestController
    static class SseOnlyController {
        @PostMapping(value = "/sse-only", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
        public SseEmitter sseOnly() {
            return new SseEmitter();
        }
    }

    @Test
    void acceptJsonOnSseEndpointReturns406Envelope() throws Exception {
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new SseOnlyController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        mockMvc.perform(post("/sse-only").accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isNotAcceptable())
                .andExpect(jsonPath("$.code").value(406))
                .andExpect(jsonPath("$.message").value("不支持的响应类型"));
    }

    @Test
    void handlerMapsNotAcceptableBusinessCode() {
        R<Void> body = new GlobalExceptionHandler()
                .handleNotAcceptable(new org.springframework.web.HttpMediaTypeNotAcceptableException("no match"));
        assertEquals(406, body.getCode());
        assertEquals("不支持的响应类型", body.getMessage());
    }
}
