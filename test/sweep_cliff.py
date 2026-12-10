#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""确定性扫描：分数断崖取多少，召回才「又少又不丢」。

做法：在临时副本上把 NEBULA_CLIFF 设成 0（不截），每道题拿一次全量带分数的榜；
再离线按不同的 cliff 截，算前 5 命中、MRR、平均条数、金句被截掉的比例。
不写真实账本（--json 不带 --peek 会写 seen，但写的是副本）。
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
XIN = os.path.join(ROOT, "python", "xin.py")
REAL = os.path.abspath(os.path.join(ROOT, "..", "..", "心事本"))

sys.path.insert(0, os.path.join(ROOT, 'python'))
import bench  # noqa: E402  复用固定题集

TMP = os.path.join(tempfile.gettempdir(), "nebula-cliff-sweep")
MIND = os.path.join(TMP, "memory")


def prep():
    if os.path.isdir(TMP):
        shutil.rmtree(TMP, ignore_errors=True)
    os.makedirs(MIND, exist_ok=True)
    for name in os.listdir(REAL):
        if name.startswith("backup") or ".bak" in name:
            continue
        src = os.path.join(REAL, name)
        if os.path.isfile(src):
            shutil.copy2(src, os.path.join(MIND, name))


def one(q):
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1",
               NEBULA_MIND=MIND, NEBULA_CLIFF="0", NEBULA_MOOD_FIX="calm=1.0")
    out = subprocess.run([sys.executable, "-X", "utf8", XIN, "recall", q, "--n", "9", "--json"],
                         cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
                         errors="replace", env=env, timeout=180)
    txt = out.stdout or ""
    i = txt.find('{"query"')
    try:
        return json.loads(txt[i:] if i >= 0 else (txt.strip() or "{}")).get("rows") or []
    except Exception:
        print("  解析失败：", (txt or out.stderr)[-160:].replace("\n", " "), flush=True)
        return []


def rank_of(rows, gold, k):
    for i, r in enumerate(rows[:k], 1):
        if gold in (r.get("text") or ""):
            return i
    return 0


def main():
    prep()
    qs = bench.QUERIES + bench.HOLDOUT
    data = []
    for n, (q, gold, note) in enumerate(qs, 1):
        rows = one(q)
        data.append({"q": q, "gold": gold, "rows": rows})
        print("[%02d/%02d] %-24s %d 条" % (n, len(qs), q, len(rows)), flush=True)
    with open(os.path.join(TMP, "scores.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)

    print("\ncliff | 平均条数 | 前5命中(22) | MRR(22) | 留出前5(12) | 金句被截 | 因断崖丢掉的真命中")
    print("-" * 92)
    for cliff in (0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90, 0.95):
        tot, hit5, rr, gold_cut, cnt = 0, 0, 0.0, 0, 0
        h_hit5, h_rr = 0, 0.0
        # 分主/留出统计
        for d in data:
            rows = d["rows"]
            if not rows:
                continue
            top = float(rows[0].get("score") or 0)
            kept = []
            for i, r in enumerate(rows):
                if i >= 3 and float(r.get("score") or 0) < top * cliff:
                    break
                kept.append(r)
            rk = rank_of(kept, d["gold"], 5)
            full_rk = rank_of(rows, d["gold"], 9)
            if full_rk and not rk:
                gold_cut += 1
            is_main = any(q == d["q"] for q, g, n in bench.QUERIES)
            if is_main:
                if rk:
                    hit5 += 1
                    rr += 1.0 / rk
            else:
                if rk:
                    h_hit5 += 1
                    h_rr += 1.0 / rk
            tot += len(kept)
        nq = len([d for d in data if d["rows"]])
        print("%.2f  | %7.2f | %7.1f%% | %6.3f | %7.1f%% | %5d | %d"
              % (cliff, tot / nq, 100.0 * hit5 / len(bench.QUERIES), rr / len(bench.QUERIES),
                 100.0 * h_hit5 / len(bench.HOLDOUT), gold_cut, gold_cut))
    print("\n（原始带分榜在 %s）" % os.path.join(TMP, "scores.json"))


if __name__ == "__main__":
    main()
