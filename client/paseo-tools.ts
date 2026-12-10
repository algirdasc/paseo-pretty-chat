// Paseo MCP tool labels, ported from Paseo 0.20.3 (Apache-2.0, see NOTICE.md):
// packages/protocol/src/paseo-tool-presentation/catalog.ts and tool-name-normalization.ts,
// trimmed to what the merged rows render (label, completedLabel, context; no detail specs).

type ToolInput = Readonly<Record<string, unknown>>;
type Context = (input: ToolInput) => unknown;

interface PaseoToolEntry {
  label: string;
  completedLabel: string;
  context?: Context;
}

const isPresent = (value: unknown) =>
  (typeof value === "string" && value.trim().length > 0) ||
  (Array.isArray(value) && value.length > 0) ||
  typeof value === "number";

const field =
  (...keys: string[]): Context =>
  (input) =>
    keys.map((key) => input[key]).find(isPresent);

const targetAgent: Context = (input) => input.agentId;

const baseName = (value: unknown) =>
  typeof value === "string" ? value.split(/[\\/]/).findLast((segment) => segment.length > 0) : undefined;

const workspaceContext: Context = (input) =>
  [input.title, input.branchName, input.branch, baseName(input.path)].find(isPresent);

const viewportContext: Context = (input) =>
  typeof input.width === "number" && typeof input.height === "number"
    ? `${input.width}×${input.height}`
    : undefined;

const browser = (label: string, completedLabel: string, context?: Context): PaseoToolEntry => ({
  label,
  completedLabel,
  ...(context ? { context } : {}),
});

const CATALOG: Record<string, PaseoToolEntry> = {
  create_agent: { label: "Create agent", completedLabel: "Created agent", context: field("title", "initialPrompt") },
  send_agent_prompt: { label: "Send message", completedLabel: "Sent message", context: field("prompt") },
  get_agent_status: { label: "Check agent", completedLabel: "Checked agent", context: targetAgent },
  get_agent_activity: { label: "Read agent activity", completedLabel: "Read agent activity", context: targetAgent },
  list_agents: { label: "List agents", completedLabel: "Listed agents", context: field("query", "workspaceId", "cwd") },
  update_agent: { label: "Update agent", completedLabel: "Updated agent", context: field("name", "agentId") },
  set_agent_mode: { label: "Set agent mode", completedLabel: "Set agent mode", context: field("modeId") },
  cancel_agent: { label: "Cancel agent", completedLabel: "Canceled agent", context: targetAgent },
  archive_agent: { label: "Archive agent", completedLabel: "Archived agent", context: targetAgent },
  kill_agent: { label: "Kill agent", completedLabel: "Killed agent", context: targetAgent },
  list_pending_permissions: { label: "List permissions", completedLabel: "Listed permissions" },
  respond_to_permission: {
    label: "Respond to permission",
    completedLabel: "Responded to permission",
    context: targetAgent,
  },

  create_workspace: { label: "Create workspace", completedLabel: "Created workspace", context: workspaceContext },
  list_hosts: { label: "List hosts", completedLabel: "Listed hosts" },
  list_workspaces: {
    label: "List workspaces",
    completedLabel: "Listed workspaces",
    context: field("query", "projectId", "cwd"),
  },
  inspect_workspace: { label: "Inspect workspace", completedLabel: "Inspected workspace", context: field("workspaceId") },
  rename_workspace: { label: "Rename workspace", completedLabel: "Renamed workspace", context: field("title") },
  update_workspace: {
    label: "Update workspace",
    completedLabel: "Updated workspace",
    context: field("title", "workspaceId"),
  },
  archive_workspace: { label: "Archive workspace", completedLabel: "Archived workspace", context: field("workspaceId") },
  list_workspace_scripts: { label: "List scripts", completedLabel: "Listed scripts" },
  start_workspace_script: { label: "Start script", completedLabel: "Started script", context: field("scriptName") },
  stop_workspace_script: { label: "Stop script", completedLabel: "Stopped script", context: field("scriptName") },

  create_terminal: { label: "Create terminal", completedLabel: "Created terminal", context: field("name", "command") },
  list_terminals: { label: "List terminals", completedLabel: "Listed terminals" },
  capture_terminal: { label: "Read terminal", completedLabel: "Read terminal", context: field("terminalId") },
  send_terminal_keys: { label: "Send keys", completedLabel: "Sent keys", context: field("keys") },
  kill_terminal: { label: "Kill terminal", completedLabel: "Killed terminal", context: field("terminalId") },

  subscribe_change_request: { label: "Watch change request", completedLabel: "Watching change request", context: field("url") },
  unsubscribe_change_request: {
    label: "Stop watching change request",
    completedLabel: "Stopped watching change request",
    context: field("url"),
  },
  change_request_update: { label: "Change request update", completedLabel: "Change request update" },

  create_schedule: { label: "Create schedule", completedLabel: "Created schedule", context: field("name", "cron") },
  create_heartbeat: { label: "Create heartbeat", completedLabel: "Created heartbeat", context: field("name", "cron") },
  update_schedule: { label: "Update schedule", completedLabel: "Updated schedule", context: field("name", "id") },
  list_schedules: { label: "List schedules", completedLabel: "Listed schedules" },
  inspect_schedule: { label: "Inspect schedule", completedLabel: "Inspected schedule", context: field("id") },
  schedule_logs: { label: "Read schedule logs", completedLabel: "Read schedule logs", context: field("id") },
  run_schedule_once: { label: "Run schedule", completedLabel: "Ran schedule", context: field("id") },
  pause_schedule: { label: "Pause schedule", completedLabel: "Paused schedule", context: field("id") },
  resume_schedule: { label: "Resume schedule", completedLabel: "Resumed schedule", context: field("id") },
  delete_schedule: { label: "Delete schedule", completedLabel: "Deleted schedule", context: field("id") },
  delete_heartbeat: { label: "Delete heartbeat", completedLabel: "Deleted heartbeat", context: field("id") },

  list_providers: { label: "List providers", completedLabel: "Listed providers" },
  list_models: { label: "List models", completedLabel: "Listed models", context: field("provider") },
  list_profiles: { label: "List profiles", completedLabel: "Listed profiles" },
  inspect_provider: { label: "Inspect provider", completedLabel: "Inspected provider", context: field("provider") },

  browser_list_hosts: browser("List browser hosts", "Listed browser hosts"),
  browser_list_tabs: browser("List browser tabs", "Listed browser tabs"),
  browser_new_tab: browser("Open browser tab", "Opened browser tab", field("url")),
  browser_close_tab: browser("Close browser tab", "Closed browser tab", field("browserId")),
  browser_navigate: browser("Navigate", "Navigated", field("url")),
  browser_back: browser("Go back", "Went back"),
  browser_forward: browser("Go forward", "Went forward"),
  browser_reload: browser("Reload page", "Reloaded page"),
  browser_snapshot: browser("Snapshot page", "Snapshotted page"),
  browser_screenshot: browser("Take screenshot", "Took screenshot"),
  browser_click: browser("Click element", "Clicked element", field("ref")),
  browser_hover: browser("Hover element", "Hovered element", field("ref")),
  browser_drag: browser("Drag element", "Dragged element", field("sourceRef")),
  browser_fill: browser("Fill field", "Filled field", field("ref")),
  browser_select: browser("Select option", "Selected option", field("value", "ref")),
  browser_type: browser("Type text", "Typed text", field("text")),
  browser_keypress: browser("Press key", "Pressed key", field("key")),
  browser_upload: browser("Upload files", "Uploaded files", field("filePaths")),
  browser_wait: browser("Wait for page", "Waited for page", field("text", "url")),
  browser_scroll: browser("Scroll page", "Scrolled page"),
  browser_resize: browser("Resize browser", "Resized browser", viewportContext),
  browser_logs: browser("Read browser logs", "Read browser logs"),
  browser_evaluate: browser("Run JavaScript", "Ran JavaScript", field("function")),
};

/** The MCP server and tool a call names, when the daemon resolved them (Paseo 0.20+). */
export interface McpIdentity {
  server: string;
  tool: string;
}

const isPaseoServer = (server: string) => {
  const normalized = server.trim().toLowerCase();
  return normalized === "paseo" || normalized.startsWith("paseo_");
};

/**
 * The tool name without its Paseo namespace (`mcp__paseo__x`, `paseo.x`, `paseo_x`), else null.
 * `mcp` decides when the call carries it; the name is read for calls recorded without it.
 */
export function paseoLeafName(toolName: string, mcp?: McpIdentity): string | null {
  if (mcp) return isPaseoServer(mcp.server) ? mcp.tool.trim().toLowerCase() : null;
  const normalized = toolName.trim().toLowerCase();
  if (normalized.includes("__")) {
    const segments = normalized.split("__").filter((segment) => segment.length > 0);
    if (segments.length >= 3 && segments[0] === "mcp" && isPaseoServer(segments[1]!)) {
      return segments.slice(2).join("__");
    }
    return null;
  }
  if (normalized.includes(".")) {
    const [first, ...rest] = normalized.split(".");
    return isPaseoServer(first!) ? rest.join(".") : null;
  }
  return normalized.startsWith("paseo_") && !normalized.startsWith("paseo__") ? normalized.slice("paseo_".length) : null;
}

export const humanizeToolName = (leafName: string) => {
  const sentence = leafName.replace(/[._-]+/g, " ").trim().toLowerCase();
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
};

/** One line of context, capped so a pasted prompt cannot flood a row. */
const MAX_CONTEXT_CHARS = 120;
const contextText = (value: unknown): string | undefined => {
  let text: string | undefined;
  if (typeof value === "number") text = String(value);
  else if (typeof value === "string") text = value;
  else if (Array.isArray(value)) {
    const head = value.find((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    text = head && value.length > 1 ? `${head} +${value.length - 1}` : head;
  }
  const collapsed = text?.replace(/\s+/g, " ").trim();
  if (!collapsed) return undefined;
  return collapsed.length > MAX_CONTEXT_CHARS ? `${collapsed.slice(0, MAX_CONTEXT_CHARS - 1).trimEnd()}…` : collapsed;
};

export interface PaseoToolLabel {
  /** Verb-first running form, e.g. "Take screenshot". */
  label: string;
  /** Past-tense done form, e.g. "Took screenshot". */
  completedLabel: string;
  /** What the call acted on (url, ref, agent id), when the input carries one. */
  context?: string;
}

/** The row label for a Paseo-namespaced call, or null for tools outside the namespace. */
export function paseoToolLabel(toolName: string, input: unknown, mcp?: McpIdentity): PaseoToolLabel | null {
  const leaf = paseoLeafName(toolName, mcp);
  if (!leaf) return null;
  const entry = CATALOG[leaf];
  if (!entry) return { label: humanizeToolName(leaf), completedLabel: humanizeToolName(leaf) };
  const record = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as ToolInput) : {};
  const context = entry.context ? contextText(entry.context(record)) : undefined;
  return { label: entry.label, completedLabel: entry.completedLabel, ...(context ? { context } : {}) };
}

/** The past-tense action for summaries ("Took screenshot"), or null outside the Paseo namespace. */
export function paseoActionLabel(toolName: string, mcp?: McpIdentity): string | null {
  const leaf = paseoLeafName(toolName, mcp);
  if (!leaf) return null;
  return CATALOG[leaf]?.completedLabel ?? humanizeToolName(leaf);
}
