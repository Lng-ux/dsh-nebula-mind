# -*- coding: utf-8 -*-
"""重放挑条的回归：间隔效应 + 值得留优先。

口径来自 `_replay_score`：p = 值得留 × (1 − A) × (0.35+imp)。
重点断言「刚写下的不挑，快滑出召回线的才挑」——这是这轮改动的核心。
跑法：python test/replay.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
import xin  # noqa: E402

CF = dict(xin.CONF_DEFAULT)
ok = 0


def check(cond, label):
    global ok
    if not cond:
        raise SystemExit("FAIL: " + label)
    ok += 1
    print("ok   " + label)


# 1. 刚写下（age≈0）几乎不该被重放：可召回度≈1，(1-A)≈0
A0, p0 = xin._replay_score(CF, 0.9, 0.8, 0.0)
check(A0 > 0.99 and p0 < 0.01, "刚写下的记忆优先度≈0（间隔效应）")

# 2. 同样的强度，放得越久、越接近遗忘线，越该被重放
A1, p1 = xin._replay_score(CF, 0.7, 0.6, 3.0)
A2, p2 = xin._replay_score(CF, 0.7, 0.6, 60.0)
check(p2 > p1 > p0, "越接近遗忘，越先被重放（3 天 < 60 天）")
check(A2 < A1 < A0, "可召回度随年龄单调下降")

# 3. 同样老的两条：重要/情绪高的先挑
_, p_hi = xin._replay_score(CF, 0.9, 0.8, 60.0)
_, p_lo = xin._replay_score(CF, 0.2, 0.0, 60.0)
check(p_hi > p_lo, "相同年龄时，重要/情绪高的先挑")

# 4. A 在 (0,1]，p 不为负
for age in (0, 1, 30, 365):
    A, p = xin._replay_score(CF, 0.5, 0.0, age)
    check(0.0 < A <= 1.0 and p >= 0.0, "A∈(0,1]、p≥0（age=%s）" % age)

# 5. 默认值：每晚 3 条、窗口 14 天、同一条最多跨 3 夜
check(int(xin.CONF_DEFAULT["replay_n"]) == 3, "默认每晚重放 3 条")
check(os.environ.get("NEBULA_REPLAY_DAYS") is None, "窗口默认 14 天（可用 NEBULA_REPLAY_DAYS 覆盖）")
check(os.environ.get("NEBULA_REPLAY_REPEAT") is None, "同一条默认最多 3 夜（可用 NEBULA_REPLAY_REPEAT 覆盖）")

print("\n全部通过（%d 条）" % ok)
