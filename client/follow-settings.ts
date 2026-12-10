// Adapted from paseo-quick-prompts (https://github.com/kingsleydon/paseo-plugins, MIT),
// reduced: no retry loop, a failure logs and the next settings change or reload reads again.
import { settingsRpc } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { z } from "zod";
import { logError } from "./log";

interface SettingsDefinition<Schema extends z.ZodType> {
  id: string;
  schema: Schema;
}

/** The saved settings from a settings read; stored data that fails validation counts as the defaults. */
function valuesFromRead<Schema extends z.ZodType>(
  definition: SettingsDefinition<Schema>,
  result: { status: "ready"; values: unknown } | { status: "invalid" },
): z.output<Schema> {
  const parsed = result.status === "ready" ? definition.schema.safeParse(result.values).data : undefined;
  return parsed ?? definition.schema.parse({});
}

/**
 * Keeps `onValues` on a host settings document without any React surface mounted: reads now,
 * after a reconnect, and whenever any client saves it.
 */
export function followSettings<Schema extends z.ZodType>(
  client: PluginClientContext,
  definition: SettingsDefinition<Schema>,
  onValues: (values: z.output<Schema>) => void,
  lifetime: AbortSignal,
): void {
  const { read } = settingsRpc(definition.id);
  let latest = 0;
  const load = async (): Promise<void> => {
    const request = ++latest;
    try {
      const result = await client.rpc(read, {});
      if (!lifetime.aborted && request === latest) onValues(valuesFromRead(definition, result));
    } catch (error) {
      if (!lifetime.aborted) logError(`Failed to load ${definition.id} settings`, error);
    }
  };
  client.paseo
    .observeEvents(["status.plugin_settings_changed"], { signal: lifetime })
    .subscribe({
      snapshot: () => void load(),
      update: (message) => {
        if (
          message.type === "status" &&
          message.payload.status === "plugin_settings_changed" &&
          message.payload.settingsId === definition.id
        ) {
          void load();
        }
      },
      error: (error) => {
        if (!lifetime.aborted) logError(`${definition.id} settings observation failed`, error);
      },
    });
}
