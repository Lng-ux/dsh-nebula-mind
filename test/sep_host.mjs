// 写入分离器（classifySeparation）的宿主侧单测：不叫真模型、不动真账本。
// 用 NEBULA_XIN 指一个桩 python 脚本假装「近邻」接口，用假的 ctx.llm.stream 假装模型。
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'nebsep-'))
const stub = join(dir, 'stub_xin.py')
writeFileSync(stub, `
import os, sys, json
args = sys.argv[1:]
if args and args[0] == 'sep-neighbors':
    print(json.dumps(json.loads(os.environ.get('STUB_CANDS', '[]'))))
    sys.exit(0)
print('{}')
`, 'utf8')

process.env.NEBULA_XIN = stub
process.env.NEBULA_HOME = dir
process.env.NEBULA_MIND = dir

const { classifySeparation } = await import('../lib/host.js')

const agent = { session: { id: 'test-sess' }, options: { provider: 'p', model: 'm' } }
const fakeCtx = (text) => ({
  llm: {
    async *stream() {
      yield { type: 'text-delta', text }
    },
  },
})

let pass = 0
const ok = (cond, label) => {
  if (!cond) throw new Error('FAIL: ' + label)
  pass++
  console.log('ok   ' + label)
}

const neighbor = (cos = 0.9, src) => [
  { id: 101, at: '2026-12-09', text: '旧的一条', cos, ...(src ? { src } : {}) },
]
const setCands = (n) => { process.env.STUB_CANDS = JSON.stringify(n) }

// 1. distinct：带区分维度返回
setCands(neighbor())
let out = await classifySeparation(
  fakeCtx('{"relation":"distinct","id":101,"aspect":"版本","value":"1.4.0","value_old":"1.3.0"}'),
  agent, '新的那条',
)
ok(out && out.relation === 'distinct' && out.aspect === '版本' && out.value_old === '1.3.0', 'distinct 带维度返回')

// 2. same / refine 原样返回
setCands(neighbor())
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), agent, 'x')
ok(out && out.relation === 'same' && out.id === 101, 'same 返回')

// 3. 余弦不够：不问模型，直接 null
setCands(neighbor(0.3))
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), agent, 'x')
ok(out === null, '余弦 < 0.62 不叫模型')

// 4. 没有近邻：null
setCands([])
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), agent, 'x')
ok(out === null, '没有近邻返回 null')

// 5. 模型吐废话：null
setCands(neighbor())
out = await classifySeparation(fakeCtx('我觉得挺像的'), agent, 'x')
ok(out === null, '模型没给 JSON 时放行（null）')

// 6. distinct 但 value 与 value_old 相同：当成没判出来
setCands(neighbor())
out = await classifySeparation(
  fakeCtx('{"relation":"distinct","id":101,"aspect":"版本","value":"1.4.0","value_old":"1.4.0"}'),
  agent, 'x',
)
ok(out === null, 'distinct 维度值相同判为无效')

// 7. 取不到模型（agent 没配）：null
setCands(neighbor())
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), { session: { id: 's' } }, 'x')
ok(out === null, '取不到模型时不报错、返回 null')

// 8. 字面近邻（没有向量服务时）：门槛更松，0.5 也要问模型
setCands(neighbor(0.5, 'text'))
out = await classifySeparation(
  fakeCtx('{"relation":"distinct","id":101,"aspect":"日期","value":"今天","value_old":"昨天"}'),
  agent, 'x',
)
ok(out && out.relation === 'distinct', '字面近邻 0.5 会问模型（text 门槛 0.45）')

// 9. 字面近邻但太低：不问
setCands(neighbor(0.4, 'text'))
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), agent, 'x')
ok(out === null, '字面近邻 0.4 不问模型')

// 10. 向量近邻 0.5：仍按 0.62 的门槛挡掉
setCands(neighbor(0.5, 'vector'))
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), agent, 'x')
ok(out === null, '向量近邻 0.5 仍不问模型')

// 11. 配置里关掉：null
writeFileSync(join(dir, 'mind-config.json'), JSON.stringify({ sep: { enabled: false } }), 'utf8')
setCands(neighbor())
out = await classifySeparation(fakeCtx('{"relation":"same","id":101}'), agent, 'x')
ok(out === null, '配置 sep.enabled=false 时不判')

rmSync(dir, { recursive: true, force: true })
console.log(`\n全部通过（${pass} 条）`)
