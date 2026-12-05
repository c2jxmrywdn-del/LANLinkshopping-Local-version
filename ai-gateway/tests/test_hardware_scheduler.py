# -*- coding: utf-8 -*-
"""硬件调度/智能模型切换策略单测（不依赖真实 GPU / llama.cpp）。"""
import os
import sys
import tempfile
import time
import unittest
from subprocess import CompletedProcess
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.hardware_scheduler import HardwareScheduler  # noqa: E402


class FakeManager:
    def __init__(self, loaded=None):
        self.loaded = loaded

    def current_loaded(self):
        return self.loaded

    def models(self):
        # 模拟 router 可达：暴露 text/vl 两个模型（loaded 状态按需）
        return [
            {"id": "qwen2.5-7b", "kind": "text",
             "loaded": self.loaded == "qwen2.5-7b"},
            {"id": "qwen2.5-vl", "kind": "vl",
             "loaded": self.loaded == "qwen2.5-vl"},
        ]


def snap(total=8188, used=0, util=0):
    return {
        "gpu_name": "Fake GPU",
        "vram_total_mb": total,
        "vram_used_mb": used,
        "vram_free_mb": total - used,
        "gpu_util": util,
        "cpu_count": 24,
        "load1": 0.5,
        "ram_total_mb": 12000,
        "ram_available_mb": 6000,
    }


class HardwareSchedulerTest(unittest.TestCase):
    def make(self, used=0, loaded=None, **env):
        old = {}
        defaults = {
            "HARDWARE_GPU_MARGIN_MB": "250",
            "HARDWARE_VRAM_TEXT_MB": "6650",
            "HARDWARE_VRAM_CPU_ASSIST_MB": "5550",
            "HARDWARE_VRAM_VL_MB": "7300",
        }
        merged = dict(defaults, **env)
        for k, v in merged.items():
            old[k] = os.environ.get(k)
            os.environ[k] = str(v)
        try:
            return HardwareScheduler(FakeManager(loaded), snapshot_fn=lambda: snap(used=used))
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_short_text_runs_on_gpu(self):
        d = self.make().decide_text(100)
        self.assertEqual(d["mode"], "gpu")
        self.assertEqual(d["model"], "qwen2.5-7b")
        self.assertFalse(d["long_text"])
        self.assertTrue(d["allow"])

    def test_long_text_forces_text_model_on_gpu(self):
        d = self.make().decide_text(20000)
        self.assertEqual(d["mode"], "gpu")
        self.assertEqual(d["model"], "qwen2.5-7b")
        self.assertTrue(d["long_text"])

    def test_vision_uses_vl_when_vram_fits(self):
        d = self.make().decide_vision()
        self.assertEqual(d["mode"], "gpu")
        self.assertEqual(d["model"], "qwen2.5-vl")
        self.assertTrue(d["allow"])

    def test_vision_falls_back_when_vram_short(self):
        d = self.make(used=1800).decide_vision()
        self.assertEqual(d["mode"], "fallback")
        self.assertFalse(d["allow"])

    def test_text_uses_cpu_assist_on_slight_vram_overflow(self):
        # free_after_switch=5800MB：不够文本全 GPU（6650+250），但够 CPU 轻量辅助（5550+250）
        d = self.make(used=2388).decide_text(100)
        self.assertEqual(d["mode"], "cpu_assist")
        self.assertEqual(d["model"], "qwen2.5-7b-cpu-assist")
        self.assertTrue(d["allow"])

    def test_cooldown_keeps_cpu_assist_until_recovered(self):
        # 进入 cpu-assist 后冷却期内，即使显存恢复也不立即回 GPU（防换模抖动）
        state = {"used": 2388}
        keys = ("HARDWARE_SWITCH_COOLDOWN_SEC", "HARDWARE_CACHE_SEC", "HARDWARE_GPU_MARGIN_MB", "HARDWARE_VRAM_TEXT_MB", "HARDWARE_VRAM_CPU_ASSIST_MB")
        old = {k: os.environ.get(k) for k in keys}
        os.environ["HARDWARE_SWITCH_COOLDOWN_SEC"] = "600"
        os.environ["HARDWARE_CACHE_SEC"] = "0"
        os.environ["HARDWARE_GPU_MARGIN_MB"] = "250"
        os.environ["HARDWARE_VRAM_TEXT_MB"] = "6650"
        os.environ["HARDWARE_VRAM_CPU_ASSIST_MB"] = "5550"
        try:
            s = HardwareScheduler(FakeManager(None), snapshot_fn=lambda: snap(used=state["used"]))
            self.assertEqual(s.decide_text(100)["mode"], "cpu_assist")
            state["used"] = 0
            self.assertEqual(s.decide_text(100)["mode"], "cpu_assist")
            # 冷却期结束 + 滞回余量满足（8188 >= 6650+250+500）→ 回 GPU 并清冷却
            s._assist_until = time.time() - 1
            d = s.decide_text(100)
            self.assertEqual(d["mode"], "gpu")
            self.assertEqual(s._assist_until, 0.0)
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_hysteresis_blocks_return_when_vram_still_tight(self):
        # 冷却期结束后 free_after_switch=7000：够 GPU（6900）但不够滞回（7400）→ 留在 cpu-assist
        state = {"used": 1188}
        old = {k: os.environ.get(k) for k in ("HARDWARE_SWITCH_COOLDOWN_SEC", "HARDWARE_CACHE_SEC")}
        os.environ["HARDWARE_SWITCH_COOLDOWN_SEC"] = "600"
        os.environ["HARDWARE_CACHE_SEC"] = "0"
        try:
            s = HardwareScheduler(FakeManager(None), snapshot_fn=lambda: snap(used=state["used"]))
            s._assist_until = time.time() - 1
            d = s.decide_text(100)
            self.assertEqual(d["mode"], "cpu_assist")
            self.assertEqual(d["reason"], "vram_short_cpu_assist")
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_current_vl_does_not_count_as_other_usage(self):
        # 已加载 VL（7600MB）时切换文本：VL 会被卸载，所以 7600 不应算作其他进程占用
        d = self.make(used=7600, loaded="qwen2.5-vl").decide_text(100)
        self.assertEqual(d["mode"], "gpu")
        self.assertEqual(d["model"], "qwen2.5-7b")

    def test_explicit_cpu_assist_is_honored(self):
        d = self.make().decide_text(100, "qwen2.5-7b-cpu-assist")
        self.assertEqual(d["mode"], "cpu_assist")
        self.assertEqual(d["model"], "qwen2.5-7b-cpu-assist")

    def test_stale_gpu_metrics_fail_closed_for_vision(self):
        with tempfile.TemporaryDirectory() as directory:
            metrics = os.path.join(directory, "gpu.txt")
            with open(metrics, "w", encoding="utf-8") as handle:
                handle.write("Fake GPU,8188,7000,1188,99\n")
            stale = time.time() - 600
            os.utime(metrics, (stale, stale))
            with patch.dict(os.environ, {"HARDWARE_GPU_METRICS_FILE": metrics}), \
                    patch("app.hardware_scheduler.subprocess.run", side_effect=FileNotFoundError):
                scheduler = HardwareScheduler(FakeManager(None))
                snapshot = scheduler.snapshot(force=True)
                decision = scheduler.decide_vision()
        self.assertNotEqual(snapshot["source"], "gpu-metrics-file")
        self.assertFalse(snapshot["metrics_available"])
        self.assertIn("stale", snapshot["metrics_error"])
        self.assertFalse(decision["allow"])
        self.assertEqual(decision["reason"], "gpu_state_unavailable")
        self.assertFalse(decision["vram"]["metrics_available"])

    def test_invalid_gpu_metrics_fail_closed(self):
        cases = (
            "",
            "Fake GPU,8188",
            ",8188,0,8188,0",
            "Fake GPU,0,0,0,0",
            "Fake GPU,8188,-1,8189,0",
            "Fake GPU,8188,0,-1,0",
            "Fake GPU,8188,9000,0,0",
            "Fake GPU,8188,0,9000,0",
            "Fake GPU,8188,0,8188,101",
            "Fake GPU,8188,nan,8188,0",
            "Fake GPU,inf,0,8188,0",
        )
        with tempfile.TemporaryDirectory() as directory:
            metrics = os.path.join(directory, "gpu.txt")
            for line in cases:
                with self.subTest(line=line):
                    with open(metrics, "w", encoding="utf-8") as handle:
                        handle.write(line + "\n")
                    with patch.dict(os.environ, {"HARDWARE_GPU_METRICS_FILE": metrics}), \
                            patch("app.hardware_scheduler.subprocess.run", side_effect=FileNotFoundError):
                        scheduler = HardwareScheduler(FakeManager(None))
                        snapshot = scheduler.snapshot(force=True)
                        decision = scheduler.decide_vision()
                    self.assertFalse(snapshot["metrics_available"])
                    self.assertTrue(snapshot["metrics_error"])
                    self.assertFalse(decision["allow"])

    def test_valid_gpu_metrics_restore_vision_scheduling(self):
        with tempfile.TemporaryDirectory() as directory:
            metrics = os.path.join(directory, "gpu.txt")
            with open(metrics, "w", encoding="utf-8") as handle:
                handle.write("Fake GPU,8188,0,8188,7\n")
            with patch.dict(os.environ, {"HARDWARE_GPU_METRICS_FILE": metrics}), \
                    patch("app.hardware_scheduler.subprocess.run", side_effect=FileNotFoundError):
                scheduler = HardwareScheduler(FakeManager(None))
                snapshot = scheduler.snapshot(force=True)
                decision = scheduler.decide_vision()
        self.assertTrue(snapshot["metrics_available"])
        self.assertEqual(snapshot["source"], "gpu-metrics-file")
        self.assertTrue(decision["allow"])

    def test_nvidia_smi_recovers_missing_metrics_file(self):
        with tempfile.TemporaryDirectory() as directory:
            metrics = os.path.join(directory, "missing.txt")
            result = CompletedProcess(args=[], returncode=0,
                                      stdout="Fake GPU,8188,100,8088,12\n", stderr="")
            with patch.dict(os.environ, {"HARDWARE_GPU_METRICS_FILE": metrics}), \
                    patch("app.hardware_scheduler.subprocess.run", return_value=result):
                snapshot = HardwareScheduler(FakeManager(None)).snapshot(force=True)
        self.assertTrue(snapshot["metrics_available"])
        self.assertEqual(snapshot["source"], "nvidia-smi")
        self.assertEqual(snapshot["vram_used_mb"], 100)

    def test_router_without_vl_model_fails_closed_for_vision(self):
        manager = FakeManager(None)
        manager.models = lambda: [{"id": "qwen2.5-7b", "kind": "text", "loaded": True}]
        decision = HardwareScheduler(manager, snapshot_fn=lambda: snap(used=0)).decide_vision()
        self.assertFalse(decision["allow"])
        self.assertEqual(decision["reason"], "vl_model_unavailable")

    def test_future_gpu_metrics_timestamp_fails_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            metrics = os.path.join(directory, "gpu.txt")
            with open(metrics, "w", encoding="utf-8") as handle:
                handle.write("Fake GPU,8188,0,8188,7\n")
            future = time.time() + 3600
            os.utime(metrics, (future, future))
            with patch.dict(os.environ, {"HARDWARE_GPU_METRICS_FILE": metrics}), \
                    patch("app.hardware_scheduler.subprocess.run", side_effect=FileNotFoundError):
                decision = HardwareScheduler(FakeManager(None)).decide_vision()
        self.assertFalse(decision["allow"])
        self.assertFalse(decision["vram"]["metrics_available"])

    def test_cached_metrics_cannot_bypass_max_age(self):
        scheduler = self.make()
        scheduler.cache_sec = 3600
        scheduler.gpu_metrics_max_age_sec = 0
        self.assertTrue(scheduler.snapshot()["metrics_available"])
        self.assertFalse(scheduler.snapshot()["metrics_available"])

    def test_injected_metrics_are_validated(self):
        invalid = snap(total=0)
        decision = HardwareScheduler(FakeManager(None), snapshot_fn=lambda: invalid).decide_vision()
        self.assertFalse(decision["allow"])
        self.assertFalse(decision["vram"]["metrics_available"])

    def test_unknown_router_state_fails_closed_for_vision(self):
        manager = FakeManager(None)
        manager.models = lambda: (_ for _ in ()).throw(RuntimeError("router unavailable"))
        decision = HardwareScheduler(manager, snapshot_fn=lambda: snap(used=0)).decide_vision()
        self.assertFalse(decision["allow"])
        self.assertEqual(decision["reason"], "gpu_state_unavailable")

    def test_explicit_offline_environment_can_run_vision(self):
        decision = HardwareScheduler(None, snapshot_fn=lambda: snap(used=0)).decide_vision()
        self.assertTrue(decision["allow"])
        self.assertEqual(decision["mode"], "gpu")

    def test_summary_contains_policy_and_metrics(self):
        summary = self.make().summary()
        self.assertEqual(summary["gpu"]["vram_total_mb"], 8188)
        self.assertEqual(summary["policy"]["long_text_chars"], 6000)
        self.assertEqual(summary["policy"]["cpu_assist_model"], "qwen2.5-7b-cpu-assist")


if __name__ == "__main__":
    unittest.main()
