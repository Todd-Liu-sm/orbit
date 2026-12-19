// 输入为原生事件按时间升序合并后的序列。只折叠所有泳道都没有事件的区段。
export function timeScale<T extends { time: number }>(events: T[], compact: boolean) {
  const first = events[0]?.time ?? 0
  const last = events.at(-1)?.time ?? first
  let removed = 0
  const gaps: { from: T; to: T; ms: number; x: number }[] = []
  const positions = events.map((e, i) => {
    const prev = events[i - 1]
    if (prev && e.time - prev.time > 120000) {
      const ms = e.time - prev.time
      const shown = compact ? 20000 : ms
      removed += ms - shown
      gaps.push({ from: prev, to: e, ms, x: e.time - first - removed - shown / 2 })
    }
    return e.time - first - removed
  })
  const span = last - first - removed
  const ratio = (x: number) => (span ? x / span : 0.5)
  const at = (fraction: number) => {
    if (!span) return first
    const x = fraction * span
    let lo = 0,
      hi = positions.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (positions[mid] <= x) lo = mid
      else hi = mid
    }
    const size = positions[hi] - positions[lo]
    if (!size) return events[lo].time
    return Math.round(
      events[lo].time + ((events[hi].time - events[lo].time) * (x - positions[lo])) / size,
    )
  }
  const fractionAt = (time: number) => {
    if (!span || time >= last) return 1
    const next = events.findIndex((e) => e.time > time)
    if (next <= 0) return 0
    const prev = next - 1
    const progress = (time - events[prev].time) / (events[next].time - events[prev].time)
    return ratio(positions[prev] + progress * (positions[next] - positions[prev]))
  }
  return { first, last, gaps, positions, ratio, at, fractionAt }
}
export function duration(ms: number) {
  const s = Math.floor(ms / 1000)
  return (
    (s >= 3600 ? Math.floor(s / 3600) + '小时' : '') +
    (s >= 60 ? (Math.floor(s / 60) % 60) + '分' : '') +
    (s % 60) +
    '秒'
  )
}

export function buckets<T extends { time: number; t: { id: string }; kind: string }>(
  events: T[],
  scale: ReturnType<typeof timeScale>,
  cut: number,
  group: (kind: string) => number,
  columns: number,
) {
  const rows = new Map<string, Map<number, { first: T; last: T; colors: Set<number>; count: number }>>()
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.time > cut) continue
    let lane = rows.get(e.t.id)
    if (!lane) {
      lane = new Map()
      rows.set(e.t.id, lane)
    }
    const column = Math.min(columns - 1, Math.floor(scale.ratio(scale.positions[i]) * columns))
    let bucket = lane.get(column)
    if (!bucket) {
      bucket = { first: e, last: e, count: 0, colors: new Set() }
      lane.set(column, bucket)
    }
    bucket.first = e
    bucket.count++
    bucket.colors.add(group(e.kind))
  }
  return [...rows.values()]
}
