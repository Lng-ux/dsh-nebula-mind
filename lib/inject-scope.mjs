// 星图记忆的注入范围：决定「哪些会话能拿到 星图 / 心境 这段上下文」。
//
// 以前这里是「自己填一段话，再选给谁」；现在不是了 —— 注入的东西就是星图本身，
// 这一块只决定它往哪儿走：默认所有会话，也可以只给点名的会话、或按工作区。
// 这样不同 agent / 不同项目各拿各的记忆，不会互相污染。

export const INJECT_MODES = ['global', 'session', 'workspace']

// 路径统一成 /、去尾斜杠；**保留大小写**（存进配置、显示在面板上都用原样，
// 否则保存过的小写路径和列表里的原路径对不上，勾选了也看不见勾）。
// 比较的时候才忽略大小写 —— Windows 的路径本来就不区分。
export function normPath(p) {
  return String(p == null ? '' : p)
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
}

// 只用来比较/去重的键：小写。
function pathKey(p) {
  return normPath(p).toLowerCase()
}

// 会话的工作目录是不是落在这个工作区里（子目录也算；大小写不敏感）。
export function cwdMatches(cwd, ws) {
  const a = pathKey(cwd)
  const b = pathKey(ws)
  if (!a || !b) return false
  return a === b || a.indexOf(b + '/') === 0
}

function uniqStrings(list, mapFn, keyFn) {
  const out = []
  const seen = new Set()
  for (const raw of list) {
    const v = mapFn(raw)
    const k = keyFn ? keyFn(v) : v
    if (!v || seen.has(k)) continue
    seen.add(k)
    out.push(v)
  }
  return out
}

// 读进来的配置长这样：{ mode: 'global' | 'session' | 'workspace', sessions: [id], workspaces: [路径] }
// 形状不对就当全局（保守：宁可多注入，也别悄悄断掉谁的记忆）。
export function normalizeInject(raw) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  let mode = INJECT_MODES.indexOf(o.mode) >= 0 ? o.mode : ''
  if (!mode) {
    // 旧版配置里是 entries（自己填的话），没有 mode：当成全局，别把老用户的注入弄丢。
    mode = 'global'
  }
  const sessions = uniqStrings(Array.isArray(o.sessions) ? o.sessions : [], (x) => String(x == null ? '' : x).trim())
  const workspaces = uniqStrings(Array.isArray(o.workspaces) ? o.workspaces : [], normPath, pathKey)
  return {
    mode,
    sessions: sessions.slice(0, 200),
    workspaces: workspaces.slice(0, 200),
  }
}

// 这间会话该不该拿到星图注入。
export function shouldInject(cfg, ctx) {
  const c = cfg && typeof cfg === 'object' ? cfg : {}
  if (c.mode === 'session') {
    const sid = String((ctx && ctx.sessionId) || '')
    return !!sid && (c.sessions || []).indexOf(sid) >= 0
  }
  if (c.mode === 'workspace') {
    const cwd = ctx && ctx.cwd ? ctx.cwd : ''
    if (!cwd) return false
    return (c.workspaces || []).some((w) => cwdMatches(cwd, w))
  }
  return true
}
