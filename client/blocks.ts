import { findFences } from "../shared/fences";

export type Block = { kind: "text"; text: string } | { kind: "code"; lang: string; code: string };

/** Markdown split into prose and fenced code; indented code blocks stay prose. */
export function splitBlocks(markdown: string): Block[] {
  const lines = markdown.split("\n");
  const blocks: Block[] = [];
  let cursor = 0;
  const pushText = (end: number) => {
    if (end > cursor) blocks.push({ kind: "text", text: lines.slice(cursor, end).join("\n") });
  };
  for (const fence of findFences(lines)) {
    pushText(fence.open);
    blocks.push({ kind: "code", lang: fence.language, code: fence.body });
    cursor = fence.close + 1;
  }
  pushText(lines.length);
  return blocks;
}
