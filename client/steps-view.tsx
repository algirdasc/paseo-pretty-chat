import type { PluginTheme } from "@getpaseo/plugin";
import { useAgent, type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { highlightShell, highlightShellBlock, syntaxColors, type Span } from "./highlight";
import { useConfigBridge } from "./config";
import { humanizeToolName, paseoLeafName, paseoToolLabel } from "./paseo-tools";
import { noteShownAgent, runOf, runVersion, stepSummary, subscribeRun, type Phase } from "./steps";

const MONOSPACE = Platform.select({ ios: "Menlo", default: "monospace" });

type Item = AgentTimelineItem;

interface StepLabel {
  icon: string;
  verb: string;
  target?: string;
  mono: boolean;
}

const tense = (running: boolean, continuous: string, done: string) => (running ? continuous : done);
const firstLine = (text: string) => text.trim().split("\n")[0]!.trim();
const shortPath = (path: string) => {
  const parts = path.split("/").filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : path;
};
// shortcut: expanded rows wrap whole commands; past this a wall of text floods the virtual list.
const WRAPPED_TARGET_MAX = 2000;
const wrapped = (text: string) => (text.length > WRAPPED_TARGET_MAX ? `${text.slice(0, WRAPPED_TARGET_MAX)}…` : text);

// Paseo's detail.icon names are snake_case; Icon takes Lucide names.
const DETAIL_ICONS: Record<string, string> = {
  wrench: "Wrench",
  square_terminal: "SquareTerminal",
  eye: "Eye",
  pencil: "Pencil",
  search: "Search",
  bot: "Bot",
  sparkles: "Sparkles",
  brain: "Brain",
  mic_vocal: "MicVocal",
};

function paseoIcon(item: Extract<Item, { type: "tool_call" }>): string {
  const leaf = paseoLeafName(item.name, item.mcp) ?? "";
  if (leaf === "browser_screenshot") return "Camera";
  if (leaf.startsWith("browser_")) return "AppWindow";
  return "Wrench";
}

function describeStep(item: Extract<Item, { type: "tool_call" }>): StepLabel {
  const running = item.status === "running";
  if (item.status === "canceled") return { icon: "CircleSlash", verb: "Canceled", mono: false };
  const detail = item.detail;
  // Canonical details own their rows; the catalog labels only what the daemon left unknown.
  if (detail.type === "unknown") {
    const paseo = paseoToolLabel(item.name, detail.input, item.mcp);
    if (paseo) return { icon: paseoIcon(item), verb: tense(running, paseo.label, paseo.completedLabel), target: paseo.context, mono: false };
  }
  switch (detail.type) {
    case "shell":
      return { icon: "SquareTerminal", verb: tense(running, "Running", "Ran"), target: firstLine(detail.command), mono: true };
    case "read":
      return { icon: "Eye", verb: tense(running, "Reading", "Read"), target: shortPath(detail.filePath), mono: true };
    case "edit":
      return { icon: "Pencil", verb: tense(running, "Editing", "Edited"), target: shortPath(detail.filePath), mono: true };
    case "write":
      return { icon: "FilePlus", verb: tense(running, "Writing", "Wrote"), target: shortPath(detail.filePath), mono: true };
    case "search":
      return { icon: "Search", verb: tense(running, "Searching", "Searched"), target: detail.query, mono: true };
    case "fetch":
      return { icon: "Globe", verb: tense(running, "Fetching", "Fetched"), target: detail.url.replace(/^https?:\/\//, "").split("/")[0], mono: true };
    case "sub_agent":
      return { icon: "Bot", verb: detail.subAgentType ?? "Task", target: detail.description, mono: false };
    case "worktree_setup":
      return { icon: "SquareTerminal", verb: "Worktree setup", target: detail.branchName, mono: true };
    case "plain_text":
      return { icon: (detail.icon && DETAIL_ICONS[detail.icon]) || "Wrench", verb: humanizeToolName(item.name), target: detail.label, mono: false };
    default:
      // Like the app, name an MCP call by its server and tool rather than the provider's packed name.
      return { icon: "Wrench", verb: tense(running, "Using", "Used"), target: item.mcp ? `${item.mcp.server}.${item.mcp.tool}` : item.name, mono: false };
  }
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function StepRow({
  theme,
  icon,
  iconColor,
  verb,
  target,
  targetSpans,
  mono,
  meta,
  metaColor,
  muted,
  wrap,
  open,
  onToggle,
}: {
  theme: PluginTheme;
  icon: string;
  iconColor?: string;
  verb: string;
  target?: string;
  targetSpans?: Span[];
  mono?: boolean;
  meta?: string;
  metaColor?: string;
  muted?: boolean;
  /** Show the whole target instead of one truncated line. */
  wrap?: boolean;
  open?: boolean;
  onToggle?: () => void;
}) {
  const syntax = syntaxColors(theme.colors.surface0);
  const verbColor = muted ? theme.colors.foregroundMuted : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole={onToggle ? "button" : undefined}
      disabled={!onToggle}
      onPress={onToggle}
      style={{ flexDirection: "row", alignItems: wrap ? "flex-start" : "center", gap: 8, paddingVertical: 5 }}
    >
      <Icon name={icon} size={15} color={iconColor ?? theme.colors.foregroundMuted} />
      <Text numberOfLines={wrap ? undefined : 1} style={{ flexShrink: 1, color: verbColor, fontSize: 13 }}>
        {verb}
        {targetSpans ? (
          <Text style={{ fontFamily: MONOSPACE, fontSize: 12, color: theme.colors.foregroundMuted }}>
            {" "}
            {targetSpans.map((span, index) =>
              span.kind ? (
                <Text key={index} style={{ color: syntax[span.kind] }}>
                  {span.text}
                </Text>
              ) : (
                span.text
              ),
            )}
          </Text>
        ) : target ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontFamily: mono ? MONOSPACE : undefined, fontSize: mono ? 12 : 13 }}>
            {" "}
            {target}
          </Text>
        ) : null}
      </Text>
      <View style={{ flex: 1 }} />
      {meta ? <Text style={{ color: metaColor ?? theme.colors.foregroundMuted, fontSize: 12 }}>{meta}</Text> : null}
      {onToggle ? (
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
      ) : null}
    </Pressable>
  );
}

function ReasoningStep({ step, phase, theme }: { step: Extract<Item, { type: "reasoning" }>; phase: Phase; theme: PluginTheme }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <StepRow
        theme={theme}
        icon="Brain"
        verb={phase === "streaming" ? "Thinking" : "Thought"}
        open={open}
        onToggle={() => setOpen((value) => !value)}
      />
      {open ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 18, paddingLeft: 23, paddingBottom: 4 }}>
          {step.text}
        </Text>
      ) : null}
    </View>
  );
}

function StepContent({ step, phase, theme, wrap }: { step: Item; phase: Phase; theme: PluginTheme; wrap?: boolean }) {
  if (step.type === "reasoning") {
    return <ReasoningStep step={step} phase={phase} theme={theme} />;
  }
  if (step.type === "tool_call") {
    const label = describeStep(step);
    const failed = step.status === "failed";
    const spans =
      step.detail.type === "shell"
        ? wrap
          ? highlightShellBlock(wrapped(step.detail.command))
          : highlightShell(firstLine(step.detail.command))
        : undefined;
    return (
      <StepRow
        theme={theme}
        icon={label.icon}
        iconColor={failed ? theme.colors.statusDanger : undefined}
        verb={label.verb}
        target={label.target && wrap ? wrapped(label.target) : label.target}
        targetSpans={spans}
        mono={label.mono}
        meta={failed ? "failed" : undefined}
        metaColor={failed ? theme.colors.statusDanger : undefined}
        wrap={wrap}
      />
    );
  }
  return null;
}

export function StepsItem(props: PluginTimelineItemProps<{ head: string }>) {
  const { head } = props.item.data;
  useConfigBridge();
  const subscribe = useCallback((listener: () => void) => subscribeRun(head, listener), [head]);
  useSyncExternalStore(subscribe, () => runVersion(head));
  const { steps, ms, open: runOpen } = runOf(head);
  const working = useAgent(props.agentId, (agent) => agent.status === "running") ?? false;
  useEffect(() => noteShownAgent(props.agentId), [props.agentId]);
  const [open, setOpen] = useState(false);
  const { theme } = props;

  if (steps.length === 0) return null;

  const cardStyle = {
    backgroundColor: theme.colors.surface1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  } as const;

  if (steps.length === 1) {
    return (
      <View style={cardStyle}>
        <StepContent step={steps[0]!.item} phase={steps[0]!.phase} theme={theme} wrap />
      </View>
    );
  }

  const live =
    steps.findLast((step) => step.phase === "streaming" || (step.item.type === "tool_call" && step.item.status === "running")) ??
    (runOpen && working ? steps.at(-1) : undefined);
  const failed = steps.filter((step) => step.item.type === "tool_call" && step.item.status === "failed").length;
  const label = live
    ? live.item.type === "tool_call"
      ? describeStep(live.item)
      : { icon: "Brain", verb: "Thinking", mono: false }
    : { icon: "ListTree", verb: stepSummary(steps.map((step) => step.item)), mono: false };
  const liveSpans =
    live?.item.type === "tool_call" && live.item.detail.type === "shell"
      ? highlightShell(firstLine(live.item.detail.command))
      : undefined;
  const meta = failed
    ? `${failed} failed`
    : live
      ? `${steps.length} steps`
      : ms !== undefined
        ? duration(ms)
        : undefined;

  return (
    <View style={cardStyle}>
      <StepRow
        theme={theme}
        icon={label.icon}
        iconColor={failed ? theme.colors.statusDanger : undefined}
        verb={label.verb}
        target={"target" in label ? label.target : undefined}
        targetSpans={liveSpans}
        mono={label.mono}
        meta={meta}
        metaColor={failed ? theme.colors.statusDanger : undefined}
        muted
        open={open}
        onToggle={() => setOpen((value) => !value)}
      />
      {open ? (
        <View
          style={{
            marginLeft: 7,
            paddingLeft: 16,
            borderLeftWidth: 1,
            borderLeftColor: theme.colors.border,
          }}
        >
          {steps.map((step, index) => (
            <StepContent key={index} step={step.item} phase={step.phase} theme={theme} wrap />
          ))}
        </View>
      ) : null}
    </View>
  );
}
