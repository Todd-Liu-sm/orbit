import { get, put, log, recall } from './store.mjs'
import { clean } from './native.mjs'
let raw = ''
for await (const b of process.stdin) raw += b
try {
  const {
    hook_event_name: name,
    session_id: id,
    cwd,
    source,
    agent_id: child,
    agent_type: role,
    prompt,
  } = JSON.parse(raw)
  if (!cwd || !id) throw Error()
  const prefs = get('prefs', {}),
    key = clean(cwd)
  if (name === 'SubagentStart' || name === 'SubagentStop') log('agents', { id, child, role, name })
  if (name === 'UserPromptSubmit' || name === 'SessionStart') {
    if (name === 'UserPromptSubmit' || source !== 'compact')
      put('focus', { id, time: Date.now(), cwd: key })
    const trigger = name === 'UserPromptSubmit' ? 'prompt' : source
    if (trigger === 'compact') log('compact:' + id, { id })
    if (prefs.auto && (prefs.triggers || ['startup', 'compact', 'resume']).includes(trigger)) {
      const { text } = recall(cwd, { trigger, query: prompt || get('topic:' + key, '') })
      if (text)
        console.log(
          JSON.stringify({ hookSpecificOutput: { hookEventName: name, additionalContext: text } }),
        )
    }
  }
} catch {}
