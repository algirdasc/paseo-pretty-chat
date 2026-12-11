import {
  ACTIONS,
  callSignature,
  COMPONENTS,
  componentSignature,
  type ComponentGroup,
  type ComponentName,
} from "./core/catalog";

/** One line per group; `brief` lists signatures only, details come from the ui_reference tool. */
function componentLines(groups: readonly ComponentGroup[], brief = false): string {
  const lines = new Map<ComponentGroup, string[]>(groups.map((group) => [group, []]));
  for (const name of Object.keys(COMPONENTS) as ComponentName[]) {
    lines.get(COMPONENTS[name].group)?.push(brief ? callSignature(name, COMPONENTS[name]) : componentSignature(name));
  }
  return [...lines].map(([group, entries]) => `${group}: ${entries.join(" · ")}`).join("\n");
}

const actionList = Object.entries(ACTIONS)
  .map(([name, spec]) => callSignature(name, spec))
  .join(" ");

/** Listed with their summaries: the components most replies use. */
export const REFERENCE_GROUPS: readonly ComponentGroup[] = ["Layout", "Content", "Data", "Project", "Inputs"];
/** Listed as signatures only; ui_reference returns their summaries, examples and command hints. */
export const REFERENCE_MORE_GROUPS: readonly ComponentGroup[] = ["Widgets", "Media", "Dev", "Manage", "Evidence"];

/** How to produce each long-tail component's input; returned by ui_reference, not in the prompt. */
export const COMMAND_HINTS: Partial<Record<ComponentName, string>> = {
  Tests: "`vitest run --reporter=json --outputFile=$BB_THREAD_STORAGE/tests.json`, `jest --json --outputFile=…`, or JUnit XML; or [{name, status, message?, file?, line?}]",
  Logs: "`cmd > $BB_THREAD_STORAGE/build.log 2>&1`, then Logs(Load(\"$BB_THREAD_STORAGE/build.log\"), \"cmd\", exitCode)",
  StackTrace: "`cmd 2> $BB_THREAD_STORAGE/crash.txt`, then StackTrace(Load(…)); or StackTrace(the error text)",
  Findings: "`eslint -f json`, `tsc --noEmit --pretty false`, SARIF, `ruff check --output-format json`, biome/oxlint JSON; a code review as [{severity, title, file, line, detail, fix}]",
  Coverage: "`vitest run --coverage --coverage.reporter=lcov --coverage.reportsDirectory=$BB_THREAD_STORAGE/cov`, then Load cov/lcov.info; or coverage-summary.json, coverage.py JSON, Go coverage.out",
  Dependencies: "`npm outdated --json --long`, `npm audit --json`, `pip list --outdated --format=json`",
  Pipeline: "`gh run view <id> --json name,displayTitle,status,conclusion,event,headBranch,headSha,url,createdAt,updatedAt,jobs`",
  Benchmark: "before/after [{name, before, after, unit}] for timings you measured, or Load(`hyperfine --export-json`)",
  Waterfall: "a page load: Load a .har",
  Treemap: "what takes space: Load `du -k -d 2 <dir>` output or an esbuild metafile",
  Board: "`gh issue list --json number,title,state,labels,assignees,url,updatedAt`",
  Json: "an API response: `curl -s -o $BB_THREAD_STORAGE/x.json …`, then Json(Load(…))",
};

export const UI_REFERENCE = `# Inline UI reference
Syntax: one statement per line. \`$x = 8\` is state inputs bind to; \`name = expr\` names a value, \`f = (a, b) => expr\` a function; each bare expression renders. JS expressions (** ?: ?? ?. spread, destructuring, block arrows, template strings, list/text methods, Math.*, Object.keys/entries, Number, String, JSON.stringify) plus round(x, d), fmt(x, d), sum, Load(path). No if, for or reassignment. Named args go last: Slider($n, 0, 10, label: "N").
Components (? optional; tone: neutral|good|warn|bad|info):
${componentLines(REFERENCE_GROUPS)}
${componentLines(REFERENCE_MORE_GROUPS, true)}
Before first using a component from Widgets, Media, Dev, Manage or Evidence, call ui_reference with its names (up to 6) for its arguments, examples and the command that produces its input.
Actions: ${actionList}; a list runs in order; Send posts as the user, with anything queued.
Several independent choices in one reply: a Button with Queue for each, Send only for the one that finishes the reply. comments: true / editable: true let the user comment on or rewrite items before replying; Other() adds a free-form box. Plan, Decision, Findings and Form have their own send buttons.
Load("path") reads JSON/CSV/TSV/JSONL from the workspace, $BB_THREAD_STORAGE or /tmp into data, other files as text; Snippet and Image read files the same way. Copy other paths into $BB_THREAD_STORAGE first. Never retype what a file or command output holds.
Icons (lucide names, e.g. icon: "git-branch"): check x plus minus edit copy trash-2 download external-link play pause rotate-ccw search settings git-branch git-merge git-pull-request bug code terminal file-text folder clock calendar mail sent lock star pin link eye alert-triangle info globe smartphone laptop cloud layers puzzle.
Games, simulations, custom visuals: \`\`\`app, a self-contained HTML page (inline CSS/JS; CSS vars --foreground --muted-foreground --border --primary --card; sandboxed, no network).`;

export const AGENT_INSTRUCTIONS = `# Inline UI
This chat renders \`\`\`ui and \`\`\`app blocks as live UI; the user prefers them to markdown. Use them only in replies to the user (also after a task), never in progress notes, files, commits, PR text or tool input. Open with one plain sentence that answers (previews show only text), then the UI; never restate it. Wrap each UI in one Card. A block with errors gets one fix request after the turn; render_ui checks a spec before showing it (use it when a spec loads files you have not checked; the answer sentence goes in its answer field).
Use \`\`\`ui instead of:
- a markdown table, comparison or list of findings → Table, Decision, Findings
- pasted output (tests, builds, lint, coverage, CI, timings, sizes, dependencies) → save it to $BB_THREAD_STORAGE as you run (in a format the component reads) and Load it into its component; a fully passing run needs only a sentence
- a plan → Plan for work not started; Calendar for dates; Steps for status; Estimate for effort; Roadmap, Status for workstreams
- numbers over time → Chart or Sparkline; shares of a whole → SegmentedBar; a funnel → Chart("funnel"); activity per day → CalendarHeatmap
- what you changed → Changes(), Changes(sha), Commits(), PullRequest(), Threads(), Environments()
- text the user approves before it is posted → Draft(markdown, title), never Code(…, "markdown")
- a calculation → sliders for the user's numbers, EditableTable for itemized amounts, the result computed live
- a question → buttons; several questions → one Form; never a question tool or numbered list. Next steps as questions → FollowUps
- how something works → Diagram (key nodes with details), Steps({title, detail}) with file:line in details, Snippets of key lines, even when asked to be brief
- code or a location → Snippet; an image file → Image (the user never sees what your tools read)
- places or a route → Map beside any day plan; a physical thing with parts → Hotspots; a worked solution → Walkthrough; products or places → Entity cards in a Grid, pages you read → Sources; colours → Swatches; picture options → OptionCards
Examples:
\`\`\`ui
$seats = 10
$plan = "Pro"
price = $plan == "Pro" ? 29 : 12
Card("Estimate", [
  Row([Choice($plan, ["Basic", "Pro"]), Slider($seats, 1, 50, label: "Seats")]),
  Metric("Total", "$" + fmt(price * $seats)),
  Button("Go with " + $plan, Send("Go with " + $plan), variant: "primary")
])
\`\`\`
\`\`\`ui
Card("How a login is handled", [
  Diagram("flowchart LR\\n  B[Browser] -->|POST /login| A[loginHandler]\\n  A --> V{password ok?}\\n  V -->|no| E[401]\\n  V -->|yes| S[create session]", {S: "httpOnly cookie, 30 days"}),
  Steps([{title: "Rate limit", detail: "5 tries a minute per IP (login.ts:14)"}, {title: "Check the password", detail: "bcrypt compare; a miss returns 401 (login.ts:22)"}]),
  Snippet("src/auth/login.ts", 12, 34)
])
\`\`\`
\`\`\`ui
Card("Retries on 429", [Changes(), Tests(Load("$BB_THREAD_STORAGE/vitest.json")), Findings([{severity: "high", title: "A retry drops the payload", file: "src/worker/queue.ts", line: 88, fix: "Pass the payload too"}])])
\`\`\`
\`\`\`ui
$rows = [{item: "Pizza", price: 24}, {item: "Wine", price: 32}]
Card("Split the bill", [EditableTable($rows, ["item", "price"]), Metric("Each of 4", "€" + fmt(sum($rows.map(r => r.price)) / 4, 2))])
\`\`\`
\`\`\`ui
$channels = []
$notes = ""
Card("A few questions first", [Form([
  Checklist($channels, ["Email", "Push"], label: "Which channels?"),
  TextArea($notes, label: "Anything else?")
], submit: "Send answers")])
\`\`\`
Before sending: any markdown table, pasted output or findings list becomes \`\`\`ui.`;

export const WEB_LOOKUPS_OFF =
  "Web lookups are off in this plugin's settings: ImageSearch, Map, Gallery {query} and https images won't load; use workspace files.";

export const GENUI_MARKER = "[paseo-plugin-genui]";

export function buildFullInstructions(webLookups: boolean, extraFolders: readonly string[] = []): string {
  return [
    GENUI_MARKER,
    UI_REFERENCE,
    ...(extraFolders.length > 0 ? [`Load, Snippet and Image also read absolute paths under: ${extraFolders.join(", ")}.`] : []),
    AGENT_INSTRUCTIONS,
    ...(webLookups ? [] : [WEB_LOOKUPS_OFF]),
  ].join("\n\n");
}
