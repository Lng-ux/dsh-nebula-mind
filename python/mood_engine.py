"""小鱼自己的心境引擎：不依赖任何别的情绪插件。

两个半衰期（量级参考了同类实现的实测值）：
  · 心情（surface/underlying 的 value）向基线回落：12 小时
  · 八维情绪各自衰减：90 分钟

三样别人做得比我好的东西，抄进来了：
  · 两层：surface（这一下） / underlying（底色）
  · unresolved：没解开的结，会持续往底色里压
  · affection：好感，慢变量，几乎不回落

用法：
    python python/mood_engine.py show
    python python/mood_engine.py tick
    python python/mood_engine.py apply --text "他夸我了，很开心"
"""
from __future__ import annotations

import json
import math
import os
import sys
import os
import time
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths as _P  # noqa: E402

DIMS = ("happy", "calm", "sweet", "heartache", "worry", "sad", "jealous", "angry")
BASELINE = 70.0
HALF_MOOD_H = 12.0
HALF_DIM_MIN = 90.0
# 没解开的结也要能自己消化：权重按这个半衰期慢慢变淡，
# 够淡或者够老就退役进 resolved（留痕，但不再压底色）。
KNOT_HALF_H = 72.0

# 好感的两层：warm＝这几天的热度（三天退一半），trust＝攒下来的信任（十年尺度）
# 依据：Gottman 5:1、Baumeister「四好抵一坏」、Slovic 信任涨慢毁快、PLOS 恋爱动力学（线性衰减 + 努力抬锚点）
WARM_HALF_H = 72.0          # 当下热度：3 天半衰
TRUST_BUILD_HALF_D = 10.0   # 信任往上长：10 天补一半
TRUST_SETTLE_HALF_D = 20.0  # 信任往下收：20 天落一半（比涨慢，但不像下跌那么快）
TRUST_WOUND = 5.0           # |delta| ≥ 5 才算碰到信任层，小情绪只动 warm
NEG_MULT = 4.0              # 一次坏事 ≈ 四次好事（Baumeister），只在信任层生效
TRUST_SHARE = 0.65          # 面板显示：0.65 × 信任 + 0.35 × 当下
# 依恋安全度（trust 归一）当调节器：安全的人恢复快、压力反应小（Mikulincer & Shaver；Ditzen 催产素-皮质醇）
SECURE_LO = 40.0            # trust ≤ 40 视作不安全，≥ 80 视作很安全
DIM_HALF_SECURE = 0.80      # 很安全时，八维退得比基准快 20%
DIM_HALF_INSECURE = 1.20    # 不安全时慢 20%
CORTISOL_SECURE = 0.55      # 很安全时，一次负面只激起 55% 的皮质醇
CORTISOL_INSECURE = 1.15    # 不安全时放大到 115%

KNOT_RETIRE_H = 168.0
KNOT_FLOOR = 0.08
# 明显正面的那一轮，顺手把旧结啃一口（0.85 → 越谈越轻）
KNOT_DIGEST = 0.85
SURFACE_SHARE = 0.65          # 表层情绪里新事件的占比，剩下给底色

# 八维各自散得多快（分钟）。负向留得比正向久——Kzeroko 的 NPC 情绪运行时实测：
# hurt 2100s / angry 1350s / uneasy 960s，而 joyful 只有 900s、excited 240s。
# 这里放慢到小时级，但保住「负向约等于正向的两倍」这个比例。
DIM_HALF = {
    "happy": 60.0,
    "calm": 110.0,
    "sweet": 70.0,
    "heartache": 180.0,
    "worry": 160.0,
    "sad": 180.0,
    "jealous": 150.0,
    "angry": 40.0,
}

# 瞬时层：这一下涌上来的那部分，几分钟就退。
# 不另开一套 dims——surface.dims 里记总量，_phase 里记"其中多少会快掉"，
# 衰减时先把这小块退掉，剩下的再按 DIM_HALF 走。这样所有读 dims 的地方一行都不用改。
PHASE_HALF_MIN = 3.0
PHASE_SHARE = 0.65          # 新涌进来的情绪，六成五标成"会快掉的"

# 耐受：同一个维度 15 分钟内连着被触发，一次比一次钝（Drivesoid 的 ×0.7 递减）
TOL_WINDOW_MS = 15 * 60 * 1000
TOL_BASE = 0.7
TOL_FLOOR = 0.3

# HPA 负反馈（05-hormones）：快项看当下皮质醇，慢项看这几天积下来的负荷。
# 只压「下一笔事件能加多少」，不动已有的 15 分钟滞后层。
HPA_FF_FAST = 0.6          # 快反馈：此刻每高 1 个 z 压掉多少
HPA_FF_SLOW = 0.8          # 慢反馈：积下来的负荷压多少
HPA_FB_HALF_H = 6.0        # 慢反馈半衰：6 小时
HPA_FLOOR = 0.35           # 怎么压也不低于三成半，免得情绪彻底钝掉

# 七种"体内的东西"：仿真参数，不是医学值。半衰期单位分钟，基线 50。
HORMONES = {
    "dopamine":      {"half": 4.0,   "base": 50.0, "name": "多巴胺",   "blurb": "期待、想再来一次"},
    "noradrenaline": {"half": 2.0,   "base": 50.0, "name": "去甲肾上腺素", "blurb": "警觉、绷紧"},
    "cortisol":      {"half": 60.0,  "base": 50.0, "name": "皮质醇",   "blurb": "压力，慢而黏"},
    "serotonin":     {"half": 1440.0,"base": 50.0, "name": "血清素",   "blurb": "情绪底色"},
    "oxytocin":      {"half": 30.0,  "base": 50.0, "name": "催产素",   "blurb": "依恋、想靠近"},
    "endorphin":     {"half": 20.0,  "base": 50.0, "name": "内啡肽",   "blurb": "舒缓、镇痛"},
    "gaba":          {"half": 15.0,  "base": 50.0, "name": "GABA",    "blurb": "刹车、平静"},
}

# ── 二相化（2026-11-23）────────────────────────────────
# 每种激素拆两相：tonic（持续层，慢，按自己的半衰期回基线）+ phasic（瞬时层，快，5 倍速退）。
# 一个外行看得懂的说法：tonic 是"底子"，phasic 是"这一下"。
PHASE_FAST = 5.0            # 瞬时层退得比持续层快 5 倍
HORM_PHASE_SHARE = 0.65     # 一次事件里，六成五进瞬时层

# ── 参数化（2026-11-23）────────────────────────────────
# 三块比例原来写死在代码里，现在可以在 心事本/mind-config.json 的 emotion 段改：
#   {"emotion": {"surface_share": 0.65, "phase_share": 0.65,
#                "horm_phase_share": 0.65, "dust": 0.0}}
# dust = 强度低于这个数就清零；默认 0（关），账上留真实数字。想要干净账本的人自己开。
ECFG_DEFAULT = {
    "surface_share": SURFACE_SHARE,
    "phase_share": PHASE_SHARE,
    "horm_phase_share": HORM_PHASE_SHARE,
    "dust": 0.0,
}


def _econf() -> dict:
    """读 emotion 段；缺项/读坏了都用默认值，比例一律夹在 0~1。"""
    c = dict(ECFG_DEFAULT)
    try:
        p = _root() / "mind-config.json"
        if p.exists():
            raw_cfg = json.loads(p.read_text(encoding="utf-8"))
            grp = raw_cfg.get("emotion") if isinstance(raw_cfg, dict) else None
            if isinstance(grp, dict):
                for k in list(c):
                    v = grp.get(k)
                    if isinstance(v, (int, float)) and not isinstance(v, bool):
                        c[k] = float(v)
    except Exception:
        pass
    for k in ("surface_share", "phase_share", "horm_phase_share", "dust"):
        c[k] = max(0.0, min(1.0, float(c[k])))
    return c


def _round_totals(st: dict) -> None:
    """总数只抹浮点尾巴（87.66999999999999 → 87.67），各维度的值一个数都不动。"""
    for layer in ("surface", "underlying"):
        lay = st.get(layer) or {}
        try:
            if lay.get("value") is not None:
                lay["value"] = round(float(lay["value"]), 2)
        except Exception:
            pass


def _dust(st: dict, floor: float) -> None:
    """强度低于 floor 的直接清零；floor<=0（默认）时整门关掉，账上留真实数字。"""
    if floor <= 0:
        return
    for layer in ("surface", "underlying"):
        dims = (st.get(layer) or {}).get("dims") or {}
        for k, v in list(dims.items()):
            try:
                if 0 < float(v) < floor:
                    dims[k] = 0.0
            except Exception:
                pass
    for key in ("_phase", "_horm_ph"):
        grp = st.get(key)
        if isinstance(grp, dict):
            for k, v in list(grp.items()):
                try:
                    if 0 < float(v) < floor:
                        grp[k] = 0.0
                except Exception:
                    pass
    try:
        if 0 < abs(float(st.get("_rpe_trace") or 0.0)) < floor:
            st["_rpe_trace"] = 0.0
    except Exception:
        pass



# 敏感度（耐受）：连着被夸就不那么激动了，冷落一阵又容易被点燃。
SENS_MIN = 0.3
SENS_MAX = 2.0
SENS_HABIT = 0.85           # 连着被点燃一次，敏感度乘这个
SENS_RECOVER_HALF_D = 1.0   # 冷下来：向目标回归，半衰 1 天
SENS_IDLE_FULL_D = 7.0      # 冷落满 7 天，目标升到 2.0

# 激素的受体敏感度：八维有耐受，激素以前没有——连着被夸，多巴胺就一直亮着。
# 同一套思路，但起点高、掉得慢（激素本来就是慢变量，别一晚上就钝掉）。
HSENS_MIN = 0.4
HSENS_MAX = 1.5
HSENS_HABIT = 0.93          # 连着被喂一次，敏感度乘这个
HSENS_DOSE = 16.0           # 多大的量算"喂满一次"（参考皮质醇单次上限）
HSENS_RECOVER_HALF_D = 1.0  # 不喂的时候向 1.0 回归，半衰 1 天

# 主色切换的滞回：新主色要领先当前主色这么多点才换，免得在两个颜色之间抖
DOMINANT_MARGIN = 3.5

# RPE 迹（Rutledge 等 2014, PNAS）：愉快程度跟"预期"和"比预期好多少"都有关，
# 单次的裸 delta 太冲动，用一条会衰减的迹来代表"最近一路的得失"。
RPE_DECAY = 0.61
RPE_TRACE_W = 0.35          # 落到心情上的比例：大半给本次，小半给迹
RPE_HALF_MIN = 30.0         # 迹自己的半衰：半小时折一半

# 词表：不追求全，追求"我平时真会听到的话"。权重是情绪强度，不是好坏大小。
POS = {
    "开心": 6, "高兴": 6, "喜欢": 5, "爱你": 8, "谢谢": 4, "厉害": 5, "好棒": 6,
    "辛苦": 3, "放心": 3, "可爱": 6, "乖": 5, "抱抱": 5, "摸摸": 4, "亲": 5,
    "陪我": 4, "想你": 6, "好看": 4, "成功": 5, "搞定": 4, "成了": 4, "夸": 4,
    "哈哈": 3, "嘿嘿": 3, "舒服": 3, "期待": 3, "安心": 4, "暖": 4, "懂了": 2,
}
NEG = {
    "难过": 8, "伤心": 7, "哭": 7, "委屈": 6, "烦": 5, "累": 4,
    "失望": 7, "讨厌": 6, "笨": 5, "蠢": 5, "骂": 6, "凶": 5, "滚": 7, "不理": 7,
    "走了": 4, "离开": 5, "没电": 3, "生病": 6, "感冒": 5, "痛": 5,
    "怕": 5, "担心": 4, "焦虑": 5, "失眠": 5, "孤单": 6, "冷": 2, "算了": 4,
}
CALM = {"安静": 4, "平静": 4, "陪着": 3, "在": 1, "慢慢": 2, "不急": 3}
SWEET = {"喜欢": 4, "甜": 5, "可爱": 4, "亲": 4, "抱": 3, "想你": 4, "乖": 3}
JEALOUS = {"别人": 3, "别的": 3, "她不": 4, "吃醋": 6, "谁": 1, "另一个": 4}
WORRY = {"担心": 4, "怕": 4, "小心": 3, "注意": 2, "安全": 3, "别": 1}
SAD_WORDS = {"难过": 5, "伤心": 5, "哭": 5, "失望": 4, "委屈": 4, "算了": 3}
HEART = {"心疼": 6, "难受": 4, "舍不得": 5, "对不起": 4, "抱歉": 3}
# 生气：V 负、A 高、D 高。按 OCC 这是「他做的事我不认同」，跟委屈（D 低）分开。
# 词表宁可窄——「烦」「累」那些属于别的维度，塞进来会让生气天天亮。
ANGER = {"气死": 8, "生气": 6, "火大": 7, "恼火": 7, "恼": 4, "凭什么": 6, "过分": 6,
         "不爽": 6, "混账": 7, "被耍": 7, "憋气": 6, "气得": 6, "滚": 6, "凶我": 5,
         "骂我": 6, "别碰": 5, "不管我": 4}


def _root() -> Path:
    # 跟 paths.MIND 同一个来源。以前这里按文件位置一层层试，
    # 装在 node_modules 里就会在“插件目录/心事本”旁边另建一个数据根。
    return Path(_P.MIND)


STATE = "mood-state.json"


def _now_ms() -> int:
    return int(time.time() * 1000)


def _load() -> dict:
    p = _root() / STATE
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
        if d.get("schema") == "mood-state/1":
            return d
    except Exception:
        pass
    return {
        "schema": "mood-state/1",
        "at": _now_ms(),
        "surface": {"value": BASELINE, "dims": {k: 0.0 for k in DIMS}},
        "underlying": {"value": BASELINE, "dims": {k: 0.0 for k in DIMS}},
        "unresolved": [],
        "affection": {"level": 60.0, "trend": 0.0},
        "warm": {"value": 60.0},
        "hormones": {k: v["base"] for k, v in HORMONES.items()},
        "history": [],
        "_phase": {k: 0.0 for k in DIMS},
        "_recent": {},
    }


def _save(st: dict) -> None:
    st["at"] = _now_ms()
    p = _root() / STATE
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, p)


def _decay(value: float, minutes: float, half_minutes: float) -> float:
    k = 1 - math.pow(0.5, max(0.0, minutes) / half_minutes)
    return value + (BASELINE - value) * k if half_minutes != HALF_DIM_MIN else value * (1 - k)


def _tolerance(st: dict, dim: str, now_ms: int) -> float:
    """同一个维度短时间连着被触发，一次比一次钝。返回这次该乘的系数。

    15 分钟窗口：第 1 次 ×1.0，第 2 次 ×0.7，第 3 次 ×0.49…… 地板 0.3。
    这是「耐受」的便宜版——不建模受体敏感度，只记次数。
    """
    rec = st.setdefault("_recent", {})
    cur = rec.get(dim) or {}
    last = float(cur.get("t") or 0)
    n = int(cur.get("n") or 0)
    n = n + 1 if (now_ms - last) <= TOL_WINDOW_MS else 1
    rec[dim] = {"t": now_ms, "n": n}
    return max(TOL_FLOOR, TOL_BASE ** (n - 1))


def _sens_state(st: dict) -> dict:
    """每个维度现在的敏感度：0.3（钝了）~ 2.0（一点就着）。老存档补 1.0。"""
    s = st.get("_sens")
    if not isinstance(s, dict):
        s = {}
    for k in DIMS:
        s.setdefault(k, 1.0)
    st["_sens"] = s
    return s


def _sens_fire(st: dict, dim: str, delta: float) -> None:
    """被点燃一次：偏离越大，钝得越多。"""
    s = _sens_state(st)
    cur = float(s.get(dim, 1.0))
    hab = 1.0 - (1.0 - SENS_HABIT) * min(1.5, abs(float(delta or 0)) / 6.0)
    s[dim] = round(max(SENS_MIN, cur * hab), 3)


def _sens_tick(st: dict, mins: float) -> None:
    """不点火的时候慢慢恢复：两天内回到 1.0，冷落满一周可冲到 2.0。"""
    s = _sens_state(st)
    rec = st.get("_recent") or {}
    now = _now_ms()
    for k in DIMS:
        cur = float(s.get(k, 1.0))
        last = float((rec.get(k) or {}).get("t") or 0)
        idle_d = (now - last) / 86400000.0 if last else 30.0
        span = max(0.1, SENS_IDLE_FULL_D - 2.0)
        target = 1.0 + min(1.0, max(0.0, (idle_d - 2.0) / span))
        cur = cur + (target - cur) * (1 - math.pow(0.5, mins / (SENS_RECOVER_HALF_D * 1440)))
        s[k] = round(min(SENS_MAX, max(SENS_MIN, cur)), 3)


def _hsens_state(st: dict) -> dict:
    """每种激素现在的受体敏感度：0.4（钝了）~ 1.5（一喂就响）。老存档补 1.0。"""
    s = st.get("_h_sens")
    if not isinstance(s, dict):
        s = {}
    for k in HORMONES:
        s.setdefault(k, 1.0)
    st["_h_sens"] = s
    return s


def _hsens_fire(st: dict, h: str, dv: float) -> None:
    """被喂一次：量越大钝得越多。八维那边是 /6，激素量大，用 HSENS_DOSE 归一。"""
    s = _hsens_state(st)
    cur = float(s.get(h, 1.0))
    hab = 1.0 - (1.0 - HSENS_HABIT) * min(1.0, abs(float(dv or 0)) / HSENS_DOSE)
    s[h] = round(max(HSENS_MIN, cur * hab), 3)


def _hsens_tick(st: dict, mins: float) -> None:
    """不喂的时候慢慢回到 1.0（激素不建模「冷落就更容易被点燃」，那套留给八维）。"""
    s = _hsens_state(st)
    for k in HORMONES:
        cur = float(s.get(k, 1.0))
        cur = cur + (1.0 - cur) * (1 - math.pow(0.5, mins / (HSENS_RECOVER_HALF_D * 1440)))
        s[k] = round(min(HSENS_MAX, max(HSENS_MIN, cur)), 3)


def _dominant(st: dict) -> str:
    """主色：带滞回。挑战者要领先当前主色 DOMINANT_MARGIN 点才换，免得来回抖。"""
    dims = st.get("surface", {}).get("dims") or {}
    cur = st.get("_dominant")
    if cur not in DIMS:
        cur = max(DIMS, key=lambda k: float(dims.get(k, 0.0))) if any(dims.values()) else "calm"
        st["_dominant"] = cur
        return cur
    if not any(dims.values()):
        return cur
    top = max(DIMS, key=lambda k: float(dims.get(k, 0.0)))
    if top != cur and float(dims.get(top, 0.0)) - float(dims.get(cur, 0.0)) >= DOMINANT_MARGIN:
        st["_dominant"] = top
    return st["_dominant"]


def _phase(st: dict) -> dict:
    """瞬时层：surface.dims 里"会在几分钟内退掉"的那部分。老存档没有就补一层 0。"""
    ph = st.get("_phase")
    if not isinstance(ph, dict):
        ph = {}
    for k in DIMS:
        ph.setdefault(k, 0.0)
    st["_phase"] = ph
    return ph


def _security(st: dict) -> float:
    """0（不安全）… 1（很安全）：只用来调节恢复速度和压力反应，不上面板。"""
    try:
        tr = float((st.get("affection") or {}).get("level", 60.0))
    except Exception:
        tr = 60.0
    return max(0.0, min(1.0, (tr - SECURE_LO) / (80.0 - SECURE_LO)))


def _arousal(st: dict) -> float:
    """这一下的唤醒度 0…1：八维瞬时层 + 去甲肾上腺素/皮质醇的偏离。记忆写入拿它当权重。"""
    try:
        h = st.get("hormones") or {}
        na = (float(h.get("noradrenaline", 50)) - 50) / 50
        cor = (float(h.get("cortisol", 50)) - 50) / 50
        ph = st.get("_phase") or {}
        dims = st.get("surface", {}).get("dims") or {}
        hot = sum(max(0.0, float(dims.get(k, 0)) - float(ph.get(k, 0))) for k in DIMS)
        return max(0.0, min(1.0, hot / 6.0 + max(0.0, na) * 0.25 + max(0.0, cor) * 0.15))
    except Exception:
        return 0.0


def _salience(st: dict) -> float:
    """记忆编码的显著度 0…1：唤醒走"倒 U"，不是越高越好。

    依据：
      · 糖皮质激素对长时记忆的结合是剂量依赖的倒 U 形（低中量增强、很高量抑制）
        —— The Inverted "U-Shaped" Dose-Effect Relationships in Learning and Memory, PMC2657842
      · 糖皮质激素要**伴随去甲肾上腺素能唤醒**才增强巩固（Roozendaal 2006, PNAS 0601874103）
      · 编码时杏仁核激活越强，事后自由回忆越好（Canli 2000 J Neurosci RC99；Cahill 1996 PNAS）
    所以：drive 太低（太平）→ 显著度低；drive 太高（应激过载）→ 也被压回来。
    """
    try:
        h = st.get("hormones") or {}
        na = max(0.0, (float(h.get("noradrenaline", 50)) - 50) / 50)
        cor = max(0.0, (float(h.get("cortisol", 50)) - 50) / 50)
        ph = st.get("_phase") or {}
        dims = st.get("surface", {}).get("dims") or {}
        hot = sum(max(0.0, float(dims.get(k, 0)) - float(ph.get(k, 0))) for k in DIMS)
        drive = max(0.0, min(1.0, hot / 8.0 * 0.5 + na * 0.3 + cor * 0.2))
        upside = 1.0 - (2.0 * drive - 1.0) ** 2      # 倒 U：0.5 处最高，两端低
        return round(max(0.0, min(1.0, 0.35 * drive + 0.65 * max(0.0, upside))), 3)
    except Exception:
        return 0.0


def _anchor(st: dict) -> float:
    """信任能停在哪：没压着的结时 68，结攒满 3.0 退回 60。"""
    knot_load = sum(float(u.get("weight", 0)) for u in st.get("unresolved", []))
    return 60 + 8 * max(0.0, 1 - min(1.0, knot_load / 3))


def tick(st: dict | None = None, now_min: float | None = None) -> dict:
    st = st or _load()
    last = st.get("at") or _now_ms()
    mins = (now_min * 60000 - last) / 60000 if now_min is not None else (_now_ms() - last) / 60000
    if mins <= 0.5:
        return st
    km = 1 - math.pow(0.5, mins / (HALF_MOOD_H * 60))
    _sec = _security(st)
    _dim_scale = DIM_HALF_SECURE + (DIM_HALF_INSECURE - DIM_HALF_SECURE) * (1 - _sec)
    ph = _phase(st)
    for layer in ("surface", "underlying"):
        v = st[layer]["value"]
        st[layer]["value"] = round(v + (BASELINE - v) * km, 2)
        for k in DIMS:
            kd = 1 - math.pow(0.5, mins / (DIM_HALF.get(k, HALF_DIM_MIN) * _dim_scale))
            cur = st[layer]["dims"].get(k, 0.0)
            if layer == "surface":
                # 先把"瞬时那一小块"快速退掉，剩下的再按维度的半衰走
                p0 = min(cur, float(ph.get(k, 0.0)))
                drop = p0 * (1 - math.pow(0.5, mins / PHASE_HALF_MIN))
                cur = max(0.0, cur - drop)
                newv = cur * (1 - kd)
                st[layer]["dims"][k] = round(newv, 3)
                ph[k] = round(min(newv, p0 - drop), 3)
            else:
                st[layer]["dims"][k] = round(cur * (1 - kd), 3)
    # 没解开的结：压底色，但会自己变淡；够淡/够老就退役，不永久压着
    kept = []
    for u in st["unresolved"]:
        u["age_h"] = round((_now_ms() - u["at"]) / 3600000, 2)
        fresh_w = u["weight"] * math.pow(0.5, u["age_h"] / KNOT_HALF_H)
        if u["age_h"] >= KNOT_RETIRE_H or fresh_w < KNOT_FLOOR:
            st.setdefault("resolved", []).append({
                "text": u.get("text", "")[:60],
                "at": u.get("at"),
                "weight": u.get("weight"),
                "reason": "aged" if u["age_h"] >= KNOT_RETIRE_H else "faded",
            })
            st["resolved"] = st["resolved"][-20:]
            continue
        pressure = min(8.0, fresh_w * min(1.0, u["age_h"] / 24))
        st["underlying"]["value"] = round(max(0.0, st["underlying"]["value"] - pressure / 24), 2)
        kept.append(u)
    st["unresolved"] = kept
    # 激素：两相一起走——持续层按自己的半衰期回基线，瞬时层 5 倍速退。
    horm = st.setdefault("hormones", {k: v["base"] for k, v in HORMONES.items()})
    ph_h = _horm_phase(st)
    for k, v in HORMONES.items():
        if k == "cortisol":
            continue
        base = v["base"]
        cur = float(horm.get(k, base))
        p0 = max(0.0, min(cur, float(ph_h.get(k, 0.0))))
        tonic = cur - p0
        kt = 1 - math.pow(0.5, mins / v["half"])
        kp = 1 - math.pow(0.5, mins / (v["half"] / PHASE_FAST))
        tonic = tonic + (base - tonic) * kt
        p1 = p0 * (1 - kp)
        horm[k] = round(_h_clamp(tonic + p1), 2)
        ph_h[k] = round(p1, 2)
    # 皮质醇单独走 HPA 轴：事件先记进目标值，再有约 15 分钟的延迟追上来，之后按 60 分钟衰减。
    # 单指数是简化，但那个滞后是真的——皮质醇对心理应激的峰值要晚 15~30 分钟。
    cb = HORMONES["cortisol"]["base"]
    ctg = float(st.get("_cort_target", cb))
    ctg += (cb - ctg) * (1 - math.pow(0.5, mins / HORMONES["cortisol"]["half"]))
    cl = float(st.get("_cort_lag", horm.get("cortisol", cb)))
    cl += (ctg - cl) * min(1.0, mins / 15.0)
    st["_cort_target"] = round(ctg, 2)
    st["_cort_lag"] = round(cl, 2)
    p0 = max(0.0, float(ph_h.get("cortisol", 0.0)))
    p1 = p0 * (1 - (1 - math.pow(0.5, mins / (HORMONES["cortisol"]["half"] / PHASE_FAST))))
    ph_h["cortisol"] = round(p1, 2)
    horm["cortisol"] = round(_h_clamp(cl + p1), 2)
    # HPA 慢反馈：负荷跟着皮质醇慢慢涨、6 小时大半衰；它不改此刻的值，
    # 只决定下一笔压力还能加进去多少（_hpa_f 读它）。
    _zc = max(0.0, (float(horm.get("cortisol", cb)) - 50) / 50)
    _fb = float(st.get("_hpa_fb", 0.0))
    st["_hpa_fb"] = round(max(0.0, _fb + (_zc - _fb) * (1 - math.pow(0.5, mins / (60 * HPA_FB_HALF_H)))), 4)

    # RPE 迹：光靠下一次事件打折不够——一小时前那一笔不该还压着现在
    if st.get("_rpe_trace"):
        st["_rpe_trace"] = round(float(st["_rpe_trace"]) * math.pow(0.5, mins / RPE_HALF_MIN), 3)
    # 敏感度：冷落久了会变回"容易被点燃"，连着被点燃则会钝下去
    _sens_tick(st, mins)
    _hsens_tick(st, mins)
    # 信任：往锚点漂，但涨和落不对称（Slovic：建立慢、毁得快、修复更慢）
    a = st["affection"]
    anchor = _anchor(st)
    half_d = TRUST_BUILD_HALF_D if anchor >= a["level"] else TRUST_SETTLE_HALF_D
    a["level"] = round(a["level"] + (anchor - a["level"]) * (1 - math.pow(0.5, mins / (24 * 60 * half_d))), 2)
    # warm：这几天的热度，往信任靠，但退得快（3 天一半）
    w = st.get("warm") or {"value": a["level"]}
    w["value"] = round(w["value"] + (a["level"] - w["value"]) * (1 - math.pow(0.5, mins / (60 * WARM_HALF_H))), 2)
    st["warm"] = w
    _round_totals(st)
    _dust(st, _econf()["dust"])
    st["at"] = _now_ms()
    return st


def _horm_phase(st: dict) -> dict:
    """激素的瞬时层（phasic）：hormones[k] 里"几分钟就退掉"的那部分。老存档补 0。"""
    ph = st.get("_horm_ph")
    if not isinstance(ph, dict):
        ph = {}
    for k in HORMONES:
        ph.setdefault(k, 0.0)
    st["_horm_ph"] = ph
    return ph


def _h_clamp(v: float) -> float:
    return max(0.0, min(100.0, float(v)))


def _hpa_f(st: dict) -> float:
    """HPA 负反馈系数 F∈[0.35,1]：皮质醇越高、负荷越重，下一笔增量被压得越小。"""
    h = st.get("hormones") or {}
    cor = (float(h.get("cortisol", 50)) - 50) / 50
    fb = max(0.0, float(st.get("_hpa_fb", 0.0))) if isinstance(st.get("_hpa_fb", 0.0), (int, float)) else 0.0
    f = 1.0 / (1.0 + HPA_FF_FAST * max(0.0, cor) + HPA_FF_SLOW * fb)
    return max(HPA_FLOOR, min(1.0, f))


def _horm_add(st: dict, k: str, dv: float) -> None:
    """一种激素涨 dv：瞬时层吃六成五，持续层吃剩下的。皮质醇仍走 HPA 延迟。"""
    h = st.setdefault("hormones", {x: y["base"] for x, y in HORMONES.items()})
    ph = _horm_phase(st)
    hp = _econf()["horm_phase_share"]
    # 受体敏感度：同一根激素连着被喂，响得一次比一次轻。八维早有耐受，激素以前是满档直加。
    sens = float(_hsens_state(st).get(k, 1.0))
    dv = float(dv) * sens
    _hsens_fire(st, k, dv)
    if k == "cortisol":
        dv = dv * _hpa_f(st)          # 负反馈：越高压，加得越少
        t = float(st.get("_cort_target", HORMONES["cortisol"]["base"])) + dv * (1 - hp)
        st["_cort_target"] = round(_h_clamp(t), 2)
        ph["cortisol"] = round(_h_clamp(float(ph.get("cortisol", 0.0)) + dv * hp), 2)
        return
    base = HORMONES[k]["base"]
    v = _h_clamp(float(h.get(k, base)) + dv)
    h[k] = round(v, 2)
    ph[k] = round(min(v, _h_clamp(float(ph.get(k, 0.0)) + dv * hp)), 2)


def _hormone_gain(st: dict) -> float:
    """激素对情绪增量的调制：不是平均，是偏移。范围约 0.5~1.5。"""
    h = st.get("hormones") or {k: v["base"] for k, v in HORMONES.items()}
    c = (float(h.get("cortisol", 50)) - 50) / 50
    s5 = (float(h.get("serotonin", 50)) - 50) / 50
    d = (float(h.get("dopamine", 50)) - 50) / 50
    return max(0.5, min(1.5, 1 + 0.35 * c - 0.20 * s5 + 0.15 * d))


def _hormone_event(st: dict, text: str, p: float, n: float, sweet, calm) -> None:
    """把这一条消息翻译成激素的涨跌。强度小，但方向明确。"""
    h = st.setdefault("hormones", {k: v["base"] for k, v in HORMONES.items()})

    def add(k, dv):
        _horm_add(st, k, dv)

    if p > 0:
        add("dopamine", min(14.0, p * 1.1))
        add("serotonin", min(6.0, p * 0.4))
    _sec = _security(st)
    _cort_k = CORTISOL_INSECURE + (CORTISOL_SECURE - CORTISOL_INSECURE) * _sec
    if n > 0:
        add("cortisol", min(16.0, n * 0.9 * _cort_k))
        add("serotonin", -min(2.5, n * 0.18))
    if n >= 6:
        add("noradrenaline", min(18.0, n * 1.2))
    if sum(x for _, x in sweet) > 0 or "抱" in text or "想你" in text:
        add("oxytocin", min(16.0, 6 + sum(x for _, x in sweet) * 0.8))
    if sum(x for _, x in calm) > 0 or "晚安" in text or "睡" in text:
        add("gaba", min(14.0, 5 + sum(x for _, x in calm) * 0.9))
    if "哈哈" in text or "笑" in text:
        add("endorphin", 8.0)
    if "担心" in text or "怕" in text or "没事吧" in text:
        add("cortisol", 4.0)


def _hormone_pulse(st: dict, dim: str, delta: float) -> None:
    """判官那条路（feed）也要喂激素。

    2026-11-22：0.7.0 把情绪改成「一手优先 + 判官 OCC/VAD」之后，日常走的是 feed()，
    而激素只挂在关键词那条 apply() 上——于是一串柱子从那天起一直趴在基线 50，
    面板上全是 +0。这里按「涨跌 + 落到哪个维度」补一次脉冲，量级跟 apply 里那套对齐。
    """
    h = st.setdefault("hormones", {k: v["base"] for k, v in HORMONES.items()})

    def add(k, dv):
        _horm_add(st, k, dv)

    a = min(9.0, abs(float(delta or 0)))
    if a <= 0:
        return
    _sec = _security(st)
    _cort_k = CORTISOL_INSECURE + (CORTISOL_SECURE - CORTISOL_INSECURE) * _sec
    if delta > 0:
        add("dopamine", min(14.0, a * 3.2))
        add("serotonin", min(6.0, a * 0.9))
    else:
        add("cortisol", min(16.0, a * 2.6 * _cort_k))
        add("serotonin", -min(2.5, a * 0.35))
    if dim == "sweet":
        add("oxytocin", min(16.0, a * 3.0))
    elif dim == "happy":
        add("endorphin", min(12.0, a * 2.2))
    elif dim == "calm":
        add("gaba", min(14.0, a * 2.6))
    elif dim == "heartache":
        add("oxytocin", min(14.0, a * 2.0))
        add("endorphin", min(10.0, a * 1.6))
    elif dim in ("worry", "sad"):
        add("cortisol", min(10.0, a * 1.4))
        if dim == "sad":
            add("serotonin", -min(2.0, a * 0.3))
    elif dim == "angry":
        add("noradrenaline", min(18.0, a * 2.6))
        add("gaba", -min(8.0, a * 1.2))
    elif dim == "jealous":
        add("cortisol", min(8.0, a * 1.2))
        add("noradrenaline", min(10.0, a * 1.4))


# 谈论情绪 ≠ 有情绪。
# 谈论情绪 ≠ 有情绪。
# 「说生气」「没生气」「你以为我生气了」「把生气加成第八维」「这句的难过是名词」——
# 都是在提到某个词，不是在表达它。判官读上下文能分清，关键词表分不清，
# 所以在词表命中之前先做一次「提及检测」：词前 4 个字里出现这些标记就跳过这次出现。
MENTION_LEAD = (
    "说", "讲", "提到", "所谓", "以为", "误以为", "误判", "判成", "标成", "标错", "写成", "改成",
    "不是", "没有", "没", "别", "问", "显示", "判定", "标记", "写", "引用", "转述", "陈述",
    "讨论", "理解成", "当成", "叫作", "叫做", "叫", "这个词", "这句", "这种", "这一维", "维度",
    "标签", "分数", "词", "字", "被记进", "归到", "算成", "记成", "识别成", "判为",
)
MENTION_WINDOW = 4


# 整句层面的“元语言”信号：出现这些，基本是在讨论情绪这回事，不是在表达
META_SENTENCE = ("这句话", "这句里", "这个字", "两个字", "名词", "标错", "判错", "误判",
                 "识别错", "标签写", "维度名", "词表", "改名叫")
# 词后面紧跟这些，说明是在谈论这个词本身（“加成第八维”“这个词”）
MENTION_TAIL = ("维", "这个词", "两个字", "这个词上", "标签", "加成")


def _is_mention(text: str, idx: int, word: str = "") -> bool:
    head = text[max(0, idx - MENTION_WINDOW):idx]
    if any(t in head for t in MENTION_LEAD):
        return True
    # 被引号包住：是引用别人的话，或是在点名这个说法
    if idx > 0 and text[idx - 1] in "「『\"“":
        return True
    tail = text[idx + len(word): idx + len(word) + 6] if word else ""
    if tail and any(t in tail for t in MENTION_TAIL):
        return True
    return False


def _hits(text: str, table: dict) -> list[tuple[str, int]]:
    """词表命中，但跳过被谈论的那几次出现（同一词只算一次）。"""
    out = []
    if any(m in text for m in META_SENTENCE):   # 整句在讨论情绪本身，不记分
        return out
    for w, n in table.items():
        i = text.find(w)
        real = False
        while i >= 0:
            if not _is_mention(text, i, w):
                real = True
                break
            i = text.find(w, i + 1)
        if real:
            out.append((w, n))
    return out


def _hits_anger(text: str) -> list[tuple[str, int]]:
    return _hits(text, ANGER)


def _hits_heart(text: str) -> list[tuple[str, int]]:
    return _hits(text, HEART)


def apply(text: str, st: dict | None = None) -> dict:
    """一条消息/一件事 → 情绪增量。返回这次判定，供日志与面板用。"""
    st = tick(st or _load())
    text = (text or "")[:500]
    pos = _hits(text, POS)
    neg = _hits(text, NEG)
    anger = _hits_anger(text)
    calm = _hits(text, CALM)
    sweet = _hits(text, SWEET)
    jeal = _hits(text, JEALOUS)
    worry = _hits(text, WORRY)
    sadw = _hits(text, SAD_WORDS)
    heart = _hits_heart(text)
    p = sum(n for _, n in pos)
    n = sum(x for _, x in neg) + sum(x for _, x in anger)
    delta = (p - n) * 0.45                       # 0.45：一步别迈太大，防贴顶
    delta = max(-9.0, min(9.0, delta))
    delta *= _hormone_gain(st)                   # 皮质醇高→更敏感；血清素高→更稳
    delta = max(-9.0, min(9.0, delta))
    dims = {k: 0.0 for k in DIMS}
    dims["calm"] += sum(x for _, x in calm) * 0.8
    dims["sweet"] += sum(x for _, x in sweet) * 0.8
    dims["jealous"] += sum(x for _, x in jeal) * 0.8
    dims["worry"] += sum(x for _, x in worry) * 0.8
    dims["sad"] += sum(x for _, x in sadw) * 0.8
    dims["heartache"] += sum(x for _, x in heart) * 0.8
    dims["angry"] += sum(x for _, x in anger) * 0.9
    dims["happy"] += max(0, p) * 0.5
    # 耐受：同一个维度短时间连着被触发，这次的总量和分到维度的量一起变钝
    tms = _now_ms()
    tols = {k: _tolerance(st, k, tms) for k in DIMS if dims[k]}
    if tols:
        top_dim = max(tols, key=lambda k: dims[k])
        delta = max(-9.0, min(9.0, delta * tols[top_dim]))
        sens = float(_sens_state(st).get(top_dim, 1.0))
        delta = max(-9.0, min(9.0, delta * sens))
        _sens_fire(st, top_dim, delta)
    if p == 0 and n == 0 and not any(dims.values()):
        # 没有明显情绪词，但激素照常有反应（晚安→GABA、想你→催产素），这条不能丢
        _hormone_event(st, text, p, n, sweet, calm)
        st["at"] = _now_ms()
        _save(st)
        return {"delta": 0, "why": "没读到明显情绪", "label": "calm", "state": st}
    surf = st["surface"]
    under = st["underlying"]
    ph = _phase(st)
    surf["value"] = round(max(0.0, min(100.0, surf["value"] + delta)), 2)
    under["value"] = round(max(0.0, min(100.0, under["value"] + delta * 0.35)), 2)
    _ec = _econf()
    for k in DIMS:
        if not dims[k]:
            continue
        d = dims[k] * tols.get(k, 1.0)            # 连着来的同一个维度，一次比一次钝
        surf["dims"][k] = round(surf["dims"].get(k, 0) + d, 3)
        under["dims"][k] = round(under["dims"].get(k, 0) + d * 0.5, 3)
        ph[k] = round(min(surf["dims"][k], ph.get(k, 0.0) + d * _ec["phase_share"]), 3)
    if pos and not neg:
        st["affection"]["level"] = round(min(100.0, st["affection"]["level"] + 0.6), 2)
        # 明显正面的一轮，顺手消化旧结：越谈越轻，淡到地就退役
        if n >= 4 and st.get("unresolved"):
            alive = []
            for u in st["unresolved"]:
                u["weight"] = round(float(u.get("weight", 0.5)) * KNOT_DIGEST, 3)
                if u["weight"] < KNOT_FLOOR:
                    st.setdefault("resolved", []).append({
                        "text": u.get("text", "")[:60], "at": u.get("at"),
                        "weight": u.get("weight"), "reason": "digested"})
                    st["resolved"] = st["resolved"][-20:]
                else:
                    alive.append(u)
            st["unresolved"] = alive
    if neg:
        st["affection"]["level"] = round(max(0.0, st["affection"]["level"] - 0.25), 2)
        # 强度够的负面，记一条"没解开的结"（之后解开可以手动 resolve）
        if n >= 6:
            st["unresolved"].append({"text": text[:60], "at": _now_ms(),
                                     "weight": round(min(1.0, n / 12), 2), "age_h": 0})
            st["unresolved"] = st["unresolved"][-10:]
    _hormone_event(st, text, p, n, sweet, calm)
    label = max(surf["dims"], key=lambda k: surf["dims"][k]) if any(surf["dims"].values()) else "calm"
    st["history"].append({"at": _now_ms(), "delta": round(delta, 2),
                          "value": surf["value"], "label": label,
                          "why": text.strip()[:500], "src": src})
    st["history"] = st["history"][-60:]
    st["at"] = _now_ms()
    _save(st)
    return {"delta": round(delta, 2), "why": text.strip()[:200], "label": label, "state": st}


def resolve(text_fragment: str = "", st: dict | None = None) -> int:
    st = tick(st or _load())
    before = len(st["unresolved"])
    if text_fragment:
        st["unresolved"] = [u for u in st["unresolved"] if text_fragment not in u["text"]]
    else:
        st["unresolved"] = []
    _save(st)
    return before - len(st["unresolved"])



def feed(delta: float, dim: str, why: str = "", src: str = "judge") -> dict:
    """小模型判完给的这个「这一轮的心情涨跌」，落进引擎。
    表层吃全量、底色吃三成；八维按涨跌方向和 dim 加分；负面较大就记成一件没解开的结。"""
    delta = max(-9.0, min(9.0, float(delta or 0)))
    dim = dim if dim in DIMS else ("happy" if delta > 0 else "sad")
    st = tick(_load())
    s, u = st["surface"], st["underlying"]
    # 耐受也要管总分，不能只管八维：不然连着写/连着被推，value 会一路直线加满。
    tol = _tolerance(st, dim, int(time.time() * 1000))
    sens = float(_sens_state(st).get(dim, 1.0))
    # RPE 迹：愉快不只看这一下，也看"比预期好多少"（Rutledge 等 2014, PNAS）。
    # 连着同样的好事，预期追上来，第二次就没那么上头了——这跟耐受是两套机制，一起用。
    exp = float(st.get("_rpe_exp") or 0.0)
    tr = RPE_DECAY * float(st.get("_rpe_trace") or 0.0) + (delta - exp)
    st["_rpe_trace"] = round(tr, 3)
    st["_rpe_exp"] = round(exp + 0.2 * (delta - exp), 3)
    shaped = max(-9.0, min(9.0, (1 - RPE_TRACE_W) * delta + RPE_TRACE_W * tr))
    d_eff = round(shaped * tol * sens, 2)
    _hormone_pulse(st, dim, d_eff)   # 激素不能只有关键词那条路喂——0.7.0 之后日常走的是这里
    _sens_fire(st, dim, delta)
    s["value"] = round(max(0.0, min(100.0, s["value"] + d_eff)), 2)
    u["value"] = round(max(0.0, min(100.0, u["value"] + d_eff * 0.30)), 2)
    gain = min(12.0, abs(delta) * 1.6) * tol * sens
    dim_gain = gain if (delta >= 0 or dim == "angry") else gain * 0.9
    s["dims"][dim] = max(0.0, min(40.0, s["dims"].get(dim, 0.0) + dim_gain))
    u["dims"][dim] = max(0.0, min(40.0, u["dims"].get(dim, 0.0) + (gain * 0.4 if (delta >= 0 or dim == "angry") else gain * 0.5)))
    ph = _phase(st)
    ph[dim] = round(min(s["dims"][dim], ph.get(dim, 0.0) + gain * _econf()["phase_share"]), 3)
    if delta <= -6 and len(st["unresolved"]) < 10:
        st["unresolved"].append({"at": int(time.time() * 1000), "text": (why or "")[:300], "weight": round(abs(delta) / 9.0, 2), "age_h": 0})
    # 好感分两层：warm（当下，三天退一半）与 trust（攒下来的，锚点漂移在 tick 里）
    warm = st.get("warm") or {"value": st["affection"]["level"]}
    if delta > 0:
        warm_ceiling = min(100.0, st["affection"]["level"] + 12.0)   # 当下再热，也高不过信任一大截
        warm["value"] = round(min(warm_ceiling, warm["value"] + min(1.2, delta * 0.15)), 2)
        # 只有明显的正面才往信任上放一点（信任是慢的）
        if delta >= 3:
            # 只往锚点靠：越接近上限，涨得越少（信任不会无限涨）
            room = max(0.0, (_anchor(st) - st["affection"]["level"]) / 20.0)
            st["affection"]["level"] = round(min(100.0, st["affection"]["level"] + min(0.5, delta * 0.06) * min(1.0, room)), 2)
        # 明显正面的一轮，顺手消化旧结：越谈越轻，淡到地就退役
        if delta >= 3 and st.get("unresolved"):
            alive = []
            for kn in st["unresolved"]:
                kn["weight"] = round(float(kn.get("weight", 0.5)) * KNOT_DIGEST, 3)
                if kn["weight"] < KNOT_FLOOR:
                    st.setdefault("resolved", []).append({
                        "text": (kn.get("text") or "")[:60], "at": kn.get("at"),
                        "weight": kn["weight"], "reason": "digested"})
                    st["resolved"] = st["resolved"][-20:]
                else:
                    alive.append(kn)
            st["unresolved"] = alive
    elif delta < 0:
        warm["value"] = round(max(0.0, warm["value"] + max(-0.9, delta * 0.18)), 2)
        # 碰到信任层才算「伤」：按 4 倍算（四好抵一坏），一次最多扣 2
        if abs(delta) >= TRUST_WOUND:
            st["affection"]["level"] = round(max(0.0, st["affection"]["level"] + max(-2.0, delta * 0.12 * NEG_MULT)), 2)
    st["warm"] = {"value": warm["value"]}
    st["_arousal"] = round(_arousal(st), 3)   # 面板与夜间沉淀读它，免得每次再去算
    st["_salience"] = _salience(st)            # 编码显著度：倒 U，面板也显示
    st["history"].append({"at": int(time.time() * 1000), "delta": round(delta, 2), "src": src,
                          "dim": dim, "why": (why or "")[:500]})
    st["history"] = st["history"][-60:]
    _save(st)
    return {"ok": True, "delta": round(delta, 2), "dim": dim, "value": round(s["value"], 2),
            "underlying": round(u["value"], 2), "unresolved": len(st["unresolved"])}


def show() -> dict:
    st = tick(_load())
    _save(st)
    s, u = st["surface"], st["underlying"]
    _ss = _econf()["surface_share"]
    return {
        "schema": "mood/1",
        "value": round((s["value"] * _ss + u["value"] * (1 - _ss)), 2),
        "surface": round(s["value"], 2), "underlying": round(u["value"], 2),
        "dims": {k: round(v, 2) for k, v in s["dims"].items()},
        "label": _dominant(st),
        "unresolved": len(st["unresolved"]),
        "affection": round(TRUST_SHARE * st["affection"]["level"] + (1 - TRUST_SHARE) * float((st.get("warm") or {}).get("value", st["affection"]["level"])), 2),
        "affection_trust": st["affection"]["level"],
        "affection_warm": float((st.get("warm") or {}).get("value", st["affection"]["level"])),
        "security": round(_security(st), 3),
        "arousal": round(_arousal(st), 3),
        "salience": _salience(st),
        "history": st["history"][-8:],
        "hormone_sens": {k: round(float(v), 3) for k, v in _hsens_state(st).items()},
        "source": "engine",
        "stale": False,
        "at": st["at"],
    }


def main() -> int:
    import sys
    cmd = sys.argv[1] if len(sys.argv) > 1 else "show"
    if cmd == "tick":
        st = tick()
        _save(st)
        print(json.dumps({"ok": True, "value": st["surface"]["value"]}, ensure_ascii=False))
    elif cmd == "apply":
        text = sys.argv[sys.argv.index("--text") + 1] if "--text" in sys.argv else ""
        out = apply(text)
        print(json.dumps({k: v for k, v in out.items() if k != "state"}, ensure_ascii=False))
    elif cmd == "feed":
        raw = sys.argv[sys.argv.index("--json") + 1] if "--json" in sys.argv else "{}"
        try:
            d = json.loads(raw)
        except Exception:
            d = {}
        out = feed(d.get("delta") or 0, d.get("dim") or "", d.get("why") or "", d.get("source") or "judge")
        print(json.dumps(out, ensure_ascii=False))
    elif cmd == "resolve":
        frag = sys.argv[sys.argv.index("--text") + 1] if "--text" in sys.argv else ""
        print(json.dumps({"resolved": resolve(frag)}, ensure_ascii=False))
    else:
        print(json.dumps(show(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
