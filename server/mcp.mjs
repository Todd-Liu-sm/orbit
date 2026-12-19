import { createInterface } from 'node:readline'
import { isAbsolute } from 'node:path'
import { open } from './open.mjs'
const tool = {
  name: 'open_workspace',
  description:
    'Open the Orbit project dashboard in the current local workspace and return a private loopback URL.',
  inputSchema: {
    type: 'object',
    properties: { cwd: { type: 'string', description: 'Current absolute workspace folder' } },
    required: ['cwd'],
  },
}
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
        serverInfo: { name: 'orbit', version: '0.1.0' },
      }
    else if (msg.method === 'tools/list') result = { tools: [tool] }
    else if (msg.method === 'tools/call' && msg.params.name === tool.name) {
      const cwd = msg.params.arguments.cwd
      if (!isAbsolute(cwd)) throw Error('请选择绝对路径')
      result = { content: [{ type: 'text', text: await open(cwd) }] }
    } else if (msg.method === 'ping') result = {}
    else throw Error('未知方法')
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
  } catch (e) {
    console.log(
      JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code: -32602, message: e.message } }),
    )
  }
}
