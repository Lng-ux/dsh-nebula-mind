# -*- coding: utf-8 -*-
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(HERE)
XIN = os.path.join(PLUGIN, "python", "xin.py")
PY = sys.executable

tmp = tempfile.mkdtemp(prefix="nebula-nosup-")
env = dict(os.environ, NEBULA_MIND=tmp, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
passed = 0


def ok(cond, label):
    global passed
    if not cond:
        raise SystemExit("FAIL: " + label)
    passed += 1
    print("ok   " + label)


def run(*args):
    out = subprocess.run([PY, "-X", "utf8", XIN, *args], capture_output=True, env=env, timeout=240)
    return out.stdout.decode("utf-8", "ignore").strip()


# 两条「同一版本又发了一次版」——正常写入会被判「取代」；带 --no-supersede 必须并存
run("add", "星图 1.3.0 发版了，提交 dbc6810，npm 和 GitHub Release 都更新了", "--via", "我自己想的")
out = run("add", "星图 1.3.0 又发了一次版，提交 dbc6810，这次补了 README", "--via", "我自己想的",
          "--no-supersede")
ok(out and not out.startswith("失败"), "带 --no-supersede 也能写进去")
ok("取代" not in out, "没有打「取代」")

rows = [json.loads(l) for l in open(os.path.join(tmp, "notes.jsonl"), encoding="utf-8") if l.strip()]
ok(len(rows) == 2, "两条都在账本里")
ok(all(r.get("superseded_by") is None for r in rows), "谁也没被标成被取代")

print("\n全部通过（%d 条）" % passed)
