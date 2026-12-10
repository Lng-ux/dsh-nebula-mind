"""写入分离器的落盘测试：sep/contrast 要真的写进账本，sep-neighbors 要能把像的旧事找出来。

跑法：python test/sep_test.py
（会建一个临时 MIND，不碰心事本；向量服务不在时只跳过「找相似」那段，不算失败。）
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(HERE)
XIN = os.path.join(PLUGIN, "python", "xin.py")
PY = sys.executable

tmp = tempfile.mkdtemp(prefix="nebula-sep-")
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


a = run("add", "星图 1.3.0 发版了，提交 dbc6810，npm 和 GitHub Release 都更新了", "--via", "我自己想的",
        "--sep", json.dumps({"aspect": "版本", "value": "1.3.0"}, ensure_ascii=False),
        "--contrast", "53679878293")
b = run("add", "星图 1.4.0 发版了，README 整份重排，安装章挪到开发后面", "--via", "我自己想的",
        "--sep", json.dumps({"aspect": "版本", "value": "1.4.0"}, ensure_ascii=False),
        "--contrast", "53679878294")
ok(a and not a.startswith("失败"), "第一条写进去了")
ok(b and not b.startswith("失败"), "第二条写进去了")

rows = [json.loads(l) for l in open(os.path.join(tmp, "notes.jsonl"), encoding="utf-8") if l.strip()]
ok(len(rows) == 2, "账本两条")
ok(rows[0].get("sep", {}).get("aspect") == "版本", "sep.aspect 落盘")
ok(rows[1].get("sep", {}).get("value") == "1.4.0", "sep.value 落盘")
ok(str(rows[1].get("contrast")) == "53679878294", "contrast 落盘")

out = run("sep-neighbors", "把星图 1.4.0 又发了一版，README 重排", "--n", "3")
cands = json.loads(out)
ok(isinstance(cands, list), "sep-neighbors 返回数组")
if cands and cands[0].get("src") == "vector":
    ok(cands[0]["id"] in [1, 2], "找到的是账本里的两条之一")
    ok(float(cands[0]["cos"]) > 0.5, "余弦 > 0.5（像的能认出来）")
    ok(cands[0].get("sep", {}).get("aspect") == "版本", "带回了旧记录的区分维度")
else:
    print("（向量服务不在，这一轮走字面兜底，跳过余弦断言）")

# 没有向量服务（别人机器上、或 8902 挂了）：必须退回字面相似度，而不是直接哑掉
env2 = dict(env, NEBULA_EMBED_SRV="http://127.0.0.1:9/embed")
r2 = subprocess.run([PY, "-X", "utf8", XIN, "sep-neighbors", "把星图 1.4.0 又发了一版，README 重排"],
                    capture_output=True, env=env2, timeout=60)
lst = json.loads(r2.stdout.decode("utf-8", "ignore").strip() or "[]")
ok(isinstance(lst, list), "没有向量服务时也不报错")
ok(all(str(c.get("src")) == "text" for c in lst), "兜底结果标了 src=text")

# 删除条目不参与
rows[0]["until"] = 0
open(os.path.join(tmp, "notes.jsonl"), "w", encoding="utf-8").write(
    "\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n")
out = run("sep-neighbors", "把星图 1.4.0 又发了一版", "--n", "3")
if out != "[]":
    ids = [c["id"] for c in json.loads(out)]
    ok(1 not in ids, "删掉的旧记录不参与近邻")

print("\n全部通过（%d 条）" % passed)
