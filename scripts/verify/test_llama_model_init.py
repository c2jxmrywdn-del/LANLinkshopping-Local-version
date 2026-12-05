from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[2]
REQUIRED_MODELS = (
    "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
    "Qwen2.5-VL-7B-Instruct-Q4_K_M.gguf",
    "mmproj-F16.gguf",
)


class LlamaModelInitBehaviorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        compose = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))
        cls.command = compose["services"]["llama-model-init"]["command"][0].replace("$$", "$")

    def run_init(
        self,
        *,
        source_files: dict[str, bytes] | None = None,
        target_files: dict[str, bytes] | None = None,
        fake_cp: str = "",
    ) -> tuple[subprocess.CompletedProcess[str], str, dict[str, bytes]]:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            source = work / "src"
            target = work / "models"
            source.mkdir()
            target.mkdir()
            for name, content in (source_files or {}).items():
                (source / name).write_bytes(content)
            for name, content in (target_files or {}).items():
                (target / name).write_bytes(content)
            bindir = work / "bin"
            bindir.mkdir()
            cp = bindir / "cp"
            cp.write_text(
                """#!/bin/sh
printf '%s\\n' "$*" >> "$CP_LOG"
if [ "$FAKE_CP" = "noop" ]; then exit 0; fi
if [ "$FAKE_CP" = "skip-mmproj" ]; then
  case "$*" in *mmproj-F16.gguf*) exit 0;; esac
fi
exec /bin/cp "$@"
""",
                encoding="utf-8",
            )
            cp.chmod(0o755)
            log = work / "cp.log"
            script = self.command.replace("/src", source.as_posix()).replace("/models", target.as_posix())
            env = os.environ.copy()
            env.update(PATH=f"{bindir}:{env['PATH']}", CP_LOG=str(log), FAKE_CP=fake_cp)
            result = subprocess.run(
                ["bash", "-c", script],
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                timeout=15,
            )
            targets = {path.name: path.read_bytes() for path in target.iterdir() if path.is_file()}
            return result, log.read_text(encoding="utf-8") if log.exists() else "", targets

    def complete_sources(self) -> dict[str, bytes]:
        return {name: name.encode("utf-8") for name in REQUIRED_MODELS}

    def test_empty_source_fails(self) -> None:
        result, _, _ = self.run_init()
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_each_required_missing_or_empty_source_fails(self) -> None:
        for name in REQUIRED_MODELS:
            for content in (None, b""):
                with self.subTest(model=name, content=content):
                    sources = self.complete_sources()
                    if content is None:
                        del sources[name]
                    else:
                        sources[name] = content
                    result, _, _ = self.run_init(source_files=sources)
                    self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_successful_copy_without_output_fails(self) -> None:
        result, _, targets = self.run_init(source_files=self.complete_sources(), fake_cp="noop")
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(targets, {})

    def test_partial_copy_fails(self) -> None:
        result, _, targets = self.run_init(source_files=self.complete_sources(), fake_cp="skip-mmproj")
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn("mmproj-F16.gguf", targets)

    def test_complete_copy_and_idempotent_rerun(self) -> None:
        sources = self.complete_sources()
        first, first_calls, targets = self.run_init(source_files=sources)
        self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
        self.assertEqual(targets, sources)
        self.assertTrue(first_calls)

        second, second_calls, targets = self.run_init(source_files=sources, target_files=targets)
        self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
        self.assertEqual(targets, sources)
        self.assertEqual(second_calls, "")

    def test_changed_or_truncated_target_is_repaired(self) -> None:
        sources = self.complete_sources()
        name = REQUIRED_MODELS[0]
        for bad_content in (b"old", b""):
            with self.subTest(content=bad_content):
                result, calls, targets = self.run_init(
                    source_files=sources,
                    target_files={name: bad_content},
                )
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertEqual(targets, sources)
                self.assertIn(name, calls)


class ComposeInitializationDependencyTest(unittest.TestCase):
    def test_backend_requires_successful_minio_initialization(self) -> None:
        compose = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))
        dependency = compose["services"]["backend"]["depends_on"]["minio-init"]
        self.assertEqual(dependency["condition"], "service_completed_successfully")


if __name__ == "__main__":
    unittest.main(verbosity=2)
