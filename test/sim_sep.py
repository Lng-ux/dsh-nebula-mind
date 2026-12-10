"""给「写入时的分离」定阈值：用模拟对子量余弦，看哪一档的门槛既能放过「像但不同」，
又不把无关的旧事全叫一遍模型。

跑法：python test/sim_sep.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "python"))
import xin as X  # noqa: E402

# (旧事, 新事, 类型) —— distinct 是「像但不同」，same 是「同一件事换说法」，unrelated 是无关
PAIRS = [
    ("星图 1.3.0 发版了，提交 dbc6810，npm 和 GitHub Release 都更新了",
     "星图 1.4.0 发版了，提交 a1b2c3d，npm 和 GitHub Release 都更新了", "distinct"),
    ("他把 1.2.0 的 README 整份重排，安装章挪到开发后面",
     "他把 1.3.0 的 README 整份重排，安装章挪到开发后面", "distinct"),
    ("他说明天要早起上早课，六点半就得起",
     "他说明天要早起赶车，六点半就得起", "distinct"),
    ("妹妹下周来住三天，住次卧",
     "表妹下周来住三天，住次卧", "distinct"),
    ("上下文墓碑的提醒改成按新增量走，不再每轮都弹",
     "星图的提醒改成按新增量走，不再每轮都弹", "distinct"),
    ("晚上在食堂碰见李静，聊了会儿社团的事",
     "晚上在图书馆碰见李静，聊了会儿社团的事", "distinct"),
    ("他喜欢蓝白渐变的头发",
     "他喜欢蓝白渐变的头发，觉得像海水", "same"),
    ("周末要复习线性代数",
     "周末得把线性代数复习一下", "same"),
    ("今天食堂的糖醋里脊好吃",
     "写插件写到凌晨两点", "unrelated"),
    ("宿舍晚上十一点断电",
     "明天上午考英语四级", "unrelated"),
]


def cos(a, b):
    va = X._sep_query_vector(a)
    vb = X._sep_query_vector(b)
    if not va or not vb:
        return None
    return round(sum(x * y for x, y in zip(va, vb)), 3)


def main():
    rows = []
    for old, new, kind in PAIRS:
        c = cos(old, new)
        if c is None:
            print("向量服务不在，跳过（这个模拟需要 8902 常驻）")
            return
        rows.append((kind, c, old[:18], new[:18]))
    rows.sort(key=lambda r: -r[1])
    for kind, c, a, b in rows:
        print("%-9s %.3f  %s / %s" % (kind, c, a, b))

    d = [c for k, c, _, _ in rows if k == "distinct"]
    s = [c for k, c, _, _ in rows if k == "same"]
    u = [c for k, c, _, _ in rows if k == "unrelated"]
    print("\ndistinct 最小 %.3f 中位 %.3f" % (min(d), sorted(d)[len(d) // 2]))
    print("same 最小 %.3f" % min(s))
    print("unrelated 最大 %.3f" % max(u))
    lo = max(u) + 0.03
    hi = min(d) - 0.02
    print("\n建议门槛区间：%.3f ~ %.3f" % (lo, hi))
    for gate in (0.62, 0.66, 0.68, 0.70, 0.72):
        hit = sum(1 for c in d if c >= gate)
        false_hit = sum(1 for c in u if c >= gate)
        print("gate=%.2f  distinct 触发 %d/%d，无关误触发 %d/%d" % (gate, hit, len(d), false_hit, len(u)))


if __name__ == "__main__":
    main()
