# -*- coding: utf-8 -*-
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_capability_dataset as builder


class CapabilityDatasetTest(unittest.TestCase):
    def test_splits_are_disjoint_and_eval_hash_is_frozen(self):
        with tempfile.TemporaryDirectory() as tmp:
            manifest = builder.build_dataset(Path(tmp), include_intent=False)
            rows = {}
            for split in ("train", "dev", "eval"):
                path = Path(tmp) / f"capability_{split}_v2.jsonl"
                rows[split] = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
            train_groups = {row["group"] for row in rows["train"]}
            dev_groups = {row["group"] for row in rows["dev"]}
            eval_groups = {row["group"] for row in rows["eval"]}
            self.assertFalse(train_groups & dev_groups)
            self.assertFalse(train_groups & eval_groups)
            self.assertFalse(dev_groups & eval_groups)
            eval_bytes = (Path(tmp) / "capability_eval_v2.jsonl").read_bytes()
            self.assertEqual(manifest["eval_sha256"], hashlib.sha256(eval_bytes).hexdigest())

    def test_tool_examples_use_structured_assistant_tool_calls(self):
        with tempfile.TemporaryDirectory() as tmp:
            builder.build_dataset(Path(tmp), include_intent=False)
            rows = [json.loads(line) for line in
                    (Path(tmp) / "capability_train_v2.jsonl").read_text(encoding="utf-8").splitlines()]
            tool_rows = [row for row in rows if row["category"] == "tool"]
            self.assertTrue(tool_rows)
            for row in tool_rows:
                self.assertTrue(row["tools"])
                assistant = row["messages"][-1]
                self.assertEqual(assistant["role"], "assistant")
                self.assertTrue(assistant["tool_calls"])

    def test_reading_sources_are_present_in_the_evidence(self):
        with tempfile.TemporaryDirectory() as tmp:
            builder.build_dataset(Path(tmp), include_intent=False)
            rows = [json.loads(line) for line in
                    (Path(tmp) / "capability_train_v2.jsonl").read_text(encoding="utf-8").splitlines()]
            reading_rows = [row for row in rows if row["category"] == "reading"]
            self.assertTrue(reading_rows)
            for row in reading_rows:
                answer = row["messages"][-1]["content"]
                source = answer.split("《", 1)[1].split("》", 1)[0]
                self.assertIn(source, row["messages"][1]["content"])

    def test_v1_keeps_legacy_prompts_without_source_titles(self):
        with tempfile.TemporaryDirectory() as tmp:
            builder.build_dataset(Path(tmp), include_intent=False, version="v1")
            rows = [json.loads(line) for line in
                    (Path(tmp) / "capability_train_v1.jsonl").read_text(encoding="utf-8").splitlines()]
            reading_rows = [row for row in rows if row["category"] == "reading"]
            self.assertTrue(reading_rows)
            for row in reading_rows:
                answer = row["messages"][-1]["content"]
                source = answer.split("《", 1)[1].split("》", 1)[0]
                self.assertNotIn(source, row["messages"][1]["content"])

    def test_math_examples_call_calculator_with_expression(self):
        with tempfile.TemporaryDirectory() as tmp:
            builder.build_dataset(Path(tmp), include_intent=False)
            rows = [json.loads(line) for line in
                    (Path(tmp) / "capability_train_v2.jsonl").read_text(encoding="utf-8").splitlines()]
            math_rows = [row for row in rows if row["category"] == "math"]
            self.assertTrue(math_rows)
            for row in math_rows:
                call = row["messages"][-1]["tool_calls"][0]["function"]
                self.assertEqual(call["name"], "calculate_expression")
                self.assertIsInstance(call["arguments"], dict)
                self.assertIn("expression", call["arguments"])


if __name__ == "__main__":
    unittest.main()
