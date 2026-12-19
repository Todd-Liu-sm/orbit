import { createInterface } from 'node:readline'
import { isAbsolute } from 'node:path'
import { open } from './open.mjs'
import { recall, get } from './store.mjs'
import { clean } from './native.mjs'
const schema = {
  type: 'object',
  properties: { cwd: { type: 'string', description: '当前工作区的绝对路径' } },
  required: ['cwd'],
}
const tools = [
  {
    name: 'open_workspace',
    description: '打开当前工作区的 Orbit 只读观察面板，不启动任务。',
    inputSchema: {
      ...schema,
      properties: {
        ...schema.properties,
        threadId: { type: 'string', description: '当前原生对话 ID（可从 CODEX_THREAD_ID 获取）' },
      },
    },
  },
  {
    name: 'query_memory',
    description: '按当前工作区查询用户维护的项目记忆。可传入任务关键词或读取手动选择的记忆。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      ...schema,
      properties: {
        ...schema.properties,
        query: { type: 'string' },
        selected: { type: 'boolean' },
        budget: { type: 'number' },
      },
    },
  },
]
for await (const line of createInterface({ input: process.stdin })) {
  let id
  try {
    const msg = JSON.parse(line)
    id = msg.id
    if (id == null) continue
    let result
    if (msg.method === 'initialize')
      result = {
        protocolVersion: msg.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'orbit', version: '2.0.0' },
      }
    else if (msg.method === 'tools/list') result = { tools }
    else if (msg.method === 'tools/call') {
      const { cwd, threadId, query, budget, selected } = msg.params.arguments
      if (!isAbsolute(cwd)) throw Error('需要当前工作区路径')
      let text
      if (msg.params.name === 'open_workspace')
        text = await open(cwd, threadId || process.env.CODEX_THREAD_ID)
      else if (msg.params.name === 'query_memory')
        text = JSON.stringify(
          recall(cwd, { query, budget, ids: selected ? get('selected:' + clean(cwd), []) : undefined }),
        )
      else throw Error('未知工具')
      result = { content: [{ type: 'text', text }] }
    } else if (msg.method === 'ping') result = {}
    else throw Error('未知方法')
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
  } catch (e) {
    console.log(
      JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: e.message } }),
    )
  }
}
