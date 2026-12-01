import { routeRequest, schemaBytes } from "mcp-dispatch";
import type { DispatchDecision, DispatchInput, DispatchMode, DispatchReason } from "mcp-dispatch";

const definition = { name: "read_weather", inputSchema: { type: "object" } };
const input: DispatchInput = {
  instruction: "Read the weather.",
  catalog: [{ name: definition.name, schemaBytes: schemaBytes(definition), access: "read" }],
  contextWindowTokens: 16_384,
  reservedOutputTokens: 768,
};
const result: DispatchDecision = routeRequest(input);
const mode: DispatchMode = result.mode;
const reason: DispatchReason = result.reasonCode;
if (mode !== "direct" || reason !== "catalog-fits" || result.initialToolNames[0] !== definition.name) {
  throw new Error("Unexpected route from the installed package.");
}
