// 判官/小结/分离器共用的 llmText：模型不支持「思考档 off」时要能自己退回去跟随默认。
// 不叫真模型，用假的 ctx.llm.stream。
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'nebllm-'))
process.env.NEBULA_HOME = dir
process.env.NEBULA_MIND = dir

const { llmText } = await import('../lib/host.js')

let pass = 0
const ok = (cond, label) => {
  if (!cond) throw new Error('FAIL: ' + label)
  pass++
  console.log('ok   ' + label)
}

// 1) 不支持 off 的模型：第一次被预检拒（UNSUPPORTED_REASONING_EFFORT），去掉字段重来一次
{
  const calls = []
  const ctx = {
    llm: {
      async *stream(opts) {
        calls.push(opts)
        if (opts.reasoningEffort !== undefined) {
          yield { type: 'finish', reason: { kind: 'error', failure: { code: 'UNSUPPORTED_REASONING_EFFORT', message: 'does not support reasoning effort "off"' } } }
          return
        }
        yield { type: 'text-delta', text: 'hello' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const r = await llmText(ctx, { provider: 'p', model: 'm', system: 's', messages: [], maxTokens: 100 }, 't')
  ok(calls.length === 2, 'unsupported off -> retried once')
  ok(calls[0].reasoningEffort === 'off', 'first attempt asked for off')
  ok(!('reasoningEffort' in calls[1]), 'retry omits reasoningEffort (follows model default)')
  ok(calls[0].maxTokens === 100 && calls[1].maxTokens >= 3000, 'retry leaves room for reasoning tokens')
  ok(r.out === 'hello' && !r.err, 'retry produced text')
}

// 2) 支持 off 的模型：一次就成，不重试
{
  const calls = []
  const ctx = {
    llm: {
      async *stream(opts) {
        calls.push(opts)
        yield { type: 'text-delta', text: '{"ok":1}' }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const r = await llmText(ctx, { provider: 'p', model: 'm', system: 's', messages: [] }, 't')
  ok(calls.length === 1 && calls[0].reasoningEffort === 'off', 'supported off -> single call with off')
  ok(r.out === '{"ok":1}' && !r.err, 'text collected')
}

// 3) 别的错误：不重试，把错误原样带回
{
  const calls = []
  const ctx = {
    llm: {
      async *stream(opts) {
        calls.push(opts)
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'BOOM', message: 'boom' } } }
      },
    },
  }
  const r = await llmText(ctx, { provider: 'p', model: 'm', system: 's', messages: [] }, 't')
  ok(calls.length === 1, 'other error -> no retry')
  ok(r.err && r.err.code === 'BOOM', 'error surfaced')
}

rmSync(dir, { recursive: true, force: true })
console.log('llm_effort: ' + pass + ' ok')
