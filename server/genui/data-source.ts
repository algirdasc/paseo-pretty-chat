import { constants, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { mkdir, open, readdir, readFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { COMMAND_HINTS } from "../../shared/genui/instructions";
import { fileURLToPath } from "node:url";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { collectLoads, compile, parseDataFile, type LoadedData } from "../../shared/genui/core";
import { COMPONENTS, componentSignature, type ComponentName } from "../../shared/genui/core/catalog";

type PaseoApi = PluginHandlerContext["paseo"];

export const MAX_DATA_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const BB_STORAGE_PREFIX = "$BB_THREAD_STORAGE/";
const PASEO_STORAGE_PREFIX = "$PASEO_THREAD_STORAGE/";

const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
};

const AUDIO_TYPES: Readonly<Record<string, string>> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  webm: "audio/webm",
  caf: "audio/x-caf",
};

export type LoadedImage =
  | { readonly ok: true; readonly dataUrl: string }
  | { readonly ok: false; readonly error: string; readonly off?: boolean };

type FileContent =
  | { ok: true; content: string; encoding: "utf8" | "base64" }
  | { ok: false; error: string };

type FileReader = (requested: string, maxBytes: number) => Promise<FileContent>;

const AGENT_REFUSAL =
  "only files in this agent's workspace, its thread storage, /tmp or a folder added in Generative UI settings can be loaded; copy the file to $BB_THREAD_STORAGE to show it";

let extraRoots: readonly string[] = [];

/** Folders, besides the workspace, thread storage and /tmp, that agents may load files from. */
export function setExtraLoadFolders(folders: readonly string[]): void {
  extraRoots = folders.map(expandHome).filter((folder) => path.isAbsolute(folder));
}

function expandHome(requested: string): string {
  return requested === "~" || requested.startsWith("~/") ? path.join(os.homedir(), requested.slice(1)) : requested;
}

const GALLERY_REFUSAL = "gallery specs can only load files in gallery/";

function contains(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  if (resolvedRoot === resolvedTarget) return false;
  const relative = path.relative(resolvedRoot, resolvedTarget);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export function agentStorageDir(agentId: string): string {
  const safeId = agentId.replace(/[^A-Za-z0-9._-]/g, "_");
  return path.join("/tmp/opencode/genui-storage", safeId);
}

const createdStorageDirs = new Set<string>();

/** The agent's storage dir, created once per process rather than on every file load. */
export async function ensureAgentStorageDir(agentId: string): Promise<string> {
  const dir = agentStorageDir(agentId);
  if (!createdStorageDirs.has(dir)) {
    await mkdir(dir, { recursive: true }).catch(() => undefined);
    createdStorageDirs.add(dir);
  }
  return dir;
}

const cwdCache = new Map<string, { at: number; cwd: string | null }>();
const CWD_CACHE_MS = 60_000;

export async function resolveAgentCwd(paseo: PaseoApi, agentId: string): Promise<string | null> {
  const cached = cwdCache.get(agentId);
  if (cached !== undefined && Date.now() - cached.at < CWD_CACHE_MS) return cached.cwd;
  try {
    const handle = paseo.agents.ref(agentId);
    const current = handle.current();
    if (current?.cwd) {
      cwdCache.set(agentId, { at: Date.now(), cwd: current.cwd });
      return current.cwd;
    }
    const refreshed = await handle.refresh();
    const cwd = refreshed?.agent.cwd ?? null;
    cwdCache.set(agentId, { at: Date.now(), cwd });
    return cwd;
  } catch {
    return null;
  }
}

interface Attempt {
  readonly root: string;
  readonly target: string;
}

type AttemptOutcome =
  | { ok: true; content: string; encoding: "utf8" | "base64" }
  | { ok: false; error: string; outsideRoot?: boolean };

/**
 * Resolves both `root` and `target` with `realpath` before checking containment,
 * rejects any symlink or intermediate directory link that escapes `realRoot`,
 * and reads from the validated canonical path with `O_NOFOLLOW`.
 */
async function readConfinedFile(
  root: string,
  target: string,
  requested: string,
  maxBytes: number,
  refusalError: string,
): Promise<AttemptOutcome> {
  if (!contains(root, target)) {
    return { ok: false, error: refusalError, outsideRoot: true };
  }

  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch {
    return { ok: false, error: refusalError };
  }

  let realTarget: string;
  try {
    realTarget = await realpath(target);
  } catch (cause) {
    const code = typeof cause === "object" && cause !== null && "code" in cause ? cause.code : null;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return { ok: false, error: "file not found" };
    }
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }

  if (!contains(realRoot, realTarget)) {
    return { ok: false, error: refusalError, outsideRoot: true };
  }

  const openFlags = constants.O_RDONLY | (typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0);
  let handle;
  try {
    handle = await open(realTarget, openFlags);
    const info = await handle.stat();
    if (!info.isFile()) return { ok: false, error: "not a regular file" };
    if (info.size > maxBytes) {
      return { ok: false, error: `${info.size} bytes is over the ${maxBytes}-byte limit` };
    }
    const extension = /\.([^./\\]+)$/.exec(requested)?.[1]?.toLowerCase() ?? "";
    const binary =
      (Object.hasOwn(IMAGE_TYPES, extension) && extension !== "svg") ||
      Object.hasOwn(AUDIO_TYPES, extension);
    const content = await handle.readFile();
    return binary
      ? { ok: true, content: content.toString("base64"), encoding: "base64" }
      : { ok: true, content: content.toString("utf8"), encoding: "utf8" };
  } catch (cause) {
    const code = typeof cause === "object" && cause !== null && "code" in cause ? cause.code : null;
    return {
      ok: false,
      error: code === "ENOENT" ? "file not found" : cause instanceof Error ? cause.message : String(cause),
    };
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function tempAttempts(target: string): Attempt[] {
  if (contains("/private/tmp", target)) return [{ root: "/private/tmp", target }];
  if (!contains("/tmp", target)) return [];
  return [
    { root: "/private/tmp", target: path.join("/private", target) },
    { root: "/tmp", target },
  ];
}

async function readAgentFile(
  paseo: PaseoApi,
  agentId: string,
  requested: string,
  maxBytes: number,
): Promise<FileContent> {
  const [storageRoot, workspaceCwd] = await Promise.all([
    ensureAgentStorageDir(agentId),
    resolveAgentCwd(paseo, agentId),
  ]);

  const inside = (root: string | null, target: string): Attempt[] =>
    root !== null && contains(root, target) ? [{ root, target }] : [];

  let attempts: Attempt[];
  if (requested.startsWith(BB_STORAGE_PREFIX)) {
    const rel = requested.slice(BB_STORAGE_PREFIX.length);
    attempts = inside(storageRoot, path.resolve(storageRoot, rel));
  } else if (requested.startsWith(PASEO_STORAGE_PREFIX)) {
    const rel = requested.slice(PASEO_STORAGE_PREFIX.length);
    attempts = inside(storageRoot, path.resolve(storageRoot, rel));
  } else if (path.isAbsolute(expandHome(requested))) {
    const target = path.resolve(expandHome(requested));
    attempts = [...inside(storageRoot, target), ...inside(workspaceCwd, target)].slice(0, 1);
    if (attempts.length === 0) attempts = tempAttempts(target);
    if (attempts.length === 0) attempts = extraRoots.flatMap((root) => inside(root, target)).slice(0, 1);
  } else {
    attempts = [
      ...inside(workspaceCwd, workspaceCwd !== null ? path.resolve(workspaceCwd, requested) : ""),
      ...inside(storageRoot, path.resolve(storageRoot, requested)),
    ];
  }

  if (attempts.length === 0) {
    return { ok: false, error: AGENT_REFUSAL };
  }

  let firstFailure: FileContent | undefined;
  for (const attempt of attempts) {
    const result = await readConfinedFile(attempt.root, attempt.target, requested, maxBytes, AGENT_REFUSAL);
    if (result.ok) return result;
    if (result.outsideRoot) return { ok: false, error: AGENT_REFUSAL };
    firstFailure ??= { ok: false, error: result.error };
  }
  return firstFailure!;
}

async function loadWith(read: FileReader, requested: string, raw: boolean): Promise<LoadedData> {
  const file = await read(requested, MAX_DATA_BYTES);
  if (!file.ok) return file;
  if (file.encoding !== "utf8") return { ok: false, error: "not a text file" };
  if (!raw) return parseDataFile(requested, file.content);
  return { ok: true, value: file.content.startsWith("\uFEFF") ? file.content.slice(1) : file.content };
}

async function loadMediaWith(
  read: FileReader,
  requested: string,
  types: Readonly<Record<string, string>>,
  maxBytes: number,
  noun: string,
): Promise<LoadedImage> {
  const extension = /\.([^./\\]+)$/.exec(requested)?.[1]?.toLowerCase();
  if (extension === undefined || !Object.hasOwn(types, extension)) {
    return { ok: false, error: `only ${Object.keys(types).join(", ")} ${noun} can be shown` };
  }
  const file = await read(requested, maxBytes);
  if (!file.ok) return file;
  const base64 =
    file.encoding === "base64" ? file.content : Buffer.from(file.content, "utf8").toString("base64");
  return { ok: true, dataUrl: `data:${types[extension]};base64,${base64}` };
}

export function loadAgentFile(
  paseo: PaseoApi,
  agentId: string,
  requested: string,
  { raw = false }: { raw?: boolean } = {},
): Promise<LoadedData> {
  return loadWith((target, maxBytes) => readAgentFile(paseo, agentId, target, maxBytes), requested, raw);
}

export function loadAgentImage(
  paseo: PaseoApi,
  agentId: string,
  requested: string,
): Promise<LoadedImage> {
  return loadMediaWith(
    (target, maxBytes) => readAgentFile(paseo, agentId, target, maxBytes),
    requested,
    IMAGE_TYPES,
    MAX_IMAGE_BYTES,
    "images",
  );
}

export function loadAgentAudio(
  paseo: PaseoApi,
  agentId: string,
  requested: string,
): Promise<LoadedImage> {
  return loadMediaWith(
    (target, maxBytes) => readAgentFile(paseo, agentId, target, maxBytes),
    requested,
    AUDIO_TYPES,
    MAX_AUDIO_BYTES,
    "recordings",
  );
}

/**
 * genui's data (gallery, LICENSE) stays in `<pretty-chat>/genui`; its code lives in
 * client/genui, server/genui and shared/genui. "The plugin root" here is that data folder.
 * Only `<pretty-chat>/genui` is accepted, so a standalone genui install is never picked up.
 */
const VENDOR_DIR = "genui";
const PLUGIN_ID = "pretty-chat";

let cachedPluginRoot: string | null = null;

/** Where `<pretty-chat>/genui` might be, most direct first; each source is tried lazily. */
function* rootCandidates(): Generator<string> {
  if (typeof import.meta.url === "string" && import.meta.url.startsWith("file:")) {
    // Unbundled: this file sits in server/genui; <pretty-chat>/genui is two levels up.
    let dir = path.dirname(fileURLToPath(import.meta.url));
    for (let depth = 0; depth < 3; depth++, dir = path.dirname(dir)) {
      yield dir;
      yield path.join(dir, VENDOR_DIR);
    }
  }
  yield path.join(process.cwd(), VENDOR_DIR);
  const paseoHome = process.env.PASEO_HOME || path.join(os.homedir(), ".paseo");
  try {
    const config = JSON.parse(readFileSync(path.join(paseoHome, "config.json"), "utf8")) as {
      plugins?: Record<string, { path?: string }>;
    };
    const configured = config.plugins?.[PLUGIN_ID]?.path;
    if (typeof configured === "string") yield path.join(configured, VENDOR_DIR);
  } catch {
    // No readable config.
  }
  try {
    const idPath = path.join(paseoHome, "plugins", PLUGIN_ID);
    const revisions = readdirSync(idPath)
      .map((rev) => path.join(idPath, rev))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs); // newest install first
    for (const rev of revisions) {
      yield path.join(rev, "checkout", VENDOR_DIR);
      yield path.join(rev, "node_modules", PLUGIN_ID, VENDOR_DIR);
    }
  } catch {
    // No installed revisions.
  }
}

/** Resolved once per process, miss included, since every gallery RPC asks. */
function resolvePluginRoot(): string {
  if (cachedPluginRoot !== null) return cachedPluginRoot;
  for (const dir of rootCandidates()) {
    if (path.basename(dir) === VENDOR_DIR && existsSync(path.join(dir, "gallery", "Card.ui"))) {
      return (cachedPluginRoot = dir);
    }
  }
  return (cachedPluginRoot = path.join(process.cwd(), VENDOR_DIR));
}

export function packagePath(...parts: string[]): string {
  return path.join(resolvePluginRoot(), ...parts);
}

export function galleryDir(): string {
  return packagePath("gallery");
}

const GALLERY_SPEC = /^[A-Za-z0-9][A-Za-z0-9._-]*\.ui$/;

export async function listGallery(): Promise<string[]> {
  const entries = await readdir(galleryDir(), { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile() && GALLERY_SPEC.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

export async function readGallerySpec(name: string): Promise<string> {
  const normalized = name.endsWith(".ui") ? name : `${name}.ui`;
  if (!GALLERY_SPEC.test(normalized)) throw new Error(`not a gallery spec: ${name}`);
  return readFile(path.join(galleryDir(), normalized), "utf8");
}

async function readGalleryFile(requested: string, maxBytes: number): Promise<FileContent> {
  const root = galleryDir();
  const clean = requested.startsWith(BB_STORAGE_PREFIX)
    ? requested.slice(BB_STORAGE_PREFIX.length)
    : requested;
  const target = path.resolve(root, clean);
  if (path.isAbsolute(clean) || !contains(root, target)) {
    return { ok: false, error: GALLERY_REFUSAL };
  }
  const result = await readConfinedFile(root, target, clean, maxBytes, GALLERY_REFUSAL);
  return result.ok ? result : { ok: false, error: result.error };
}

export function loadGalleryFile(requested: string, { raw = false }: { raw?: boolean } = {}): Promise<LoadedData> {
  return loadWith(readGalleryFile, requested, raw);
}

export function loadGalleryImage(requested: string): Promise<LoadedImage> {
  return loadMediaWith(readGalleryFile, requested, IMAGE_TYPES, MAX_IMAGE_BYTES, "images");
}

export function loadGalleryAudio(requested: string): Promise<LoadedImage> {
  return loadMediaWith(readGalleryFile, requested, AUDIO_TYPES, MAX_AUDIO_BYTES, "recordings");
}

const DATA_PREVIEW_CHARS = 600;

function isComponentName(name: string): name is ComponentName {
  return Object.hasOwn(COMPONENTS, name);
}

function examplesOf(names: readonly string[], component: string): string[] {
  return names
    .filter((name) => name === `${component}.ui` || name.startsWith(`${component}-`))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
}

async function describeExample(name: string): Promise<string> {
  const source = (await readGallerySpec(name)).trimEnd();
  const parts = [`\`\`\`ui\n${source}\n\`\`\``];
  const program = compile(source).program;
  for (const request of program === null ? [] : collectLoads(program)) {
    const loaded = await loadGalleryFile(request.path, { raw: true });
    if (!loaded.ok || typeof loaded.value !== "string") continue;
    const text = loaded.value.trim();
    const shown = text.length > DATA_PREVIEW_CHARS ? `${text.slice(0, DATA_PREVIEW_CHARS)}…` : text;
    parts.push(`"${request.path}" in this example holds:\n${shown}`);
  }
  return parts.join("\n");
}

export async function examplesReport(components: readonly string[]): Promise<{ ok: boolean; text: string }> {
  const names = await listGallery();
  const sections: string[] = [];
  let ok = true;
  for (const component of components) {
    if (!isComponentName(component)) {
      ok = false;
      sections.push(`${component}: not a component.`);
      continue;
    }
    const examples = examplesOf(names, component).slice(0, 3);
    const described = await Promise.all(examples.map(describeExample));
    sections.push(
      [
        `## ${componentSignature(component)}`,
        ...(COMMAND_HINTS[component] ? [`Input: ${COMMAND_HINTS[component]}`] : []),
        ...(described.length > 0 ? described : ["No example yet."]),
      ].join("\n"),
    );
  }
  return { ok, text: sections.join("\n\n") };
}
