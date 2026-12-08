// 注入范围判定的单元测试：全局 / 按会话 / 按工作区，以及路径匹配的边角。
import assert from 'node:assert/strict'
import { normalizeInject, shouldInject, cwdMatches, normPath } from '../lib/inject-scope.mjs'

let n = 0
const ok = (name, c) => { n++; console.log((c ? 'ok  ' : 'FAIL') + ' ' + name); if (!c) process.exitCode = 1 }

// 缺省与形状
const empty = normalizeInject(undefined)
ok('缺省是全局', empty.mode === 'global' && empty.sessions.length === 0 && empty.workspaces.length === 0)
ok('乱给 mode 退回全局', normalizeInject({ mode: 'x' }).mode === 'global')
ok('旧版 entries 配置当全局', normalizeInject({ entries: [{ text: 'x' }] }).mode === 'global')

// 会话/工作区去重与规整
const c1 = normalizeInject({ mode: 'session', sessions: [' a ', 'a', '', null], workspaces: ['D:\\X\\y\\', 'd:/x/y'] })
ok('会话去重并去空白', c1.sessions.length === 1 && c1.sessions[0] === 'a')
ok('工作区去重（大小写不敏感）、保留原样、去尾斜杠', c1.workspaces.length === 1 && c1.workspaces[0] === 'D:/X/y')
ok('mode 保留', c1.mode === 'session')

// 判定
const g = normalizeInject({ mode: 'global' })
ok('全局都注入', shouldInject(g, { sessionId: 's1', cwd: 'D:/a' }) && shouldInject(g, {}))

const s = normalizeInject({ mode: 'session', sessions: ['s1'] })
ok('按会话：点名的进', shouldInject(s, { sessionId: 's1', cwd: 'D:/a' }))
ok('按会话：没点名的不进', !shouldInject(s, { sessionId: 's2', cwd: 'D:/a' }))
ok('按会话：没 id 不进', !shouldInject(s, {}))

const w = normalizeInject({ mode: 'workspace', workspaces: ['D:\\proj\\a'] })
ok('按工作区：同目录进', shouldInject(w, { sessionId: 'x', cwd: 'D:/proj/a' }))
ok('按工作区：子目录进', shouldInject(w, { sessionId: 'x', cwd: 'D:/proj/a/sub' }))
ok('按工作区：别处不进', !shouldInject(w, { sessionId: 'x', cwd: 'D:/proj/b' }))
ok('按工作区：没 cwd 不进', !shouldInject(w, { sessionId: 'x' }))
ok('按工作区：前缀像但不同目录不进', !shouldInject(w, { sessionId: 'x', cwd: 'D:/proj/abc' }))

// 路径工具
ok('normPath 规整且保留大小写', normPath('  D:\\A\\b\\  ') === 'D:/A/b')
ok('cwdMatches 相等/子目录/不相关', cwdMatches('d:/a/b', 'D:/A') && cwdMatches('D:/A/B/C', 'd:/a/b') && !cwdMatches('D:/ab', 'd:/a'))

console.log(n + ' checks')
