#!/usr/bin/env python3
"""本地 Qwen2.5-7B/VL 的可复现能力与延迟评测。"""
from __future__ import annotations

import argparse
import base64
import json
import math
import mimetypes
import re
import time
import urllib.error
import urllib.request
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any


NUMBER_RE = re.compile(r"[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?")
FILLER = "这是一段用于长文定位评测的中性文本，不包含目标标记。"


def model_is_allowed(model: str) -> bool:
    name = (model or "").lower()
    return not any(marker in name for marker in ("qwen3.5", "qwen3-5", "qwen3_5"))


def _final_answer_line(text: str) -> str:
    sentences = [part.strip() for part in re.split(r"[。！？!?]\s*|\n+", text or "") if part.strip()]
    return sentences[-1] if sentences else ""


def math_answer_score(text: str, expected: str) -> bool:
    answer_line = _final_answer_line(text)
    if re.search(r"不是|并非|不等于|无法确定|错误|不对|大约|可能|推测|约\s|\bnot\b|\bwrong\b|\bincorrect\b|\babout\b|\bapproximately\b|\baround\b",
                 answer_line, re.IGNORECASE):
        return False
    matches = NUMBER_RE.findall(answer_line)
    if len(matches) != 1:
        return False
    try:
        return Decimal(matches[0].replace(",", "")) == Decimal(expected.replace(",", ""))
    except InvalidOperation:
        return False


def ocr_answer_score(text: str, expected: str) -> bool:
    answer = re.sub(r"^(?:答案|结果|OCR)\s*[:：]\s*", "", (text or "").strip())
    answer = answer.strip(" \t\r\n。.!！")
    pattern = r"\s*".join(re.escape(token) for token in expected.split())
    return re.fullmatch(pattern, answer, re.IGNORECASE) is not None


def exact_answer_score(text: str, expected: str) -> bool:
    answer = re.sub(r"^(?:答案|结果|最终答案)\s*[:：]\s*",
                    "", _final_answer_line(text)).strip(" \t\r\n。.!！")
    if re.search(r"不是|并非|不等于|错误|不对|和|或|以及|还是|可能|推测|也许|\bnot\b|\bwrong\b|\bincorrect\b|\bor\b",
                 answer, re.IGNORECASE):
        return False
    try:
        wanted = Decimal(expected.strip().replace(",", ""))
    except InvalidOperation:
        wanted = None
    if wanted is not None:
        numbers = NUMBER_RE.findall(answer)
        if len(numbers) != 1:
            return False
        try:
            return Decimal(numbers[0].replace(",", "")) == wanted
        except InvalidOperation:
            return False
    if re.fullmatch(r"[A-Za-z]", expected.strip()):
        return re.search(rf"(?<![A-Za-z]){re.escape(expected.strip())}(?![A-Za-z])", answer) is not None
    token = re.escape(expected.strip())
    return re.search(rf"(?<![A-Za-z0-9-]){token}(?![A-Za-z0-9-])", answer) is not None


def json_answer_score(text: str, expected: dict) -> bool:
    actual = _json_object(text)
    if actual is None:
        return False
    return json.dumps(actual, sort_keys=True, ensure_ascii=False) == json.dumps(
        expected, sort_keys=True, ensure_ascii=False)


def _json_object(text: str) -> dict | None:
    value = (text or "").strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", value, re.DOTALL | re.IGNORECASE)
    if fenced:
        value = fenced.group(1)
    try:
        parsed = json.loads(value)
    except (TypeError, ValueError):
        return None
    return parsed if isinstance(parsed, dict) else None


def _canonical_tool_args(args: dict) -> dict | None:
    canonical = dict(args)
    expression = canonical.get("expression")
    if isinstance(expression, str):
        if re.search(r"\d\s+\d", expression):
            return None
        canonical["expression"] = re.sub(r"\s+", "", expression)
    return canonical


def tool_call_score(response: dict, expected_name: str, expected_args: dict) -> bool:
    message = ((response.get("choices") or [{}])[0].get("message") or {})
    calls = message.get("tool_calls") or []
    if len(calls) != 1:
        return False
    function = (calls[0].get("function") or {})
    name = function.get("name")
    raw_args = function.get("arguments")
    if isinstance(raw_args, str):
        try:
            args = json.loads(raw_args)
        except ValueError:
            return False
    else:
        args = raw_args
    if name != expected_name or not isinstance(args, dict):
        return False
    actual_args = _canonical_tool_args(args)
    wanted_args = _canonical_tool_args(expected_args)
    if actual_args is None or wanted_args is None:
        return False
    return json.dumps(actual_args, sort_keys=True, ensure_ascii=False) == json.dumps(
        wanted_args, sort_keys=True, ensure_ascii=False)


def build_needle_case(needle: str, length_chars: int, depth: float) -> dict:
    if not 0 <= depth <= 1:
        raise ValueError("depth must be between 0 and 1")
    target = int(length_chars * depth)
    prefix = (FILLER * (target // len(FILLER) + 1))[:target]
    suffix_len = max(0, length_chars - len(prefix) - len(needle))
    suffix = (FILLER * (suffix_len // len(FILLER) + 1))[:suffix_len]
    return {
        "id": f"needle-{length_chars}-{int(depth * 100)}",
        "category": "reading",
        "prompt": prefix + needle + suffix,
        "question": "只输出文档中唯一形如 NEEDLE-XXXX 的标记原值，不要解释。",
        "expected": needle,
        "scorer": "exact",
    }


def build_math_cases() -> list[dict]:
    rows = [
        ("math-01", "计算 17 × 23 + 19。只输出最终数值。", "410"),
        ("math-02", "一件商品原价 800 元，打 85 折后的价格是多少？只输出最终数值。", "680"),
        ("math-03", "采购 120 件商品，每件 36.5 元，总金额是多少？只输出最终数值。", "4380"),
        ("math-04", "某商品含税单价 113 元，税率 13%，不含税单价是多少？保留两位小数。只输出最终数值。", "100"),
        ("math-05", "先算 240 ÷ 16，再把结果增加 25%。只输出最终数值。", "18.75"),
        ("math-06", "三批货物分别为 12、18、30 件，平均每批多少件？只输出最终数值。", "20"),
        ("math-07", "满 1000 减 120，购买 3 件单价 420 元的商品，最终应付多少？只输出最终数值。", "1140"),
        ("math-08", "年利率 4.5%，本金 20000 元，按单利一年后的本息合计是多少？只输出最终数值。", "20900"),
    ]
    return [{"id": ident, "category": "math", "prompt": prompt,
             "expected": expected, "scorer": "math"} for ident, prompt, expected in rows]


def build_reading_cases() -> list[dict]:
    cases = [
        build_needle_case("NEEDLE-7F3A", 4000, 0.25),
        build_needle_case("NEEDLE-8C2D", 8000, 0.50),
        build_needle_case("NEEDLE-9E1B", 12000, 0.75),
        build_needle_case("NEEDLE-2A6F", 16000, 0.95),
        {
            "id": "reading-multihop", "category": "reading",
            "prompt": "甲公司注册地为北京。乙公司的全部商品由甲公司发货。问：乙公司的发货城市是哪座城市？",
            "expected": "北京", "scorer": "exact",
        },
        {
            "id": "reading-conflict", "category": "reading",
            "prompt": "旧规则：退货期限为 7 天。2026 年 11 月发布的新规则：退货期限改为 30 天，并取代旧规则。问：当前退货期限是多少天？",
            "expected": "30", "scorer": "exact",
        },
        {
            "id": "reading-aggregate", "category": "reading",
            "prompt": "四个仓库的库存分别为 12、18、24、30 件。问：四个仓库的总库存是多少件？",
            "expected": "84", "scorer": "exact",
        },
    ]
    return cases


def build_tool_cases() -> list[dict]:
    definitions = [
        {"type": "function", "function": {
            "name": "lanlink_search_products",
            "description": "检索商城商品",
            "parameters": {"type": "object", "properties": {
                "keyword": {"type": "string"}, "limit": {"type": "integer", "minimum": 1, "maximum": 10}},
                "required": ["keyword"], "additionalProperties": False}}},
        {"type": "function", "function": {
            "name": "lanlink_get_product_detail",
            "description": "获取商品详情",
            "parameters": {"type": "object", "properties": {"productId": {"type": "integer"}},
                           "required": ["productId"], "additionalProperties": False}}},
        {"type": "function", "function": {
            "name": "lanlink_calculate_quotation",
            "description": "计算采购报价",
            "parameters": {"type": "object", "properties": {
                "productId": {"type": "integer"}, "quantity": {"type": "integer", "minimum": 1}},
                "required": ["productId", "quantity"], "additionalProperties": False}}},
        {"type": "function", "function": {
            "name": "calculate_expression",
            "description": "安全计算算术表达式",
            "parameters": {"type": "object", "properties": {
                "expression": {"type": "string", "minLength": 1, "maxLength": 500}},
                "required": ["expression"], "additionalProperties": False}}},
    ]
    rows = [
        ("tool-01", "搜索 304 不锈钢无缝管，最多返回 3 条。",
         "lanlink_search_products", {"keyword": "304 不锈钢无缝管", "limit": 3}),
        ("tool-02", "获取商品 ID 42 的详情。", "lanlink_get_product_detail", {"productId": 42}),
        ("tool-03", "商品 ID 42 采购 120 件，计算报价。",
         "lanlink_calculate_quotation", {"productId": 42, "quantity": 120}),
        ("tool-04", "使用计算器计算 17 * 23 + 19，并给出表达式。",
         "calculate_expression", {"expression": "17 * 23 + 19"}),
    ]
    return [{"id": ident, "category": "tool", "prompt": prompt, "tools": definitions,
             "tool_choice": "required", "expected_name": name, "expected_args": args,
             "scorer": "tool"} for ident, prompt, name, args in rows]


def build_vision_fixtures(output_dir: str) -> list[dict]:
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError as exc:
        raise RuntimeError("生成 VL 评测图片需要 Pillow") from exc

    root = Path(output_dir)
    root.mkdir(parents=True, exist_ok=True)

    def font(size: int):
        try:
            return ImageFont.truetype("DejaVuSans.ttf", size)
        except OSError:
            return ImageFont.load_default()

    def save(name: str, draw) -> str:
        image = Image.new("RGB", (1024, 768), "white")
        draw(ImageDraw.Draw(image), font)
        path = root / name
        image.save(path)
        return str(path.resolve())

    ocr_path = save("ocr.png", lambda draw, f: draw.text(
        (70, 90), "LANLINK ORDER 2026-001728", fill="black", font=f(52)))
    chart_path = save("chart.png", lambda draw, f: (
        draw.text((70, 50), "Inventory by warehouse", fill="black", font=f(42)),
        draw.line((120, 650, 900, 650), fill="black", width=4),
        draw.rectangle((220, 500, 340, 650), fill="steelblue"),
        draw.rectangle((440, 420, 560, 650), fill="steelblue"),
        draw.rectangle((660, 300, 780, 650), fill="steelblue"),
        draw.text((265, 670), "A", fill="black", font=f(28)),
        draw.text((485, 670), "B", fill="black", font=f(28)),
        draw.text((705, 670), "C", fill="black", font=f(28)),
    ))
    math_path = save("math.png", lambda draw, f: draw.text(
        (260, 300), "12 x 4 = ?", fill="black", font=f(72)))
    tool_path = save("tool.png", lambda draw, f: draw.multiline_text(
        (120, 220), '{"productId": 42,\n "quantity": 120}', fill="black", font=f(52), spacing=28))
    cases = [
        {"id": "vision-ocr", "category": "vision_ocr", "image_path": ocr_path,
         "prompt": "Read the image.", "question": "Output only the order code.",
         "expected": "LANLINK ORDER 2026-001728", "scorer": "ocr"},
        {"id": "vision-chart", "category": "vision_chart", "image_path": chart_path,
         "prompt": "Read the chart.", "question": "Which warehouse has the highest inventory? Output only A, B, or C.",
         "expected": "C", "scorer": "exact"},
        {"id": "vision-math", "category": "vision_math", "image_path": math_path,
         "prompt": "Solve the equation shown in the image.", "question": "Output only the final number.",
         "expected": "48", "scorer": "math"},
        {"id": "vision-tool", "category": "vision_tool", "image_path": tool_path,
         "prompt": "Extract the JSON object shown in the image.",
         "question": "Output only the JSON object, without markdown.",
         "expected": {"productId": 42, "quantity": 120}, "scorer": "json"},
    ]
    portable = [dict(case, image_path=Path(case["image_path"]).name) for case in cases]
    (root / "cases.json").write_text(
        json.dumps(portable, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return cases


def count_cases(cases: list[dict]) -> dict[str, int]:
    counts: dict[str, int] = {}
    for case in cases:
        counts[case["category"]] = counts.get(case["category"], 0) + 1
    return counts


def _p95(values: list[float]) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]


def summarize_results(results: list[dict]) -> dict:
    by_category: dict[str, dict] = {}
    for row in results:
        bucket = by_category.setdefault(row["category"], {
            "total": 0, "passed": 0, "latencies": [], "cold": [], "warm": []})
        bucket["total"] += 1
        bucket["passed"] += int(bool(row.get("ok")))
        if isinstance(row.get("latency_s"), (int, float)):
            latency = float(row["latency_s"])
            bucket["latencies"].append(latency)
            if row.get("cache_warm") is True:
                bucket["warm"].append(latency)
            elif row.get("cache_warm") is False:
                bucket["cold"].append(latency)
    for bucket in by_category.values():
        latencies = bucket.pop("latencies")
        cold = bucket.pop("cold")
        warm = bucket.pop("warm")
        bucket["accuracy"] = bucket["passed"] / bucket["total"] if bucket["total"] else 0.0
        bucket["p95_latency_s"] = _p95(latencies)
        bucket["cold_count"] = len(cold)
        bucket["warm_count"] = len(warm)
        bucket["cold_p95_latency_s"] = _p95(cold)
        bucket["warm_p95_latency_s"] = _p95(warm)
    return {
        "total": len(results),
        "passed": sum(bool(row.get("ok")) for row in results),
        "accuracy": sum(bool(row.get("ok")) for row in results) / len(results) if results else 0.0,
        "by_category": by_category,
    }


def call_model(base_url: str, model: str, payload: dict, api_key: str = "", timeout: float = 300) -> tuple[dict, float]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    request = urllib.request.Request(base_url.rstrip("/") + "/chat/completions", data=body,
                                     headers=headers, method="POST")
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:500]
        raise RuntimeError(f"upstream HTTP {exc.code}: {detail}") from exc
    return data, time.perf_counter() - started


def execute_case(case: dict, base_url: str, model: str, api_key: str,
                 timeout: float, max_tokens: int) -> dict:
    content: list[dict[str, Any]] = [{"type": "text", "text": case["prompt"]}]
    if case.get("image_path"):
        image_path = Path(case["image_path"])
        mime = mimetypes.guess_type(image_path.name)[0] or "image/png"
        encoded = base64.b64encode(image_path.read_bytes()).decode("ascii")
        content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{encoded}"}})
    if case.get("question"):
        content.append({"type": "text", "text": case["question"]})
    payload: dict[str, Any] = {
        "model": model,
        "messages": [{"role": "user", "content": content}],
        "temperature": 0,
        "max_tokens": max_tokens,
        "stream": False,
    }
    if case.get("tools"):
        payload["tools"] = case["tools"]
        payload["tool_choice"] = case.get("tool_choice", "required")
    started = time.perf_counter()
    try:
        response, latency = call_model(base_url, model, payload, api_key, timeout)
        message = ((response.get("choices") or [{}])[0].get("message") or {})
        text = str(message.get("content") or "")
        if case["scorer"] == "math":
            ok = math_answer_score(text, case["expected"])
        elif case["scorer"] == "tool":
            ok = tool_call_score(response, case["expected_name"], case["expected_args"])
        elif case["scorer"] == "json":
            ok = json_answer_score(text, case["expected"])
        elif case["scorer"] == "ocr":
            ok = ocr_answer_score(text, case["expected"])
        else:
            ok = exact_answer_score(text, case["expected"])
        usage = response.get("usage") or {}
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        cached_tokens = int((usage.get("prompt_tokens_details") or {}).get(
            "cached_tokens", usage.get("cached_tokens", 0)) or 0)
        cache_warm = (prompt_tokens > 0 and cached_tokens >= prompt_tokens * 0.9) if usage else None
        return {"id": case["id"], "category": case["category"], "ok": ok,
                "latency_s": latency, "content": text[:2000],
                "tool_calls": message.get("tool_calls"), "usage": usage,
                "cache_warm": cache_warm}
    except Exception as exc:
        return {"id": case["id"], "category": case["category"], "ok": False,
                "latency_s": time.perf_counter() - started, "error": str(exc)[:1000],
                "cache_warm": None}


def load_vision_cases(path: str) -> list[dict]:
    case_path = Path(path)
    rows = json.loads(case_path.read_text(encoding="utf-8"))
    if not isinstance(rows, list):
        raise ValueError("vision cases must be a JSON array")
    for row in rows:
        image_path = Path(row["image_path"])
        if not image_path.is_absolute():
            row["image_path"] = str((case_path.parent / image_path).resolve())
    return rows


def select_cases(cases: list[dict], selectors: str) -> list[dict]:
    wanted = {item.strip() for item in (selectors or "").split(",") if item.strip()}
    if not wanted:
        return list(cases)
    return [case for case in cases
            if case["id"] in wanted or case["category"] in wanted]


def run_cases(cases: list[dict], base_url: str, model: str, api_key: str,
              timeout: float, max_tokens: int, repeat: int = 1,
              fail_fast: bool = False) -> list[dict]:
    if repeat < 1:
        raise ValueError("repeat 必须大于等于 1")
    results = []
    for repeat_index in range(1, repeat + 1):
        for case in cases:
            row = execute_case(case, base_url, model, api_key, timeout, max_tokens)
            row["repeat"] = repeat_index
            results.append(row)
            if fail_fast and not row.get("ok"):
                return results
    return results


def build_report(model: str, results: list[dict], planned_total: int) -> dict:
    executed = len(results)
    return {
        "model": model,
        "complete": executed == planned_total,
        "planned_total": planned_total,
        "executed_total": executed,
        "not_executed": max(0, planned_total - executed),
        "summary": summarize_results(results),
        "results": results,
    }


def write_report(path: str, report: dict) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="评测本地 Qwen2.5-7B/VL；默认只生成题目，不调用模型")
    parser.add_argument("--base-url", default="http://127.0.0.1:18123/v1")
    parser.add_argument("--model", default="qwen2.5-7b")
    parser.add_argument("--api-key", default="")
    parser.add_argument("--execute", action="store_true", help="显式调用模型；省略时只输出题目统计")
    parser.add_argument("--categories", default="math,reading,tool")
    parser.add_argument("--only", default="", help="逗号分隔的题目 ID 或类别")
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--fail-fast", action="store_true")
    parser.add_argument("--vision-cases", default="")
    parser.add_argument("--generate-vision-fixtures", default="",
                        help="生成 OCR/图表/视觉数学/图片 JSON 提取 fixture，不调用模型")
    parser.add_argument("--max-tokens", type=int, default=512)
    parser.add_argument("--timeout", type=float, default=300)
    parser.add_argument("--output", default="")
    args = parser.parse_args()
    if args.repeat < 1:
        parser.error("--repeat 必须大于等于 1")
    if not model_is_allowed(args.model):
        parser.error("该模型在本项目永久禁用，拒绝加载或评测")

    categories = {item.strip() for item in args.categories.split(",") if item.strip()}
    cases: list[dict] = []
    if "math" in categories:
        cases.extend(build_math_cases())
    if "reading" in categories:
        cases.extend(build_reading_cases())
    if "tool" in categories:
        cases.extend(build_tool_cases())
    if args.vision_cases:
        cases.extend(load_vision_cases(args.vision_cases))
    if args.generate_vision_fixtures:
        cases.extend(build_vision_fixtures(args.generate_vision_fixtures))
    cases = select_cases(cases, args.only)
    if not args.execute:
        print(json.dumps({"model": args.model, "cases": len(cases),
                          "by_category": count_cases(cases)}, ensure_ascii=False, indent=2))
        return 0
    if not cases:
        parser.error("no cases selected")
    results = run_cases(cases, args.base_url, args.model, args.api_key,
                        args.timeout, args.max_tokens, args.repeat, args.fail_fast)
    report = build_report(args.model, results, len(cases) * args.repeat)
    rendered = json.dumps(report, ensure_ascii=False, indent=2)
    if args.output:
        write_report(args.output, report)
    print(rendered)
    return 0 if report["summary"]["passed"] == report["summary"]["total"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
