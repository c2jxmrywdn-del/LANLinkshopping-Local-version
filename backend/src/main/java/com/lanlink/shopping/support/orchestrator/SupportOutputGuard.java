package com.lanlink.shopping.support.orchestrator;

import com.lanlink.shopping.module.pricemonitor.service.AnalysisSafetyFilter;
import com.lanlink.shopping.support.SupportAiAnswerService;
import org.springframework.util.StringUtils;

/**
 * 智能客服出站答案统一约束（MCP / 外部模型 / RAG 共用）。
 *
 * <p>约束目标：
 * <ul>
 *   <li>不把工具引用编号、思考标记、工具调用 JSON、来源/知识库元话术暴露给用户；</li>
 *   <li>命中提示注入回声、疑似工具结构泄漏时直接丢弃（由调用方回退知识库）；</li>
 *   <li>英文提问必须输出英文（清除 CJK/全角残留）；</li>
 *   <li>长度封顶 1200 字，优先在句末截断，避免客服窗口出现长篇内部推理。</li>
 * </ul>
 * 这是输出侧最后一道防线，不替代 system prompt 中的事实/安全约束。
 */
public final class SupportOutputGuard {

    public static final int MAX_ANSWER_CHARS = 1200;

    private SupportOutputGuard() {
    }

    /** 提问/答案是否按英文处理（不含中日韩文字即视为英文）。 */
    public static boolean isEnglish(String text) {
        if (text == null) return true;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x4dbf)
                    || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af)) {
                return false;
            }
        }
        return true;
    }

    /**
     * @param text    模型/工具链最终答案
     * @param english 提问是否为英文（决定是否清除 CJK 残留）
     * @return 清洗后的答案；空串表示该答案不可用，调用方必须回退知识库兜底
     */
    public static String sanitize(String text, boolean english) {
        if (!StringUtils.hasText(text)) return "";
        // 输出侧注入回声 / 工具结构泄漏：宁可回退知识库，也不把内部结构播给用户
        if (AnalysisSafetyFilter.containsInjectionEcho(text) || looksLikeToolCallLeak(text)) {
            return "";
        }
        String out = stripInternalMarks(text);
        // 复用既有元话术/来源清洗（“来源：《…》”“根据知识库…”等）
        out = SupportAiAnswerService.cleanAnswer(out);
        // Markdown 代码围栏与工具轨迹行不属于客服话术
        out = out.replace("```", " ")
                .replaceAll("(?im)^\\s*(?:tool_trace|tool_calls?|tools?)\\s*[:：].*$", " ")
                .replaceAll("[ \\t]{2,}", " ")
                .trim();
        if (english) {
            out = stripCjkForEnglish(out);
        }
        if (!StringUtils.hasText(out)) return "";
        out = truncateAtSentence(out, MAX_ANSWER_CHARS);
        return out.trim();
    }

    /** 工具引用编号与思考标记对用户无意义，返回前统一清掉。 */
    static String stripInternalMarks(String text) {
        if (text == null) return "";
        return text
                .replaceAll("(?is)<(?:think|thinking|reasoning)>.*?</(?:think|thinking|reasoning)>", " ")
                // 方括号思考段可能没有闭合标签：丢弃到行尾，避免内部推理混入客服话术
                .replaceAll("(?is)\\[\\s*(?:think|thinking|reasoning|思考)\\s*\\].*?(?=\\n|$)", "")
                .replaceAll("\\[(?:T|t)\\d{1,2}\\]", "")
                .replaceAll("\\[\\s*(?:think|thinking|reasoning|思考)\\s*\\]", "")
                .replaceAll("[ \\t]{2,}", " ")
                .replaceAll("\\s+([，！？；：、])", "$1")
                .trim();
    }

    /**
     * 小模型/外部模型偶尔把 tool_calls 结构当正文输出（如 {"name":"lanlink_kb_search","arguments":{...}}）。
     * 这类文本会被 TTS 逐字朗读成乱码，必须在进入答案前拦掉并回退。
     */
    static boolean looksLikeToolCallLeak(String text) {
        if (text == null) return false;
        String trimmed = text.trim();
        if (!trimmed.startsWith("{")) return false;
        String lower = trimmed.toLowerCase(java.util.Locale.ROOT);
        return lower.contains("\"tool_calls\"")
                || (lower.contains("\"name\"")
                        && (lower.contains("\"arguments\"") || lower.contains("\"parameters\"")));
    }

    /** 英文模式：删除模型夹带的汉字/假名/韩文与全角标点（保留 ¥），清洗后为空则视为不可用。 */
    static String stripCjkForEnglish(String text) {
        if (text == null || text.isBlank()) return "";
        String cleaned = text
                .replaceAll("[\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7af]", " ")
                .replaceAll("[\\u3000-\\u303f\\uff00-\\uffff&&[^\\uffe5]]", " ")
                .replaceAll("[《》、：（）【】〔〕　\\u2018\\u2019\\u201c\\u201d]", " ")
                .replaceAll("\\s+", " ")
                .trim();
        cleaned = cleaned.replaceAll("[,;:.\\s]+$", "").trim();
        return cleaned;
    }

    /** 在 max 附近优先按句末截断，避免把一句话切半；无句末则硬截。 */
    static String truncateAtSentence(String text, int max) {
        if (text == null) return "";
        if (text.length() <= max) return text;
        int cut = max;
        int floor = Math.max(0, max - 200);
        for (int i = max - 1; i >= floor; i--) {
            char c = text.charAt(i);
            if (c == '。' || c == '！' || c == '？' || c == '.' || c == '!' || c == '?'
                    || c == ';' || c == '；' || c == '\n') {
                cut = i + 1;
                break;
            }
        }
        return text.substring(0, cut).trim() + "…";
    }
}
