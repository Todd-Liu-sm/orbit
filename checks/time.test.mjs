import test from 'node:test'
import assert from 'node:assert/strict'
import { timeScale, buckets, duration } from '../ui/timeScale.ts'
test('折叠长间隔保留时间映射、首尾和真实时长', () => {
  const events = [0, 1000, 1000, 74402022, 74403022].map((time) => ({ time }))
  const a = timeScale(events, true),
    b = timeScale(events, false)
  assert.deepEqual(a.positions, [0, 1000, 1000, 21000, 22000])
  assert.equal(duration(a.gaps[0].ms), '20小时40分1秒')
  assert.equal(b.positions.at(-1), 74403022)
  for (const t of [0, 1000, 8000, 54000000, 74403022]) {
    assert.equal(a.at(a.fractionAt(t)), t)
    assert.equal(b.at(b.fractionAt(t)), t)
  }
})
test('同毫秒多事件按类型聚合，12 万事件分桶有上限', () => {
  const events = Array.from({ length: 120000 }, (_, i) => ({
    time: Math.floor(i / 100),
    kind: i % 3,
    t: { id: i % 10 },
  }))
  const a = timeScale(events, true)
  const rows = buckets(events, a, 999, (k) => k, 48)
  assert.equal(rows.length, 10)
  assert.ok(rows.every((r) => r.size <= 48))
  const entries = rows.flatMap((r) => [...r.values()])
  assert.equal(
    entries.reduce((n, b) => n + b.count, 0),
    100000,
  )
  assert.ok(entries.every((b) => b.colors.size === 3))
  const single = timeScale([{ time: 19 }], true)
  assert.equal(single.at(0.9), 19)
  assert.equal(single.ratio(0), 0.5)
})
