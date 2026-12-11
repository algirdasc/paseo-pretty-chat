import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  listAnnotations,
  removeAnnotations,
  saveAnnotations,
  type Annotation,
} from "../../shared/annotations";
import { logError } from "../log";

type Rpc = PluginClientContext["rpc"];

const EMPTY: readonly Annotation[] = [];

export type NewAnnotation = Pick<
  Annotation,
  "agentId" | "quote" | "code" | "anchorText" | "anchor" | "comment"
>;

/**
 * The client's copy of the daemon's annotations, grouped by agent.
 *
 * Changes apply locally first, so the composer pill and the chat markers follow
 * at once, then persist on the daemon. A failed write reloads from the daemon
 * and rethrows for the caller to report. A factory, not a class: Hermes has no `class`.
 */
export function createAnnotationStore(rpc: Rpc) {
  let byAgent = new Map<string, readonly Annotation[]>();
  const listeners = new Set<() => void>();
  let loading: Promise<void> | null = null;

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  /** The agent's annotations, oldest first. The array is replaced on every change. */
  const get = (agentId: string): readonly Annotation[] => byAgent.get(agentId) ?? EMPTY;

  const set = (agentId: string, annotations: readonly Annotation[]) => {
    byAgent = new Map(byAgent).set(agentId, annotations);
    notify();
  };

  /** Reads every annotation from the daemon; concurrent calls share one request. */
  const load = (): Promise<void> => {
    loading ??= rpc(listAnnotations, {})
      .then(({ annotations }) => {
        const next = new Map<string, Annotation[]>();
        for (const annotation of annotations) {
          const list = next.get(annotation.agentId);
          if (list) list.push(annotation);
          else next.set(annotation.agentId, [annotation]);
        }
        byAgent = next;
        notify();
      })
      .catch((error: unknown) => logError("Could not load annotations", error))
      .finally(() => {
        loading = null;
      });
    return loading;
  };

  const persist = async (write: () => Promise<unknown>): Promise<void> => {
    try {
      await write();
    } catch (error) {
      void load();
      throw error;
    }
  };

  const replace = async (
    agentId: string,
    ids: readonly string[],
    change: (annotation: Annotation) => Annotation,
  ): Promise<void> => {
    const targets = new Set(ids);
    const updatedAt = new Date().toISOString();
    const changed: Annotation[] = [];
    const next = get(agentId).map((annotation) => {
      if (!targets.has(annotation.id)) return annotation;
      const updated = { ...change(annotation), updatedAt };
      changed.push(updated);
      return updated;
    });
    if (changed.length === 0) return;
    set(agentId, next);
    await persist(() => rpc(saveAnnotations, { annotations: changed }));
  };

  return {
    get,
    load,

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Annotations still waiting to go out with the agent's next message. */
    pending(agentId: string): Annotation[] {
      return get(agentId).filter((annotation) => annotation.status === "pending");
    },

    async add(input: NewAnnotation): Promise<Annotation> {
      const now = new Date().toISOString();
      const annotation: Annotation = { ...input, id: randomId(), status: "pending", createdAt: now, updatedAt: now };
      set(input.agentId, [...get(input.agentId), annotation]);
      await persist(() => rpc(saveAnnotations, { annotations: [annotation] }));
      return annotation;
    },

    async setComment(annotation: Annotation, comment: string): Promise<void> {
      if (annotation.comment === comment) return;
      await replace(annotation.agentId, [annotation.id], (current) => ({ ...current, comment }));
    },

    async markSent(agentId: string, ids: readonly string[]): Promise<void> {
      await replace(agentId, ids, (current) => ({ ...current, status: "sent" }));
    },

    async remove(agentId: string, ids: readonly string[]): Promise<void> {
      if (ids.length === 0) return;
      const drop = new Set(ids);
      set(agentId, get(agentId).filter((annotation) => !drop.has(annotation.id)));
      await persist(() => rpc(removeAnnotations, { ids: [...ids] }));
    },
  };
}

export type AnnotationStore = ReturnType<typeof createAnnotationStore>;

// Annotations are only created from a chat selection, on the web, where `crypto` exists.
declare const crypto: { getRandomValues(array: Uint8Array): Uint8Array };

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `ann_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
