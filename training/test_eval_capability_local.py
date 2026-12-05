# -*- coding: utf-8 -*-
import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import eval_capability_local as evaluator


class CapabilityEvalTest(unittest.TestCase):
    def test_tool_score_accepts_object_arguments_and_normalizes_expression(self):
        text = '<tool_call>\n{"name":"calculate_expression","arguments":{"expression":"17*23+19"}}\n</tool_call>'
        self.assertTrue(evaluator.tool_text_score(
            text, "calculate_expression", {"expression": "17 * 23 + 19"}))

    def test_tool_score_rejects_string_arguments_and_extra_fields(self):
        text = '<tool_call>\n{"name":"calculate_expression","arguments":"{\\"expression\\":\\"17*23+19\\"}"}\n</tool_call>'
        self.assertFalse(evaluator.tool_text_score(
            text, "calculate_expression", {"expression": "17*23+19"}))
        text = '<tool_call>\n{"name":"calculate_expression","arguments":{"expression":"17*23+19","admin":true}}\n</tool_call>'
        self.assertFalse(evaluator.tool_text_score(
            text, "calculate_expression", {"expression": "17*23+19"}))

    def test_adapter_hash_records_the_loaded_artifact(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "adapter_model.safetensors"
            path.write_bytes(b"adapter-bytes")
            self.assertEqual(evaluator.sha256_file(path), hashlib.sha256(b"adapter-bytes").hexdigest())

    def test_active_adapter_names_supports_properties_and_methods(self):
        class PropertyModel:
            active_adapters = ["default"]

        class MethodModel:
            def active_adapters(self):
                return ["default"]

        class NoAdapterModel:
            def active_adapters(self):
                raise ValueError("No adapter loaded")

        class ConfigModel:
            peft_config = {"default": object()}

        class InactiveModel:
            peft_config = {"default": object()}

            def active_adapters(self):
                return []

        self.assertEqual(evaluator.active_adapter_names(PropertyModel()), ["default"])
        self.assertEqual(evaluator.active_adapter_names(MethodModel()), ["default"])
        self.assertIsNone(evaluator.active_adapter_names(ConfigModel()))
        self.assertIsNone(evaluator.active_adapter_names(InactiveModel()))
        self.assertIsNone(evaluator.active_adapter_names(NoAdapterModel()))
        self.assertIsNone(evaluator.active_adapter_names(object()))

    def test_adapter_path_is_loaded_as_the_model_source(self):
        self.assertEqual(evaluator.model_source("base", "/tmp/adapter"), "/tmp/adapter")
        self.assertEqual(evaluator.model_source("base", ""), "base")

    def test_requested_adapter_must_be_detected_as_active(self):
        self.assertEqual(evaluator.require_active_adapter("/tmp/adapter", ["default"]), ["default"])
        with self.assertRaises(RuntimeError):
            evaluator.require_active_adapter("/tmp/adapter", None)

    def test_reading_score_rejects_negation_and_numeric_prefix_false_positives(self):
        self.assertFalse(evaluator.reading_text_score(
            "当前期限不是30天（来源：《售后规则0》）", "30天", "售后规则0"))
        self.assertFalse(evaluator.reading_text_score(
            "新规则是130天（来源：《售后规则0》）", "30天", "售后规则0"))

    def test_reading_score_requires_answer_and_source(self):
        self.assertTrue(evaluator.reading_text_score("当前期限是30天（来源：《售后规则》）", "30天", "售后规则"))
        self.assertFalse(evaluator.reading_text_score("当前期限是30天", "30天", "售后规则"))


if __name__ == "__main__":
    unittest.main()
