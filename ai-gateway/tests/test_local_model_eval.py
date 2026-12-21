# -*- coding: utf-8 -*-
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


REPO_ROOT = Path(__file__).resolve().parents[1]  # ai-gateway 目录（构建上下文根）
EVAL_PATH = REPO_ROOT / "scripts" / "local_model_eval.py"


def load_eval_module():
    if not EVAL_PATH.is_file():
        raise AssertionError("scripts/local_model_eval.py is missing")
    spec = importlib.util.spec_from_file_location("local_model_eval", EVAL_PATH)
    if spec is None or spec.loader is None:
        raise AssertionError("scripts/local_model_eval.py is missing")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class LocalModelEvalTest(unittest.TestCase):
    def test_forbidden_qwen35_model_is_rejected(self):
        eval_module = load_eval_module()
        self.assertFalse(eval_module.model_is_allowed("Qwen3.5-2B-Q4_K_M.gguf"))
        self.assertFalse(eval_module.model_is_allowed("qwen3-5-2b"))
        self.assertTrue(eval_module.model_is_allowed("qwen2.5-7b"))
        self.assertTrue(eval_module.model_is_allowed("qwen2.5-vl"))

    def test_math_score_accepts_only_normalized_exact_answer(self):
        eval_module = load_eval_module()
        self.assertTrue(eval_module.math_answer_score("总价是 1,234.50 元。", "1234.5"))
        self.assertTrue(eval_module.math_answer_score("答案：-0.125", "-0.125"))
        self.assertTrue(eval_module.math_answer_score(
            "先算 15 × 1.25 = 18.75\n\n最终数值为：18.75", "18.75"))
        self.assertFalse(eval_module.math_answer_score("大约 1235 元", "1234.5"))
        self.assertFalse(eval_module.math_answer_score("大约 410", "410"))
        self.assertFalse(eval_module.math_answer_score("答案不是 410", "410"))
        self.assertFalse(eval_module.math_answer_score("410 是错误答案", "410"))
        self.assertFalse(eval_module.math_answer_score("无法确定", "1234.5"))

    def test_ocr_score_requires_exact_code(self):
        eval_module = load_eval_module()
        expected = "LANLINK ORDER 2026-001728"
        self.assertTrue(eval_module.ocr_answer_score("LANLINK ORDER 2026-001728", expected))
        self.assertTrue(eval_module.ocr_answer_score("LANLINKORDER2026-001728", expected))
        self.assertFalse(eval_module.ocr_answer_score("LANLINK ORDER 2026-001728 extra", expected))

    def test_exact_answer_score_accepts_verbose_final_line(self):
        eval_module = load_eval_module()
        self.assertTrue(eval_module.exact_answer_score(
            "因此，四个仓库的总库存是 84 件。", "84"))
        self.assertTrue(eval_module.exact_answer_score(
            "最终答案为：NEEDLE-7F3A", "NEEDLE-7F3A"))
        self.assertTrue(eval_module.exact_answer_score(
            "旧规则是 7 天。新规则改为 30 天。因此，当前退货期限是 30 天。", "30"))
        self.assertFalse(eval_module.exact_answer_score("最终答案：NEEDLE-7F3A-EXTRA", "NEEDLE-7F3A"))
        self.assertFalse(eval_module.exact_answer_score("答案不是 30", "30"))
        self.assertFalse(eval_module.exact_answer_score("可能是北京和上海", "北京"))
        self.assertTrue(eval_module.exact_answer_score("乙公司的发货城市是北京", "北京"))

    def test_tool_score_rejects_wrong_name_or_extra_arguments(self):
        eval_module = load_eval_module()
        response = {
            "choices": [{"message": {"tool_calls": [{
                "type": "function",
                "function": {"name": "lanlink_get_product_detail",
                             "arguments": '{"productId": 42}'},
            }]}}]
        }
        self.assertTrue(eval_module.tool_call_score(
            response, "lanlink_get_product_detail", {"productId": 42}))
        self.assertFalse(eval_module.tool_call_score(
            response, "lanlink_get_product_detail", {"productId": "42"}))
        self.assertFalse(eval_module.tool_call_score(
            response, "lanlink_search_products", {"productId": 42}))
        response["choices"][0]["message"]["tool_calls"].append({
            "type": "function", "function": {
                "name": "lanlink_search_products", "arguments": '{"keyword":"extra"}'}})
        self.assertFalse(eval_module.tool_call_score(
            response, "lanlink_get_product_detail", {"productId": 42}))

    def test_tool_score_normalizes_expression_whitespace(self):
        eval_module = load_eval_module()
        response = {"choices": [{"message": {"tool_calls": [{
            "type": "function", "function": {
                "name": "calculate_expression", "arguments": '{"expression":"17*23+19"}'}}]}}]}
        self.assertTrue(eval_module.tool_call_score(
            response, "calculate_expression", {"expression": "17 * 23 + 19"}))
        response["choices"][0]["message"]["tool_calls"][0]["function"]["arguments"] = \
            '{"expression":"1 7*23+19"}'
        self.assertFalse(eval_module.tool_call_score(
            response, "calculate_expression", {"expression": "17 * 23 + 19"}))

    def test_tool_score_rejects_text_json_without_tool_calls(self):
        eval_module = load_eval_module()
        response = {"choices": [{"message": {"content": "```json\n"
            '{"name":"lanlink_get_product_detail","arguments":{"productId":7}}\n```'}}]}
        self.assertFalse(eval_module.tool_call_score(
            response, "lanlink_get_product_detail", {"productId": 7}))

    def test_reading_case_places_needle_at_requested_depth(self):
        eval_module = load_eval_module()
        case = eval_module.build_needle_case("NEEDLE-7F3A", 8000, 0.75)
        self.assertEqual(case["prompt"].count("NEEDLE-7F3A"), 1)
        self.assertNotIn("NEEDLE-7F3A", case["question"])
        ratio = case["prompt"].index("NEEDLE-7F3A") / len(case["prompt"])
        self.assertAlmostEqual(ratio, 0.75, delta=0.03)

    def test_execute_case_sends_reading_question_after_document(self):
        eval_module = load_eval_module()
        case = eval_module.build_needle_case("NEEDLE-7F3A", 1000, 0.5)
        response = {"choices": [{"message": {"content": "NEEDLE-7F3A"}}]}
        with patch.object(eval_module, "call_model", return_value=(response, 0.1)) as call:
            result = eval_module.execute_case(case, "http://localhost/v1", "qwen2.5-7b", "", 5, 64)
        payload = call.call_args.args[2]
        content = payload["messages"][0]["content"]
        self.assertEqual(content[0]["text"], case["prompt"])
        self.assertEqual(content[1]["text"], case["question"])
        self.assertTrue(result["ok"])

    def test_execute_case_sends_image_before_question(self):
        eval_module = load_eval_module()
        with tempfile.TemporaryDirectory() as tmp:
            case = eval_module.build_vision_fixtures(tmp)[0]
            response = {"choices": [{"message": {"content": case["expected"]}}]}
            with patch.object(eval_module, "call_model", return_value=(response, 0.1)) as call:
                result = eval_module.execute_case(case, "http://localhost/v1", "qwen2.5-vl", "", 5, 64)
            content = call.call_args.args[2]["messages"][0]["content"]
        self.assertEqual(content[0]["text"], case["prompt"])
        self.assertTrue(content[1]["image_url"]["url"].startswith("data:image/png;base64,"))
        self.assertEqual(content[2]["text"], case["question"])
        self.assertTrue(result["ok"])

    def test_json_answer_score_ignores_formatting_but_not_extra_fields(self):
        eval_module = load_eval_module()
        self.assertTrue(eval_module.json_answer_score(
            '```json\n{"productId":42,"quantity":120}\n```',
            {"productId": 42, "quantity": 120}))
        self.assertFalse(eval_module.json_answer_score(
            '{"productId":42,"quantity":120,"admin":true}',
            {"productId": 42, "quantity": 120}))

    def test_write_report_creates_parent_directory(self):
        eval_module = load_eval_module()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "nested" / "report.json"
            eval_module.write_report(str(path), {"summary": {"total": 0}})
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["summary"]["total"], 0)

    def test_run_cases_rejects_nonpositive_repeat(self):
        eval_module = load_eval_module()
        with self.assertRaises(ValueError):
            eval_module.run_cases([], "http://localhost/v1", "qwen2.5-7b", "", 5, 64, repeat=0)

    def test_build_report_marks_fail_fast_partial_results(self):
        eval_module = load_eval_module()
        report = eval_module.build_report("qwen2.5-7b", [
            {"id": "a", "category": "math", "ok": True, "latency_s": 0.1}], planned_total=3)
        self.assertFalse(report["complete"])
        self.assertEqual(report["planned_total"], 3)
        self.assertEqual(report["executed_total"], 1)
        self.assertEqual(report["not_executed"], 2)

    def test_ocr_score_rejects_space_inside_numeric_token(self):
        eval_module = load_eval_module()
        expected = "LANLINK ORDER 2026-001728"
        self.assertTrue(eval_module.ocr_answer_score("LANLINKORDER2026-001728", expected))
        self.assertFalse(eval_module.ocr_answer_score("LANLINK ORDER 2026-001 728", expected))

    def test_execute_case_marks_cache_warm_from_usage(self):
        eval_module = load_eval_module()
        case = {"id": "x", "category": "math", "prompt": "1+1", "expected": "2", "scorer": "math"}
        response = {"choices": [{"message": {"content": "2"}}],
                    "usage": {"prompt_tokens": 100, "cached_tokens": 95}}
        with patch.object(eval_module, "call_model", return_value=(response, 0.1)):
            row = eval_module.execute_case(case, "http://localhost/v1", "qwen2.5-7b", "", 5, 64)
        self.assertTrue(row["cache_warm"])

    def test_execute_case_leaves_cache_state_unknown_without_usage(self):
        eval_module = load_eval_module()
        case = {"id": "x", "category": "math", "prompt": "1+1", "expected": "2", "scorer": "math"}
        response = {"choices": [{"message": {"content": "2"}}]}
        with patch.object(eval_module, "call_model", return_value=(response, 0.1)):
            row = eval_module.execute_case(case, "http://localhost/v1", "qwen2.5-7b", "", 5, 64)
        self.assertIsNone(row["cache_warm"])

    def test_summary_separates_cold_and_warm_latency(self):
        eval_module = load_eval_module()
        summary = eval_module.summarize_results([
            {"category": "math", "ok": True, "latency_s": 2.0, "cache_warm": False},
            {"category": "math", "ok": True, "latency_s": 0.2, "cache_warm": True},
        ])["by_category"]["math"]
        self.assertEqual(summary["cold_count"], 1)
        self.assertEqual(summary["warm_count"], 1)
        self.assertEqual(summary["cold_p95_latency_s"], 2.0)
        self.assertEqual(summary["warm_p95_latency_s"], 0.2)

    def test_select_cases_filters_by_id_or_category(self):
        eval_module = load_eval_module()
        cases = [{"id": "a", "category": "math"}, {"id": "b", "category": "reading"}]
        self.assertEqual(eval_module.select_cases(cases, "math"), [cases[0]])
        self.assertEqual(eval_module.select_cases(cases, "b"), [cases[1]])

    def test_run_cases_repeats_and_fail_fast_stops(self):
        eval_module = load_eval_module()
        cases = [{"id": "a", "category": "math"}, {"id": "b", "category": "reading"}]

        def fake_execute(case, *args, **kwargs):
            return {"id": case["id"], "category": case["category"],
                    "ok": case["id"] == "a", "latency_s": 0.1}

        with patch.object(eval_module, "execute_case", side_effect=fake_execute) as execute:
            results = eval_module.run_cases(cases, "http://localhost/v1", "qwen2.5-7b", "",
                                            5, 64, repeat=2, fail_fast=True)
        self.assertEqual(execute.call_count, 2)
        self.assertEqual(len(results), 2)
        self.assertEqual([row["repeat"] for row in results], [1, 1])

    def test_vision_fixtures_cover_ocr_chart_math_and_tool_extraction(self):
        eval_module = load_eval_module()
        with tempfile.TemporaryDirectory() as tmp:
            cases = eval_module.build_vision_fixtures(tmp)
            self.assertEqual(len(cases), 4)
            self.assertEqual({case["category"] for case in cases},
                             {"vision_ocr", "vision_chart", "vision_math", "vision_tool"})
            for case in cases:
                self.assertTrue(Path(case["image_path"]).is_file())
                self.assertTrue(case["expected"])
            stored = json.loads((Path(tmp) / "cases.json").read_text(encoding="utf-8"))
            self.assertTrue(all(not Path(case["image_path"]).is_absolute() for case in stored))
            loaded = eval_module.load_vision_cases(str(Path(tmp) / "cases.json"))
            self.assertTrue(all(Path(case["image_path"]).is_file() for case in loaded))

    def test_case_counts_report_totals_without_fake_accuracy(self):
        eval_module = load_eval_module()
        counts = eval_module.count_cases([
            {"category": "math"}, {"category": "math"}, {"category": "vision_ocr"},
        ])
        self.assertEqual(counts, {"math": 2, "vision_ocr": 1})

    def test_summary_reports_category_accuracy_and_latency(self):
        eval_module = load_eval_module()
        results = [
            {"category": "math", "ok": True, "latency_s": 1.0},
            {"category": "math", "ok": False, "latency_s": 3.0},
            {"category": "reading", "ok": True, "latency_s": 2.0},
        ]
        summary = eval_module.summarize_results(results)
        self.assertEqual(summary["total"], 3)
        self.assertEqual(summary["passed"], 2)
        self.assertEqual(summary["by_category"]["math"]["accuracy"], 0.5)
        self.assertEqual(summary["by_category"]["math"]["p95_latency_s"], 3.0)


if __name__ == "__main__":
    unittest.main()
