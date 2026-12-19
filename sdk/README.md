# Orbit 扩展 SDK v1

先在「角色与扩展」中选择本地 JSON 文件，审阅后确认安装。同名包会替换，卸载前可导出。每包上限 1.1 MB。没有社区服务，使用 GitHub 上的第三方包时，请原生 Codex 先检查源码和依赖，仅导入审阅过的资源。

## 可视化创作

编辑角色造型、眼镜、配色和昵称。选择「待机」导入默认图，其他动作用同一位置替换。可用原生 Codex 接收参考图并按编辑器里的创作提示生成资源包。通过视图编辑器排列概况、角色、记录和用量，点击已有块移除。保存视图后在顶部切换。

## 示例

| 文件 | 使用方式 |
| --- | --- |
| [角色](examples/role.orbit.json) | 选定对象后应用青柠角色 |
| [主题](examples/theme.orbit.json) | 使用海湾主题色 |
| [视图](examples/view.orbit.json) | 切换到协作星图 |
| [组件](examples/widget.orbit.json) | 在布局中排列验证记录组件 |
| [分析](examples/analysis.orbit.json) | 在设置中选择异常计数 |
| [适配器](examples/adapter.orbit.json) | 打开适配器，粘贴多行工作项，核对后载入临时快照。首行作为父任务，点击返回可恢复原生记录 |

## 编程

[orbit.d.ts](orbit.d.ts) 定义资源包和运行环境。脚本包的 code 是普通 JavaScript 函数体，无需构建。每次快照变化都会执行，使用 app.replaceChildren() 清空旧内容。脚本只在独立沙箱中运行，不能直接访问 Orbit 的 DOM 或工作区。只安装可信脚本，沙箱无法防止耗尽处理器或内存。

- 视图与组件向 app 写入 DOM。data.threads 含线程标识、父子关系、状态、最近 60 个事件的类型和时间，以及累计用量。时间单位为毫秒。不提供用户原话、工具参数、项目路径和记忆正文。
- 分析器用 emit(文本) 返回提示。
- 适配器只接收 data.raw 手动输入，返回 emit(线程数组)。每个线程包含 title、state、events，可用 parent 指向数组里靠前的父任务序号。每个事件包含 kind、time、text。最多 100 条线程，每条保留末尾 500 个事件。适配器当前用于快照导入，持续连接的数据源只有 Codex。
- 角色用内嵌 PNG、WebP、GIF、JPEG 或 SVG。脚本打包器按动作文件的主文件名分配图片，名称见类型声明。打包不执行用户脚本，不覆盖已存在的包。

在项目根目录可用以下命令打包自写脚本和角色。

```powershell
node sdk/pack.mjs 组件 计数器 counter.js
node sdk/pack.mjs 角色 小鹿 idle.png read.png write.webp test.gif
```

组件脚本 counter.js 可以只包含这一行。

```js
app.textContent = '当前观察 ' + data.threads.length + ' 个 Agent'
```
