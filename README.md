# @nestim/koishi-plugin-qqgm-meme

> **这是主插件 [`@nestim/koishi-plugin-qq-group-manager`](https://github.com/Miseat/koishi-plugin-qq-group-manager) 的附属插件，不是独立 Bot。**
> 主插件负责 AI 回复与提示词；本插件只提供图库、选图与补图，需要先安装并启用主插件。

Koishi 表情包插件。

**让 AI 用 `[表情: M0042]` 选编号，或写「两个标签 + 一句短句」，插件按语义从本地图库选一张，补在文字后面。**

## 相关插件

| 插件 | 作用 |
| --- | --- |
| [`@nestim/koishi-plugin-qq-group-manager`](https://github.com/Miseat/koishi-plugin-qq-group-manager) | **主插件**：群管、消息管控、记忆、AI 回复、识图、定时提醒 |
| **[`@nestim/koishi-plugin-qqgm-meme`](https://github.com/Miseat/koishi-plugin-qqgm-meme)** | **本插件**：表情包 |
| [`@nestim/koishi-plugin-qqgm-chat-style`](https://github.com/Miseat/koishi-plugin-qqgm-chat-style) | 聊天风格：主风格 + 按概率叠加的追加风格 |
| [`@nestim/koishi-plugin-qqgm-private`](https://github.com/Miseat/koishi-plugin-qqgm-private) | 私聊：AI 自动回复 + 定时主动私发 |
| [`@nestim/koishi-plugin-qqgm-sqlite`](https://github.com/Miseat/koishi-plugin-qqgm-sqlite) | 统一数据库（记忆/黑名单/词库） |
| [`@nestim/koishi-plugin-qqgm-monitor`](https://github.com/Miseat/koishi-plugin-qqgm-monitor) | 监控与计费 |
| [`@nestim/koishi-plugin-qqgm-webui`](https://github.com/Miseat/koishi-plugin-qqgm-webui) | 图形化管理台 |

## 特性

| 能力 | 说明 |
| --- | --- |
| **总开关** | 配置 `enabled` 关闭后不注入表情提示词，也不追加图片 |
| **编号目录** | `catalog.md` 给每张图稳定编号（M0001）+ 两个标签 + 一句抽象含义；四格漫画单独标 `four-panel` |
| **三种模式** | 复合（编号优先/描述兜底）、候选（只看 Top3 编号）、描述（不提供候选） |
| **语义检索** | 标签粗筛 + gist 精排，不再只靠标签随机抽 |
| **概率控制** | 文字发完后再掷一次随机，命中才补图，避免话没说完就甩图 |
| **先文后图** | 由 `afterReply` 钩子负责，保证顺序是「文字 → 图片」 |
| **多图库** | 扫描目录下所有图库，按 `file_hash` 去重，同一个图不会重复入库 |
| **去重窗口** | 每个会话记住最近发过的 N 张，选图优先避开，不会来回就那几张 |
| **限流** | 同群/同用户最小间隔 + 每小时上限 |
| **群白黑名单** | 允许列表 / 屏蔽列表，留空表示不限 |
| **模型动作触发** | 必须由模型输出 `[表情: ...]` 动作标记才发图；用户口头要图不会绕过模型直接抽图 |

## 安装

```sh
npm i @nestim/koishi-plugin-qqgm-meme
```

需要先启用主插件（`>= 1.7.2`，提供 `qqgmAiHooks` / `qqgmSdk`）。

## 准备图库

```text
data/memes/
├── 图库甲/
│   ├── memes.json
│   └── memes/
│       ├── happy/001.jpg
│       └── angry/002.jpg
└── 图库乙/
    ├── memes.json
    └── memes/...
```

`memes.json` 描述每张图的标签与 caption。加载时会校验图片是否存在，缺图会被跳过。

### 表情目录 catalog.md

在 `data/memes/catalog.md` 给每张图编号与抽象含义（可选，但强烈推荐；没有时自动退回旧标签模式）：

```md
## M0042
file: dafeiyu-001/memes/confused/1790141447386_348.webp
tags: 装傻, 没听懂
gist: 四格漫画：先自信开口，越说越虚，最后缩成一团
kind: four-panel
panels: 4
emotion: confused
```

- `id`：稳定编号，换图不换号；
- `tags`：恰好两个短标签，只做粗筛；
- `gist`：≤30 字，写“什么时候用、表达什么态度”；四格漫画写整段含义；
- `kind`：`single` / `four-panel`，四格建议标 `panels`。

重新生成目录（会保留已有编号，只给新图分配新号）：

```sh
MEME_ROOT=data/memes node scripts/build-catalog.mjs
# 不调用模型、只用 caption 兜底：
MEME_ROOT=data/memes node scripts/build-catalog.mjs --no-llm
```

## 配置

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| 表情包根目录 | `data/memes` | 相对 Koishi 数据目录 |
| 选择模式 | `hybrid` | `hybrid` 复合 / `candidates` 只看候选编号 / `description` 只写标签+短句 |
| 候选数量 | `3` | 候选模式下给模型看几张 |
| 最低匹配分 | `1.2` | 描述兜底低于这个分宁可不发 |
| 追加概率 | `0.3` | 文字回复后补图的概率（0~1） |
| 私聊允许 | `true` | 私聊是否发表情包 |
| 允许群号 | `[]` | 留空 = 所有群 |
| 屏蔽群号 | `[]` | |
| 最小间隔 | `15` | 同群/同用户两次表情包的最小间隔（秒） |
| 每小时上限 | `8` | 同群/同用户每小时最多几张 |
| 去重窗口 | `8` | 记住最近几张，选图时避开 |
| 调试日志 | `false` | 打印匹配/概率/限流细节 |

## 与主插件的接口

只依赖 `ctx.qqgmAiHooks`（接口版本 >= 1）：

- `registerPromptSection()` —— 告诉模型目录格式，并按当前消息注入 Top3 候选
- `registerOutputFilter()` —— 解析 `[表情: M0042]` / `[表情: 标签1,标签2 | 短句]`、掷概率
- `registerAfterReply()` —— 文字发完后补图

不注册群管指令，不碰触发逻辑和上下文，不读写数据库。

## 开源

MIT。欢迎改、欢迎提 PR。

- GitHub: <https://github.com/Miseat/koishi-plugin-qqgm-meme>
- 主插件: <https://github.com/Miseat/koishi-plugin-qq-group-manager>
- 风格插件: <https://github.com/Miseat/koishi-plugin-qqgm-chat-style>
