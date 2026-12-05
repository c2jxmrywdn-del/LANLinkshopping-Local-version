# -*- coding: utf-8 -*-
"""在冻结能力集上对比基座与 QLoRA adapter（本地 HF 推理）。"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
from collections import defaultdict
from pathlib import Path

import config
import prompt

TOOL_CALL_RE = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.DOTALL)


def parse_tool_call(text: str) -> tuple[str, dict] | None:
    match = TOOL_CALL_RE.search(text or "")
    if not match:
        return None
    try:
        payload = json.loads(match.group(1))
    except ValueError:
        return None
    if not isinstance(payload, dict) or not isinstance(payload.get("arguments"), dict):
        return None
    return str(payload.get("name") or ""), payload["arguments"]


def _canonical_args(args: dict) -> dict:
    canonical = dict(args)
    if isinstance(canonical.get("expression"), str):
        canonical["expression"] = re.sub(r"\s+", "", canonical["expression"])
    return canonical


def tool_text_score(text: str, expected_name: str, expected_args: dict) -> bool:
    parsed = parse_tool_call(text)
    if parsed is None:
        return False
    name, args = parsed
    return name == expected_name and _canonical_args(args) == _canonical_args(expected_args)


def reading_text_score(text: str, expected: str, source: str) -> bool:
    answer = text or ""
    wanted = expected.strip()
    if not wanted or source not in answer:
        return False
    token = re.escape(wanted)
    if re.search(rf"(?:不是|并非|不等于|错误|不对)\s*{token}", answer):
        return False
    if re.search(rf"{token}\s*(?:是)?(?:错误|不对)", answer):
        return False
    if re.match(r"^-?\d", wanted):
        return re.search(rf"(?<!\d){token}(?!\d)", answer) is not None
    return wanted in answer


def load_rows(path: str) -> list[dict]:
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()]


def sha256_file(path: str | Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def active_adapter_names(model) -> list[str] | None:
    names = getattr(model, "active_adapters", None)
    if callable(names):
        try:
            names = names()
        except ValueError:
            names = None
    if names:
        return list(names)
    return None


def require_active_adapter(path: str, names: list[str] | None) -> list[str] | None:
    if not names:
        raise RuntimeError(f"requested adapter was not detected as active: {path}")
    return names


def model_source(base: str, adapter: str) -> str:
    return adapter or base


def select_rows(rows: list[dict], limit_per_category: int) -> list[dict]:
    if limit_per_category <= 0:
        return rows
    counts = defaultdict(int)
    selected = []
    for row in rows:
        category = row["category"]
        if counts[category] >= limit_per_category:
            continue
        counts[category] += 1
        selected.append(row)
    return selected


def score_row(row: dict, raw: str) -> bool:
    if row["category"] in ("math", "tool"):
        call = row["messages"][-1]["tool_calls"][0]["function"]
        return tool_text_score(raw, call["name"], call["arguments"])
    if row["category"] == "reading":
        assistant = row["messages"][-1]["content"]
        source = assistant.split("《", 1)[-1].split("》", 1)[0]
        expected = assistant.split("（来源：", 1)[0]
        return reading_text_score(raw, expected, source)
    return prompt.parse_intent(raw) == json.loads(row["messages"][-1]["content"])["intent"]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="unsloth/Qwen2.5-7B-Instruct-bnb-4bit")
    parser.add_argument("--adapter", default="")
    parser.add_argument("--eval-set", default=str(config.DATA_DIR / "capability" / "capability_eval_v2.jsonl"))
    parser.add_argument("--limit-per-category", type=int, default=4)
    parser.add_argument("--batch", type=int, default=4)
    parser.add_argument("--max-new-tokens", type=int, default=96)
    parser.add_argument("--tag", default="capability-base")
    args = parser.parse_args()

    rows = select_rows(load_rows(args.eval_set), args.limit_per_category)
    import torch
    from unsloth import FastLanguageModel

    load_kwargs = {"model_name": model_source(args.base, args.adapter), "max_seq_length": 512,
                   "full_finetuning": False, "load_in_4bit": True}
    model, tokenizer = FastLanguageModel.from_pretrained(**load_kwargs)
    FastLanguageModel.for_inference(model)
    active_adapters = active_adapter_names(model)
    if args.adapter:
        require_active_adapter(args.adapter, active_adapters)
    adapter_path = Path(args.adapter) / "adapter_model.safetensors" if args.adapter else None
    tokenizer.padding_side = "left"
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    predictions = []
    started = time.time()
    for offset in range(0, len(rows), args.batch):
        chunk = rows[offset:offset + args.batch]
        rendered = [tokenizer.apply_chat_template(
            row["messages"][:-1], tools=row.get("tools"), add_generation_prompt=True, tokenize=False)
            for row in chunk]
        encoded = tokenizer(rendered, return_tensors="pt", padding=True,
                            add_special_tokens=False).to("cuda")
        with torch.inference_mode():
            output = model.generate(**encoded, max_new_tokens=args.max_new_tokens,
                                    do_sample=False, num_beams=1,
                                    pad_token_id=tokenizer.pad_token_id,
                                    eos_token_id=tokenizer.eos_token_id)
        generated = output[:, encoded["input_ids"].shape[1]:]
        for index, row in enumerate(chunk):
            raw = tokenizer.decode(generated[index], skip_special_tokens=True).strip()
            predictions.append({"id": row["group"], "category": row["category"],
                                "ok": score_row(row, raw), "raw": raw[:1000]})
        print(f"... {min(offset + args.batch, len(rows))}/{len(rows)}", flush=True)

    by_category = {}
    for category in sorted({row["category"] for row in predictions}):
        subset = [row for row in predictions if row["category"] == category]
        by_category[category] = {"total": len(subset),
                                 "passed": sum(row["ok"] for row in subset),
                                 "accuracy": sum(row["ok"] for row in subset) / len(subset)}
    report = {
        "model": args.base,
        "adapter": args.adapter or None,
        "adapter_sha256": sha256_file(adapter_path) if adapter_path else None,
        "active_adapters": active_adapters,
        "tag": args.tag,
        "eval_set": args.eval_set,
        "eval_sha256": hashlib.sha256(Path(args.eval_set).read_bytes()).hexdigest(),
        "harness": "local transformers greedy",
        "elapsed_sec": round(time.time() - started, 1),
        "summary": {"total": len(predictions),
                    "passed": sum(row["ok"] for row in predictions),
                    "accuracy": sum(row["ok"] for row in predictions) / len(predictions),
                    "by_category": by_category},
        "predictions": predictions,
    }
    config.REPORT_DIR.mkdir(parents=True, exist_ok=True)
    output = config.REPORT_DIR / f"{args.tag}.json"
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report["summary"], ensure_ascii=False, indent=2))
    print("report ->", output)


if __name__ == "__main__":
    main()
