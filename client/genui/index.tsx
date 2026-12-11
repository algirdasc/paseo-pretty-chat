import type { PluginClientContext } from "@getpaseo/plugin/client";
import React from "react";
import {
  genuiBlockDataSchema,
  genuiTextDataSchema,
} from "../../shared/genui/rpc";
import { GENUI_BLOCK_KIND, GENUI_TEXT_KIND } from "../../shared/genui/segment";
import { TimelineBlockItem, TimelineTextItem } from "./live-ui";
import { registerQueuePills } from "./queue-pill";
import { GenUiSettingsScreen } from "./settings";

const GENUI_SETTINGS_SCREEN_ID = "genui";

/**
 * Generative UI surfaces: block/text renderers, gallery, slash commands, reply queue pill.
 * Pretty Chat owns the assistant-message transformer (it also highlights code), so the
 * split into blocks happens there via `splitTimelineMessage`, not here.
 */
export function contributeGenUi(client: PluginClientContext): () => void {
  const playAudio = async (dataUrl: string) => {
    const comma = dataUrl.indexOf(",");
    if (comma === -1) return;
    const header = dataUrl.slice(0, comma);
    const mimeMatch = /^data:([^;]+);base64$/i.exec(header);
    const mimeType = mimeMatch?.[1] ?? "audio/wav";
    const base64 = dataUrl.slice(comma + 1);
    await client.playAudio({ base64, mimeType });
  };

  const removeQueuePills = registerQueuePills(client);

  client.addTimelineRenderer({
    kind: GENUI_BLOCK_KIND,
    version: 1,
    schema: genuiBlockDataSchema,
    Component: (props) => <TimelineBlockItem {...props} playAudio={playAudio} />,
  });

  client.addTimelineRenderer({
    kind: GENUI_TEXT_KIND,
    version: 1,
    schema: genuiTextDataSchema,
    Component: TimelineTextItem,
  });

  client.addSettingsScreen({
    id: GENUI_SETTINGS_SCREEN_ID,
    title: "Generative UI",
    icon: "LayoutGrid",
    Component: GenUiSettingsScreen,
  });

  client.addCommandCenterItem({
    id: "open-settings",
    title: "Gen-UI: Open Settings",
    icon: "Settings",
    keywords: ["genui", "settings", "web lookups"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings(GENUI_SETTINGS_SCREEN_ID);
    },
  });

  return () => {
    removeQueuePills();
  };
}
