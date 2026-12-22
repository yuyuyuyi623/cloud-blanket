# Cloud Blanket

[中文说明](README.md)

Turn a DeepSeek chat export into a "blanket": a chat companion that carries someone's memories and way of speaking. A pure static web app, your own API key, no backend, no deployment — just open the link.

**Online:** [main site](https://cloud-blanket.pages.dev/) · [backup](https://yuyuyuyi623.github.io/cloud-blanket/) · **Illustrated tutorial (Chinese; chapter 8 is text-only for now):** [tutorial](https://cloud-blanket.pages.dev/tutorial/)

## Feedback & Support

Found a bug? Please [open an issue](https://github.com/yuyuyuyi623/cloud-blanket/issues/new?template=bug_report.yml) (a free GitHub account is required; the [illustrated tutorial](https://yuyuyuyi623.github.io/cloud-blanket/tutorial/) covers most questions). Feature ideas are welcome [here](https://github.com/yuyuyuyi623/cloud-blanket/issues/new?template=feature_request.yml).

> Personal project, single maintainer, replies may be slow. **Issues only** — no WeChat / QQ / email, please.

## What it does

- **Distillation** — Import the ZIP exported from the official DeepSeek app, pick the conversations that really capture that person, and distill them (a few cents, about a minute) into structured memory: persona card, core memories, impressions, diary.
- **Blanket mode** — Chat with the distilled persona. Each turn injects a stable segment (full persona memory, cache-friendly) plus a dynamic segment (topic-relevant original messages retrieved by full-text search), so they remember how you met and what you talked about last week. The longer the history, the more original messages each turn can carry (the per-turn ceiling was raised on 2026-12-22).
- **Blanket chat settings** — Each blanket has its own settings, right under the ledger in the right sidebar. Four thinking buttons: No thinking / low / high (default) / max, each with the tasks it suits and examples; web search is a separate Off / On pair of buttons (permission only — the model decides whether to search). New blankets default to high with web search allowed.
- **Plain mode** — Plain chat without memories; for things that change (prices, versions, policies) it checks the latest information online first. Billed at DeepSeek's official rates straight from your key (no per-message price shown in the UI; the platform dashboard is the source of truth).
- **Lantern mode (掌灯人)** — Connects to your own private standards repository on GitHub and answers "is this plugin / tool / practice worth using?" against your written standards. It searches for the latest information first, then answers like a normal chat: conclusion first, reasons and next step as needed. It does not report "matches" or dump a list of sources. It helps keep you grounded: it separates your own written standards from things found online or inferred by the AI, so you don't mistake someone else's point for a conclusion you reached together. It mentions a source and date inline only when it actually checked fresh information.
- **Plain chat / Lantern mode** — Each has its own independent four-level thinking setting (No thinking / low / high / max); changing one never affects the other, and blanket settings affect neither.
- **Three categories** — The top of the sidebar has Blanket / Plain / Lantern. In Blanket, "New chat" offers "Import chat history" (available) and "Start from scratch" (placeholder, not built yet).
- **Upload & share** — The paperclip opens Camera / Gallery / Files; when installed as a desktop app, files can also be shared to Cloud Blanket from other apps.
- **Your own key** — All model requests go straight from your browser to `api.deepseek.com`. The key lives only in your browser; no third-party server is involved.

## Getting started

1. **Get an API key** — [platform.deepseek.com](https://platform.deepseek.com) → sign up, top up, create a key.
2. **Export your chats** — In the official DeepSeek mobile app, Settings → Export chat history. A ZIP arrives in your inbox a few minutes later.
3. **Wrap it up** — Open the app → import the ZIP → select conversations → review the estimate → start distilling.

## Standards repository for Lantern mode (optional)

Lantern mode uses a private GitHub repository of your own as its standards repo:

1. Create a private repository (e.g. `standards`) and put `.md` / `.txt` files in its `standards` folder; at minimum `判断标准.md` (how you judge) and `我的现状.md` (who you are and what you are working on).
2. Create a read-only token on the [GitHub fine-grained token page](https://github.com/settings/personal-access-tokens/new): select only that repository and give `Contents` read-only access.
3. Open Cloud Blanket → "掌灯人" in the sidebar → New chat → click "未连接标准仓库" above the input → fill in repo, folder (`standards` by default), branch (`main` by default) and the read-only token → Test connection → Save and sync.

Repository rules: only `.md` / `.txt` files directly inside `standards` are read (subfolders are ignored); at most 8 files and 8,000 characters in total (over the limit it reports an error rather than truncating). `判断标准.md` and `我的现状.md` are always included; per-project cards are named `项目-xxx.md` and start with a `关键词` line; matching cards (up to two) are picked for each question based on keywords and filenames.

Step-by-step guide for beginners (Chinese): [tutorial chapter 8](https://cloud-blanket.pages.dev/tutorial/#ch8).

## Data & privacy

- API key and settings live in `localStorage`; conversations, distilled memory packs and attachments live in `IndexedDB`. Everything stays on your device.
- Clearing browser data means losing the blanket. Export the memory pack first.
- Messages and distillation content are sent only to the API service you configured (DeepSeek by default). When the standards repo is connected, the browser reads it directly from `api.github.com` with your read-only token and those files are included in Lantern conversations sent to the model. No other server is involved.
- The Lantern read-only token is stored separately in browser storage, excluded from backups and never written to chats; "Disconnect and clear token" removes it. Do not put passwords or private data in standards files.
- The site records **anonymous visit events** (timestamp + page path) so the author knows whether anyone uses it. No IP, no device fingerprint, no keys, no chat content.

## Cost

- Distillation is usage-based; the app shows an estimate before you start.
- Blanket mode benefits from prompt caching: the stable segment is billed at cache-hit prices, so long-term input cost is far below plain chat.
- To restore long conversations more faithfully, blanket mode can now carry more original messages per turn; actual input usage may be higher and is billed by DeepSeek's dashboard.
- Lantern mode uses your own key and is billed at DeepSeek's official rates like plain chat; reading the standards repository itself is free.

## Development

Node.js 22.12+ and pnpm:

```sh
pnpm install
pnpm dev      # dev server at http://localhost:8090
pnpm build    # static build into dist/
pnpm test     # vitest
pnpm lint     # oxlint
pnpm type     # type check
```

Layout: `engine/` (distillation pipeline, FTS retrieval, session parsing — pure TS, UI-agnostic), `src/app` (layout, themes), `src/components` (chat, blanket list, import wizard, settings, standards panel), and `src/services` (API/SSE, chat storage, memory packs, standards repo reading and keyword selection).

## Credits & license

Forked from [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo) (MIT License), with distillation and the blanket memory system added on top.

[MIT](LICENSE).
