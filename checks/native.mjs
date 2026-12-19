import { index, collect } from '../observer/native.mjs'
import assert from 'node:assert/strict'
const rows = index()
const t = collect(rows, process.env.CODEX_THREAD_ID || rows[0]?.id, 'thread')[0]
assert.ok(t && !t.unavailable && t.events.length)
console.log({
  threads: rows.length,
  events: t.events.length,
  model: t.model,
  window: t.window,
  samples: t.usage.length,
  limit: t.limits?.primary?.window_minutes,
  errors: t.warnings,
})
