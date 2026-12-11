# Vendored: Generative UI

Vendored from [anh-chu/paseo-plugin-genui](https://github.com/anh-chu/paseo-plugin-genui) at commit `cd50b2a6b86583eb48915a17d919fd319f0c30ec` (v0.3.3), Apache-2.0 (see `LICENSE` here and `NOTICE.md` at the repo root). Upstream's own credits: DSL, component catalog and gallery examples by [ComicBit/bb-plugin-genui](https://github.com/ComicBit/bb-plugin-genui).

Paseo (0.20.3+) only builds plugin modules under `client/`, `server/` and `shared/`, so upstream's folders are split across Pretty Chat's:

| Upstream | Here |
| --- | --- |
| `client/`, `index.client.tsx` | `client/genui/`, `client/genui/index.tsx` |
| `server/`, `index.server.ts` | `server/genui/`, `server/genui/index.ts` |
| `shared/` | `shared/genui/` |
| `gallery/`, `LICENSE` | `genui/gallery/`, `genui/LICENSE` (this folder) |

Inside each folder the layout mirrors upstream, so a sync is mostly a copy. Paths in the list below are upstream's. Not vendored: upstream's README, OVERVIEW, screenshots, icon, and the sketch font with its unused `genui.sketch_font` RPC.

## Changes from upstream

- Removed the gallery UI (screen, sidebar item, workspace panel, `client/gallery.tsx`, `shared/logic/gallery-search.ts`), the `/genui`, `/genui-demo`, `/genui-gallery` slash commands, their Command Center items, and the `gallery_list`, `gallery_get`, `append_demo` RPCs. `gallery/` stays: `render_ui` examples and gallery data loads read it.
- `shared/instructions.ts`: prompt rewritten tighter (~40% smaller). `CODE_WORK_INSTRUCTIONS` and `UI_REFERENCE_MORE` folded into `UI_REFERENCE`/`AGENT_INSTRUCTIONS`; examples cut from 15 to 5; Widgets, Media, Dev, Manage, Evidence listed as signatures only, with their command hints in `COMMAND_HINTS`. New `ui_reference` agent tool (`server/render-tool.ts`, auto-approved) returns a component's notes, hints and gallery examples via `examplesReport`.
- Instructions go in through `agent.session_open`'s `appendSystemPrompt` on every interactive open instead of `agent.create`'s saved system prompt, so every agent is taught and the switch applies on the next open.
- Layout: split across Pretty Chat's `client/`, `server/`, `shared/` as in the table above, with relative imports rewritten to match.
- `index.client.tsx` / `index.server.ts`: named `contributeGenUi` / `contributeGenUiServer` instead of default exports, called from Pretty Chat's entries. The assistant-message transformer moved to Pretty Chat's `index.client.tsx` (one transformer does genui blocks and syntax highlighting). The server takes `isEnabled`, Pretty Chat's `genui` switch, and skips instructions, the `render_ui` tool and block repair while it is off.
- Server settings are cached by subscription instead of read on every agent open and turn; `isEnabled` is synchronous. Repair skips replies with no fence before parsing. `render_ui` auto-approval uses `paseoLeafName(name, mcp)` from `../shared/paseo-tools` instead of a name regex.
- `shared/settings.ts`: settings id `preferences` → `genui` (the settings screen id follows).
- `server/data-source.ts`: `resolvePluginRoot` looks only for `<pretty-chat>/genui/gallery` (newest installed revision first) and caches a miss too. `ensureAgentStorageDir` creates each agent's storage dir once instead of on every file load; `sketchFontDataUrl` removed.
- `server/web/lookups.ts`: unused `isOn` and its sync getter removed.
- `shared/fallback.ts`, `shared/segment.ts`: `findFences`/`Fence` moved to Pretty Chat's `shared/fences.ts` (re-exported from `fallback.ts`).
- `client/components/data.tsx` (`Code`), `client/markdown.tsx` (code blocks): render Pretty Chat's highlighted `CodeBlock`.
- `shared/rpc.ts`: `sketchFontRpc` removed.
- Removed unused modules: `shared/logic/{compare-logic,sketch,supersession,environments-logic,project-logic}.ts`, `assets/`.
- `client/components/image-lightbox.tsx`, `client/live-ui.tsx`: View refs typed with `React.ComponentRef<typeof View>` for React Native 0.88 types.
- `client/web.ts`: `btoa` declared on `WebGlobal` (the client typechecks without DOM or Node types).
- `server/web/net.ts`: the outgoing User-Agent names this plugin instead of bb-plugin-genui.
- `shared/hermes-syntax.test.ts`: removed; Pretty Chat's `tests/hermes-syntax.test.ts` covers genui's client code too.
- `index.client.tsx`: the settings screen id is no longer exported.

## Syncing

Copy upstream's folders and entries to the places in the table above, reapply the changes above, then `npm run typecheck && npm test`.
