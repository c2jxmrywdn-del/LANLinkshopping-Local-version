from __future__ import annotations

import json
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[2]


class MinioInitBehaviorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        compose = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))
        cls.command = compose["services"]["minio-init"]["command"][0].replace("$$", "$")

    def run_init(
        self,
        *,
        fail: str = "",
        find_fail: bool = False,
        corrupt_target: bool = False,
        repair_noop: bool = False,
    ) -> tuple[subprocess.CompletedProcess[str], str, dict[str, bytes]]:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            images = work / "images"
            images.mkdir()
            (images / "sample.webp").write_bytes(b"image")
            remote = work / "remote-sample.webp"
            remote.write_bytes(b"other" if corrupt_target else b"image")
            bindir = work / "bin"
            bindir.mkdir()
            mc = bindir / "mc"
            mc.write_text(
                """#!/bin/sh
printf '%s\\n' "$*" >> "$MC_LOG"
if [ -n "$MC_FAIL" ]; then
  case "$*" in *"$MC_FAIL"*) exit 42;; esac
fi
if [ "$1" = "cat" ]; then
  case "$2" in
    local/products/*) cat "$MC_REMOTE_FILE";;
    *) cat "$2";;
  esac
fi
if [ "$1 $2" = "cp --overwrite" ]; then
  if [ "$MC_REPAIR_NOOP" = "1" ]; then exit 0; fi
  cp "$3" "$MC_REMOTE_FILE"
fi
exit 0
""",
                encoding="utf-8",
            )
            mc.chmod(0o755)
            if find_fail:
                find = bindir / "find"
                find.write_text("#!/bin/sh\nexit 42\n", encoding="utf-8")
                find.chmod(0o755)
            log = work / "mc.log"
            script = self.command
            replacements = {
                "/images": images.as_posix(),
                "/policy.json": (ROOT / "docker/minio/products-anonymous-policy.json").as_posix(),
                "/app-policy.json": (ROOT / "docker/minio/lanlink-app-policy.json").as_posix(),
                "/products-policy.json": (ROOT / "docker/minio/lanlink-products-rw-policy.json").as_posix(),
                "/support-policy.json": (ROOT / "docker/minio/lanlink-support-rw-policy.json").as_posix(),
                "/ilm.json": (ROOT / "docker/minio/support-media-ilm.json").as_posix(),
            }
            for source, target in replacements.items():
                script = script.replace(source, shlex.quote(target))
            env = os.environ.copy()
            env.update(
                PATH=f"{bindir}:{env['PATH']}",
                MC_LOG=str(log),
                MC_FAIL=fail,
                MC_REMOTE_FILE=str(remote),
                MC_REPAIR_NOOP="1" if repair_noop else "",
                MINIO_ROOT_USER="root-user",
                MINIO_ROOT_PASSWORD="root-password",
                LANLINK_S3_ACCESS_KEY="app-user",
                LANLINK_S3_SECRET_KEY="app-secret",
                LANLINK_S3_PRODUCTS_ACCESS_KEY="products-user",
                LANLINK_S3_PRODUCTS_SECRET_KEY="products-secret",
                LANLINK_S3_SUPPORT_ACCESS_KEY="support-user",
                LANLINK_S3_SUPPORT_SECRET_KEY="support-secret",
            )
            result = subprocess.run(
                ["bash", "-c", script],
                cwd=ROOT,
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=15,
            )
            calls = log.read_text(encoding="utf-8") if log.exists() else ""
            return result, calls, {"sample.webp": remote.read_bytes()}

    def test_completed_initialization_verifies_source_and_mirror_and_imports_ilm(self) -> None:
        result, calls, _ = self.run_init()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("admin info local", calls)
        self.assertIn("cat ", calls)
        self.assertIn("mirror --overwrite", calls)
        self.assertIn("ls --recursive --summarize local/products", calls)
        self.assertIn("ilm rule import local/support-media", calls)
        ilm = json.loads((ROOT / "docker/minio/support-media-ilm.json").read_text(encoding="utf-8"))
        self.assertEqual(ilm["Rules"][0]["ID"], "support-media-35d")
        self.assertEqual(ilm["Rules"][0]["Expiration"]["Days"], 35)

    def test_every_required_mc_failure_propagates(self) -> None:
        failures = (
            "alias set local",
            "admin info local",
            "mb --ignore-existing local/products",
            "anonymous set-json",
            "quota set local/products",
            "mb --ignore-existing local/support-media",
            "anonymous set none local/support-media",
            "ilm rule import",
            "mirror --overwrite",
            "admin policy create local lanlink-app-policy",
            "admin user add local app-user",
            "admin policy attach local lanlink-app-policy",
            "admin policy create local lanlink-products-rw-policy",
            "admin user add local products-user",
            "admin policy attach local lanlink-products-rw-policy",
            "admin policy create local lanlink-support-rw-policy",
            "admin user add local support-user",
            "admin policy attach local lanlink-support-rw-policy",
            "ls --recursive --summarize",
        )
        for failure in failures:
            with self.subTest(command=failure):
                result, _, _ = self.run_init(fail=failure)
                self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_same_size_corrupt_target_is_repaired_and_reverified(self) -> None:
        result, calls, target = self.run_init(corrupt_target=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("cat local/products/sample.webp", calls)
        self.assertIn("cp --overwrite", calls)
        self.assertEqual(target["sample.webp"], b"image")

    def test_corrupt_target_repair_failure_propagates(self) -> None:
        result, _, target = self.run_init(corrupt_target=True, fail="cp --overwrite")
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(target["sample.webp"], b"other")

    def test_corrupt_target_silent_repair_fails_reverification(self) -> None:
        result, _, target = self.run_init(corrupt_target=True, repair_noop=True)
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(target["sample.webp"], b"other")

    def test_unreadable_source_fails_before_mirror(self) -> None:
        result, calls, _ = self.run_init(fail="cat ")
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("mirror --overwrite", calls)

    def test_find_failure_fails_before_mirror(self) -> None:
        result, calls, _ = self.run_init(find_fail=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("mirror --overwrite", calls)

    def test_content_verification_does_not_depend_on_mirror_dry_run(self) -> None:
        result, calls, target = self.run_init()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn("mirror --dry-run", calls)
        self.assertIn("cat local/products/sample.webp", calls)
        self.assertEqual(target["sample.webp"], b"image")


if __name__ == "__main__":
    unittest.main(verbosity=2)
