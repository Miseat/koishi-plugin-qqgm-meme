# 更新日志

本文件记录所有值得注意的变更。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## 1.1.1

### 改进

- 候选检索优先使用 SDK v1 的 `hookCtx.current.text`（主插件 >= 1.5.0），
  不再从 `session.content` 里重新剥 HTML/CQ；旧主插件下自动回退。

## 1.1.0

### 新增

- **表情目录 `catalog.md`**：每张图稳定编号（`M0001`）+ 两个短标签 + 一句抽象含义；
  四格漫画标 `kind: four-panel` / `panels: 4`，选图时按整段含义检索，不拆单格。
- **三种选择模式**：
  - `hybrid` 复合：优先从 Top3 候选选编号，描述兜底（默认）；
  - `candidates` 候选：只从候选里选编号；
  - `description` 描述：不提供候选，AI 写「标签1,标签2 | 一句短句」。
- **语义检索**：标签粗筛 + gist/caption/keywords 精排，带最近发送惩罚，不再只靠标签随机抽。
- 旧 `memes.json` 继续可用；没有 catalog 时自动退回旧标签模式。
- 新增 `scripts/build-catalog.mjs`：从现有 caption 批量生成标签/gist，保留已有编号，只给新图分配新号。

### 说明

- 当前图库已生成 274 条目录；新增图后运行脚本即可增量补号。

## 1.0.1

### 修复

- **配置页不再错误显示「必需服务：qqgmAiHooks（未加载）」**。

  `qqgmAiHooks` 是主插件用 `ctx.root.set()` 挂上去的普通对象，不是 Koishi 的 Service。
  写 `inject` 会让 Koishi 等一个永远不会注册的服务。

  改为运行时探测（`ctx.get()`）+ `ready` 重试。

- 移除 package.json 里无效的 `koishi.service.required` 字段。
- 依赖改为 `peerDependencies`：`@nestim/koishi-plugin-qq-group-manager >= 1.2.5`。

## 1.0.0

### 首个公开版本

- **情绪标签**：提示词只列情绪与数量，模型按 `[表情: 开心]` 表达想发哪类图
- **概率控制**：文字发完后再掷一次随机，命中才补图
- **先文后图**：由 `afterReply` 钩子负责，保证顺序是「文字 → 图片」
- **多图库**：扫描目录下所有图库，按 `file_hash` 去重
- **去重窗口**：每个会话记住最近发过的 N 张，选图优先避开
- **限流**：同群/同用户最小间隔 + 每小时上限
- **群白黑名单**：允许列表 / 屏蔽列表
- **明确要图**：用户说「来个表情包」「斗图」时跳过概率限制，直接发一张
