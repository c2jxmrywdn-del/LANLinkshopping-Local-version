# -*- coding: utf-8 -*-
"""自主研究与独立判断 + AI 服务链路优化单测（不触网：检索/抓取与模型全部 mock）。"""
import json
import os
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

os.environ.setdefault("GATEWAY_API_KEY", "lanlink-local-ai-gateway")

from app import autonomous as AUTO  # noqa: E402
from app import tools as TOOLS  # noqa: E402
from app import main as gw  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

GW_KEY = gw.GATEWAY_API_KEY
AUTH = {"Authorization": f"Bearer {GW_KEY}"}

EVIDENCE = [{
    "claim": "说法A", "support": "来源正文要点", "source_title": "示例来源一",
    "source_url": "https://example.com/a"
}]


def _decompose_out(claims):
    return json.dumps({"claims": claims}, ensure_ascii=False)


def _judge_out(verdict="成立", confidence=0.8):
    return json.dumps({"verdict": verdict, "confidence": confidence,
                       "reasoning": "多源一致", "evidence": EVIDENCE}, ensure_ascii=False)


def _eval_out(sufficient=True):
    return json.dumps({"sufficient": sufficient, "gaps": [],
                       "needs_more_search": not sufficient,
                       "suggested_queries": ["改写检索词"]}, ensure_ascii=False)


class AutonomousJudgeTest(unittest.TestCase):
    def test_decompose_search_judge_with_sources(self):
        calls = []

        def fake_chat(messages, **kw):
            system = messages[0]["content"]
            if "拆解" in system:
                calls.append("decompose")
                return _decompose_out(["说法A"]), "fake", 0.01
            if "自我评估" in system:
                calls.append("self_eval")
                return _eval_out(True), "fake", 0.01
            calls.append("judge")
            return _judge_out(), "fake", 0.01

        with patch.object(AUTO.TOOLS, "web_search",
                          return_value={"ok": True, "results": [{"title": "t", "url": "https://example.com/a", "snippet": "s"}]}) as ws, \
             patch.object(AUTO.TOOLS, "fetch_page",
                          return_value={"ok": True, "title": "示例来源一", "content": "来源正文要点"}) as fp, \
             patch.object(AUTO.LLM, "chat", side_effect=fake_chat):
            out = AUTO.judge_claim("说法A", max_iters=1)

        self.assertEqual(out["verdict"], "成立")
        self.assertGreater(out["confidence"], 0)
        self.assertEqual(len(out["evidence"]), 1)
        self.assertEqual(out["evidence"][0]["source_url"], "https://example.com/a")
        stages = [t["stage"] for t in out["trace"]]
        self.assertIn("decompose", stages)
        self.assertIn("retrieve", stages)
        self.assertIn("self_eval", stages)
        self.assertEqual(calls, ["decompose", "judge", "self_eval"])
        # 指标：结论分布与证据数累计
        self.assertGreater(gw.REGISTRY.autonomous_requests_total._values.get(
            ((("verdict", "成立"),)), 0), 0)

    def test_no_evidence_returns_unverifiable_without_fabrication(self):
        def fake_chat(messages, **kw):
            system = messages[0]["content"]
            if "拆解" in system:
                return _decompose_out(["说法B"]), "fake", 0.01
            if "自我评估" in system:
                return _eval_out(True), "fake", 0.01
            # 模型未给出结构化判断 → 保守回退「无法判断」
            return "（模型未产出结构化判断）", "fake", 0.01

        with patch.object(AUTO.TOOLS, "web_search", return_value={"ok": False, "error": "无结果"}), \
             patch.object(AUTO.LLM, "chat", side_effect=fake_chat):
            out = AUTO.judge_claim("说法B", max_iters=1)

        self.assertEqual(out["verdict"], "无法判断")
        self.assertEqual(out["confidence"], 0.0)
        self.assertEqual(out["evidence"], [])

    def test_self_eval_triggers_refinement_loop(self):
        state = {"round": 0}

        def fake_chat(messages, **kw):
            system = messages[0]["content"]
            if "拆解" in system:
                return _decompose_out(["说法C"]), "fake", 0.01
            if "自我评估" in system:
                state["round"] += 1
                if state["round"] == 1:
                    return _eval_out(False), "fake", 0.01
                return _eval_out(True), "fake", 0.01
            return _judge_out(), "fake", 0.01

        with patch.object(AUTO.TOOLS, "web_search",
                          return_value={"ok": True, "results": [{"title": "t", "url": "https://example.com/a", "snippet": "s"}]}), \
             patch.object(AUTO.TOOLS, "fetch_page",
                          return_value={"ok": True, "title": "t", "content": "s"}), \
             patch.object(AUTO.LLM, "chat", side_effect=fake_chat):
            out = AUTO.judge_claim("说法C", max_iters=2)

        self.assertEqual(out["iterations"], 2)
        # 第二轮检索使用了自我评估建议的改写检索词
        second_retrieve = [t for t in out["trace"] if t["stage"] == "retrieve" and t["iteration"] == 2][0]
        self.assertEqual(second_retrieve["queries"], ["改写检索词"])

    def test_objective_fact_check_constraints_in_prompt(self):
        sys_txt = AUTO._AUTONOMOUS_SYSTEM
        self.assertIn("客观事实核查", sys_txt)
        self.assertIn("立场", sys_txt)
        self.assertIn("意识形态", sys_txt)
        self.assertIn("来源", sys_txt)
        self.assertIn("禁止编造", sys_txt)


class AutonomousChainTest(unittest.TestCase):
    def test_chain_run_covers_seven_stages(self):
        def fake_chat(messages, **kw):
            system = messages[0]["content"]
            if "拆解" in system:
                return _decompose_out(["说法D"]), "fake", 0.01
            if "自我评估" in system:
                return _eval_out(True), "fake", 0.01
            return _judge_out(), "fake", 0.01

        with patch.object(AUTO.TOOLS, "web_search",
                          return_value={"ok": True, "results": [{"title": "t", "url": "https://example.com/a", "snippet": "s"}]}), \
             patch.object(AUTO.TOOLS, "fetch_page",
                          return_value={"ok": True, "title": "t", "content": "s"}), \
             patch.object(AUTO.LLM, "chat", side_effect=fake_chat):
            out = AUTO.run_chain("说法D")

        stages = [s["stage"] for s in out["stages"]]
        self.assertEqual(stages, list(AUTO.CHAIN_STAGES))
        for s in out["stages"]:
            self.assertEqual(s["status"], "ok")
        self.assertEqual(out["verdict"], "成立")

    def test_chain_stage_metrics_registered(self):
        for name in ("autonomous_requests_total", "autonomous_evidence_total",
                     "autonomous_iterations_total", "autonomous_latency",
                     "chain_runs_total", "chain_stage_total", "chain_stage_latency"):
            self.assertTrue(hasattr(gw.REGISTRY, name), f"缺少指标 {name}")
        text = gw.REGISTRY.export_text()
        self.assertIn("ai_gateway_autonomous_requests_total", text)
        self.assertIn("ai_gateway_chain_stage_total", text)


class AutonomousEndpointTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(gw.app)

    def test_judge_endpoint_requires_autonomous_role(self):
        resp = self.client.post("/v1/autonomous/judge", json={"claim": "说法E"}, headers=AUTH)
        self.assertEqual(resp.status_code, 403)

    def test_judge_endpoint_ok_with_autonomous_role(self):
        def fake_chat(messages, **kw):
            system = messages[0]["content"]
            if "拆解" in system:
                return _decompose_out(["说法E"]), "fake", 0.01
            if "自我评估" in system:
                return _eval_out(True), "fake", 0.01
            return _judge_out(), "fake", 0.01

        with patch.object(AUTO.TOOLS, "web_search",
                          return_value={"ok": True, "results": [{"title": "t", "url": "https://example.com/a", "snippet": "s"}]}), \
             patch.object(AUTO.TOOLS, "fetch_page",
                          return_value={"ok": True, "title": "t", "content": "s"}), \
             patch.object(AUTO.LLM, "chat", side_effect=fake_chat):
            headers = dict(AUTH, **{"X-Agent-Role": "autonomous"})
            resp = self.client.post("/v1/autonomous/judge", json={"claim": "说法E"}, headers=headers)
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertTrue(body["ok"])
        self.assertEqual(body["result"]["verdict"], "成立")

    def test_chain_stages_endpoint(self):
        headers = dict(AUTH, **{"X-Agent-Role": "autonomous"})
        resp = self.client.get("/v1/autonomous/chain/stages", headers=headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["stages"], list(AUTO.CHAIN_STAGES))


if __name__ == "__main__":
    unittest.main()
