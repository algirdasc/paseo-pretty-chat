# AGENTS.md

Pretty Chat — a [Paseo](https://paseo.sh) plugin (id `pretty-chat`, manifest `paseo-plugin.json`) that polishes the agent chat. Six features: syntax-highlighted Markdown messages, thinking/tool calls merged into one row, passage annotations sent back to the agent, generative UI cards from ```ui blocks (vendored genui), quick prompts above the composer, and the host's CPU/RAM in the sidebar footer. React Native Web components on the client, plain DOM pokes for what the plugin API doesn't cover.

## Commands

```sh
npm install
npm run typecheck                       # tsc for the client, then tsconfig.server.json (Node types) for the server
npm test                                # vitest: tests/ (Hermes check) and genui's suite
paseo plugin install "$PWD"             # dev install; then: paseo plugin reload pretty-chat
paseo plugin logs pretty-chat
```

Pretty Chat's own logic has no unit tests; the typecheck is the check. `tests/hermes-syntax.test.ts` fails on any `class` in client or shared code (Hermes can't run it; use a factory function), parsing with the oxc parser that `vite` re-exports. genui keeps upstream's vitest suite (`server/genui`, `shared/genui`). Both tsconfigs run with `lib: ES2023` and no DOM types — web code declares the browser APIs it uses by hand (`client/annotations/web/dom.ts`, `client/genui/web.ts`).

## Layout

| Path | Runtime | Role |
| --- | --- | --- |
| `index.client.tsx` | App | Entry: timeline transformers/renderers, settings screen, annotations |
| `index.server.ts` | Daemon | Entry: `registerSettings`, annotation RPC handlers |
| `shared/config.ts` | Both | Settings schema (`defineSettings`, host scope, versioned with `migrate`) |
| `shared/prompts.ts` | Both | Quick prompts settings schema (own settings id `prompts`) |
| `shared/annotations.ts` | Both | Annotation schema and RPC contracts (`pretty-chat.annotations.*`) |
| `shared/fences.ts` | Both | The one fence parser (```/~~~), used by the highlighter and genui |
| `shared/paseo-tools.ts` | Both | Paseo tool labels and `paseoLeafName` (ported from Paseo 0.20.3) |
| `client/config.ts` | App | Module-level config store the transformers read |
| `client/follow-settings.ts` | App | `followSettings`: keeps a host settings document in sync with no UI mounted |
| `client/log.ts` | App | `logError` / `logWarn`, prefixed `[pretty-chat]` |
| `client/markdown.tsx`, `blocks.ts`, `highlight.ts` | App | Message renderer and `CodeBlock` (also used by genui), fence splitter, regex syntax tokenizer |
| `client/steps.ts`, `steps-view.tsx` | App | Step-run engine (follows agent timelines) and the merged row |
| `client/settings.tsx` | App | Settings screen |
| `client/quick-prompts/` | App | Quick prompts: `pills.ts` (composer pills), `settings-screen.tsx` (CRUD) |
| `client/host-monitor.tsx`, `server/host-stats.ts`, `shared/host-stats.ts` | Both | Sidebar CPU/RAM line; `pretty-chat.host.stats` RPC, polled per config |
| `client/annotations/` | App | Annotations: `store.ts` (client copy), `pill.tsx` (composer pill), `agents.ts` (this host's agents), `actions.ts` (send/new chat via SDK), `format.ts` (outgoing text) |
| `client/annotations/web/` | App | Desktop/web only: `dom.ts`, `popover.ts`, `markers.ts`, `send-hook.ts`, `theme.ts` |
| `client/genui/`, `server/genui/`, `shared/genui/` | Both | Vendored [paseo-plugin-genui](https://github.com/anh-chu/paseo-plugin-genui): `contributeGenUi` (`client/genui/index.tsx`) / `contributeGenUiServer` (`server/genui/index.ts`), the ```ui DSL, components, reply queue. Upstream layout inside each folder |
| `genui/` | Data | genui's gallery `.ui` specs, `LICENSE`, and `README.md` (upstream→local path map, local changes) |
| `tests/` | Node | Repo-wide checks (vitest) |
| `server/annotations.ts` | Daemon | `<PASEO_HOME>/plugin-data/pretty-chat/annotations.json`, mode 0600, atomic writes |

## Things that break if you're not careful

- **Paseo DOM contract.** Paseo has no plugin API for selections, the composer, or chat decorations, so the annotation web code drives the app's own markup. Every host selector lives at the top of `client/annotations/web/dom.ts` (checked against Paseo 0.20.3); when a Paseo release renames a `data-testid`, that file is the fix. Page-global names (`pretty-chat-annotation-*` CSS highlights, `data-pretty-chat-annotations-*` attributes, RPC names) are prefixed so this plugin can coexist with the standalone `annotations` plugin — keep the prefix.
- **Settings sync.** Transformers run outside React and read a module store (`getConfig()`). `followSettings` (in `index.client.tsx`) reads the host settings at startup, after a reconnect, and on every `plugin_settings_changed` event, from any client; screens use `useSettings` directly. The SDK has no "transform again" call, so a settings change re-registers only the transformer group that reads it (`transformerGroup`, `subscribeConfig` in `index.client.tsx`), and Paseo re-runs it over every mounted timeline. Don't re-register for settings no transformer reads.
- **Merged steps.** A transformer sees one item at a time, so runs are rebuilt per agent in `client/steps.ts` from fetched + live timelines; the transformer just looks up its item. Plan approvals, todo, and subagent tool calls must stay native (see `TODO_TOOLS`/`DROPPED_TOOLS`). Removed items must be dropped from the list, never hidden in place — that crashed Paseo's virtual list.
- **Plugin module layout.** Paseo's bundler refuses any module outside `client/`, `server/`, `shared/` (the two root entries excepted) and fails the whole plugin to load. Never put importable code in `genui/` or a new top-level folder.
- **Generative UI is vendored.** Keep the genui code close to upstream and record every local change in `genui/README.md`, or the next sync loses it. The one assistant-message transformer lives in `index.client.tsx` (`toAssistantMessage`); don't add a second one in `client/genui/`. genui imports `CodeBlock` and `shared/fences.ts` from Pretty Chat. Server hooks (instructions, `render_ui`, repair) check the `genui` config switch; instructions and `render_ui` are added on every session open (`appendSystemPrompt`), never saved on the agent. No gallery UI or `/genui*` commands — removed on purpose. `server/genui/data-source.ts` finds the gallery only at `<pretty-chat>/genui/gallery`.
- **Settings schema.** Host-persisted; bump `version` in `shared/config.ts` and extend `migrate` for any shape change.
- **Attribution.** Steps grouping is from paseo-chat-polish, annotations from paseo-annotations/paseo-quote, quick prompts from paseo-quick-prompts — all MIT; genui from paseo-plugin-genui (Apache-2.0, `genui/LICENSE`). See `NOTICE.md`. Keep the file-header credits when touching those files.
