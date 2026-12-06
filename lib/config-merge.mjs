// 配置合并：界面保存星图参数时，别把文件里别的段（emotion / mood / 自定义键）一起冲掉。
// 这是纯函数，宿主的 writeConfig 和测试都只用它，方便在干净环境里验。

const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/

/**
 * @param {object} existing 文件里原有的完整配置（可能带 emotion / mood / 别的段）
 * @param {object} incoming 界面这次提交的值（只含自己渲染过的键）
 * @param {object} defaults 已知键的默认值（同时也是允许被规范化的键名表）
 * @param {object} [opts]
 * @param {object} [opts.stages] 要强制写入的 stages 段
 * @returns {object} 合并后的配置
 */
export function mergeConfig(existing, incoming, defaults, opts = {}) {
  const base = (existing && typeof existing === 'object' && !Array.isArray(existing)) ? { ...existing } : {}
  const patch = (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) ? incoming : {}

  // 只规范化「已知键」；未知键（emotion、mood、以后加的段）原样保留，界面提交的同名未知键也不认。
  for (const k of Object.keys(defaults)) {
    if (k === 'nightly_at') {
      const t = String(patch.nightly_at ?? base.nightly_at ?? '').trim()
      base[k] = TIME_RE.test(t) ? t : defaults[k]
      continue
    }
    const raw = patch[k] ?? base[k]
    const v = Number(raw)
    base[k] = Number.isFinite(v) ? v : defaults[k]
  }

  if (opts.stages) base.stages = { ...(base.stages || {}), ...opts.stages }
  return base
}
