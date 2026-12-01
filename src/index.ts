import { chooseShortlist } from "./shortlist.js";

export interface DispatchTool {
  /** The unique identifier used to expose and invoke this tool. */
  readonly name: string;
  readonly description?: string;
  /** UTF-8 bytes for this tool's schema in the host's model-facing format. */
  readonly schemaBytes: number;
  /** Host-assigned access level after verifying the tool's behavior. */
  readonly access?: "read" | "write";
}

export interface DispatchInput {
  readonly instruction: string;
  /** Tools already authorized for this caller and request. */
  readonly catalog: readonly DispatchTool[];
  readonly contextWindowTokens: number;
  readonly reservedOutputTokens: number;
  /** Override the default compact JSON array estimate for a different envelope. */
  readonly catalogSchemaBytes?: number;
  /** Shortlisting is enabled by default for catalogs of host-verified read tools. */
  readonly shortlist?: boolean;
  /** Set only if the host can execute generated code in its own read-only sandbox. */
  readonly codeMode?: "sandboxed-read-only";
}

export type DispatchMode = "direct" | "search" | "code";

const reasons = {
  "empty-catalog": "There are no permitted tools to expose.",
  "catalog-fits": "The full catalog fits the upfront schema allowance.",
  "catalog-exceeds-budget": "The full catalog exceeds the upfront schema allowance.",
  "read-shortlist": "Preload a small set of relevant read tools and keep discovery available.",
  "bulk-aggregation": "Use the host's sandbox to reduce a likely large tool result before it reaches the model.",
  "code-mode-disabled": "Sandboxed Code Mode requires host opt-in for bulk aggregation.",
  "code-mode-requires-read-only": "The request suggests bulk aggregation, and Code Mode requires a fully read-only catalog.",
} as const;

export type DispatchReason = keyof typeof reasons;

export interface DispatchDecision {
  readonly mode: DispatchMode;
  readonly reasonCode: DispatchReason;
  readonly reason: string;
  /** Schemas to expose in the initial model request, in exposure order. */
  readonly initialToolNames: readonly string[];
  readonly catalogSchemaBytes: number;
  readonly estimatedCatalogTokens: number;
  readonly directCatalogTokenLimit: number;
  readonly bulkAggregation: boolean;
}

const bulkData = /\b(?:events?|logs?|telemetry|diagnostics?)\b/i;
const aggregation = /\b(?:count|counts|histogram|aggregate|tally|group|sum|total|totals)\b/i;
const scope = /\b(?:each|every|all|across|per)\b/i;
const encoder = new TextEncoder();

/** Measure a model-facing tool definition or catalog using compact JSON. */
export function schemaBytes(value: unknown): number {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError("Expected a JSON-serializable schema");
  return encoder.encode(serialized).byteLength;
}

function assertInteger(value: number, minimum: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be a safe integer of at least ${minimum}`);
  }
}

/** Choose how an MCP host should expose tools before its first model call. */
export function routeRequest(input: DispatchInput): DispatchDecision {
  const { instruction, catalog, contextWindowTokens, reservedOutputTokens } = input;
  assertInteger(contextWindowTokens, 1, "contextWindowTokens");
  assertInteger(reservedOutputTokens, 0, "reservedOutputTokens");
  if (reservedOutputTokens > contextWindowTokens) {
    throw new RangeError("reservedOutputTokens must fit within contextWindowTokens");
  }

  const names = new Set<string>();
  let definitionBytes = 0;
  for (const tool of catalog) {
    if (typeof tool.name !== "string" || tool.name.trim().length === 0 || names.has(tool.name)) {
      throw new TypeError("Catalog tool names must be nonempty and unique");
    }
    assertInteger(tool.schemaBytes, 1, `schemaBytes for ${tool.name}`);
    definitionBytes += tool.schemaBytes;
    names.add(tool.name);
  }

  const catalogSchemaBytes = input.catalogSchemaBytes ?? (definitionBytes + 2 + Math.max(0, catalog.length - 1));
  assertInteger(catalogSchemaBytes, 0, "catalogSchemaBytes");
  const estimatedCatalogTokens = Math.ceil(catalogSchemaBytes / 4);
  const directCatalogTokenLimit = Math.min(2_000, Math.floor((contextWindowTokens - reservedOutputTokens) / 4));
  const bulkAggregation = bulkData.test(instruction) && aggregation.test(instruction) && scope.test(instruction);

  function decision(mode: DispatchMode, reasonCode: DispatchReason, initialToolNames: string[] = []): DispatchDecision {
    return {
      mode, reasonCode, reason: reasons[reasonCode], initialToolNames,
      catalogSchemaBytes, estimatedCatalogTokens, directCatalogTokenLimit, bulkAggregation,
    };
  }

  if (catalog.length === 0) return decision("direct", "empty-catalog");

  const readOnly = catalog.every(tool => tool.access === "read");
  const fitsDirect = estimatedCatalogTokens <= directCatalogTokenLimit;
  const baselineMode = fitsDirect ? "direct" : "search";
  const baselineNames = fitsDirect ? [...names] : [];

  if (bulkAggregation) {
    if (input.codeMode !== "sandboxed-read-only") {
      return decision(baselineMode, "code-mode-disabled", baselineNames);
    }
    if (!readOnly) return decision(baselineMode, "code-mode-requires-read-only", baselineNames);
    return decision("code", "bulk-aggregation");
  }

  if (input.shortlist !== false && readOnly) {
    const shortlist = chooseShortlist(instruction, catalog, directCatalogTokenLimit);
    if (shortlist.length > 0) return decision("search", "read-shortlist", shortlist);
  }

  return decision(baselineMode, fitsDirect ? "catalog-fits" : "catalog-exceeds-budget", baselineNames);
}
