import { DEFAULT_CONFIG, type PluginConfig } from "../shared/config";

let current: PluginConfig = DEFAULT_CONFIG;
const listeners = new Set<(previous: PluginConfig) => void>();

/** Transformers run outside React; this is their read of the settings (kept current by `followSettings`). */
export function getConfig(): PluginConfig {
  return current;
}

export function pushConfig(values: PluginConfig) {
  const previous = current;
  if ((Object.keys(values) as (keyof PluginConfig)[]).every((key) => values[key] === previous[key])) return;
  current = values;
  for (const listener of listeners) listener(previous);
}

/** Called after a change with the values before it. */
export function subscribeConfig(listener: (previous: PluginConfig) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
