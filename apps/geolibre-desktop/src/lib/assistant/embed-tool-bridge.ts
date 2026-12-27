import type { AssistantToolSummary } from "@geolibre/embed";
import type { Tool } from "@strands-agents/sdk";
import { createHostAssistantTools, type AssistantToolDeps } from "./tools";

/** Map-specific host tools already used by GeoLibre Assistant. */
export const EMBED_ASSISTANT_TOOL_NAMES = [
  "add_layer_from_url",
  "add_stac_layer",
  "add_tile_layer",
  "apply_symbology",
  "capture_map_view",
  "create_model_builder_model",
  "export_workflow_notebook",
  "list_algorithms",
  "list_layers",
  "list_model_algorithms",
  "list_whitebox_tools",
  "remove_layer",
  "run_algorithm",
  "run_sql",
  "route_points",
  "run_whitebox_tool",
  "search_stac",
  "search_places",
  "set_basemap",
  "set_layer_opacity",
  "set_layer_visibility",
  "set_view",
  "verify_layer_sanity",
  "zoom_to",
] as const;

const embeddedToolNames = new Set<string>(EMBED_ASSISTANT_TOOL_NAMES);
const MAX_TOOL_RESULT_CHARS = 256_000;

export type EmbedAssistantToolDeps = Pick<AssistantToolDeps, "getMapController" | "getAppApi">;

function nativeMapTools(deps: EmbedAssistantToolDeps): Tool[] {
  return createHostAssistantTools(deps).filter((entry) => embeddedToolNames.has(entry.name));
}

function jsonClone(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

export function listEmbeddedAssistantTools(deps: EmbedAssistantToolDeps): AssistantToolSummary[] {
  return nativeMapTools(deps).map((entry) => {
    const schema = entry.toolSpec.inputSchema ?? { type: "object", properties: {} };
    const encodedSchema = JSON.stringify(schema);
    if (encodedSchema.length > 32_000) {
      throw new Error(`Native assistant tool schema is too large: ${entry.name}`);
    }
    return {
      name: entry.name,
      description: entry.description,
      input_schema: jsonClone(schema) as Record<string, unknown>,
    };
  });
}

export async function runEmbeddedAssistantTool(
  deps: EmbedAssistantToolDeps,
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  if (!embeddedToolNames.has(name)) {
    throw new Error(`GeoLibre assistant tool is not available to Workspace: ${name}`);
  }
  const entry = nativeMapTools(deps).find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`GeoLibre assistant tool is unavailable: ${name}`);
  const invoke = (entry as Tool & {
    invoke?: (value: unknown) => Promise<unknown>;
  }).invoke;
  if (typeof invoke !== "function") {
    throw new Error(`GeoLibre assistant tool cannot be invoked directly: ${name}`);
  }
  const result = await invoke.call(entry, input);
  const encoded = JSON.stringify(result ?? null) ?? "null";
  if (encoded.length <= MAX_TOOL_RESULT_CHARS) return jsonClone(result ?? null);
  return {
    truncated: true,
    result_preview: encoded.slice(0, MAX_TOOL_RESULT_CHARS),
    full_result_chars: encoded.length,
  };
}
