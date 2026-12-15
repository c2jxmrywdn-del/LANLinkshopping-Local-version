package com.lanlink.shopping.common;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * API-09：BusinessException 的 R.code 原样保留，HTTP 状态按 code 映射真实状态；
 * 未知 4xx/5xx 码回落 500，不再统一伪装成 HTTP 200。
 */
class GlobalExceptionHandlerBusinessStatusTest {

    @RestController
    static class BizProbe {
        @GetMapping("/biz/{code}")
        public String biz(@PathVariable int code) {
            throw new BusinessException(code, "biz-" + code);
        }
    }

    @Test
    void mapsRepresentativeBusinessCodesToRealHttpStatus() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new BizProbe())
                .setControllerAdvice(new GlobalExceptionHandler()).build();
        List<Integer> codes = List.of(400, 401, 403, 404, 409, 413, 415, 422, 429, 502, 503, 500);
        for (int code : codes) {
            mvc.perform(get("/biz/" + code))
                    .andExpect(status().is(code))
                    .andExpect(jsonPath("$.code").value(code))
                    .andExpect(jsonPath("$.message").value("biz-" + code));
        }
    }

    @Test
    void unknownBusinessCodeFallsBackTo500ButKeepsBodyCode() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new BizProbe())
                .setControllerAdvice(new GlobalExceptionHandler()).build();

        mvc.perform(get("/biz/599"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value(599));
    }

    @Test
    void nonErrorCodeFallsBackTo500() {
        org.junit.jupiter.api.Assertions.assertEquals(
                org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR,
                GlobalExceptionHandler.httpStatusFor(200));
    }
}
