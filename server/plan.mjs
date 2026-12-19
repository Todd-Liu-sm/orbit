export const roles = ['开发', '验证', '研究', '设计']
export const active = (t) => ['starting', 'running', 'stopping', 'stuck'].includes(t.status)
export const spec = ({ id, title, goal, owner, write, deps, gate, check }) => ({
  id,
  title,
  goal,
  owner,
  write,
  deps,
  gate,
  check,
})
export function affected(tasks, ids) {
  const set = new Set(ids)
  for (let i = 0; i < tasks.length; i++)
    for (const t of tasks) if (t.deps.some((d) => set.has(d))) set.add(t.id)
  return [...set]
}
export function validate(input) {
  if (!Array.isArray(input) || !input.length || input.length > 40) throw Error('请安排 1 至 40 个任务')
  const tasks = input.map(spec)
  const ids = new Set()
  for (const t of tasks) {
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(t.id) || typeof t.id !== 'string' || ids.has(t.id))
      throw Error('任务编号重复或无效')
    ids.add(t.id)
    if (
      !roles.includes(t.owner) ||
      typeof t.write !== 'boolean' ||
      typeof t.gate !== 'boolean' ||
      ![t.title, t.goal, t.check].every((s) => typeof s === 'string' && s.trim()) ||
      !Array.isArray(t.deps)
    )
      throw Error('请补全目标、负责人和验收标准')
  }
  for (const t of tasks)
    if (
      t.deps.some((d) => !ids.has(d) || affected(tasks, [t.id]).includes(d)) ||
      new Set(t.deps).size !== t.deps.length
    )
      throw Error('依赖不存在、重复或形成循环')
  return tasks
}
export function diff(before, after) {
  const changes = [...before, ...after.filter((t) => !before.some((s) => s.id === t.id))]
    .filter(
      (t) =>
        !before.some((a) => a.id === t.id) ||
        JSON.stringify(spec(t)) !== JSON.stringify(after.map(spec).find((s) => s.id === t.id)),
    )
    .map((t) => t.id)
  return [...new Set([...affected(before, changes), ...affected(after, changes)])]
}
const str = { type: 'string' },
  bool = { type: 'boolean' }
function obj(properties) {
  return { type: 'object', properties, additionalProperties: false, required: Object.keys(properties) }
}
export const planSchema = obj({
  question: str,
  tasks: {
    type: 'array',
    items: obj({
      id: str,
      title: str,
      goal: str,
      owner: { ...str, enum: roles },
      write: bool,
      deps: { type: 'array', items: str },
      gate: bool,
      check: str,
    }),
  },
})
export const reportSchema = obj({ passed: bool, summary: str, evidence: str, risk: str, next: str })
export const planPrompt =
  '只做项目规划，严禁修改，禁止调用插件。若确实缺少必要信息，只提出一个具体问题放在 question 并返回空 tasks，否则 question 留空。用中文拆解成 3-6 个真实可执行、可验收的小任务，优先安排独立并行路线，最后汇合验收。id 用短英文，title 不超过 12 个字，goal 完整描述本任务的所有细节、限制、文件名和接口约定，执行者只看到自己的任务，owner 为负责人，write 表示是否需要修改文件，deps 为直接依赖 id 列表，不得成环。gate 表示完成后等待人工批准，重要决策与最终验收设为 true，check 是具体可验证的验收标准。修改现有计划时保留未变任务内容和原有 id。'
