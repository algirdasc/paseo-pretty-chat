import type { PluginServerContext } from "@getpaseo/plugin/server";
import { AnnotationStore } from "./server/annotations";
import { readHostStats } from "./server/host-stats";
import { listAnnotations, removeAnnotations, saveAnnotations } from "./shared/annotations";
import { pluginConfig } from "./shared/config";
import { hostStatsRpc } from "./shared/host-stats";
import { quickPromptsSettings } from "./shared/prompts";
import { contributeGenUiServer } from "./genui/index.server";

export default function contribute(server: PluginServerContext) {
  const config = server.registerSettings(pluginConfig);
  server.registerSettings(quickPromptsSettings);
  server.handle(hostStatsRpc, () => readHostStats());

  const annotations = new AnnotationStore();
  server.handle(listAnnotations, async () => ({ annotations: await annotations.all() }));
  server.handle(saveAnnotations, async ({ annotations: changed }) => {
    await annotations.save(changed);
    return {};
  });
  server.handle(removeAnnotations, async ({ ids }) => {
    await annotations.remove(ids);
    return {};
  });
  // Cached by subscription: genui's hooks ask on every agent open and every turn.
  let genuiEnabled = true;
  const applyConfig = (state: Awaited<ReturnType<typeof config.read>>) => {
    if (state.status === "ready") genuiEnabled = state.values.genui;
  };
  void config.read().then(applyConfig);
  const unsubscribeConfig = config.subscribe(applyConfig);
  const removeGenUi = contributeGenUiServer(server, () => genuiEnabled);
  return () => {
    unsubscribeConfig();
    removeGenUi();
  };
}
