// 上下文注入的宿主半边：真路由、真写文件（数据目录指到临时目录），确认只动 inject 段。
// 现在的 inject 段只描述「星图记忆往哪些会话走」，不再有自己填的条目；
// 会话列表只列活着的（没归档），名字取自 DSH 侧边栏那份标题。
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'nebula-inject-'))
const cfgPath = join(dir, 'mind-config.json')
writeFileSync(cfgPath, JSON.stringify({
  nightly_on: false, nightly_at: '03:00', provider: 'builtin', keep: 'untouched',
  inject: { entries: [{ id: 'old', text: '旧的', scope: 'global' }] },
}, null, 2))
process.env.NEBULA_MIND = dir

// 工作区登记表：真机上在 ~/.dsh/storages/workspace.json，这里指到临时文件
const regPath = join(dir, 'workspace.json')
writeFileSync(regPath, JSON.stringify({
  global: { archivedSessionIds: ['session-cccc'] },
  tables: { workspaces: {
    w1: { path: 'D:\\proj\\reg', title: '登记区', sessionIds: ['session-aaaa', 'session-bbbb', 'session-cccc'] },
  } },
}))
process.env.NEBULA_WORKSPACE_REG = regPath

// 会话标题缓存：真机上在 ~/.dsh/storages/session_projcache/sessions
const pcache = join(dir, 'session_projcache')
mkdirSync(pcache, { recursive: true })
const mkSess = (name, rows) => writeFileSync(join(pcache, name), JSON.stringify({ version: 7, record: { rows } }))
mkSess('session-aaaa.json', { title: { val: '我在写测试' }, sessionListMetadata: { val: { lastPromptAt: 200 } } })
mkSess('bbbb.json', { title: { val: null }, titleInput: { val: { first: { text: '帮我看看这个 bug\n在哪' } } }, sessionListMetadata: { val: { lastPromptAt: 100 } } })
mkSess('session-cccc.json', { title: { val: '归档的那个' }, sessionListMetadata: { val: { lastPromptAt: 300 } } })
process.env.NEBULA_PROJCACHE = pcache

const { attachInjectRoutes, apply } = await import('../lib/host.js')

const routes = []
const ctx = { effect: (fn) => fn(), webServer: { register: (r) => routes.push(r) }, agents: { list: () => [] } }
attachInjectRoutes(ctx)

const ok = (n, c) => { console.log((c ? 'ok  ' : 'FAIL') + ' ' + n); if (!c) process.exitCode = 1 }
const BASE = '/api/dsh-nebula-mind'
const find = (p) => routes.find((r) => r.path === BASE + p)
ok('两条路由都注册了', !!find('/inject') && !!find('/inject-targets'))
ok('插件导出 apply', typeof apply === 'function')

function mkRes() {
  return {
    statusCode: 200, headers: {}, body: '',
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = v },
    writeHead(c, h) { this.statusCode = c; Object.assign(this.headers, h || {}) },
    end(s) { this.body = s || '' },
  }
}
function mkReq(method, url, body, headers = {}) {
  const req = {
    method, url,
    headers: Object.assign({ host: '127.0.0.1:60017', origin: 'http://127.0.0.1:60017' }, headers),
  }
  if (body !== undefined) req[Symbol.asyncIterator] = async function* () { yield Buffer.from(body) }
  return req
}
async function call(route, req) {
  const res = mkRes()
  await route.handler(req, res)
  let j = null
  try { j = JSON.parse(res.body) } catch {}
  return { res, j }
}

const post = find('/inject')
const p = await call(post, mkReq('POST', BASE + '/inject', JSON.stringify({ inject: {
  mode: 'session', sessions: ['sess-1', 'sess-1', ''], workspaces: ['D:\\proj\\a\\', 'd:/proj/a'],
} })))
ok('POST 回 ok', !!p.j && p.j.ok === true)

const written = JSON.parse(readFileSync(cfgPath, 'utf8'))
ok('其它配置原样没动', written.keep === 'untouched' && written.nightly_on === false && written.nightly_at === '03:00' && written.provider === 'builtin')
ok('inject 段换成新形状、旧 entries 没了', !('entries' in written.inject))
ok('mode 存下来了', written.inject.mode === 'session')
ok('会话去重', written.inject.sessions.length === 1 && written.inject.sessions[0] === 'sess-1')
ok('工作区规整并去重、保留原样', written.inject.workspaces.length === 1 && written.inject.workspaces[0] === 'D:/proj/a')

const g = await call(post, mkReq('GET', BASE + '/inject'))
ok('GET 读回同样的范围', !!g.j && g.j.ok === true && g.j.inject.mode === 'session' && g.j.inject.sessions[0] === 'sess-1')

const t = await call(find('/inject-targets'), mkReq('GET', BASE + '/inject-targets'))
ok('targets 回 ok', !!t.j && t.j.ok === true)
ok('归档的会话不列', !t.j.sessions.some((s) => s.id === 'session-cccc'))
ok('活着的是两条', t.j.sessions.length === 2)
ok('按最近说话排：aaaaaaaa 在前', t.j.sessions[0].id === 'session-aaaa')
ok('名字用侧边栏标题', t.j.sessions[0].title === '我在写测试')
ok('没标题就用第一句输入顶上（并压成一行）', t.j.sessions[1].title === '帮我看看这个 bug 在哪')
ok('工作区带名字和路径', t.j.workspaces.length === 1 && t.j.workspaces[0].title === '登记区' && t.j.workspaces[0].path === 'D:/proj/reg')
ok('targets 顺带回当前范围', t.j.inject && t.j.inject.mode === 'session')

const bad = await call(post, mkReq('POST', BASE + '/inject', '{}', { host: 'evil.example.com', origin: 'http://evil.example.com' }))
ok('非本机写请求被挡', bad.res.statusCode === 403)

rmSync(dir, { recursive: true, force: true })
