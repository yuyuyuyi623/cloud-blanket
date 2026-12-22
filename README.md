# 云朵被子 · Cloud Blanket

[English](README.en.md)

把官方导出的 DeepSeek 聊天记录，蒸成一床"被子"——一个带着 TA 的记忆和说话味道的对话伙伴。纯静态网页 + 你自己的 API Key，零后端、零部署，点开链接就能用。

**在线使用**：[主链](https://cloud-blanket.pages.dev/) · [备链](https://yuyuyuyi623.github.io/cloud-blanket/) · **新手图文教程**：[tutorial](https://cloud-blanket.pages.dev/tutorial/)

## 反馈与支持

遇到问题请[提 Issue](https://github.com/yuyuyuyi623/cloud-blanket/issues/new?template=bug_report.yml)（需要免费的 GitHub 账号；建议先看[新手图文教程](https://yuyuyuyi623.github.io/cloud-blanket/tutorial/)，大部分问题里面有答案）。想加功能也可以[提建议](https://github.com/yuyuyuyi623/cloud-blanket/issues/new?template=feature_request.yml)。

> 个人项目，维护者一人，回复不定期。**只通过 Issue 沟通**，微信 / QQ / 邮箱等私信渠道恕不接待。

## 它是什么

- **蒸馏**：选 DeepSeek 官方 App 导出的聊天记录 ZIP，勾出那些"真的是 TA"的对话，花几毛钱、一分钟左右，蒸成一份结构化记忆（人设卡 / 核心记忆 / 印象 / 日记）。
- **被子模式**：蒸馏完成后直接开聊。每轮对话注入稳定段（完整人格记忆）+ 动态段（按话题从原始记录里检索的相关旧事原文），TA 记得你们怎么认识，也记得上周聊了什么；记录越长，每轮会尽量多带一些原话（2026-12-22 起提高了单轮上限）。
- **普通模式**：不带记忆的普通聊天；价格、版本这类会变的信息会先联网查最新。按 DeepSeek 官方价从你的 Key 扣费（界面不显示单价，账单以平台为准）。
- **掌灯人（判断模式）**：连接你自己的私有「标准仓库」，按你写下的判断标准来回答「这个插件 / 工具 / 做法值不值得用」。会先联网查最新，像平时聊天一样给结论、理由和下一步；不报命中，不把来源清单全倒出来。它会帮你「防止飘」：分清哪些是你自己定的标准，哪些是外面查来的或 AI 推的，别把后者当成自己跟 AI 讨论出来的结论；只有真的查了最新信息时才顺口带一句来源和日期。
- **三个分类**：左侧栏顶部是「被子 / 普通 / 掌灯人」三个分类：点「被子」看被子列表；点「普通」或「掌灯人」会自动在右侧新建对应新对话。在「被子」里点「开启新对话」可选「导入聊天记录」（可用）或「从零开始」（仍是占位，功能待开发）。
- **上传与分享**：回形针里是「拍照 / 相册 / 文件」三个入口；装到桌面后，还能把微信等 App 里的文件直接分享给云朵被子。
- **你自己的 Key**：所有模型请求从你的浏览器发往 `api.deepseek.com`，Key 只存在你的浏览器里，不经任何第三方服务器。

## 三步上手

1. **拿到 Key**：打开 [platform.deepseek.com](https://platform.deepseek.com) → 注册充值 → 创建 API Key。
2. **导出聊天记录**：官方 DeepSeek 手机 App 设置里点「导出聊天记录」，几分钟后果子里会收到一个 ZIP——那就是 TA 的全部记忆原料。
3. **盖进被子**：打开本应用 → 导入 ZIP → 勾选对话 → 看一眼预估 → 开始蒸馏。蒸完 TA 就醒了。

## 掌灯人的标准仓库（可选）

掌灯人要用一个你自己的私有 GitHub 仓库当「标准仓库」：

1. 新建私有仓库（比如 `standards`），在仓库里的 `standards` 文件夹放 `.md` / `.txt` 文件；最少放 `判断标准.md` 和 `我的现状.md`。
2. 到 [GitHub 细粒度令牌页面](https://github.com/settings/personal-access-tokens/new) 生成只读钥匙：只选这个仓库，`Contents` 权限给 `Read-only`。
3. 打开云朵被子 → 侧栏点「掌灯人」→「开启新对话」→ 点输入框上方的「未连接标准仓库」→ 填仓库、文件夹（默认 `standards`）、分支（默认 `main`）和只读钥匙 →「测试连接」→「保存并同步」。

仓库规则：只读 `standards` 里直接放的 `.md` / `.txt`，不读子文件夹；最多 8 个文件、总字数不超过 8000（超了会直接报错，不会悄悄截断）。`判断标准.md`、`我的现状.md` 每轮固定带上；项目名片按 `项目-xxx.md` 命名，在开头写一行 `> 关键词：渲染、视频、…`，每轮按你的问题匹配关键词和文件名，只带命中的、最多两张。

小白版详细步骤：[新手教程第八章](https://cloud-blanket.pages.dev/tutorial/#ch8)。

## 数据与隐私

- API Key 和设置存在浏览器 localStorage；对话、蒸馏出的记忆包、原始附件存在 IndexedDB。全部只在你的设备上。
- 清浏览器数据 = TA 没了。请先在「她的记忆」里导出记忆包做备份。
- 发消息、蒸馏会把相关内容发送到你配置的 API 服务（默认 DeepSeek 官方）；连接了标准仓库时，浏览器会直接用只读钥匙访问 `api.github.com` 读取标准文件，这些文件内容也会随掌灯人对话发给模型。除此之外没有别的服务器参与。
- 掌灯人的只读钥匙单独存在浏览器本地，不进备份导出，也不写进聊天；点「断开并清除钥匙」可以清掉。标准文件里不要放密码或隐私内容。
- 站点只记录**匿名访问事件**（访问时间 + 页面路径），用于了解有没有人在用；不记录 IP、不记录设备指纹、不碰 Key 与任何聊天内容。

## 计费

- 蒸馏按量计费：导入时会给出预估（一个中等账号通常几毛钱），不点「开始蒸馏」不花钱。
- 被子模式利用提示缓存：稳定段命中缓存价，长期使用的输入成本远低于普通对话。
- 为了更还原长对话，被子模式每轮可带的原话比以前多，单轮输入量可能更高；实际以 DeepSeek 平台的账单为准。
- 掌灯人用你自己的 Key，和普通对话一样按 DeepSeek 官方价计费；读取标准仓库本身不收费。
- 余额不足、Key 失效等报错都会给出下一步指引。

## 本地开发

需要 Node.js 22.12+ 和 pnpm：

```sh
pnpm install
pnpm dev      # 开发服务器 http://localhost:8090
pnpm build    # 构建到 dist/（纯静态，任意静态托管可部署）
pnpm test     # vitest 全量测试
pnpm lint     # oxlint 代码检查
pnpm type     # TypeScript 类型检查
```

代码结构：

```text
engine/               蒸馏流水线、FTS 检索、会话解析（纯 TS，与 UI 无关）
src/
  app/                布局、主题（云朵暖色 / 官方原样）
  components/         聊天、被子列表、导入向导、设置等 UI
  i18n/               简体中文 / English
  services/
    api/              API 请求、SSE、两段式 system 注入
    chat/             对话、存储、回收站
    memory/           被子记忆包、导入状态机、增量索引
    standards/        私有标准仓库读取、提示词、按关键词挑项目名片
```

## 致谢与许可

本项目 fork 自 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT License），在此之上增加了蒸馏与被子记忆系统。

[MIT](LICENSE)。构建时 LICENSE 会复制到 `dist/LICENSE`，分发时请一并保留。第三方依赖遵循其各自许可。
