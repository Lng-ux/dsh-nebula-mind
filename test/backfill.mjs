// test/backfill.mjs —— 补录（backfill）与「最近记得的事」的日期窗口
// 只用临时目录（NEBULA_HOME / NEBULA_MIND 都指过去），绝不碰真账。
// 跑法：node test/backfill.mjs
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const XIN = join(ROOT, 'python', 'xin.py')
const PYDIR = join(ROOT, 'python')
// 临时目录放仓库 tmp/ 下：本机有的 Python（比如某些 venv）写不了系统临时目录，
// 但仓库目录都能写。测试结束会删掉，不留垃圾。
mkdirSync(join(ROOT, 'tmp'), { recursive: true })
const TMP = mkdtempSync(join(ROOT, 'tmp', 'backfill-'))
const HOME = join(TMP, 'home')
const MIND = join(TMP, 'memory')
mkdirSync(HOME, { recursive: true })
mkdirSync(MIND, { recursive: true })

// 宿主在 import 时就读 env，必须先设好再 import（下面动态 import）
process.env.NEBULA_HOME = HOME
process.env.NEBULA_MIND = MIND

const ENV = {
  ...process.env,
  NEBULA_HOME: HOME,
  NEBULA_MIND: MIND,
  PYTHONUTF8: '1',
  PYTHONIOENCODING: 'utf-8',
}
// 不用 NEBULA_PYTHON：那是插件自己的解释器，未必能写测试目录；xin.py 只用标准库。
const PY = process.env.BACKFILL_PY || (process.platform === 'win32' ? 'python' : 'python3')

let fails = 0
function ok(name, cond, extra) {
  if (!cond) fails++
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '\n     ' + String(extra).trim()))
}
function py(...args) {
  return spawnSync(PY, [XIN, ...args], { env: ENV, encoding: 'utf8' })
}
function pyCode(code) {
  return spawnSync(PY, ['-c', code], { env: ENV, encoding: 'utf8', cwd: PYDIR })
}
function readNotes() {
  try {
    return readFileSync(join(MIND, 'notes.jsonl'), 'utf8')
      .split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
  } catch {
    return []
  }
}
function ymd(offset) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const T0 = ymd(0)      // 今天
const T3 = ymd(-3)     // 三天前，7 天窗口内
const T20 = ymd(-20)   // 二十天前，7 天窗口外

// ── 1. 补录今天：dates / at / via / last_hit / 权重 ─────────────
let r = py('backfill', '--text', '今天他提了一句买书', '--via', '他说的', '--date', T0)
ok('补录今天：退出码 0', r.status === 0, r.stderr)
let rows = readNotes()
ok('补录写进 notes.jsonl', rows.length === 1, JSON.stringify(rows))
ok('dates 就是那一天', JSON.stringify(rows[0] && rows[0].dates) === JSON.stringify([T0]), rows[0] && rows[0].dates)
ok('at 是纯日期，不编造钟点', rows[0] && rows[0].at === T0, rows[0] && rows[0].at)
ok('via 保留来源', rows[0] && rows[0].via === '他说的', rows[0] && rows[0].via)
ok('不把补录当刚刚发生（last_hit 为 null）', rows[0] && rows[0].last_hit === null, rows[0] && rows[0].last_hit)
ok('权重照常算出来', rows[0] && rows[0].w > 0, rows[0] && rows[0].w)

// ── 2. 补录旧事：深度按日期衰减，而不是按“现在” ───────────────
r = py('backfill', '--text', '三周前说过的搬家', '--via', '他说的', '--date', T20)
rows = readNotes()
const old = rows.find((x) => x.text === '三周前说过的搬家')
ok('补录旧事：退出码 0', r.status === 0, r.stderr)
ok('旧事 dates 记的是那一天', old && old.dates && old.dates[0] === T20, old && old.dates)
ok('旧事按日期衰减（depth=2，不是 1）', old && old.depth === 2, old && old.depth)

// ── 3. 带钟点也认，日期部分进 dates ───────────────────────────
r = py('backfill', '--text', '那天晚上他说了句晚安', '--via', '他说的', '--date', T3 + ' 21:30')
rows = readNotes()
const timed = rows.find((x) => x.text === '那天晚上他说了句晚安')
ok('带钟点的日期可用', r.status === 0, r.stderr)
ok('带钟点：at 归一成 ISO 风格', timed && timed.at === T3 + 'T21:30:00', timed && timed.at)
ok('带钟点：dates 只留日期', timed && timed.dates[0] === T3, timed && timed.dates)

// ── 4. 去重：同文本（仅标点/空白不同）不再写 ───────────────────
const before = readNotes().length
r = py('backfill', '--text', '  三周前说过的搬家。', '--via', '他说的', '--date', T20)
ok('重复补录：退出码 0（跳过不算失败）', r.status === 0, r.stderr)
ok('重复补录打印「已存在 #id」', /已存在 #\d+/.test(r.stdout), r.stdout)
ok('重复补录没有新增记录', readNotes().length === before, readNotes().length)

// ── 5. 日期不合格就拒绝，而且不落账 ───────────────────────────
const beforeBad = readNotes().length
r = py('backfill', '--text', '日期写错的一条', '--via', '他说的', '--date', '12月5号')
ok('非法日期：退出码 2', r.status === 2, r.status)
r = py('backfill', '--text', '未来的一条', '--via', '他说的', '--date', ymd(2))
ok('未来日期：退出码 2', r.status === 2, r.status)
r = py('backfill', '--text', '没写日期', '--via', '他说的')
ok('缺 --date 被拒绝', r.status !== 0, r.status)
ok('被拒的都没写进账', readNotes().length === beforeBad, readNotes().length)

// ── 6. 普通 add 不受影响：不产生 dates 字段 ───────────────────
r = py('add', '现在的随手一条', '--via', '我自己想的')
rows = readNotes()
const plain = rows.find((x) => x.text === '现在的随手一条')
ok('普通 add 仍可用', r.status === 0 && !!plain, r.stderr)
ok('普通 add 不带 dates 字段', plain && !('dates' in plain), plain && Object.keys(plain))

// ── 7. 老记录兼容：手写一条没有 dates / 没有 ts 的 ────────────
const legacy = { id: 900, at: T3, text: '老账里没有 dates 的记录', w: 1.2, via: '我自己想的', schema: 1 }
appendFileSync(join(MIND, 'notes.jsonl'), JSON.stringify(legacy) + '\n')
let pr = pyCode("import mindlib as M; print(M.dates_of({'at': '2026-12-07'}))")
ok('老记录无 dates：dates_of 退回 at 的日期', pr.status === 0 && pr.stdout.includes('2026-12-07'), pr.stdout + pr.stderr)
pr = pyCode("import mindlib as M; print(M.dates_of({'at': '2026-12-07', 'dates': ['2026-11-01']}))")
ok('有 dates 时以 dates 为准', pr.status === 0 && pr.stdout.includes('2026-11-01'), pr.stdout + pr.stderr)

// 摘要这块只留 4 个名额（不足时用窗口外补位），端到端测窗口前先把 fixture 收到 4 条，
// 免得被别的记录挤占。
const notesPath = join(MIND, 'notes.jsonl')
const kept = readNotes().filter((x) => x.text !== '现在的随手一条')
writeFileSync(notesPath, kept.map((x) => JSON.stringify(x)).join('\n') + '\n')

// ── 8. 窗口过滤（纯函数，固定时钟 2026-12-08 22:00 本地） ─────
const { pickRecentNotes, buildDigest } = await import('../lib/host.js')
const NOW = new Date(2026, 11, 8, 22, 0, 0).getTime()
const sample = [
  { id: 1, text: '今天', at: '2026-12-08 09:00' },
  { id: 2, text: '三天前', at: '2026-12-05' },
  { id: 3, text: '二十天前', dates: ['2026-11-18'] },
  { id: 4, text: '没日期', w: 1 },
]
const picked = (days, limit = 4) => pickRecentNotes(sample, days, limit, NOW).map((x) => x.id)
ok('7 天窗口：先收今天与三天前', picked(7)[0] === 1 && picked(7)[1] === 2, JSON.stringify(picked(7)))
ok('不足 4 条时窗口外最近的补位（a）', JSON.stringify(picked(7)) === JSON.stringify([1, 2, 3, 4]), JSON.stringify(picked(7)))
ok('30 天窗口：二十天前回来了', picked(30).includes(3), JSON.stringify(picked(30)))
ok('1 天窗口：今天的在前，其余按时间补位、没日期垫底', JSON.stringify(picked(1)) === JSON.stringify([1, 2, 3, 4]), JSON.stringify(picked(1)))
ok('重要（importance=1）无视窗口', pickRecentNotes([{ id: 'p', at: '2026-01-01', importance: 1 }], 7, 4, NOW).map((x) => x.id).join() === 'p')
{
  const rows = [
    { id: 'a1', at: '2026-12-08' }, { id: 'a2', at: '2026-12-07' },
    { id: 'a3', at: '2026-12-06' }, { id: 'a4', at: '2026-12-05' },
    { id: 'old', at: '2026-11-01' },
  ]
  ok('窗口里够 4 条时，窗口外不挤进来', !pickRecentNotes(rows, 7, 4, NOW).some((x) => x.id === 'old'))
}
{
  const rows = [
    { id: 'p', at: '2026-01-01', importance: 1 },
    { id: 'b1', at: '2026-12-08' }, { id: 'b2', at: '2026-12-07' },
    { id: 'b3', at: '2026-12-06' }, { id: 'b4', at: '2026-12-05' },
  ]
  const got = pickRecentNotes(rows, 7, 4, NOW)
  ok('重要条目不被 4 个名额挤掉', got.some((x) => x.id === 'p') && got.length === 4, JSON.stringify(got.map((x) => x.id)))
}
ok('上限 limit 生效', JSON.stringify(picked(30, 2)) === JSON.stringify([1, 2]), JSON.stringify(picked(30, 2)))
ok('dates 字段参与判断（不只看 at）', pickRecentNotes([{ id: 'x', at: '2026-01-01', dates: ['2026-12-07'] }], 7, 4, NOW).length === 1)
ok('窗口按自然日：第 7 天当天算在内', pickRecentNotes([{ id: 'd7', at: '2026-12-02' }], 7, 4, NOW).length === 1)
ok('窗口按自然日：第 8 天不占 4 个名额', !pickRecentNotes([{ id: 'd1', at: '2026-12-08' }, { id: 'd2', at: '2026-12-07' }, { id: 'd3', at: '2026-12-06' }, { id: 'd4', at: '2026-12-05' }, { id: 'd8', at: '2026-12-01' }], 7, 4, NOW).some((x) => x.id === 'd8'))
ok('配错成 0 天时按默认 7 天', JSON.stringify(picked(0)) === JSON.stringify(picked(7)), JSON.stringify(picked(0)))
ok('valid_to 的记录不进摘要', pickRecentNotes([{ id: 'v', at: '2026-12-08', valid_to: '2026-12-08' }], 7, 4, NOW).length === 0)

// ── 9. 摘要端到端：默认 7 天 / 配置 30 天 / 配错回落 ────────────
const digest7 = await buildDigest()
ok('摘要里有「最近记得的事」', digest7.includes('最近记得的事'))
ok('摘要收进今天那条', digest7.includes('今天他提了一句买书'))
ok('摘要收进老记录（无 dates 也能读）', digest7.includes('老账里没有 dates 的记录'))
ok('摘要：不满 4 条时用窗口外最近的补位', digest7.includes('三周前说过的搬家'))
ok('摘要不编日期列号这类细节', !digest7.includes('日期列号') && !digest7.includes('2026-11-18'))

writeFileSync(join(MIND, 'mind-config.json'), JSON.stringify({ digest: { recent_days: 30 } }) + '\n')
const digest30 = await buildDigest()
ok('配置 recent_days=30：窗口外的旧事回来', digest30.includes('三周前说过的搬家'))

writeFileSync(join(MIND, 'mind-config.json'), JSON.stringify({ digest: { recent_days: 0 } }) + '\n')
const digestBad = await buildDigest()
ok('配置写坏（0）时仍能出摘要', digestBad.includes('最近记得的事'))

if (!process.env.KEEP_TMP) rmSync(TMP, { recursive: true, force: true })
else console.log('保留临时目录：' + TMP)
console.log(fails ? `\n${fails} 项没通过` : '\n全部通过')
if (fails) process.exitCode = 1
