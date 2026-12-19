// 配置合并的回归测试：界面保存星图参数时，别的段不能被冲掉。
// 现场证据（2026-12-06）：writeConfig 以前只写 DEFAULTS 里的键，
// 于是 mind-config.json 的 emotion 段（心境三块比例）和 mood 段（心境来源）
// 在点一次「保存」之后就没了 —— 界面上看不出来，引擎却悄悄回默认。
import assert from 'node:assert/strict'
import { mergeConfig } from '../lib/config-merge.mjs'

const DEFAULTS = {
  L0_core: 1, L1_hot: 0.85, L2_warm: 0.55, L3_deep: 0.28, L4_attic: 0.06,
  half_base: 30, half_imp: 2.0, min_w: 0.02, nightly_at: '22:05', nightly_on: 1,
}

// 1. 别的段原样保留（这是主要目的）
const existing = {
  ...DEFAULTS,
  emotion: { surface_share: 0.7, phase_share: 0.6, dust: 0.02 },
  mood: { source: 'engine', priority: 'first-hand' },
  my_custom_section: { keep: true },
}
let out = mergeConfig(existing, { half_base: 45 }, DEFAULTS)
assert.equal(out.half_base, 45, '界面提交的值要生效')
assert.deepEqual(out.emotion, existing.emotion, 'emotion 段必须原样保留')
assert.deepEqual(out.mood, existing.mood, 'mood 段必须原样保留')
assert.deepEqual(out.my_custom_section, { keep: true }, '未知段也要保留')

// 2. 只提交一个键，其余键保持文件里的值，而不是被重置成默认
out = mergeConfig({ ...DEFAULTS, L2_warm: 0.9 }, { L0_core: 0.8 }, DEFAULTS)
assert.equal(out.L0_core, 0.8)
assert.equal(out.L2_warm, 0.9, '没提交的键不该回默认')

// 3. 非法值回落默认 / 合法时间才收
out = mergeConfig({ ...DEFAULTS }, { half_base: 'abc', nightly_at: '25:99' }, DEFAULTS)
assert.equal(out.half_base, DEFAULTS.half_base)
assert.equal(out.nightly_at, DEFAULTS.nightly_at)
out = mergeConfig({ ...DEFAULTS }, { nightly_at: '23:45' }, DEFAULTS)
assert.equal(out.nightly_at, '23:45')

// 4. 界面带上来的未知键不该写进文件（防注入新段）
out = mergeConfig({ ...DEFAULTS }, { evil: 1, __proto__: { x: 1 } }, DEFAULTS)
assert.equal(Object.prototype.hasOwnProperty.call(out, 'evil'), false)

// 5. stages 由宿主决定
out = mergeConfig({ ...DEFAULTS, stages: { M0: 'todo' } }, {}, DEFAULTS, { stages: { M0: 'done', M5: 'ready' } })
assert.deepEqual(out.stages, { M0: 'done', M5: 'ready' })

// 6. 恢复默认走的 DEFAULTS：夜里重放条数必须是 3（2026-12-19 现场：恢复默认后 replay_n 回 0）
import { readFileSync } from 'node:fs'
const hostSrc = readFileSync(new URL('../lib/host.js', import.meta.url), 'utf8')
const dm = hostSrc.match(/const DEFAULTS = \{([\s\S]*?)\n\}/)
assert.ok(dm, 'host.js 里找得到 DEFAULTS')
assert.match(dm[1], /replay_n:\s*3\b/, '恢复默认时 replay_n 必须是 3')

// 7. 界面默认值必须跟引擎（xin.py CONF_DEFAULT）一致：同名的键，两边得是同一个数
const pySrc = readFileSync(new URL('../python/xin.py', import.meta.url), 'utf8')
const pm = pySrc.match(/CONF_DEFAULT = \{([\s\S]*?)\n\}/)
assert.ok(pm, 'xin.py 里找得到 CONF_DEFAULT')
const norm = (v) => {
  const t = String(v).trim()
  const n = Number(t)
  return Number.isFinite(n) && t !== '' ? n : t.replace(/^['"]|['"]$/g, '')
}
const hostD = {}
for (const m of dm[1].matchAll(/([A-Za-z0-9_]+)\s*:\s*([^,\n]+)/g)) hostD[m[1]] = norm(m[2])
const pyD = {}
for (const m of pm[1].matchAll(/["']([A-Za-z0-9_]+)["']\s*:\s*([^,\n]+)/g)) pyD[m[1]] = norm(m[2])
const shared = Object.keys(hostD).filter((k) => k in pyD)
assert.ok(shared.length >= 20, '两边至少有 20 个同名默认键')
for (const k of shared) assert.equal(hostD[k], pyD[k], '界面默认值和引擎默认值不一致：' + k)

console.log('config-merge: 7 assertions ok')
