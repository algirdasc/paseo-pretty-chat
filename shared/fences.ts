// Fenced code blocks: ``` or ~~~, up to 3 spaces of indent, closed by a run of the same marker
// at least as long. From paseo-plugin-genui (Apache-2.0, see NOTICE.md); shared by the
// highlighter and genui so one message is never split by two rules.

export interface Fence {
  open: number;
  close: number;
  language: string;
  body: string;
  closed: boolean;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_-]*)/;
const ANY_FENCE = /^ {0,3}(`{3,}|~{3,})/m;

/** Cheap pre-check before splitting lines: does the text open any fence? */
export function hasFence(text: string): boolean {
  return ANY_FENCE.test(text);
}

export function findFences(lines: readonly string[]): Fence[] {
  const fences: Fence[] = [];
  for (let index = 0; index < lines.length; index++) {
    const open = FENCE_OPEN.exec(lines[index] ?? "");
    if (open === null) continue;
    const marker = open[1] ?? "```";
    const closing = new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}\\s*$`);
    let close = index + 1;
    while (close < lines.length && !closing.test(lines[close] ?? "")) close++;
    fences.push({
      open: index,
      close,
      language: (open[2] ?? "").toLowerCase(),
      body: lines.slice(index + 1, close).join("\n"),
      closed: close < lines.length,
    });
    index = close;
  }
  return fences;
}
