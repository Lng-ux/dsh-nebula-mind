/**
 * dsh-nebula-mind —— 客户端半边
 *
 * 左栏两个图标位：
 *   「记忆星图」→ 参数配置（透明卡片式）
 *   「心境」    → 仪表盘（好感度环 + 三把尺 + 八维 + 激素 + 由来）
 */

// 面板配色：开壁纸 = 发布版原样（深色玻璃 + 淡蓝字）；不开壁纸 = 中性深灰
const NB_VARS = ['--nb-fg','--nb-fg2','--nb-fg3','--nb-fg4','--nb-title','--nb-bd','--nb-card','--nb-bg'];
// 默认值就是发布版 0.6.0 那套，一个字没改：壁纸开着时跟原来一模一样
const NB_DEFAULTS = ':root{--nb-fg:#cfe2f7;--nb-fg2:#a9c9e8;--nb-fg3:#7e95ad;--nb-fg4:#6f8aa6;'
  + '--nb-title:#eaf4ff;--nb-bd:rgba(120,180,255,.22);'
  + '--nb-card:linear-gradient(180deg, rgba(120,180,255,.09), rgba(120,180,255,.03));'
  + '--nb-bg:linear-gradient(180deg, rgba(4,10,20,.40), rgba(4,10,20,.58));}';
// 不开壁纸时覆盖成中性深灰，跟系统面板同色阶
const NB_OPAQUE = {
  '--nb-fg': '#e9eef4',
  '--nb-fg2': '#c6cfd9',
  '--nb-fg3': '#a7b1bc',
  '--nb-fg4': '#8f99a4',
  '--nb-title': '#f2f4f7',
  '--nb-bd': 'rgba(255,255,255,.10)',
  '--nb-card': 'rgba(255,255,255,.045)',
  '--nb-bg': 'linear-gradient(180deg, #1c1c1e, #161618)',
};
function nbEnsureSkin() {
  if (document.getElementById('nebula-skin')) return;
  const st = document.createElement('style');
  st.id = 'nebula-skin';
  st.textContent = NB_DEFAULTS;
  document.head.appendChild(st);
}
function nbWallpaperOn() {
  try {
    // 壁纸插件自己会给 body 打标：有这层属性就说明壁纸开着
    if (document.body && document.body.hasAttribute('data-we-wallpaper')) return true;
    // 它开着时还会把底色变量改成透明，这也是硬信号
    const base = getComputedStyle(document.body).getPropertyValue('--dsw-alias-bg-base').trim();
    if (base === 'transparent') return true;
    const b = getComputedStyle(document.body).backgroundImage;
    if (b && b !== 'none') return true;
    const h = getComputedStyle(document.documentElement).backgroundImage;
    if (h && h !== 'none') return true;
    return !!document.querySelector('[class*="wallpaper" i],[data-wallpaper],[class*="Wallpaper"]');
  } catch (e) { return false; }
}
let nbLastOn = null;
function nbApplySkin() {
  nbEnsureSkin();
  const on = (() => { try { return nbWallpaperOn(); } catch (e) { return false; } })();
  if (on === nbLastOn) return;   // 状态没变就别重写，免得自己触发自己的观察器
  nbLastOn = on;
  const root = document.documentElement.style;
  if (nbWallpaperOn()) {
    // 开壁纸：用默认值（半透明），让人看得见壁纸
    Object.keys(NB_OPAQUE).forEach((k) => root.removeProperty(k));
  } else {
    // 不开壁纸：换成不透明中性灰，别在浅色/深色界面里突兀
    Object.keys(NB_OPAQUE).forEach((k) => root.setProperty(k, NB_OPAQUE[k]));
  }
}

// 面板挂载时就定一次皮，之后主题/壁纸切换也跟着变
if (typeof document !== 'undefined') {
  const nbTick = () => { try { nbApplySkin(); } catch (e) {} };
  nbTick();
  // 壁纸一开一关要立刻换皮，不能等轮询：盯着 body 的属性变化，
  // 变化后下一帧就重算；再加 1 秒兜底，防止插件用别的方式改样式。
  try {
    const mo = new MutationObserver(() => { try { requestAnimationFrame(nbTick); } catch (e) { nbTick(); } });
    mo.observe(document.body, { attributes: true, attributeFilter: ['data-we-wallpaper', 'class', 'style'] });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  } catch (e) {}
  // 不挂轮询：壁纸插件是靠 body 属性切换的，观察器足够。
  // 只在窗口重新可见时补一次，防切回窗口时样式停在旧状态。
  document.addEventListener('visibilitychange', () => { if (!document.hidden) nbTick(); });
}

window.__ModuleLoader__.load({
  id: 'dsh-nebula-mind',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React
    const API = 'api/dsh-nebula-mind'

    async function get(p) {
      const r = await fetch(API + p, { credentials: 'include' })
      if (!r.ok) throw new Error(p + ' ' + r.status)
      return await r.json()
    }
    async function post(p, body) {
      const r = await fetch(API + p, {
        method: 'POST', credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      return await r.json()
    }

    // ── 玻璃卡片风格：跟「上下文洞察」那种透明面板对齐 ──
    const C = {
      wrap: {
        height: '100%', overflow: 'auto', padding: '14px 16px', fontSize: 12, color: 'var(--nb-fg)',
        // 壁纸要留着，但字得有地方站：一层很淡的深色，到底部略深一点
        background: 'var(--nb-bg)',
        textShadow: '0 1px 2px rgba(0,0,0,.5)',
      },
      head: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12 },
      title: { fontSize: 15, color: 'var(--nb-title)', letterSpacing: '.5px' },
      sub: { color: 'var(--nb-fg4)', fontSize: 11 },
      grid: { display: 'grid', gap: 10 },
      card: {
        padding: '12px 14px', borderRadius: 12,
        background: 'var(--nb-card)',
        border: '1px solid var(--nb-bd)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.05)',
      },
      cardK: { color: '#8fb0cf', fontSize: 11, marginBottom: 6 },
      big: { color: '#eaf6ff', fontSize: 24, fontWeight: 650, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 },
      unit: { fontSize: 11, color: '#7f9ab5', marginLeft: 3 },
      row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '3px 0' },
      k: { color: '#93aec9' },
      v: { color: '#bfe4ff', fontVariantNumeric: 'tabular-nums' },
      track: { height: 5, borderRadius: 3, background: 'rgba(255,255,255,.06)', overflow: 'hidden', marginTop: 5 },
      fill: (w, c) => ({ height: '100%', width: Math.max(0, Math.min(100, w)) + '%', background: c, borderRadius: 3 }),
      input: {
        width: 78, padding: '3px 6px', borderRadius: 6, border: '1px solid rgba(120,180,255,.22)',
        background: 'rgba(8,18,30,.55)', color: '#dbe9f7', fontSize: 12, textAlign: 'right',
      },
      // 所有按钮同一套底：平时低调，鼠标上去才亮。btn / btn2 保留名字是为了老代码不改。
      btn: {
        padding: '6px 14px', borderRadius: 8, border: '1px solid rgba(120,180,255,.26)',
        background: 'rgba(120,180,255,.10)',
        color: 'var(--nb-fg)', cursor: 'pointer', fontSize: 12, transition: 'background .15s, border-color .15s, color .15s',
      },
      btn2: {
        padding: '6px 14px', borderRadius: 8, border: '1px solid rgba(120,180,255,.26)',
        background: 'rgba(120,180,255,.10)',
        color: 'var(--nb-fg)', cursor: 'pointer', fontSize: 12, transition: 'background .15s, border-color .15s, color .15s',
      },
      btnHv: {
        background: 'var(--nb-bd)', borderColor: 'rgba(140,200,255,.62)', color: 'var(--nb-title)',
      },
      chip: {
        display: 'inline-block', padding: '2px 9px', margin: '0 6px 6px 0', borderRadius: 999,
        background: 'rgba(120,180,255,.10)', border: '1px solid rgba(120,180,255,.18)', color: 'var(--nb-fg2)',
      },
      note: { fontSize: 10.5, color: 'var(--nb-fg3)', marginTop: 4, lineHeight: 1.5 },
    }
    // 悬停高亮：内联样式没有 :hover，就用两个事件把它手动做出来。
    // 记住原背景再还原，这样底色不同的按钮（浮层、chip）也不会被写坏。
    const hov = {
      onMouseEnter: (e) => {
        const t = e.currentTarget
        if (!t || t.disabled) return
        t.dataset.bg = t.style.background
        t.dataset.bd = t.style.borderColor
        t.style.background = 'var(--nb-bd)'
        t.style.borderColor = 'rgba(140,200,255,.62)'
        t.style.color = 'var(--nb-title)'
      },
      onMouseLeave: (e) => {
        const t = e.currentTarget
        if (!t || t.disabled) return
        t.style.background = t.dataset.bg || 'rgba(120,180,255,.10)'
        t.style.borderColor = t.dataset.bd || 'rgba(120,180,255,.26)'
        t.style.color = 'var(--nb-fg)'
      },
    }
    const DIMC = {
      happy: '#ffd479', calm: '#7fe0b0', sweet: '#ffa9d1', heartache: '#b9a6ff',
      worry: '#ffb86b', sad: '#7fb6ff', jealous: '#c8f17f', angry: '#ff7d7d',
    }
    const DIMN = { happy: '开心', calm: '平静', sweet: '甜', heartache: '心疼', worry: '担心', sad: '难过', jealous: '吃醋', angry: '生气' }

    // ISO 时间转本地 "MM-DD HH:MM"。以前直接 slice，结果把 UTC 当成北京时间显示，
    // 差整整 8 小时——看着像"半天没更新"，其实是同一刻。
    const fmtAt = (s) => {
      if (!s) return ''
      const t = new Date(String(s))
      if (isNaN(t.getTime())) return String(s).replace('T', ' ').slice(5, 16)
      const p = (n) => String(n).padStart(2, '0')
      return p(t.getMonth() + 1) + '-' + p(t.getDate()) + ' ' + p(t.getHours()) + ':' + p(t.getMinutes())
    }

    // 距今多久，说人话
    const agoCN = (s) => {
      if (!s) return ''
      const t = new Date(String(s))
      if (isNaN(t.getTime())) return ''
      const m = Math.max(0, Math.round((Date.now() - t.getTime()) / 60000))
      if (m < 1) return '刚刚'
      if (m < 60) return m + ' 分钟前'
      const h = Math.floor(m / 60)
      if (h < 24) return h + ' 小时前'
      return Math.floor(h / 24) + ' 天前'
    }

    // 环形表：心情 0–100
    function Ring({ v, size = 118 }) {
      const r = size / 2 - 9, c = 2 * Math.PI * r
      const p = Math.max(0, Math.min(100, v)) / 100
      const col = v >= 75 ? '#7fe0b0' : v >= 45 ? '#6fc0ff' : '#ffa9a0'
      return h('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}` },
        h('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'rgba(255,255,255,.07)', strokeWidth: 9 }),
        h('circle', {
          cx: size / 2, cy: size / 2, r, fill: 'none', stroke: col, strokeWidth: 9,
          strokeLinecap: 'round', strokeDasharray: `${c * p} ${c}`,
          transform: `rotate(-90 ${size / 2} ${size / 2})`,
          style: { filter: `drop-shadow(0 0 6px ${col}66)` },
        }),
        h('text', {
          x: '50%', y: '50%', dy: '0.36em', textAnchor: 'middle',
          fill: '#eaf6ff', fontSize: 26, fontWeight: 650, fontVariantNumeric: 'tabular-nums',
        }, v.toFixed(1)),
      )
    }

    // ───────── 心境：仪表盘 ─────────
    const HOR = [
      ['noradrenaline', '去甲肾上腺素', 'Noradrenaline', '2 min', '#ff9f7a'],
      ['dopamine', '多巴胺', 'Dopamine', '4 min', '#ffd166'],
      ['gaba', 'GABA', 'GABA', '15 min', '#8fe3c8'],
      ['endorphin', '内啡肽', 'Endorphin', '20 min', '#c9a4ff'],
      ['oxytocin', '催产素', 'Oxytocin', '30 min', '#ff9ec7'],
      ['cortisol', '皮质醇', 'Cortisol', '60 min', '#ff7b7b'],
      ['serotonin', '血清素', 'Serotonin', '24 h', '#7db8ff'],
    ]
    const DIMDESC = { happy: '轻快', calm: '平稳', sweet: '想靠近', heartache: '揪心', worry: '悬着', sad: '低落', jealous: '酸', angry: '压着火' }

    function Gauge(props) {
      const S = Number(props.size) || 132
      const v = Math.max(0, Math.min(100, Number(props.v) || 0))
      const r = S * 0.41, c = 2 * Math.PI * r, pct = v / 100
      const col = v >= 75 ? '#6ee7b7' : v >= 45 ? '#7db8ff' : '#ff8f8f'
      const fs = Math.round(S * 0.20)
      const cc = S / 2
      return h('svg', { width: S, height: S, viewBox: '0 0 ' + S + ' ' + S },
        h('circle', { cx: cc, cy: cc, r, fill: 'none', stroke: 'rgba(120,150,190,.18)', strokeWidth: S * 0.068 }),
        h('circle', {
          cx: cc, cy: cc, r, fill: 'none', stroke: col, strokeWidth: S * 0.068, strokeLinecap: 'round',
          strokeDasharray: (c * pct).toFixed(1) + ' ' + c.toFixed(1),
          transform: 'rotate(-90 ' + cc + ' ' + cc + ')', style: { filter: 'drop-shadow(0 0 6px ' + col + ')' },
        }),
        h('text', { x: cc, y: cc + fs * 0.36, textAnchor: 'middle', fill: '#eaf3ff', fontSize: fs, fontWeight: 600 }, v.toFixed(1)),
        h('text', { x: cc, y: cc + fs * 1.15, textAnchor: 'middle', fill: '#7f97b5', fontSize: Math.round(fs * 0.42) }, props.label || ''))
    }

    // 八瓣花：每瓣一个维度，长度是强度。比八根横条省一屏，也更有"活物"的感觉。
    function Petal({ dims, max, size = 168 }) {
      const S = size, cc = S / 2
      const keys = Object.keys(DIMN)
      const seg = (Math.PI * 2) / keys.length
      const gap = 0.055
      const inner = S * 0.13, outerMax = S * 0.45
      const pt = (a, r) => [cc + r * Math.cos(a), cc + r * Math.sin(a)]
      const petals = keys.map((k, i) => {
        const v = Math.max(0, Math.min(1, (Number(dims[k]) || 0) / max))
        const r1 = inner + (outerMax - inner) * v
        const a0 = -Math.PI / 2 + i * seg + gap / 2
        const a1 = a0 + seg - gap
        const [x0, y0] = pt(a0, r1), [x1, y1] = pt(a1, r1)
        const [x2, y2] = pt(a1, inner), [x3, y3] = pt(a0, inner)
        const f = (n) => n.toFixed(1)
        const d = `M${f(x0)},${f(y0)} A${f(r1)},${f(r1)} 0 0 1 ${f(x1)},${f(y1)}`
          + ` L${f(x2)},${f(y2)} A${f(inner)},${f(inner)} 0 0 0 ${f(x3)},${f(y3)} Z`
        return h('path', {
          key: k, d, fill: DIMC[k], stroke: DIMC[k], strokeWidth: 1,
          opacity: 0.26 + 0.66 * v,
        })
      })
      return h('svg', { width: S, height: S, viewBox: '0 0 ' + S + ' ' + S },
        h('circle', { cx: cc, cy: cc, r: inner, fill: 'rgba(8,18,32,.62)', stroke: 'var(--nb-bd)' }),
        ...petals)
    }

    function Mood() {
      const [st, setSt] = useState(null)
      useEffect(() => {
        const pull = () => get('/state').then(setSt).catch(() => {})
        pull()
        const t = setInterval(pull, 30000)
        return () => clearInterval(t)
      }, [])
      if (!st) return h('div', { style: C.wrap }, '读取中…')

      const m = st.mood || {}
      const dims = (st.dims && Object.values(st.dims).some((x) => Number(x) > 0)) ? st.dims : (m.dims || {})
      const hor = m.hormones || st.hormones || {}
      const value = Number(m.mood ?? 0)
      const surf = Number(m.surface ?? value)
      const under = Number(m.underlying ?? value)
      const unresolved = Number(m.unresolved ?? 0)
      const aff = Number(m.affection ?? 60)
      const affTrust = Number(m.affection_trust ?? aff)
      const affWarm = Number(m.affection_warm ?? aff)
      const security = Number(m.security ?? 0.5)
      const salience = Number(m.salience ?? 0)
      const arousal = Number(m.arousal ?? 0)
      const dimsArr = Object.keys(DIMDESC).map((k) => [k, Number(dims[k] || 0)])
      const dmax = Math.max(6, ...dimsArr.map((d) => d[1]))

      const track = (v) => h('div', { style: C.track },
        h('div', { style: C.fill(Math.max(0, Math.min(100, v)), 'linear-gradient(90deg,#5aa9ff,#8fd3ff)') }))

      const kids = []

      kids.push(h('div', { key: 'hd', style: { display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 8 } },
        h('div', { style: { fontSize: 17, fontWeight: 650, color: '#eaf3ff' } }, '心境'),
        h('div', { style: { fontSize: 11, color: '#6d86a4', letterSpacing: '.4px' } }, 'MOOD STATE'),
        h('div', { style: { flex: '1 1 auto' } }),
        h('span', { style: C.chip }, '来源 · ' + (m.source || 'builtin')),
        h('span', { style: { ...C.chip, opacity: .8 } }, fmtAt(m.updated || st.updated))))

      const ttsOn = m.tts && m.tts !== 'none'

      // 顶部：一个环 + 几颗小参数。原来四个参数各占一张卡，像张表单；
      // 它们只是陪衬，不该和心情抢位置，压成一行 chip。
      const chipItem = (label, val, unit) => h('div', {
        key: label,
        style: {
          display: 'flex', alignItems: 'baseline', gap: 4, padding: '3px 9px', borderRadius: 8,
          background: 'rgba(120,180,255,.07)', border: '1px solid rgba(120,180,255,.14)',
        },
      },
        h('span', { style: { fontSize: 10.5, color: 'var(--nb-fg3)' } }, label),
        h('span', { style: { fontSize: 13, color: '#cfe6ff', fontVariantNumeric: 'tabular-nums' } }, val),
        unit ? h('span', { style: { fontSize: 9.5, color: 'var(--nb-fg4)' } }, unit) : null)

      kids.push(h('div', { key: 'g1', style: { display: 'flex', gap: 12, alignItems: 'center' } },
        h('div', { style: { ...C.card, padding: '8px 10px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 } },
          h(Gauge, { v: value, label: '0 – 100', size: 104 })),
        h('div', { style: { flex: '1 1 auto', display: 'flex', flexDirection: 'column', gap: 8 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 11, color: '#8fb0cf' } }, '主色'),
            h('span', {
              style: {
                padding: '1px 8px', borderRadius: 999, fontSize: 11,
                color: DIMC[m.top_dim] || 'var(--nb-fg2)',
                background: (DIMC[m.top_dim] || 'var(--nb-fg2)') + '1f',
                border: '1px solid ' + (DIMC[m.top_dim] || 'var(--nb-fg2)') + '44',
              },
            }, (DIMN[m.top_dim] || m.top_dim || '—') + ' · ' + (DIMDESC[m.top_dim] || ''))),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
            // 节奏/力度 只在真接了语音时才显示——没接的话它们只是「如果开口会怎样」，
            // 摆在面板上等于空承诺。黏人/距离留下：那是心境本身的味道，跟发声无关。
            ttsOn ? chipItem('节奏', String(m.rate ?? 0), '%') : null,
            ttsOn ? chipItem('力度', String(m.volume ?? 0), 'dB') : null,
            chipItem('黏人', Number(m.clingy ?? 0).toFixed(2)),
            chipItem('距离', Number(m.distance ?? 0).toFixed(2))))))

      // 我自己改过调子的时候挂一行。不是为了好看，是为了留个凭证——
      // 以后回头看「那天为什么说话不像我」，这里写着。
      if (m.speech && m.speech.override) {
        const ov = m.speech.override
        const left = ov.until ? Math.max(0, Math.round((ov.until - Date.now()) / 60000)) : 0
        const modeCN = { flat: '压平', soften: '收一半', boost: '放大一点', off: '不带情绪' }[ov.mode] || ov.mode
        kids.push(h('div', { key: 'ovr', style: { ...C.card, marginTop: 10, padding: '9px 12px' } },
          h('div', { style: C.note },
            '这一次的调子是我自己改的：' + modeCN
            + (left ? '，还剩 ' + left + ' 分钟' : '') + (ov.why ? ' · ' + ov.why : ''))))
      }

      kids.push(h('div', { key: 'dual', style: { ...C.card, marginTop: 10 } },
        h('div', { style: C.cardK }, '双层情绪 · Surface / Underlying'),
        h('div', { style: C.note }, '表层是这一句之后的即时反应，底色是这几天攒下来的；两个合起来才是此刻。'),
        h('div', { style: { display: 'flex', gap: 16, marginTop: 10 } },
          h('div', { style: { flex: 1 } },
            h('div', { style: C.row }, h('span', { style: C.k }, '表层 surface'), h('span', { style: C.v }, surf.toFixed(1))),
            track(surf)),
          h('div', { style: { flex: 1 } },
            h('div', { style: C.row }, h('span', { style: C.k }, '底色 underlying'), h('span', { style: C.v }, under.toFixed(1))),
            track(under)))))

      // 激素：七根小柱子。原来是七行横条 + 七种颜色，那是整块面板最大的噪音源；
      // 改成同一色相按半衰期渐变，从左到右越来越慢，一眼能看出快慢。
      const horBar = HOR.map((it, i) => {
        const v = Number(hor[it[0]] ?? 50)
        const d = v - 50
        const hgt = Math.max(6, Math.min(100, v) * 0.52)
        // 高于基线的用亮蓝，低于基线的压暗——不然七根柱子看起来一样高
        const col = d >= 0 ? 'hsl(212, 72%, ' + (44 + i * 5) + '%)' : 'hsl(212, 26%, ' + (36 + i * 4) + '%)'
        return h('div', {
          key: it[0], title: it[1] + ' · 半衰期 ' + it[3],
          style: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 },
        },
          h('div', { style: { fontSize: 9.5, color: d >= 0 ? '#bfe4ff' : '#8299b1', fontVariantNumeric: 'tabular-nums' } },
            (d >= 0 ? '+' : '') + d.toFixed(0)),
          h('div', { style: { height: 56, display: 'flex', alignItems: 'flex-end' } },
            h('div', { style: { width: 13, height: hgt, borderRadius: 3, background: col } })),
          h('div', { style: { fontSize: 9, lineHeight: 1.15, color: 'var(--nb-fg4)', textAlign: 'center', height: 21, wordBreak: 'break-all' } }, it[1]))
      })
      kids.push(h('div', { key: 'hor', style: { ...C.card, marginTop: 10 } },
        h('div', { style: C.cardK }, '激素 · 七条'),
        h('div', { style: { display: 'flex', gap: 6, alignItems: 'flex-end', marginTop: 8 } }, horBar),
        h('div', { style: C.note }, '不改心情，只改「我多容易被带动」。柱高是此刻离基线 50 多远；从左到右半衰期越来越长——最左边两分钟就散，最右边的要一天。')))

      kids.push(h('div', { key: 'dims', style: { ...C.card, marginTop: 10 } },
        h('div', { style: C.cardK }, '情绪 · 八瓣'),
        h('div', { style: { display: 'flex', gap: 12, alignItems: 'center', marginTop: 6 } },
          h('div', { style: { flex: '0 0 auto' } }, h(Petal, { dims, max: dmax })),
          h('div', { style: { flex: '1 1 auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px' } },
            dimsArr.map((it) => h('div', { key: it[0], style: { display: 'flex', alignItems: 'center', gap: 5 } },
              h('span', { style: { width: 7, height: 7, borderRadius: 2, background: DIMC[it[0]], flex: '0 0 auto', opacity: .9 } }),
              h('span', { style: { fontSize: 10.5, color: '#93aec9', flex: '1 1 auto' } }, DIMN[it[0]]),
              h('span', { style: { fontSize: 10.5, color: DIMC[it[0]], fontVariantNumeric: 'tabular-nums' } }, it[1].toFixed(1))))))))

      const layerRows = (st.layers || []).map((L) => h('div', { key: L.name, style: { marginTop: 6 } },
        h('div', { style: C.row }, h('span', { style: C.k }, L.name), h('span', { style: C.v }, L.n + ' 条')),
        h('div', { style: C.track }, h('div', { style: C.fill((L.n / (st.total || 1)) * 100, 'linear-gradient(90deg,#5aa9ff,#8fd3ff)') }))))
      // 托底 / 起伏：同一条好感的两层。托底是底子，起伏是这几天；两条并排看得清
      const metric = (label, value, color, note) => h('div', { style: C.card },
        h('div', { style: C.cardK }, label),
        h('div', { style: { ...C.big, fontSize: 20 } }, Number(value).toFixed(1)),
        track(value),
        h('div', { style: C.note }, note))
      // ── 好感的读法：一个环 + 两条"尺"＋一条心气迷你线 ──
      // 环形给总量（一眼读），尺给两层（对比读），迷你线给最近几笔的起伏（趋势读）。
      // 依据：Tufte 的 sparkline——词级大小的图，不带坐标轴；PatternFly 也建议迷你图不画轴、只给趋势。
      const R = 34, CIRC = 2 * Math.PI * R
      const ringFill = CIRC * (1 - Math.max(0, Math.min(100, aff)) / 100)
      const ring = h('svg', { width: 92, height: 92, viewBox: '0 0 92 92', style: { flex: '0 0 auto' } },
        h('circle', { cx: 46, cy: 46, r: R, fill: 'none', stroke: 'rgba(120,180,255,.14)', strokeWidth: 7 }),
        h('circle', {
          cx: 46, cy: 46, r: R, fill: 'none', stroke: 'url(#nbAffGrad)', strokeWidth: 7,
          strokeLinecap: 'round', strokeDasharray: CIRC, strokeDashoffset: ringFill,
          transform: 'rotate(-90 46 46)', style: { transition: 'stroke-dashoffset .5s ease' },
        }),
        h('defs', null,
          h('linearGradient', { id: 'nbAffGrad', x1: '0', y1: '0', x2: '1', y2: '1' },
            h('stop', { offset: '0%', stopColor: '#5aa9ff' }),
            h('stop', { offset: '100%', stopColor: '#ffb0d8' }))),
        h('text', { x: 46, y: 45, textAnchor: 'middle', fill: 'var(--nb-title)', fontSize: 20, fontWeight: 650 },
          aff.toFixed(1)),
        h('text', { x: 46, y: 61, textAnchor: 'middle', fill: 'var(--nb-fg4)', fontSize: 9.5 }, '好感度'))

      // 心气：最近几笔的涨跌，零点居中；正柱往上、负柱往下
      const hist = (m.history || []).slice(-8)
      const sparkW = 108, sparkH = 26, barW = sparkW / Math.max(8, hist.length)
      const spark = h('svg', { width: sparkW, height: sparkH, viewBox: `0 0 ${sparkW} ${sparkH}`, style: { display: 'block', marginTop: 6 } },
        h('line', { x1: 0, y1: sparkH / 2, x2: sparkW, y2: sparkH / 2, stroke: 'rgba(120,180,255,.18)', strokeWidth: 1 }),
        ...hist.map((it, i) => {
          const d = Number(it.delta || 0)
          // 一手优先：我自己写的（src=self）实心，判官兜底的（judge）半透明——
          // 一根柱子是谁给的，看得见，就不用猜。
          // 来源只体现在样式上，不写字：我自己写的实心，判官兜底的半透明 + 细描边。
          // 第一手的优先级不变——判官只在我没写的轮次出现。
          const mine = (it.src || it.source) === 'self'
          const hgt = Math.min(sparkH / 2 - 1, Math.abs(d) / 9 * (sparkH / 2 - 1))
          const x = i * barW + barW * 0.2
          const w = barW * 0.6
          const y = d >= 0 ? sparkH / 2 - hgt : sparkH / 2
          const base = d >= 0 ? '127,224,176' : '255,125,125'
          return h('rect', { key: i, x, y, width: w, height: Math.max(1, hgt), rx: 1.5,
            fill: `rgba(${base},${mine ? 0.92 : 0.42})`,
            stroke: mine ? 'none' : `rgba(${base},.6)`, strokeWidth: mine ? 0 : 0.6 })
        }))

      // 一条带刻度的尺：12 格，读数在右
      const meter = (label, value, color, caption) => {
        const seg = 12
        const on = Math.round(Math.max(0, Math.min(1, value)) * seg)
        return h('div', { style: { marginTop: 10 } },
          h('div', { style: { ...C.row, marginBottom: 4 } },
            h('span', { style: { ...C.k, fontSize: 10.5 } }, label),
            h('span', { style: { ...C.v, fontSize: 11.5 } }, Number(value).toFixed(2))),
          h('div', { style: { display: 'flex', gap: 3 } },
            ...Array.from({ length: seg }, (_, i) => h('div', {
              key: i, style: { flex: '1 1 0', height: 4, borderRadius: 2,
                background: i < on ? color : 'rgba(255,255,255,.07)',
                boxShadow: i < on ? '0 0 6px rgba(120,180,255,.35)' : 'none' } }))),
          caption ? h('div', { style: C.note }, caption) : null)
      }

      // 读数卡：环＝好感度（比例），两条细尺＝托底/起伏（同量级，同编码），
      // 柱＝最近几笔心气（时间顺序）。三种形状各管一件事，不再靠标题去认。
      const stat = (label, value, color) => h('div', { style: { flex: '1 1 0', minWidth: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 5 } },
          h('span', { style: { fontSize: 10.5, color: 'var(--nb-fg4)', letterSpacing: '.04em' } }, label),
          h('span', { style: { fontSize: 14, color: 'var(--nb-title)', fontVariantNumeric: 'tabular-nums' } }, Number(value).toFixed(1))),
        h('div', { style: { ...C.track, height: 4, marginTop: 3 } },
          h('div', { style: C.fill(value, color) })))

      kids.push(h('div', { key: 's3a', style: { ...C.card, marginTop: 10, display: 'flex', gap: 16, alignItems: 'center' } },
        ring,
        h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
          h('div', { style: { display: 'flex', gap: 12 } },
            stat('托底', affTrust, 'linear-gradient(90deg,#5aa9ff,#8fd3ff)'),
            stat('起伏', affWarm, 'linear-gradient(90deg,#ff9ad1,#ffd479)')),
          h('div', { style: { display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 } },
            spark,
            h('div', { style: { fontSize: 9, color: 'var(--nb-fg4)', textAlign: 'right', lineHeight: 1.3 } }, '最近八笔' +
              (hist.length ? '' : '（暂无）'))))))

      kids.push(h('div', { key: 's3b', style: { ...C.card, marginTop: 10 } },
        meter('安全度', security, 'linear-gradient(90deg,#7fe0b0,#8fd3ff)', '越高越抗压，气消得越快'),
        meter('唤醒度', arousal, 'linear-gradient(90deg,#ffb86b,#ff7d7d)', '原始热度：这一下被激起多少'),
        meter('显著度', salience, 'linear-gradient(90deg,#c79bff,#7fd3ff)', '倒 U：太低记不住，过载反而压回来')))

      kids.push(h('div', { key: 'why', style: { ...C.card, marginTop: 10 } },
        h('div', { style: C.cardK }, '此刻的由来' + (m.reasonAt ? '  ·  ' + agoCN(m.reasonAt) : '')),
        h('div', {
          style: { color: '#a9c4de', lineHeight: 1.75, whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflowWrap: 'anywhere' },
        }, String(st.reason || m.reason || '（还没记）'))))

      return h('div', { className: 'yml', style: C.wrap }, kids)
    }

    // ───────── 记忆星图：参数配置 ─────────
    const GROUPS = [
      ['layers', 'L0–L4 沉海层 / 层级与阈值',
        '每层给一个检索权重：越浅越容易被想起（五个权重会乘进召回分数）。A 是“新鲜度”，低于阈值就往下一层沉；低于 min_w 就不再沉。', [
        ['L0_core', 'L0 核心 · 检索权重'], ['L1_hot', 'L1 热 · 检索权重'],
        ['L2_warm', 'L2 温 · 检索权重'], ['L3_deep', 'L3 深水 · 检索权重'],
        ['L4_attic', 'L4 阁楼 · 检索权重'],
        ['A_hot', 'A ≥ ? 归热'], ['A_warm', 'A ≥ ? 归温'], ['A_deep', 'A ≥ ? 归深水'],
      ]],
      ['retrieval', '检索与融合 / Hybrid Retrieval',
        // 术语对齐：三路召回（lexical / dense / graph）→ RRF → 情绪调制乘子。
        // 情绪共振不是召回通道（没有候选集、不参与排名），只是对融合分数的缩放。
        // 依据：emotional-memory 把情绪当独立通道，LoCoMo F1 掉到 0.168（朴素 RAG 0.271）。
        '三路召回——字面 BM25（lexical）、语义向量（dense）、图扩散 PPR（graph）——各自排名后用 RRF（Reciprocal Rank Fusion）按名次融合；情绪共振不产生候选，只是融合后的调制乘子（affective modulation），用来缩放已排好的分数。', [
        ['w_bm25', '字面 BM25（lexical）'], ['w_vec', '语义向量（dense）'],
        ['w_graph', '图扩散 PPR（graph）'], ['w_emo', '情绪调制（乘子，不排名次）'],
        ['rrf_k', 'RRF 平滑常数 K'], ['graph_hop1', '图一跳衰减'], ['graph_hop2', '图二跳衰减'],
        ['ppr_damping', 'PPR 阻尼（越大越沿边走远）'], ['ppr_iters', 'PPR 迭代次数'],
      ]],
      ['sink', '沉海机制 / Sink & Lift',
        '被想起过就会自己浮回来：想起来那一刻，它的年龄从零重新算。', [
        ['shock_delta', '情绪剧震阈值'], ['shock_pull', '剧震拉回到第几层（0=核心）'],
      ]],
      ['forget', '遗忘曲线 / Forgetting Curve',
        '保留率 A = (1 + 距上次被想起的天数 / (半衰期 / 3))^(−1/2)（半衰期那一刻正好 0.5，尾巴比指数长）；半衰期 = 基数 × (1 + 重要度倍数 × 重要度) × (1 + 情绪倍数 × 情绪强度) × 牢固度 S。S 一开始是 1 天，每被想起一次就撑长一点（越费劲想起来长得越多），夜里巩固时再补 5%。', [
        ['half_base', '半衰期基数（天）'], ['half_imp', '重要度倍数'],
        ['half_emo', '情绪倍数'], ['grow_k', '被想起一次能撑长多少'],
        ['min_w', '低于此权重不再下沉'],
      ]],
    ]

    function Curve({ base, impK, emoK }) {
      const W = 560, H = 200, PL = 36, PR = 14, PT = 12, PB = 32
      const xMax = 365
      const y = (a) => H - PB - a * (H - PB - PT)
      const x = (d) => PL + (d / xMax) * (W - PL - PR)
      const series = [
        { imp: 1, col: '#6fc0ff', name: '重要度 1' },
        { imp: 3, col: '#ffd479', name: '重要度 3' },
        { imp: 5, col: '#ff9fb0', name: '重要度 5' },
      ]
      const curveOf = (imp) => {
        const pts = []
        for (let d = 0; d <= xMax; d += 4) {
          const Hc = Math.max(1, base * (1 + impK * imp))
          const a = Math.pow(1 + d / Math.max(0.1, Hc / 3), -0.5)   // 幂律遗忘，和 xin.py 的 A 同一形状
          pts.push(`${x(d).toFixed(1)},${y(a).toFixed(1)}`)
        }
        return pts.join(' ')
      }
      return h('div', null,
        h('div', { style: { color: 'var(--nb-fg3)', fontSize: 10.5, marginBottom: 2 } },
          '纵轴 留存率 · 横轴 距今天数'),
        h('svg', { width: '100%', viewBox: `0 0 ${W} ${H}`, style: { display: 'block' } },
          [0, .25, .5, .75, 1].map((a) => h('line', {
            key: 'g' + a, x1: PL, x2: W - PR, y1: y(a), y2: y(a),
            stroke: 'var(--nb-bd)', strokeWidth: 1, opacity: a === 0 ? 1 : .55,
            strokeDasharray: a === 0 ? 'none' : '3 5',
          })),
          h('line', { x1: PL, x2: PL, y1: PT - 2, y2: y(0), stroke: 'var(--nb-bd)', strokeWidth: 1, opacity: .9 }),
          [0, .5, 1].map((a) => h('text', {
            key: 'ty' + a, x: PL - 7, y: y(a) + 3.5, fill: 'var(--nb-fg2)',
            fontSize: 10.5, textAnchor: 'end',
          }, Math.round(a * 100) + '%')),
          [0, 60, 180, 365].map((d) => h('text', {
            key: 'tx' + d,
            x: d === 365 ? W - 2 : (d === 0 ? PL : x(d)),
            y: H - 12, fill: 'var(--nb-fg2)', fontSize: 10.5,
            textAnchor: d === 365 ? 'end' : (d === 0 ? 'start' : 'middle'),
          }, d === 0 ? '今天' : d + ' 天')),
          series.map((L) => h('g', { key: L.name },
            h('polyline', {
              points: curveOf(L.imp), fill: 'none', stroke: L.col,
              strokeWidth: 7, opacity: .10, strokeLinecap: 'round',
            }),
            h('polyline', {
              points: curveOf(L.imp), fill: 'none', stroke: L.col,
              strokeWidth: 2, opacity: .95, strokeLinecap: 'round', strokeLinejoin: 'round',
            })))),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginTop: 6, color: 'var(--nb-fg3)', fontSize: 10.5 } },
          series.map((L) => h('span', { key: L.name, style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
            h('i', { style: { width: 8, height: 8, borderRadius: 4, background: L.col, display: 'inline-block' } }),
            L.name + ' · 半衰期 ' + Math.round(base * (1 + impK * L.imp)) + ' 天'))))
    }

    const STAGES = [
      ['M0', '记忆库分层', '每条记忆补上权重、重要度、情绪、层级'],
      ['M1', '三路召回 + 情绪调制', '字面/语义/图三路排名融合，情绪只缩放分数'],
      ['M2', '沉海与上浮', '按新鲜度分层，被想起的浮上来'],
      ['M3', '情绪参数', '心情换算成节奏、力度、黏人度、距离感'],
      ['M4', '界面与面板', '左侧栏两个面板 + 星图网页'],
      ['M5', '回归测试', '换个新会话，用你自己的问题问一遍——答不上来的那几处，就是该调权重的地方'],
    ]

    function Num({ k, label, value, onChange }) {
      return h('div', { style: C.row },
        h('span', { style: C.k }, label),
        h('input', {
          style: C.input, type: 'number', step: '0.01', value,
          onChange: (e) => onChange(k, Number(e.target.value)),
        }))
    }

    function Config() {
      const [cfg, setCfg] = useState(null)
      const [msg, setMsg] = useState('')
      const [full, setFull] = useState(false)
      const [sim, setSim] = useState(0)
      const [hop, setHop] = useState(0)
      const [text, setText] = useState(true)
      const [lines, setLines] = useState(true)
      const [st, setSt] = useState(null)
      const [q, setQ] = useState('')
      const [hits, setHits] = useState(null)
      const [busy, setBusy] = useState(false)
      const box = React.useRef(null)
      const big = React.useRef(null)

      useEffect(() => { get('/config').then((d) => setCfg(d.config)).catch((e) => setMsg(String(e))) }, [])
      useEffect(() => { get('/state').then((d) => setSt(d)).catch(() => {}) }, [])

      const search = async () => {
        const t = q.trim()
        if (!t) return
        setBusy(true); setHits(null)
        try {
          const r = await get('/recall?q=' + encodeURIComponent(t) + '&n=6')
          setHits(r && r.ok ? (r.lines || []) : ['检索失败：' + ((r && r.err) || '未知')])
        } catch (e) { setHits(['检索失败：' + String(e)]) }
        finally { setBusy(false) }
      }

      // ESC 退出全屏
      useEffect(() => {
        if (!full) return
        const onKey = (e) => { if (e.key === 'Escape') setFull(false) }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [full])

      // 全屏里按 ESC：星图会把消息递回来
      useEffect(() => {
        const onMsg = (e) => {
          const d = e.data || {}
          if (d.type === 'yumind' && d.action === 'close') setFull(false)
        }
        window.addEventListener('message', onMsg)
        return () => window.removeEventListener('message', onMsg)
      }, [])

      // 把开关推给星图（postMessage，不重载 iframe）
      useEffect(() => {
        for (const r of [box.current, big.current]) {
          try { r && r.contentWindow && r.contentWindow.postMessage({ type: 'yumind', sim, hop, text, lines }, '*') } catch (e) {}
        }
      }, [sim, hop, text, lines, full])

      const set = useCallback((k, v) => setCfg((c) => ({ ...c, [k]: v })), [])

      const save = async () => {
        setMsg('保存中…')
        try {
          const r = await post('/config', cfg)
          if (r && r.ok) {
            setCfg(r.config)
            const tk = r.task && r.task.ok ? ' · 计划任务已同步' : (r.task ? ' · 计划任务：' + (r.task.msg || '同步失败') : '')
            setMsg('已写入后台 · ' + (r.at || '').replace('T', ' ').slice(0, 19) + tk)
          }
          else setMsg('保存失败：' + ((r && r.err) || '未知'))
        } catch (e) {
          try {
            const r2 = await post('/config', cfg)
            if (r2 && r2.ok) { setCfg(r2.config); setMsg('已写入后台（POST 通道）') }
            else setMsg('保存失败：' + ((r2 && r2.err) || String(e)))
          } catch (e2) { setMsg('保存失败：' + String(e2)) }
        }
      }

      if (!cfg) return h('div', { style: C.wrap }, msg || '读取中…')

      const Bar = h('div', {
        style: {
          display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8,
          padding: '8px 10px', marginBottom: 10, borderRadius: 10,
          background: 'rgba(8,16,28,.55)', border: '1px solid rgba(120,180,255,.16)',
        },
      },
        h('span', { style: { color: '#93aec9' } }, '遗忘推演'),
        h('input', {
          type: 'range', min: 0, max: 365, value: sim,
          onChange: (e) => setSim(Number(e.target.value)),
          style: { width: 130, accentColor: '#5aa9ff' },
        }),
        h('span', { style: { ...C.v, width: 52 } }, sim + ' 天'),
        h('span', { style: { color: '#24425f' } }, '|'),
        h('span', { style: { color: '#93aec9' } }, '视野'),
        ...[0, 1, 2].map((k) => h('button', { ...hov,
          key: k, onClick: () => setHop(k),
          style: { ...C.btn2, padding: '3px 10px', borderColor: hop === k ? 'rgba(120,180,255,.6)' : undefined, color: hop === k ? '#dcefff' : undefined },
        }, ['全部', '一度关联', '二度关联'][k])),
        h('span', { style: { color: '#24425f' } }, '|'),
        h('button', { ...hov, style: { ...C.btn2, padding: '3px 10px' }, onClick: () => setText((v) => !v) }, '文字：' + (text ? '开' : '关')),
        h('button', { ...hov, style: { ...C.btn2, padding: '3px 10px' }, onClick: () => setLines((v) => !v) }, '线条：' + (lines ? '开' : '关')),
        h('button', { ...hov,
          style: { ...C.btn2, padding: '3px 10px' },
          onClick: () => { setSim(0); setHop(0); setText(true); setLines(true) },
        }, '重置视图'),
      )

      const skin = h('style', null, `
        .yml button{ transition: background .15s, border-color .15s, transform .12s; }
        .yml button:hover{ background: rgba(120,180,255,.20) !important; border-color: rgba(120,180,255,.62) !important; }
        .yml button:active{ transform: translateY(1px); }
      `)

      return h('div', { className: 'yml', style: C.wrap },
        skin,
        // 顶部提示条：保存结果不用滚到底才看得见
        msg ? h('div', {
          style: {
            position: 'sticky', top: 0, zIndex: 3, marginBottom: 8, padding: '6px 10px',
            borderRadius: 8, background: 'rgba(8,16,28,.85)', border: '1px solid rgba(120,180,255,.22)',
            color: '#a9d0f5', backdropFilter: 'blur(6px)',
          },
        }, msg) : null,

        h('div', { style: C.head },
          h('div', { style: C.title }, 'Memory Nebula · 参数'),
          h('div', { style: C.sub }, 'config → 心事本/mind-config.json')),

        // 空数据引导：装上还是空的，别让人以为坏了
        (st && st.total === 0) ? h('div', {
          style: {
            marginBottom: 10, padding: '12px 14px', borderRadius: 10, lineHeight: 1.7,
            background: 'rgba(10,22,38,.72)', border: '1px dashed rgba(120,180,255,.35)', color: '#bcd6f0',
          },
        },
          h('div', { style: { color: '#e5f2ff', fontWeight: 600, marginBottom: 4 } }, '还没有记忆 —— 这是第一颗星的位子'),
          h('div', null, '记下第一条，星图、召回、心境就会开始长。任选一种：'),
          h('div', { style: { marginTop: 6, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, color: '#9fd0ff' } },
            'python python/xin.py add "今天他提到周五要交画册"'),
          h('div', { style: { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, color: '#9fd0ff' } },
            'python python/doctor.py   # 看一眼这台机器缺什么'),
          h('div', { style: { marginTop: 6, color: '#8fb0d0', fontSize: 12 } },
            '也可以直接对我说「记住：……」—— 我会用 xin.py 写进去。'),
        ) : null,

        // 预览
        h('div', { style: { ...C.card, marginBottom: 8, padding: 8 } },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 } },
            h('div', { style: { color: '#a9d0f5' } }, 'Nebula Preview'),
            h('button', { ...hov, style: { ...C.btn2, padding: '3px 10px' }, onClick: () => setFull(true) }, '全屏预览')),
          h('iframe', {
            ref: box, src: API + '/star?embed=1',
            style: { width: '100%', height: 300, border: '1px solid rgba(120,180,255,.18)', borderRadius: 10, background: '#05090f', display: 'block' },
            title: 'Nebula Preview',
          })),
        Bar,

        // 搜索：面板里就能翻旧事（挪到遗忘推演下面——它只读，不参与沉浮）
        h('div', { style: { color: '#7089a3', fontSize: 12, lineHeight: 1.6, marginBottom: 6 } },
          '查旧账只是翻：读一遍，一个字节都不写——不记「被想起来」、不动层、不撑牢固度。' +
          '沉还是浮，只由夜间的巩固按「有多新鲜、撑得住多久」算。'),

        // 搜索：面板里就能翻旧事
        h('div', {
          style: {
            display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10,
            padding: '8px 10px', borderRadius: 10,
            background: 'rgba(8,16,28,.55)', border: '1px solid rgba(120,180,255,.16)',
          },
        },
          h('input', {
            value: q, onChange: (e) => setQ(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') search() },
            placeholder: '翻旧事：关键词 / 一句话都行',
            style: {
              flex: 1, background: 'rgba(6,12,22,.8)', border: '1px solid rgba(120,180,255,.22)',
              borderRadius: 8, padding: '6px 10px', color: '#dcecff', outline: 'none',
            },
          }),
          h('button', { ...hov, style: { ...C.btn2, padding: '5px 12px' }, onClick: search }, busy ? '检索中…' : '召回'),
        ),
        hits ? h('div', {
          style: {
            marginBottom: 10, padding: '8px 12px', borderRadius: 10,
            background: 'rgba(8,16,28,.55)', border: '1px solid rgba(120,180,255,.12)',
            color: '#c8ddf5', fontSize: 12.5, lineHeight: 1.65, whiteSpace: 'pre-wrap',
          },
        }, hits.length ? hits.join('\n') : '没找到（换几个词试试）') : null,


        ...GROUPS.map(([gid, title, desc, items]) => h('div', { key: gid, style: { ...C.card, marginBottom: 10 } },
          h('div', { style: { color: '#a9d0f5', marginBottom: 2 } }, title),
          h('div', { style: { color: '#7089a3', lineHeight: 1.7, marginBottom: 6 } }, desc),
          gid === 'forget' ? h(Curve, { base: cfg.half_base, impK: cfg.half_imp, emoK: cfg.half_emo }) : null,
          ...items.map(([k, label]) => h(Num, { key: k, k, label, value: cfg[k], onChange: set })),
          // 沉海分布跟着「沉海机制」走：它是这台机器现在各层有多少条，不是情绪读数
          gid === 'sink' ? h('div', {
            style: { marginTop: 10, paddingTop: 8, borderTop: '1px solid rgba(120,180,255,.12)' },
          },
          h('div', { style: { ...C.cardK, marginBottom: 4 } }, '沉海分布 · ' + ((st && st.total) || 0) + ' 条记忆'),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
            ((st && st.layers) || []).map((L) => h('div', { key: L.name, style: { marginTop: 2 } },
              h('div', { style: C.row },
                h('span', { style: C.k }, L.name),
                h('span', { style: C.v }, L.n + ' 条')),
              h('div', { style: C.track },
                h('div', { style: C.fill((L.n / ((st.total) || 1)) * 100, 'linear-gradient(90deg,#5aa9ff,#8fd3ff)') })))))) : null,
        )),

        h('div', { ...C.card, marginBottom: 10 },
          h('div', { style: { color: '#a9d0f5', marginBottom: 2 } }, '夜间巩固 / Nightly Consolidation'),
          h('div', { style: { color: '#7089a3', lineHeight: 1.7, marginBottom: 6 } },
            '睡眠依赖的巩固：把当天的事归档、按权重往下沉、重算向量、重画星图。改成几点，会同步 Windows 计划任务。'),
          h('div', { style: { ...C.row, gap: 10 } },
            h('span', { style: { ...C.k, width: 132 } }, '巩固时刻（HH:MM）'),
            h('input', {
              type: 'time', value: cfg.nightly_at || '22:05',
              onChange: (e) => set('nightly_at', e.target.value),
              style: { background: 'rgba(12,24,40,.7)', border: '1px solid rgba(120,180,255,.28)',
                borderRadius: 8, color: '#cfe6ff', padding: '4px 8px', font: 'inherit' },
            }),
            h('button', { ...hov,
              style: { ...C.btn2, padding: '3px 10px' },
              onClick: () => set('nightly_on', Number(cfg.nightly_on) ? 0 : 1),
            }, Number(cfg.nightly_on) ? '已启用' : '已停用')),
          h('div', { style: { ...C.row, gap: 10, marginTop: 6 } },
            h('span', { style: { ...C.k, width: 132 } }, '夜里重放条数'),
            h('input', {
              style: C.input, type: 'number', step: '1', min: '0', max: '200',
              value: Number(cfg.replay_n || 0),
              onChange: (e) => set('replay_n', Math.max(0, Math.min(200, Number(e.target.value) || 0))),
            }),
            h('span', { style: { color: '#5f7691', fontSize: 12 } },
              Number(cfg.replay_n) ? '每夜按新近×情绪×重要度再放一遍' : '0 = 关（先别开，等评测）')),
          h('div', { style: { color: '#5f7691', marginTop: 6, fontSize: 12 } },
            '改完点下面的「保存」，宿主会重建这个计划任务（/Create /F，幂等），不用手动动任务计划。')),

        h('div', { ...C.card, marginBottom: 10 },
          h('div', { style: { color: '#a9d0f5', marginBottom: 2 } }, 'Roadmap · 建设阶段'),
          h('div', { style: { color: '#7089a3', lineHeight: 1.7, marginBottom: 6 } },
            '六个阶段：记忆存储 → 混合检索 → 沉海与召回 → 情绪参数 → 界面 → 回归验证。'),
          h('div', {}, ...STAGES.map(([k, name, note]) => {
            const st = (cfg.stages || {})[k] || 'todo'
            const done = st === 'done', ready = st === 'ready'
            return h('div', { key: k, style: { ...C.row, alignItems: 'flex-start' } },
              h('span', { style: { ...C.chip, margin: 0, color: done ? '#8fe0b8' : (ready ? '#8fc7ff' : '#ffc98a') } }, done ? 'DONE' : (ready ? 'READY' : 'TODO')),
              h('span', { style: { flex: 1, marginLeft: 8, color: '#a9c4de' } },
                h('b', { style: { color: 'var(--nb-fg)' } }, name),
                h('span', { style: { color: '#7089a3' } }, ' · ' + note)))
          }))),

        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('button', { ...hov, style: C.btn2, onClick: save }, '保存'),
          h('button', { ...hov,
            style: C.btn2,
            onClick: async () => {
              setMsg('恢复中…')
              try { const d = await post('/config', { reset: 1 }); setCfg(d.config); setMsg('已恢复默认') }
              catch (e) { setMsg('恢复失败：' + String(e)) }
            },
          }, '恢复默认'),
          h('button', { ...hov,
            style: C.btn2,
            onClick: async () => {
              setMsg('正在用默认浏览器打开…')
              try {
                const r = await get('/open')
                setMsg(r && r.ok ? '已打开浏览器 · ' + (r.url || '') : '打开失败')
              } catch (e) {
                // 最常见的原因：宿主还是旧的（没彻底重启），路由不存在 → 404
                setMsg('打开失败（宿主可能没重启）：也可以在浏览器里直接打开数据目录下的 星图.html')
              }
            },
          }, '浏览器打开星图'),
        ),

        // 全屏：只留 ESC 退出
        full ? h('div', {
          style: { position: 'fixed', left: 0, right: 0, top: 38, bottom: 0, zIndex: 9999, background: '#05090f' },
        },
          h('iframe', {
            ref: big, src: API + '/star?hudtop=58&esc=1',
            style: { width: '100%', height: '100%', border: '0', display: 'block' },
            title: 'Nebula Full',
          }),
          h('div', {
            style: {
              position: 'absolute', left: 12, top: 8, zIndex: 2, display: 'flex', alignItems: 'center', gap: 10,
            },
          },
            h('button', { ...hov,
              style: { ...C.btn2, padding: '4px 12px', background: 'rgba(8,16,28,.75)' },
              onClick: () => setFull(false),
            }, '关闭 ✕'),
            h('span', { style: { color: '#8fb0cf', fontSize: 11, textShadow: '0 1px 2px #000' } }, 'ESC 退出'))) : null,
      )
    }

    // ── 设置页：星云心枢（上下文注入 + 心境来源） ──────────────────────────────────────────
    // 把 mind-config.json 的 mood 段做成界面：三选一 + 自动识别 + 测试。
    // 别人装了包不用手抠 JSON；认错了也能手动改路径和字段。
    const S = {
      wrap: { padding: '2px 0', fontSize: 13, lineHeight: 1.7, color: 'inherit' },
      title: { fontSize: 14, fontWeight: 600, marginBottom: 4, color: 'inherit' },
      sub: { opacity: 0.62, fontSize: 12, marginBottom: 12, lineHeight: 1.7 },
      box: {
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 8,
        padding: '10px 12px',
        marginBottom: 10,
        background: 'var(--dsw-alias-bg-layer-1, transparent)',
      },
      lbl: { fontSize: 12.5, marginBottom: 5, opacity: 0.85 },
      wide: {
        width: '100%',
        boxSizing: 'border-box',
        padding: '5px 9px',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'transparent',
        color: 'inherit',
        fontSize: 12.5,
        outline: 'none',
      },
      row: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' },
      cand: {
        padding: '7px 10px',
        borderRadius: 6,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'transparent',
        cursor: 'pointer',
        marginBottom: 6,
      },
      msg: { marginTop: 4, fontSize: 12, lineHeight: 1.6, color: 'var(--dsw-alias-state-success-primary, #2e9e5b)' },
      btn: {
        border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 6, padding: '5px 12px',
        background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12.5,
      },
      on: {
        border: '1px solid var(--dsw-alias-state-business-primary, #5da8ff)',
        background: 'var(--dsw-alias-state-business-primary, #5da8ff)',
        color: '#fff', borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontSize: 12.5,
      },
    }

    function Section() {
      const [tab, setTab] = useState('builtin')
      const [file, setFile] = useState('')
      const [map, setMap] = useState({})
      const [url, setUrl] = useState('')
      const [tmo, setTmo] = useState(800)
      const [list, setList] = useState([])
      const [msg, setMsg] = useState('')
      const [busy, setBusy] = useState(false)
      // ── 语音输出（TTS） ──
      const [ttsTab, setTtsTab] = useState('none')
      const [ttsUrl, setTtsUrl] = useState('')
      const [ttsFile, setTtsFile] = useState('')
      const [ttsList, setTtsList] = useState([])
      const [ttsMsg, setTtsMsg] = useState('')
      const [ttsBridge, setTtsBridge] = useState(null)   // 「生成接收端」的结果
      const [ttsBusy, setTtsBusy] = useState(false)
      // ── 上下文注入（跨会话）──
      // ── 上下文注入（星图记忆往哪些会话走）──
      const [injCfg, setInjCfg] = useState({ mode: 'global', sessions: [], workspaces: [] })
      const [injTargets, setInjTargets] = useState({ sessions: [], workspaces: [] })
      const [injMsg, setInjMsg] = useState('')
      const [injBusy, setInjBusy] = useState(false)
      // 配置里可能留着已经不在的会话/工作区（删掉的会话、换了名的目录）——列表里看不到，
      // 也就取消不掉，计数就会跟勾选对不上。拿当前列表过一遍，只留还存在的。
      const injPrune = (cfg, t) => {
        const out = Object.assign({}, cfg)
        const tS = (t && t.sessions) || []
        const tW = (t && t.workspaces) || []
        if (tS.length > 0) {
          const ids = tS.map((s) => s.id)
          out.sessions = (cfg.sessions || []).filter((x) => ids.indexOf(x) >= 0)
        }
        if (tW.length > 0) {
          const low = tW.map((w) => String(w.path).toLowerCase())
          out.workspaces = (cfg.workspaces || []).filter((x) => low.indexOf(String(x).toLowerCase()) >= 0)
        }
        return out
      }
      useEffect(() => {
        let stop = false
        const tick = async () => {
          try {
            const r = await get('/inject-targets')
            const t = { sessions: r.sessions || [], workspaces: r.workspaces || [] }
            if (!stop) {
              setInjTargets(t)
              setInjCfg((cc) => Object.assign(injPrune(cc, t), { _t: Date.now() }))
            }
          } catch (e) { /* 宿主旧/暂时读不到就保持现状 */ }
        }
        tick()
        const t = setInterval(tick, 8000)
        return () => { stop = true; clearInterval(t) }
      }, [])
      useEffect(() => {
        (async () => {
          try {
            const r = await get('/mood-sources')
            setList(r.list || [])
            const c = r.cfg || {}
            setTab(c.provider || 'builtin')
            if (c.file) setFile(String(c.file).replace(/\\/g, '/'))
            if (c.map) setMap(c.map)
            if (c.url) setUrl(c.url)
            if (c.timeoutMs) setTmo(c.timeoutMs)
          } catch (e) { setMsg('读不到配置：' + e.message) }
          try {
            const r2 = await get('/tts-sources')
            setTtsList(r2.list || [])
            const c2 = r2.cfg || {}
            setTtsTab(c2.provider || 'none')
            if (c2.url) setTtsUrl(c2.url)
            if (c2.file) setTtsFile(String(c2.file).replace(/\\/g, '/'))
          } catch (e) { /* TTS 是附加功能，读不到不影响心境那块 */ }
          try {
            const r3 = await get('/inject')
            if (r3 && r3.inject) setInjCfg({
              mode: r3.inject.mode || 'global',
              sessions: r3.inject.sessions || [],
              workspaces: r3.inject.workspaces || [],
            })
          } catch (e) { /* 旧宿主没有这个接口，按全局显示 */ }
          try {
            const r4 = await get('/inject-targets')
            const t4 = { sessions: r4.sessions || [], workspaces: r4.workspaces || [] }
            setInjTargets(t4)
            if (r4.inject) setInjCfg((c) => injPrune(Object.assign({}, c, {
              mode: r4.inject.mode || c.mode,
              sessions: r4.inject.sessions || c.sessions,
              workspaces: r4.inject.workspaces || c.workspaces,
            }), t4))
          } catch (e) { /* 同上 */ }
        })()
      }, [])

      const body = () => {
        const b = { provider: tab }
        if (tab === 'file') { b.file = file; b.map = map }
        if (tab === 'http') { b.url = url; b.timeoutMs = Number(tmo) || 800 }
        return b
      }

      const save = async () => {
        setBusy(true); setMsg('')
        try {
          const r = await post('/mood-config', body())
          setMsg(r.ok ? '存好了。下一次读状态就换这路（不用重启）。' : '存失败：' + (r.err || ''))
        } catch (e) { setMsg('存失败：' + e.message) }
        setBusy(false)
      }

      const test = async () => {
        setBusy(true); setMsg('')
        try {
          const r = await post('/mood-test', body())
          if (r.ok) {
            const g = r.got || {}
            const ds = g.dims || {}
            const n = Object.keys(ds).filter((k) => ds[k] > 0).length
            setMsg('读到 ' + (Math.round((g.value || 0) * 10) / 10) + ' · ' + n + '/7 维 · 来源 ' + (g.source || '?'))
          } else setMsg('测试失败：' + (r.err || ''))
        } catch (e) { setMsg('测试失败：' + e.message) }
        setBusy(false)
      }

      // 心境那边一键自动识别：挑第一个「非自带」的候选（dims 多的优先，后端已排好）
      const autoMood = () => {
        const c = list.find((x) => !x.builtin)
        if (!c) {
          setMsg('没在本机扫到别的情绪状态文件。可能是那些插件没装、没跑过，或者形状对不上——这时直接填路径也可以。')
          return
        }
        pick(c)
        setMsg('识别到 ' + c.path + '（' + c.kind + '，' + c.dims + '/7 维）。点「测试一下」确认能读，再「保存」。')
      }

      const ttsBody = () => {
        const b = { provider: ttsTab }
        if (ttsTab === 'http') b.url = ttsUrl
        if (ttsTab === 'file') b.file = ttsFile
        return b
      }

      const saveTts = async () => {
        setTtsBusy(true); setTtsMsg('')
        try {
          const r = await post('/tts-config', ttsBody())
          setTtsMsg(r.ok ? '存好了。之后每次心境变化会按这路送出去。' : '存失败：' + (r.err || ''))
        } catch (e) { setTtsMsg('存失败：' + e.message) }
        setTtsBusy(false)
      }

      const testTts = async () => {
        setTtsBusy(true); setTtsMsg('')
        try {
          const r = await post('/tts-test', {})
          if (r.ok) {
            const p = r.payload || {}
            setTtsMsg('推成功。这次送的是 节奏 ' + p.rate + '% · 力度 ' + p.volume + 'dB · 黏人 ' + p.clingy + ' · 距离 ' + p.distance)
          } else setTtsMsg('推失败：' + ((r.result && r.result.error) || r.err || '对方没有响应'))
        } catch (e) { setTtsMsg('推失败：' + e.message) }
        setTtsBusy(false)
      }

      // 把现成的接收端抄到数据目录，然后告诉用户怎么跑。起不起、什么时候起，他自己定。
      const makeBridge = async () => {
        setTtsBusy(true); setTtsMsg('')
        try {
          const r = await post('/tts-bridge', {})
          if (r.ok) { setTtsBridge(r); setTtsMsg('接收端放到 ' + r.file + '。你自己开一个窗口跑下面那条命令就行——插件不会替你启动它。') }
          else setTtsMsg('生成失败：' + (r.err || ''))
        } catch (e) { setTtsMsg('生成失败：' + e.message) }
        setTtsBusy(false)
      }

      const autoTts = () => {
        const h1 = ttsList.find((x) => x.kind === 'http')
        const d1 = ttsList.find((x) => x.kind === 'dir')
        const c1 = ttsList.find((x) => x.kind === 'cli')
        if (h1) { setTtsTab('http'); setTtsUrl(h1.url); setTtsMsg('识别到本机语音服务 ' + h1.url + '。填好接口路径（比如 /tts）再点「试推一次」。'); return }
        if (c1) { setTtsTab('file'); setTtsMsg('识别到命令行工具 ' + c1.path + '。这个跑的是子进程，插件这边只能给它写文件——选「写文件」填个路径，让它去读。'); return }
        if (d1) { setTtsTab('http'); setTtsMsg('找到目录 ' + d1.path + '，但它可能是个模型工程而不是常驻服务。先把它启动起来（一般会占一个端口），再回来点一次「自动识别」。'); return }
        setTtsMsg('没扫到本地语音服务或模型目录。本插件自己不发声，可以先用「写文件」把参数写出去，让你的语音插件来读。')
      }

      // 选中的那种蓝底按钮，鼠标放上去别把底色盖掉，只提亮一点
      const hovChip = (active) => (active ? {
        onMouseEnter: (e) => { e.currentTarget.style.filter = 'brightness(1.12) saturate(1.05)' },
        onMouseLeave: (e) => { e.currentTarget.style.filter = '' },
      } : hov)

      const chip = (k, label) => h('button', { ...hovChip(tab === k),
        key: k, onClick: () => { setTab(k); setMsg('') },
        style: Object.assign({}, S.btn, tab === k ? S.on : null, { margin: 0 }),
      }, label)

      const pick = (c) => { setFile(c.path); setMap(c.map || {}); setTab('file'); setMsg('') }

      const ttsChip = (k, label) => h('button', { ...hovChip(ttsTab === k),
        key: k, onClick: () => { setTtsTab(k); setTtsMsg('') },
        style: Object.assign({}, S.btn, ttsTab === k ? S.on : null, { margin: 0 }),
      }, label)

      // ── 上下文注入：星图记忆往哪几间会话走（默认全局，也可以按会话 / 工作区）──
      const injUpd = (patch) => setInjCfg((c) => Object.assign({}, c, patch, { _t: Date.now() }))
      const injMode = (k, label) => h('button', {
        key: k,
        style: Object.assign({}, S.btn, { padding: '3px 12px', borderRadius: 999, fontSize: 12, margin: 0 },
          injCfg.mode === k ? { borderColor: 'var(--dsw-alias-state-business-primary, #5da8ff)', color: 'var(--dsw-alias-state-business-primary, #5da8ff)' } : null),
        onClick: () => { setInjCfg((c) => Object.assign({}, c, { mode: k })); setInjMsg('') },
      }, label)
      const injSame = (key, a, b) => key === 'workspaces'
        ? String(a).toLowerCase() === String(b).toLowerCase()
        : String(a) === String(b)
      const injChecked = (key, id) => (injCfg[key] || []).some((v) => injSame(key, v, id))
      const injToggle = (key, id) => {
        const vals = injCfg[key] || []
        const on = vals.some((v) => injSame(key, v, id))
        injUpd({ [key]: on ? vals.filter((v) => !injSame(key, v, id)) : vals.concat([id]) })
      }
      const injSave = async () => {
        setInjBusy(true); setInjMsg('')
        try {
          const live = injPrune(injCfg, injTargets)
          const r = await post('/inject', {
            inject: { mode: live.mode, sessions: live.sessions || [], workspaces: live.workspaces || [] },
          })
          if (r.ok) {
            setInjCfg({ mode: r.inject.mode, sessions: r.inject.sessions || [], workspaces: r.inject.workspaces || [] })
            setInjMsg('存好了，下一轮就按这个范围带。')
          } else setInjMsg('存失败：' + (r.err || ''))
        } catch (e) { setInjMsg('存失败：' + e.message) }
        setInjBusy(false)
      }
      const injTickRow = (on, title, sub, onToggle) => h('label', {
        style: { display: 'flex', gap: 7, alignItems: 'flex-start', padding: '5px 2px', cursor: 'pointer', borderBottom: '1px solid var(--dsw-alias-border-l2)' },
      },
        h('input', { type: 'checkbox', checked: on, onChange: onToggle, style: { marginTop: 3 } }),
        h('span', { style: { flex: '1 1 auto', minWidth: 0, lineHeight: 1.5 } },
          h('span', { style: { fontSize: 12.5 } }, title),
          sub ? h('span', { style: { display: 'block', fontSize: 11, opacity: 0.5, wordBreak: 'break-all' } }, sub) : null))
      const injList = () => h('div', { style: { maxHeight: 260, overflowY: 'auto', marginTop: 8 } },
        injCfg.mode === 'session'
          ? ((injTargets.sessions || []).length === 0
            ? h('div', { style: { fontSize: 12, opacity: 0.55, padding: '6px 2px' } }, '还没有活着的会话，开一个就会自己冒出来。')
            : (injTargets.sessions || []).map((s) => injTickRow(
              injChecked('sessions', s.id),
              s.title || '未命名会话',
              s.id,
              () => injToggle('sessions', s.id))))
          : (injCfg.mode === 'workspace'
            ? ((injTargets.workspaces || []).length === 0
              ? h('div', { style: { fontSize: 12, opacity: 0.55, padding: '6px 2px' } }, '还没有工作区。')
              : (injTargets.workspaces || []).map((w) => injTickRow(
                injChecked('workspaces', w.path),
                w.title || w.path,
                w.path,
                () => injToggle('workspaces', w.path))))
            : null))


      return h('div', { style: S.wrap },
        h('div', { style: S.title }, '星云心枢'),
        h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l2)', margin: '6px 0 14px' } }),
        h('div', { style: S.title }, '上下文注入'),
        h('div', { style: S.sub }, '星图记忆注入到哪些会话：默认所有会话都带；也可以只给点名的会话，或者按工作区圈出来——不同 agent / 项目各拿各的，别把记忆串在一处。'),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          injMode('global', '全局'), injMode('session', '按会话'), injMode('workspace', '按工作区')),
        injCfg.mode === 'global'
          ? null
          : h('div', { style: Object.assign({}, S.box, { marginTop: 8, marginBottom: 4, padding: '4px 10px' }) }, injList()),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' } },
          h('button', { ...hov, style: Object.assign({}, S.btn, { margin: 0, opacity: injBusy ? .6 : 1 }), disabled: injBusy, onClick: injSave }, '保存'),
          h('span', { style: { fontSize: 12, opacity: 0.6 } },
            injCfg.mode === 'global' ? '所有会话' : (injCfg.mode === 'session' ? (injCfg.sessions || []).length + ' 间会话' : (injCfg.workspaces || []).length + ' 个工作区'))),
        injMsg ? h('div', { style: S.msg }, injMsg) : null,
        h('div', { style: Object.assign({}, C.note, { marginTop: 8 }) },
          '存在 mind-config.json 的 inject 段里（只动这一段）。保存后下一轮生效；换范围后没被圈中的会话，下一轮就不带星图记忆。'),

        h('div', { style: { height: 1, background: 'var(--dsw-alias-border-l2)', margin: '16px 0 14px' } }),
        h('div', { style: S.title }, '心境来源'),
        h('div', { style: S.sub }, '这块心情从哪来。默认用自带的引擎——八维、激素、好感两层、安全度都靠它；沉海在记忆星图那边。也可以换成别的情绪插件。'),

        h('div', { style: { display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' } },
          chip('builtin', '自带引擎'), chip('file', '读本地文件'), chip('http', '调用接口'),
          h('button', { ...hov,
            style: Object.assign({}, S.btn, {
              margin: 0, borderColor: 'var(--dsw-alias-state-business-primary, #5da8ff)',
              color: 'var(--dsw-alias-state-business-primary, #5da8ff)',
            }),
            onClick: autoMood,
          }, '自动识别')),

        tab === 'builtin' ? h('div', { style: S.box },
          h('div', { style: { color: '#9fd8b0', fontSize: 11.5, marginBottom: 4 } }, '自带引擎 · 全功能'),
          h('div', { style: C.note }, '八维情绪、七种激素、双层情绪、好感两层（托底 / 起伏）、安全度·唤醒度·显著度——只有这路能给。数据在 心事本/mood-state.json。'),
        ) : null,

        tab === 'file' ? h('div', { style: S.box },
          h('div', { style: S.lbl }, '状态文件路径'),
          h('div', { style: S.row },
            h('input', {
              style: Object.assign({}, S.wide, { flex: '1 1 auto' }),
              value: file, placeholder: 'C:/Users/你/.dsh/某某插件/state.json',
              onChange: (e) => setFile(e.target.value),
            })),
          h('div', { style: Object.assign({}, C.note, { marginBottom: 8 }) },
            '认得出两种形状：嵌套的 moods.__default__.mood，或者扁平的 value / mood + dims + reason。'),

          list.filter((c) => !c.builtin).length ? [
            h('div', { key: 'k', style: S.lbl }, '本机找到的（点一下就用它）'),
            ...list.filter((c) => !c.builtin).map((c) => h('div', { key: c.path, style: S.cand, onClick: () => pick(c) },
              h('div', { style: { fontSize: 11.5, color: '#cfe2f7', wordBreak: 'break-all' } }, c.path),
              h('div', { style: { fontSize: 10.5, color: '#6f8aa6', marginTop: 2 } },
                c.kind + ' · 心情 ' + c.value + ' · ' + c.dims + '/7 维'))),
          ] : h('div', { key: 'k', style: C.note }, '没扫到别的情绪文件（或者它们形状对不上）。可以直接填路径。'),

          h('div', { key: 'm', style: Object.assign({}, C.note, { marginTop: 10 }) },
            '字段映射（留空就按上面的形状自动认）：'),
          [['value', '心情值'], ['dims', '八维'], ['reason', '一句话']].map(([k, lbl]) =>
            h('div', { key: k, style: Object.assign({}, S.row, { marginTop: 4 }) },
              h('span', { style: { width: 64, color: '#8fb0cf', fontSize: 11 } }, lbl),
              h('input', {
                style: Object.assign({}, S.wide, { flex: '1 1 auto' }),
                value: map[k] || '', placeholder: '$.' + k,
                onChange: (e) => setMap(Object.assign({}, map, { [k]: e.target.value })),
              }))),
        ) : null,

        tab === 'http' ? h('div', { style: S.box },
          h('div', { style: S.lbl }, '接口地址'),
          h('div', { style: S.row },
            h('input', {
              style: Object.assign({}, S.wide, { flex: '1 1 auto' }),
              value: url, placeholder: 'http://127.0.0.1:1234/mood',
              onChange: (e) => setUrl(e.target.value),
            })),
          h('div', { style: S.row },
            h('span', { style: { color: '#8fb0cf', fontSize: 11 } }, '超时'),
            h('input', {
              style: Object.assign({}, C.input, { width: 70 }),
              value: tmo, onChange: (e) => setTmo(e.target.value),
            }),
            h('span', { style: { color: '#8fb0cf', fontSize: 11 } }, '毫秒')),
          h('div', { style: C.note },
            '对方返回 {"value": 71.2, "dims": {...}, "reason": "..."} 就行。超时没回就退回自带引擎，不会让面板卡住。'),
        ) : null,

        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
          h('button', { ...hov, style: Object.assign({}, S.btn, { opacity: busy ? .6 : 1 }), disabled: busy, onClick: save }, '保存'),
          h('button', { ...hov, style: Object.assign({}, S.btn, { opacity: busy ? .6 : 1 }), disabled: busy, onClick: test }, '测试一下')),

        msg ? h('div', { style: S.msg }, msg) : null,

        // ── 语音输出 ───────────────────────────────────────────────
        h('div', { style: { height: 1, background: 'rgba(120,180,255,.14)', margin: '22px 0 18px' } }),

        h('div', { style: S.title }, '语音输出'),
        h('div', { style: S.sub },
          '这个插件自己不发声。它算出「现在该怎么说话」——节奏、力度、黏人度、距离感——然后交给你的语音插件。'),
        h('div', { style: Object.assign({}, C.note, { marginBottom: 8 }) },
          '没有 IndexTTS 也行：随便什么 TTS 都行，只要能读一个 JSON。三种用法见下。'),

        h('div', { style: { display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' } },
          ttsChip('none', '只算不推'), ttsChip('http', '调接口'), ttsChip('file', '写文件'),
          h('button', { ...hov,
            style: Object.assign({}, S.btn, {
              margin: 0, borderColor: 'var(--dsw-alias-state-business-primary, #5da8ff)',
              color: 'var(--dsw-alias-state-business-primary, #5da8ff)',
            }),
            onClick: autoTts,
          }, '自动识别')),

        h('div', { style: Object.assign({}, C.note, { marginBottom: 8 }) },
          ttsTab === 'none'
            ? '当前：未接语音。参数照常算，但不往外送。'
            : (ttsTab === 'http'
              ? '当前：调接口 → ' + (ttsUrl || '（还没填地址）')
              : '当前：写文件 → ' + (ttsFile || '（还没填路径）'))),

        ttsTab === 'none' ? h('div', { style: S.box },
          h('div', { style: { color: '#9fd8b0', fontSize: 11.5, marginBottom: 4 } }, '只算不推 · 默认'),
          h('div', { style: C.note },
            '参数照常算出来，但不往外送。想让语音插件用的话，读 /api/dsh-nebula-mind/state 里的 speech 字段（rate / volume / clingy / distance / mood / label），每次请求现取现用。'),
        ) : null,

        ttsTab === 'http' ? h('div', { style: S.box },
          h('div', { style: S.lbl }, '接口地址（只允许本机或内网）'),
          h('div', { style: S.row },
            h('input', {
              style: Object.assign({}, S.wide, { flex: '1 1 auto' }),
              value: ttsUrl, placeholder: 'http://127.0.0.1:9880/tts',
              onChange: (e) => setTtsUrl(e.target.value),
            })),
          h('div', { style: C.note },
            '心境一变就 POST 一次；「试推一次」是手动验通，不改变这个时机。JSON 长这样：{"rate":-9.5,"volume":0,"clingy":0.52,"distance":0.52,"mood":71.6,"label":"甜"}。'),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 } },
            h('button', { ...hov,
              style: Object.assign({}, S.btn, { opacity: ttsBusy ? .6 : 1 }),
              disabled: ttsBusy,
              onClick: makeBridge }, '生成一个接收端'),
            h('span', { style: C.note }, '不用自己写服务，拿来就能收')),
          h('div', { style: C.note },
            '点了只是把一份小脚本放到你的数据目录，并把命令列在下面。它不会自己跑起来——想用的时候你开个窗口执行那条命令，不想用就当没这回事。'),
          ttsBridge ? h('div', { style: Object.assign({}, S.msg, { userSelect: 'text' }) },
            '文件：' + ttsBridge.file + '\n命令：' + ttsBridge.cmd +
            '\n然后上面地址填 ' + ttsBridge.url + '，点「试推一次」看通不通。') : null,
        ) : null,

        ttsTab === 'file' ? h('div', { style: S.box },
          h('div', { style: S.lbl }, '写到哪里'),
          h('div', { style: S.row },
            h('input', {
              style: Object.assign({}, S.wide, { flex: '1 1 auto' }),
              value: ttsFile, placeholder: 'D:/my-tts/speech.json',
              onChange: (e) => setTtsFile(e.target.value),
            })),
          h('div', { style: C.note },
            '心境一变就写一份 JSON 覆盖这个文件，让语音插件轮询它。适合不想开 HTTP 服务的场景。'),
        ) : null,

        ttsList.length ? h('div', { style: Object.assign({}, C.note, { marginTop: 8 }) },
          '本机扫到 ' + ttsList.length + ' 个可能能用的：' +
          ttsList.slice(0, 4).map((x) => (x.path || x.url)).join(' · ')) : null,

        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 } },
          h('button', { ...hov, style: Object.assign({}, S.btn, { opacity: ttsBusy ? .6 : 1 }), disabled: ttsBusy, onClick: saveTts }, '保存'),
          h('button', { ...hov,
            style: Object.assign({}, S.btn, { opacity: (ttsBusy || ttsTab === 'none') ? .45 : 1 }),
            disabled: ttsBusy || ttsTab === 'none',
            onClick: testTts }, '试推一次')),

        h('div', { style: Object.assign({}, C.note, { marginTop: 10 }) },
          '别的东西想接这组数：字段是 rate（节奏 %）、volume（力度 dB）、clingy、distance；三种送法和四种覆盖模式见 README 的「语音输出」。'),

        ttsMsg ? h('div', { style: S.msg }, ttsMsg) : null,

      )
    }

    function Icon() { return h('span', { style: { fontSize: 14 } }, '✧') }

    function apply(ctx) {
      const slots = ctx.get('slots')
      if (!slots) return
      const safe = (fn) => { try { fn() } catch (e) { console.warn('[nebula-mind] slot', e) } }
      safe(() => slots.inject('main', () => slots.register({ name: 'main', key: 'yu-mind' }, Config)))
      safe(() => slots.inject('sidebar.panellist', () =>
        slots.register({ name: 'sidebar.panellist', id: 'yu-mind', order: 20, label: () => '记忆星图' }, Icon)))
      safe(() => slots.inject('main', () => slots.register({ name: 'main', key: 'yu-mood' }, Mood)))
      safe(() => slots.inject('sidebar.panellist', () =>
        slots.register({ name: 'sidebar.panellist', id: 'yu-mood', order: 21, label: () => '心境' }, Icon)))
      safe(() => slots.inject('settings.section', () =>
        slots.register({ name: 'settings.section', id: 'yu-mood-src', order: 54, label: () => '星云心枢' }, Section)))
    }

    return { apply, inject: ['slots'] }
  },
})
