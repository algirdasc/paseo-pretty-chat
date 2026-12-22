import type { PluginServerContext } from "@getpaseo/plugin/server";
import { checkSpec, renderReplyMarkdown, repairRequest, REPAIR_MARKER } from "../../shared/genui/fallback";
import { buildFullInstructions } from "../../shared/genui/instructions";
import {
  checkUiRpc,
  galleryAudioRpc,
  galleryDataRpc,
  galleryImageRpc,
  loadAudioRpc,
  loadDataRpc,
  loadImageRpc,
  projectChangesRpc,
  projectCommitsRpc,
  projectEnvironmentRpc,
  projectEnvironmentsRpc,
  projectPatchesRpc,
  projectPullRequestRpc,
  projectThreadsRpc,
  renderMarkdownRpc,
  uiExamplesRpc,
  webGeocodeRpc,
  webImageRpc,
  webSearchRpc,
  webTileRpc,
} from "../../shared/genui/rpc";
import { genuiSettings, parseFolders } from "../../shared/genui/settings";
import {
  ensureAgentStorageDir,
  examplesReport,
  loadAgentAudio,
  loadAgentFile,
  loadAgentImage,
  loadGalleryAudio,
  loadGalleryFile,
  loadGalleryImage,
  setExtraLoadFolders,
} from "./data-source";
import {
  createProjectReader,
  readProjectChanges,
  readProjectCommits,
  readProjectEnvironment,
  readProjectEnvironments,
  readProjectPatches,
  readProjectPullRequest,
  readProjectThreads,
} from "./project";
import { paseoLeafName } from "../../shared/paseo-tools";
import { renderUiTool, uiReferenceTool } from "./render-tool";
import { createWebLookups } from "./web/lookups";

/**
 * Generative UI on the daemon: system-prompt instructions, the render_ui tool, the one-shot
 * repair of broken blocks, and the RPCs the cards load data through. `isEnabled` is Pretty
 * Chat's feature switch; while it is off, agents are not taught or repaired and get no tool.
 */
export function contributeGenUiServer(server: PluginServerContext, isEnabled: () => boolean): () => void {
  const settings = server.registerSettings(genuiSettings);
  // Kept current by subscription so hooks that run on every agent and turn never read settings.
  let values = genuiSettings.schema.parse({});
  const apply = (state: Awaited<ReturnType<typeof settings.read>>) => {
    if (state.status !== "ready") return;
    values = state.values;
    setExtraLoadFolders(parseFolders(values.extraFolders));
  };
  void settings.read().then(apply);
  const unsubscribeSettings = settings.subscribe(apply);
  /** Whether agents are taught ```ui blocks, get render_ui, and have broken blocks repaired. */
  const teaching = () => values.autoInstructions && isEnabled();

  const web = createWebLookups(async () => values.webLookups);

  const findImage = async (query: string) => {
    const found = await web.search(query);
    return found.ok ? found.image : null;
  };

  // A ```ui block that fails shows the user an error box. Send the errors back so the
  // agent rewrites the block; one attempt per user message, so a failed fix cannot loop.
  const removeTurnHook = server.addHook("agent.turn.after", async ({ agent, outcome }, { paseo }) => {
    if (outcome.kind !== "completed" || agent.parentAgentId || !teaching()) return;
    const ref = paseo.agents.ref(agent.id);
    const page = await ref.timeline.refetch({ direction: "tail", limit: 40 });
    if (page.error) return;
    const items = page.entries.map((entry) => entry.item);
    const lastUser = items.findLastIndex((item) => item.type === "user_message");
    if (lastUser >= 0 && items[lastUser].type === "user_message" && items[lastUser].text.startsWith(REPAIR_MARKER)) return;
    const reply = items
      .slice(lastUser + 1)
      .flatMap((item) => (item.type === "assistant_message" ? [item.text] : []))
      .join("\n\n");
    if (!reply.includes("```") && !reply.includes("~~~")) return;
    const request = await repairRequest(reply, (req) => loadAgentFile(paseo, agent.id, req.path, req));
    if (request !== null) await ref.send(request);
  });

  // render_ui only reads files the plugin may already read and adds UI to the chat, and
  // ui_reference only reads the bundled gallery, so neither needs a prompt.
  const removePermissionHook = server.addHook("agent.permission.before", async ({ agent, request }, { paseo }) => {
    const tool = paseoLeafName(request.name, request.mcp);
    if (tool !== "render_ui" && tool !== "ui_reference") return;
    await paseo.agents.ref(agent.id).respondToPermission({ requestId: request.id, response: { behavior: "allow" } });
  });

  // Every open (create, resume, refresh) gets the instructions and the tool, so agents made
  // before the plugin or while it was off learn ```ui too. Not saved on the agent: turning
  // the switch off takes effect on the next open.
  const removeSessionOpenHook = server.addHook("agent.open.before", async ({ request }) => {
    const storageDir = await ensureAgentStorageDir(request.agentId);
    const teach = teaching() && request.purpose === "interactive";
    return {
      ...request,
      appendSystemPrompt: teach
        ? [...(request.appendSystemPrompt ?? []), buildFullInstructions(values.webLookups, parseFolders(values.extraFolders))]
        : request.appendSystemPrompt,
      tools: teach ? [...request.tools, renderUiTool, uiReferenceTool] : request.tools,
      env: {
        ...request.env,
        BB_THREAD_STORAGE: storageDir,
        PASEO_THREAD_STORAGE: storageDir,
      },
    };
  });

  server.handle(loadDataRpc, ({ agentId, path, raw }, { paseo }) =>
    loadAgentFile(paseo, agentId, path, { raw }),
  );
  server.handle(loadImageRpc, ({ agentId, path }, { paseo }) =>
    loadAgentImage(paseo, agentId, path),
  );
  server.handle(loadAudioRpc, ({ agentId, path }, { paseo }) =>
    loadAgentAudio(paseo, agentId, path),
  );

  server.handle(renderMarkdownRpc, async ({ agentId, text }, { paseo }) => {
    const markdown = await renderReplyMarkdown(
      text,
      (req) => loadAgentFile(paseo, agentId, req.path, req),
      findImage,
      createProjectReader(paseo, agentId),
    );
    return { markdown };
  });

  server.handle(checkUiRpc, ({ agentId, spec }, { paseo }) =>
    checkSpec(
      spec,
      (req) => loadAgentFile(paseo, agentId, req.path, req),
      findImage,
      createProjectReader(paseo, agentId),
    ),
  );

  server.handle(uiExamplesRpc, ({ components }) => examplesReport(components));

  server.handle(galleryDataRpc, ({ path, raw }) => loadGalleryFile(path, { raw }));
  server.handle(galleryImageRpc, ({ path }) => loadGalleryImage(path));
  server.handle(galleryAudioRpc, ({ path }) => loadGalleryAudio(path));

  server.handle(webImageRpc, ({ url }) => web.image(url));
  server.handle(webSearchRpc, ({ query }) => web.search(query));
  server.handle(webGeocodeRpc, ({ name, near }) => web.geocode(name, near));
  server.handle(webTileRpc, ({ z, x, y }) => web.tile(z, x, y));

  server.handle(projectChangesRpc, ({ agentId, target, paths }, { paseo }) =>
    readProjectChanges(paseo, agentId, target, paths),
  );
  server.handle(projectPatchesRpc, ({ agentId, target, paths }, { paseo }) =>
    readProjectPatches(paseo, agentId, target, paths),
  );
  server.handle(projectCommitsRpc, ({ agentId }, { paseo }) =>
    readProjectCommits(paseo, agentId),
  );
  server.handle(projectPullRequestRpc, ({ agentId }, { paseo }) =>
    readProjectPullRequest(paseo, agentId),
  );
  server.handle(projectThreadsRpc, ({ agentId, ids }, { paseo }) =>
    readProjectThreads(paseo, agentId, ids),
  );
  server.handle(projectEnvironmentsRpc, ({ agentId }, { paseo }) =>
    readProjectEnvironments(paseo, agentId, false),
  );
  server.handle(projectEnvironmentRpc, ({ agentId, environmentId }, { paseo }) =>
    readProjectEnvironment(paseo, agentId, environmentId),
  );

  return () => {
    unsubscribeSettings();
    removeTurnHook();
    removePermissionHook();
    removeSessionOpenHook();
  };
}
