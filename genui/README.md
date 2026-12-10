# Vendored: Generative UI

Vendored from [anh-chu/paseo-plugin-genui](https://github.com/anh-chu/paseo-plugin-genui) at commit `cd50b2a6b86583eb48915a17d919fd319f0c30ec` (v0.3.3), Apache-2.0 (see `LICENSE` here and `NOTICE.md` at the repo root). Upstream's own credits: DSL, component catalog and gallery examples by [ComicBit/bb-plugin-genui](https://github.com/ComicBit/bb-plugin-genui).

The layout mirrors upstream so a sync is mostly a copy. Not vendored: upstream's README, OVERVIEW, screenshots and icon.

## Changes from upstream

- `index.client.tsx` / `index.server.ts`: named `contributeGenUi` / `contributeGenUiServer` instead of default exports, called from Pretty Chat's entries. The assistant-message transformer moved to Pretty Chat's `index.client.tsx` (one transformer does genui blocks and syntax highlighting). The server takes `isEnabled`, Pretty Chat's `genui` switch, and skips instructions, the `render_ui` tool and block repair while it is off.
- `shared/settings.ts`: settings id `preferences` → `genui` (the settings screen id follows).
- `server/data-source.ts`: `resolvePluginRoot` looks only for `<pretty-chat>/genui/gallery`, never another plugin's gallery.
- `client/components/image-lightbox.tsx`, `client/live-ui.tsx`: View refs typed with `React.ComponentRef<typeof View>` for React Native 0.88 types.
- `client/web.ts`: `btoa` reached through `globalThis` (the client typechecks without DOM or Node types).
- `server/web/net.ts`: the outgoing User-Agent names this plugin instead of bb-plugin-genui.
- `shared/hermes-syntax.test.ts`: imports the parser from `typescript5` (TypeScript 7 has no JS compiler API).

## Syncing

Copy upstream's `client/`, `server/`, `shared/`, `gallery/`, `assets/fonts/`, `index.client.tsx`, `index.server.ts` over this folder, reapply the changes above, then `npm run typecheck && npm test`.
