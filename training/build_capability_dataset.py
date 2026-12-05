# -*- coding: utf-8 -*-
"""构建数学、工具调用、阅读理解与意图保持的混合 SFT 数据集。"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
from pathlib import Path

import config
import prompt

CALCULATOR_TOOL = {
    "type": "function",
    "function": {
        "name": "calculate_expression",
        "description": "安全计算算术表达式",
        "parameters": {
            "type": "object",
            "properties": {"expression": {"type": "string", "minLength": 1, "maxLength": 500}},
            "required": ["expression"],
            "additionalProperties": False,
        },
    },
}
SEARCH_TOOL = {
    "type": "function",
    "function": {
        "name": "lanlink_search_products",
        "description": "检索商城商品",
        "parameters": {
            "type": "object",
            "properties": {"keyword": {"type": "string"}, "limit": {"type": "integer", "minimum": 1, "maximum": 10}},
            "required": ["keyword"],
            "additionalProperties": False,
        },
    },
}
DETAIL_TOOL = {
    "type": "function",
    "function": {
        "name": "lanlink_get_product_detail",
        "description": "获取商品详情",
        "parameters": {
            "type": "object",
            "properties": {"productId": {"type": "integer"}},
            "required": ["productId"],
            "additionalProperties": False,
        },
    },
}
QUOTE_TOOL = {
    "type": "function",
    "function": {
        "name": "lanlink_calculate_quotation",
        "description": "计算采购报价",
        "parameters": {
            "type": "object",
            "properties": {"productId": {"type": "integer"}, "quantity": {"type": "integer", "minimum": 1}},
            "required": ["productId", "quantity"],
            "additionalProperties": False,
        },
    },
}


def tool_row(group: str, question: str, tool: dict, name: str, arguments: dict) -> dict:
    return {
        "group": group,
        "category": "tool",
        "tools": [tool],
        "messages": [
            {"role": "user", "content": question},
            {"role": "assistant", "content": "", "tool_calls": [{
                "id": f"call_{group}",
                "type": "function",
                "function": {"name": name, "arguments": arguments},
            }]},
        ],
    }


def math_row(group: str, question: str, expression: str) -> dict:
    row = tool_row(group, question, CALCULATOR_TOOL, "calculate_expression", {"expression": expression})
    row["category"] = "math"
    return row


def reading_row(group: str, context: str, question: str, answer: str, source: str,
                include_source_title: bool = True) -> dict:
    evidence = f"资料《{source}》：{context}" if include_source_title else f"资料：{context}"
    return {
        "group": group,
        "category": "reading",
        "messages": [
            {"role": "system", "content": "只依据资料回答，首句明确结论，并在关键事实后标注来源文档标题。"},
            {"role": "user", "content": f"{evidence}\n问题：{question}"},
            {"role": "assistant", "content": f"{answer}（来源：《{source}》）"},
        ],
    }


def build_capability_rows(split: str, include_source_titles: bool = True) -> list[dict]:
    rng = random.Random({"train": 101, "dev": 202, "eval": 303}[split])
    rows: list[dict] = []
    for i in range(8 if split != "dev" else 4):
        a, b, c = rng.randint(12, 90), rng.randint(3, 20), rng.randint(2, 9)
        rows.append(math_row(f"math-add-{split}-{i}", f"计算 {a} × {b} + {c}。", f"{a}*{b}+{c}"))
    for i in range(8 if split != "dev" else 4):
        price, qty = rng.randint(20, 900), rng.randint(2, 80)
        rows.append(math_row(f"math-total-{split}-{i}",
                             f"采购 {qty} 件商品，每件 {price} 元，总金额是多少？", f"{qty}*{price}"))
    for i in range(8 if split != "dev" else 4):
        original, discount = rng.randint(100, 2000), rng.choice([75, 80, 85, 90, 95])
        rows.append(math_row(f"math-discount-{split}-{i}",
                             f"商品原价 {original} 元，打 {discount} 折，最终价格是多少？",
                             f"{original}*{discount}/100"))
    for i in range(8 if split != "dev" else 4):
        product_id, qty = 1000 + i + {"train": 0, "dev": 100, "eval": 200}[split], rng.randint(5, 200)
        rows.append(tool_row(f"tool-quote-{split}-{i}", f"商品 ID {product_id} 采购 {qty} 件，计算报价。",
                             QUOTE_TOOL, "lanlink_calculate_quotation",
                             {"productId": product_id, "quantity": qty}))
    for i in range(8 if split != "dev" else 4):
        product_id = 2000 + i + {"train": 0, "dev": 100, "eval": 200}[split]
        rows.append(tool_row(f"tool-detail-{split}-{i}", f"获取商品 ID {product_id} 的详情。",
                             DETAIL_TOOL, "lanlink_get_product_detail", {"productId": product_id}))
    for i in range(8 if split != "dev" else 4):
        keyword = ["304不锈钢无缝管", "PPR管材", "微型断路器", "水泥"][i % 4]
        rows.append(tool_row(f"tool-search-{split}-{i}", f"搜索{keyword}，最多返回3条。",
                             SEARCH_TOOL, "lanlink_search_products", {"keyword": keyword, "limit": 3}))
    for i in range(8 if split != "dev" else 4):
        city = ["北京", "上海", "杭州", "深圳"][i % 4]
        rows.append(reading_row(
            f"reading-multihop-{split}-{i}",
            f"甲公司注册地为{city}。乙公司的全部商品由甲公司发货。",
            "乙公司的发货城市是哪座城市？", city, f"企业信息{i}", include_source_titles))
    for i in range(8 if split != "dev" else 4):
        old, new = 7 + i, 30 + i
        rows.append(reading_row(
            f"reading-conflict-{split}-{i}",
            f"旧规则：退货期限为{old}天。2026年11月新规则：退货期限改为{new}天，并取代旧规则。",
            "当前退货期限是多少天？", f"{new}天", f"售后规则{i}", include_source_titles))
    for i in range(8 if split != "dev" else 4):
        values = [rng.randint(5, 40) for _ in range(4)]
        rows.append(reading_row(
            f"reading-aggregate-{split}-{i}",
            f"四个仓库的库存分别为{values[0]}、{values[1]}、{values[2]}、{values[3]}件。",
            "四个仓库的总库存是多少件？", f"{sum(values)}件", f"库存报表{i}", include_source_titles))
    return rows


def load_intent_rows(split: str, limit: int) -> list[dict]:
    path = config.DATA_DIR / "splits" / f"{split}_v1.jsonl"
    if not path.exists():
        return []
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    rows = sorted(rows, key=lambda row: (row.get("seed_id", ""), row["question"]))[:limit]
    return [{
        "group": f"intent-{row.get('seed_id', 'row')}-{i}",
        "category": "intent",
        "messages": prompt.build_messages(row["question"]) + [{
            "role": "assistant",
            "content": json.dumps({"intent": row["intent"]}, ensure_ascii=False),
        }],
    } for i, row in enumerate(rows)]


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")


def build_dataset(out_dir: Path, include_intent: bool = True, version: str = "v2") -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    limits = {"train": 120, "dev": 20, "eval": 40}
    splits = {}
    for split in ("train", "dev", "eval"):
        rows = build_capability_rows(split, include_source_titles=version != "v1")
        if include_intent:
            rows.extend(load_intent_rows(split, limits[split]))
        splits[split] = rows
        _write_jsonl(out_dir / f"capability_{split}_{version}.jsonl", rows)

    group_sets = {split: {row["group"] for row in rows} for split, rows in splits.items()}
    for left, right in (("train", "dev"), ("train", "eval"), ("dev", "eval")):
        overlap = group_sets[left] & group_sets[right]
        if overlap:
            raise ValueError(f"split group leakage {left}/{right}: {sorted(overlap)[:3]}")

    eval_path = out_dir / f"capability_eval_{version}.jsonl"
    eval_sha = hashlib.sha256(eval_path.read_bytes()).hexdigest()
    (out_dir / f"capability_eval_{version}.sha256").write_text(eval_sha + "\n", encoding="utf-8")
    manifest = {
        "version": f"capability-{version}",
        "eval_sha256": eval_sha,
        "totals": {split: len(rows) for split, rows in splits.items()},
        "categories": {
            split: {category: sum(row["category"] == category for row in rows)
                    for category in sorted({row["category"] for row in rows})}
            for split, rows in splits.items()
        },
    }
    (out_dir / f"capability_manifest_{version}.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(config.DATA_DIR / "capability"))
    parser.add_argument("--version", default="v2")
    parser.add_argument("--no-intent", action="store_true")
    args = parser.parse_args()
    manifest = build_dataset(Path(args.out), include_intent=not args.no_intent, version=args.version)
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
