# -*- coding: utf-8 -*-
"""HPA 负反馈的回归：连击时皮质醇峰值要被压下来。

用临时状态跑，不碰真实 mood-state。跑法：python test/hpa.py
"""
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "python"))
os.environ["NEBULA_MOOD_STATE"] = os.path.join(tempfile.mkdtemp(prefix="hpa_test_"), "mood-state.json")

import mood_engine as ME  # noqa: E402


def fire(dv, gap_min, n, seed_cort=50.0, seed_fb=0.0):
    st = ME._load()
    st["hormones"]["cortisol"] = seed_cort
    st["_cort_target"] = seed_cort
    st["_cort_lag"] = seed_cort
    st["_hpa_fb"] = seed_fb
    st["_horm_ph"] = {}
    st["at"] = ME._now_ms()
    base = ME._now_ms() / 60000.0
    peak = 0.0
    for i in range(n):
        st = ME.tick(st, now_min=base + i * gap_min)
        ME._horm_add(st, "cortisol", dv)
        peak = max(peak, float(st["hormones"]["cortisol"]))
    return peak


ok = 0


def check(cond, label):
    global ok
    if not cond:
        raise SystemExit("FAIL: " + label)
    ok += 1
    print("ok   " + label)


orig = ME._hpa_f
peak_new = fire(16, 1, 12)
ME._hpa_f = lambda st: 1.0
peak_old = fire(16, 1, 12)
ME._hpa_f = orig

check(peak_new < peak_old, "连击时峰值被压下来（%0.1f < %0.1f）" % (peak_new, peak_old))
check(peak_new < 90, "连击 12 次不会顶穿 90（%0.1f）" % peak_new)

# 高压中再连击：起点 78，带慢负荷
p_new = fire(16, 5, 8, seed_cort=78, seed_fb=0.5)
ME._hpa_f = lambda st: 1.0
p_old = fire(16, 5, 8, seed_cort=78, seed_fb=0.5)
ME._hpa_f = orig
check(p_new < p_old, "高压中连击也被压（%0.1f < %0.1f）" % (p_new, p_old))

# 慢负荷会积累，但会往下降
st = ME._load()
st["_hpa_fb"] = 0.0
st["hormones"]["cortisol"] = 90.0
st["at"] = ME._now_ms() - 10 * 60 * 1000     # 十分钟前
st2 = ME.tick(st)
check(st2["_hpa_fb"] > 0, "皮质醇高时慢负荷会积累")

print("\n全部通过（%d 条）" % ok)
