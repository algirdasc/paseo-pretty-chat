import type { PluginClientContext, PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { View } from "react-native";
import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";
import { z } from "zod";
import { observeAgents } from "./client/annotations/agents";
import { createComposerPills } from "./client/annotations/pill";
import { createAnnotationStore } from "./client/annotations/store";
import { installWebAnnotations } from "./client/annotations/web";
import { getConfig, pushConfig, subscribeConfig } from "./client/config";
import { followSettings } from "./client/follow-settings";
import { HostMonitorItem } from "./client/host-monitor";
import { MessageBody } from "./client/markdown";
import { ConfigSettings } from "./client/settings";
import { followAgent, onShownAgent, onStaleSteps, placeStep, resetMade } from "./client/steps";
import { StepsItem } from "./client/steps-view";
import { createPromptPills } from "./client/quick-prompts/pills";
import { QuickPromptsSettingsScreen } from "./client/quick-prompts/settings-screen";
import { contributeGenUi } from "./genui/index.client";
import { GENUI_TEXT_KIND, splitTimelineMessage } from "./genui/shared/segment";
import { pluginConfig } from "./shared/config";
import { hasFence } from "./shared/fences";
import { quickPromptsSettings } from "./shared/prompts";

const stepsSchema = z.object({ head: z.string() });

const schema = z.object({
  text: z.string(),
  variant: z.enum(["user", "assistant"]).default("assistant"),
});

type Data = z.output<typeof schema>;

// Mirrors Paseo's native user bubble: right-aligned, raised surface, asymmetric top-right corner.
function RichMessage({ item, theme }: PluginTimelineItemProps<Data>) {
  if (item.data.variant === "user") {
    return (
      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
        <View
          style={{
            backgroundColor: theme.colors.surface2,
            borderRadius: 16,
            borderTopRightRadius: 4,
            paddingHorizontal: 14,
            paddingVertical: 10,
            flexShrink: 1,
            minWidth: 0,
          }}
        >
          <MessageBody text={item.data.text} theme={theme} />
        </View>
      </View>
    );
  }
  // The host's testID: annotations tell assistant passages from user ones by it, as on native rows.
  return (
    <View testID="assistant-message">
      <MessageBody text={item.data.text} theme={theme} />
    </View>
  );
}

const INLINE_CODE = /`[^`\n]+`/;

type Item = AgentTimelineItem;
type UserItem = Extract<Item, { type: "user_message" }>;
type AssistantItem = Extract<Item, { type: "assistant_message" }>;
type Phase = "streaming" | "complete";

const richMarkdown = (text: string, variant: Data["variant"]) => ({
  type: "plugin" as const,
  kind: "rich-markdown",
  version: 1,
  data: { text, variant },
});

// Paseo renders assistant markdown itself, so claim those only for fences (the highlighting is the
// added value). User bubbles render plain text natively, so claim those for inline code too.
function toUserMessage(item: UserItem) {
  if (!getConfig().syntaxHighlight) return undefined;
  // Image attachments (Paseo 0.18+) render natively; this renderer would drop them.
  if (item.images?.length) return undefined;
  if (!hasFence(item.text) && !INLINE_CODE.test(item.text)) return undefined;
  return { items: [richMarkdown(item.text, "user")] };
}

// ```ui blocks become genui cards. Prose between them stays genui text (the host's own Markdown,
// streamed) unless it holds a code fence and highlighting is on; then it is a rich-markdown row.
function toAssistantMessage(item: AssistantItem, phase: Phase) {
  const { genui, syntaxHighlight } = getConfig();
  if (!hasFence(item.text)) return undefined;
  const split = genui ? splitTimelineMessage(item.text, phase, item.messageId) : undefined;
  if (!split) return syntaxHighlight ? { items: [richMarkdown(item.text, "assistant")] } : undefined;
  if (!syntaxHighlight) return split;
  return {
    items: split.items.map((part) => {
      const text = part.kind === GENUI_TEXT_KIND ? (part.data as { text: string }).text : undefined;
      return text !== undefined && hasFence(text) ? richMarkdown(text, "assistant") : part;
    }),
  };
}

function toMergedStep(item: Parameters<typeof placeStep>[0], phase: Phase) {
  if (!getConfig().mergeSteps) return undefined;
  const placed = placeStep(item, phase);
  if (!placed) return undefined;
  if (placed.as === "none") return { items: [] };
  return { items: [{ type: "plugin" as const, kind: "merged-steps", version: 1, data: { head: placed.key } }] };
}

/**
 * Transformers registered together. The SDK has no "transform again" call, so `refresh`
 * re-registers them, which makes Paseo re-run them over every mounted timeline.
 */
function transformerGroup(register: () => Array<() => unknown>) {
  let removers = register();
  const remove = () => removers.forEach((removeOne) => void removeOne());
  return {
    remove,
    refresh() {
      remove();
      removers = register();
    },
  };
}

export default function contribute(client: PluginClientContext) {
  const messages = transformerGroup(() => [
    client.addTimelineTransformer({
      id: "rich-markdown-assistant",
      query: { itemType: "assistant_message" },
      transform: ({ item, phase }) => toAssistantMessage(item, phase),
    }),
    client.addTimelineTransformer({
      id: "rich-markdown-user",
      query: { itemType: "user_message" },
      transform: ({ item }) => toUserMessage(item),
    }),
  ]);
  const steps = transformerGroup(() => [
    client.addTimelineTransformer({
      id: "merged-steps-tool",
      query: { itemType: "tool_call" },
      transform: ({ item, phase }) => toMergedStep(item, phase),
    }),
    client.addTimelineTransformer({
      id: "merged-steps-reasoning",
      query: { itemType: "reasoning" },
      transform: ({ item, phase }) => toMergedStep(item, phase),
    }),
  ]);
  const refreshSteps = () => {
    resetMade();
    steps.refresh();
  };

  // A step transformed before its run was known renders wrong until Paseo transforms again; batch those.
  let staleTimer: ReturnType<typeof setTimeout> | undefined;
  onStaleSteps(() => {
    staleTimer ??= setTimeout(() => {
      staleTimer = undefined;
      refreshSteps();
    }, 50);
  });

  // Settings change what the transformers claim; re-register only the group that reads the change.
  const lifetime = new AbortController();
  followSettings(client, pluginConfig, pushConfig, lifetime.signal);
  const unsubscribeConfig = subscribeConfig((previous) => {
    const next = getConfig();
    if (next.syntaxHighlight !== previous.syntaxHighlight || next.genui !== previous.genui) messages.refresh();
    if (next.mergeSteps !== previous.mergeSteps) refreshSteps();
  });

  // shortcut: follow every agent whose merged row renders and never unfollow until teardown;
  // unfollowing idle tabs would cost the resync when they come back.
  const followed = new Map<string, () => void>();
  onShownAgent((agentId) => {
    if (!followed.has(agentId)) followed.set(agentId, followAgent(client.paseo, agentId));
  });

  const removeGenUi = contributeGenUi(client);

  const annotations = createAnnotationStore(client.rpc.bind(client));
  void annotations.load();
  const pills = createComposerPills(client, annotations);

  const QUICK_PROMPTS_SCREEN_ID = "quick-prompts";
  const promptPills = createPromptPills({
    addComposerPill: (contribution) => client.addComposerPill(contribution),
    send: (agentId, text) => client.paseo.agents.ref(agentId).send(text),
    openSettings: () => client.openSettings(QUICK_PROMPTS_SCREEN_ID),
  });
  followSettings(client, quickPromptsSettings, (values) => promptPills.setSettings(values), lifetime.signal);

  // One agent directory fans out to every pill owner.
  const agents = observeAgents(client, {
    upsert: (agent) => {
      pills.upsert(agent);
      promptPills.upsertAgent(agent);
    },
    remove: (agentId) => {
      pills.remove(agentId);
      promptPills.removeAgent(agentId);
    },
  });
  const removeAnnotations = installWebAnnotations(client, annotations, agents);

  client.addTimelineRenderer({ kind: "rich-markdown", version: 1, schema, Component: RichMessage });
  client.addTimelineRenderer({ kind: "merged-steps", version: 1, schema: stepsSchema, Component: StepsItem });
  client.addSettingsScreen({ id: "config", title: "Pretty Chat", icon: "SlidersHorizontal", Component: ConfigSettings });
  client.addSettingsScreen({
    id: QUICK_PROMPTS_SCREEN_ID,
    title: "Quick prompts",
    icon: "Zap",
    Component: QuickPromptsSettingsScreen,
  });
  client.addSidebarFooterItem({ id: "host-monitor", title: "Host usage", Component: HostMonitorItem });
  return () => {
    removeGenUi();
    removeAnnotations();
    agents.dispose();
    pills.dispose();
    lifetime.abort();
    promptPills.removeAll();
    unsubscribeConfig();
    messages.remove();
    steps.remove();
    if (staleTimer) clearTimeout(staleTimer);
    for (const stop of followed.values()) stop();
    followed.clear();
  };
}
