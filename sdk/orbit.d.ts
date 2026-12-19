export type Action =
  | 'start'
  | 'user'
  | 'answer'
  | 'decision'
  | 'read'
  | 'write'
  | 'test'
  | 'error'
  | 'tool'
  | 'team'
  | 'search'
  | 'plan'
  | 'compact'
  | 'done'
  | 'paused'
  | 'active'
  | 'idle'
  | 'unknown'
export interface Look {
  name?: string
  /** 动物、机器人、小精灵、像素 */
  type: 0 | 1 | 2 | 3
  variant: 0 | 1 | 2
  color?: string
  accent?: string
  glasses?: boolean
  image?: string | null
  actions?: Partial<Record<Action, string>>
}
export type OrbitPack = { version: 1; name: string } & (
  | { kind: '角色'; look: Look }
  | { kind: '主题'; color: string }
  | { kind: '视图'; blocks: ('概况' | '角色' | '用量' | '记录')[] }
  | { kind: '视图' | '组件' | '分析' | '适配器'; code: string }
)
export interface ImportedThread {
  title: string
  /** 从 0 开始的上级行号，必须小于当前行号 */
  parent?: number
  state?: 'active' | 'done' | 'paused' | 'idle'
  model?: string
  events: { time: number; kind: Action; text: string }[]
}
export interface Snapshot {
  raw: string
  threads: {
    id: string
    parent?: string
    state: string
    events: { time: number; kind: Action; duration?: number | null }[]
    usage?: Record<string, number> | null
  }[]
}
declare global {
  const app: HTMLElement
  const data: Snapshot
  function emit(result: string | ImportedThread[]): void
}
