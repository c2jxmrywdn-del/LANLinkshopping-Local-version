# -*- coding: utf-8 -*-
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))

import train_intent_sft as train


class SftConfigTest(unittest.TestCase):
    def args(self):
        return SimpleNamespace(
            out="out/test", epochs=1, steps=-1, batch=1, grad_accum=16,
            lr=2e-4, max_seq_len=768,
        )

    def test_preformatted_messages_and_tools_are_preserved(self):
        row = {
            "group": "g",
            "category": "math",
            "tools": [{"type": "function", "function": {"name": "calculate_expression"}}],
            "messages": [{"role": "user", "content": "计算1+1"}],
        }
        self.assertEqual(train.to_chat(row), {
            "tools": row["tools"],
            "messages": row["messages"],
        })

    def test_run_manifest_records_hashes_and_assistant_only_loss(self):
        with tempfile.TemporaryDirectory() as tmp:
            train_path = Path(tmp) / "train.jsonl"
            dev_path = Path(tmp) / "dev.jsonl"
            train_path.write_text("{}\n", encoding="utf-8")
            dev_path.write_text("{}\n", encoding="utf-8")
            args = SimpleNamespace(base="base", out=str(Path(tmp) / "adapter"), max_seq_len=384)
            train.write_run_manifest(args.out, args, train_path, dev_path,
                                     {"torch": "2.14.1", "trl": "1.15.0"})
            manifest = json.loads((Path(args.out) / "run_manifest.json").read_text(encoding="utf-8"))
            self.assertTrue(manifest["assistant_only_loss"])
            self.assertEqual(manifest["train_sha256"], hashlib.sha256(train_path.read_bytes()).hexdigest())
            self.assertEqual(manifest["versions"]["trl"], "1.15.0")

    def test_config_enables_assistant_only_loss(self):
        cfg = train.build_sft_config(self.args(), bf16=True,
                                     fields={"max_length", "eval_strategy", "assistant_only_loss"})
        self.assertTrue(cfg["assistant_only_loss"])
        self.assertEqual(cfg["max_length"], 768)

    def test_config_rejects_trl_without_assistant_only_loss(self):
        with self.assertRaisesRegex(SystemExit, "assistant_only_loss"):
            train.build_sft_config(self.args(), bf16=True,
                                   fields={"max_length", "eval_strategy"})


if __name__ == "__main__":
    unittest.main()
