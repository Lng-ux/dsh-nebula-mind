// 判官的两道门：
//   1) 只认真人发来的 user/qq 消息（runtime-context 这些宿主提示不算「对方说」）
//   2) 只在 turn/end 之后判，一轮最多一次
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'nebjudge-'))
process.env.NEBULA_HOME = dir
process.env.NEBULA_MIND = dir

const { lastUserAndAssistant, turnEnded, judgeKey } = await import('../lib/host.js')

let pass = 0
const ok = (cond, label) => {
  if (!cond) throw new Error('FAIL: ' + label)
  pass++
  console.log('ok   ' + label)
}
const um = (kind, text) => ({ type: 'user/message', data: { source: { kind }, content: [{ type: 'text', text }] } })
const am = (text) => ({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } })
const sess = (ev) => ({ snapshotEvents: () => ev })

// 1) runtime-context 不算对方的话
{
  const r = lastUserAndAssistant(sess([
    um('user', '我今天有点难过'),
    am('我在'),
    um('runtime-context', '【最近记得的事】……'),
  ]))
  ok(r.user === '我今天有点难过', '跳过 runtime-context，取到真正的 user 消息')
  ok(r.src === 'user', 'src 是 user')
}

// 2) qq 来源也认
{
  const r = lastUserAndAssistant(sess([um('qq', '笨鱼 你在干嘛'), am('在呢')]))
  ok(r.user === '笨鱼 你在干嘛' && r.src === 'qq', 'qq 来源算对方的话')
}

// 3) 只有宿主提示时 user 为空
{
  const r = lastUserAndAssistant(sess([um('time-context', 'Time sampled...'), am('嗯')]))
  ok(r.user === '', '只有 time-context 时不把提示当对方说')
}

// 4) turn/start 之后还没 turn/end → 这一轮没结束
ok(turnEnded(sess([{ type: 'turn/start', data: { turn: 1 } }, { type: 'step/end' }])) === false, '轮内不判')
ok(turnEnded(sess([{ type: 'turn/start', data: { turn: 1 } }, { type: 'turn/end', data: { turn: 1 } }])) === true, 'turn/end 后判')
ok(turnEnded(sess([{ type: 'turn/end' }, { type: 'turn/start' }])) === false, '新一轮开始后不判上一轮')
ok(turnEnded(sess([{ type: 'session-log-deepseek/delivery-accepted' }])) === true, '没有 turn 事件的宿主照旧')

// 5) key 随对方的话变，同输入同 key
{
  const a = judgeKey('你好', '嗯')
  const b = judgeKey('你好', '嗯')
  const c = judgeKey('你好啊', '嗯')
  ok(a === b, '同输入 key 相同')
  ok(a !== c, '不同输入 key 不同')
}

console.log('judge_gate: ' + pass + ' ok')
