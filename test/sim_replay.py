"""夜间优先重放的模拟测评（v2）：用真实曲线，不碰真实账本。

问的是两件事：
  1. 现在这版（只挑最近 30 小时、每条最多被抬一次）到底有没有用？
  2. 如果让它像人脑那样「连着几夜重复激活」，把窗口放宽、给同一条几次机会，
     值不值（抬到需要的记忆、少抬噪音），每夜挑几条最合适？

跑法：python test/sim_replay.py

指标（都取 5 个随机种子平均）：
  A_need   高重要/高情绪的那批，第 14 天还有多容易被想起来
  A_noise  低信号的那批被顺手抬了多少（抬多了=养噪音）
  新增S    这 14 天里 S 一共涨了多少（写盘/膨胀成本）
"""
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'python'))
import xin as X  # noqa: E402

CF = dict(X.CONF_DEFAULT)
DAYS = 60
N = 240


def retr(imp, e, S, age):
    H = CF["half_base"] * (1 + CF["half_imp"] * imp) * (1 + CF["half_emo"] * e) * S
    return (1.0 + max(0.0, age) / max(0.1, H / 3.0)) ** -0.5


def make_items(n, rng):
    items = []
    for i in range(n):
        born = rng.uniform(0, DAYS)
        imp = 0.9 if rng.random() < 0.15 else min(1.0, rng.betavariate(2, 5))
        e = rng.uniform(0.2, 1.0) if rng.random() < 0.4 else 0.0
        items.append({"id": i, "born": born, "imp": imp, "e": e, "S": 1.0, "rp": 0})
    return items


def priority(it, age_days):
    rec = 1.0 / (1.0 + age_days / 0.5)
    return rec * (0.4 + 0.8 * it["imp"] + 0.6 * it["e"])


def simulate(seed, K, window_days, cap, lam=1.0):
    rng = random.Random(seed)
    pool = make_items(N, rng)
    s0 = sum(it["S"] for it in pool)
    for day in range(1, DAYS + 1):
        # 白天自然想起 2 条（按重要度加权，模拟真实点开）
        for _ in range(2):
            w = [0.2 + it["imp"] for it in pool]
            it = rng.choices(pool, weights=w, k=1)[0]
            S1, _ = X._stab_next(CF, it["imp"], it["e"], it["S"], day - it["born"])
            it["S"] += lam * (S1 - it["S"])
        # 夜间重放
        if window_days < 0:   # 负值 = 「按遗忘曲线挑」：不看年龄，挑快忘了且值得留的
            cand = [it for it in pool if it["rp"] < cap] if cap else list(pool)
            cand.sort(key=lambda it: -((0.4 + 0.8 * it["imp"] + 0.6 * it["e"])
                                       * (1.0 - retr(it["imp"], it["e"], it["S"], day - it["born"]))
                                       * (0.35 + it["imp"])))
        else:
            cand = [it for it in pool if day - it["born"] <= window_days
                    and (cap <= 0 or it["rp"] < cap)]
            cand.sort(key=lambda it: -priority(it, day - it["born"]))
        for it in cand[:K]:
            S1, _ = X._stab_next(CF, it["imp"], it["e"], it["S"], day - it["born"])
            it["S"] += lam * (S1 - it["S"])
            it["rp"] += 1
    need, noise = [], []
    for it in pool:
        age = DAYS - it["born"]
        a = retr(it["imp"], it["e"], it["S"], age)
        (need if (it["imp"] >= 0.7 or it["e"] >= 0.5) else noise).append(a)
    dS = sum(it["S"] for it in pool) - s0
    return sum(need) / len(need), sum(noise) / len(noise), dS


def main():
    seeds = range(5)
    print("模拟：%d 天、%d 条记忆、每夜 5 个种子平均" % (DAYS, N))
    print("%-34s %-8s %-8s %-8s" % ("方案", "A_need", "A_noise", "新增S"))
    base = None
    cases = [("不重放", 0, 0, 0),
             ("现版：窗30h、每条1次、K=3", 3, 1.25, 1),
             ("遗忘曲线、每条最多3次、K=3", 3, -1, 3),
             ("遗忘曲线、每条最多2次、K=5", 5, -1, 2),
             ("遗忘曲线、每条最多3次、K=5", 5, -1, 3),
             ("遗忘曲线、每条最多3次、K=8", 8, -1, 3)]
    for name, K, win, cap in cases:
        r = [simulate(sd, K, win, cap) for sd in seeds]
        a = sum(x[0] for x in r) / len(r)
        n = sum(x[1] for x in r) / len(r)
        d = sum(x[2] for x in r) / len(r)
        if base is None:
            base = a
        print("%-34s %-8.4f %-8.4f %-8.1f  (need %+0.4f)" % (name, a, n, d, a - base))


if __name__ == '__main__':
    main()
