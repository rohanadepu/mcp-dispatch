import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { routeRequest, schemaBytes } from "mcp-dispatch";

const scenario = process.argv[2] ?? "shortlist";
if (!["shortlist", "direct", "discover"].includes(scenario)) {
  console.error("Usage: node observatory.mjs [shortlist|direct|discover]");
  process.exit(1);
}

// This host trusts these three read operations on its own local server.
const allowedReads = new Set(["get_station", "list_stations", "list_sensors"]);
const timeout = 5_000;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("./observatory-server.mjs", import.meta.url))],
  env: {},
  maxBufferSize: 64 * 1024,
});
const client = new Client({ name: "dispatch-observatory-example", version: "0.1.0" });

try {
  await client.connect(transport, { timeout });

  const { tools } = await client.listTools(undefined, { timeout });
  const definitions = tools.filter(({ name }) => allowedReads.has(name))
    .map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));

  const catalog = definitions.map(definition => ({
    name: definition.name,
    description: definition.description,
    schemaBytes: schemaBytes(definition),
    access: "read",
  }));
  const decision = routeRequest({
    instruction: "Look up weather station WX-105 by exact ID.",
    catalog,
    contextWindowTokens: scenario === "discover" ? 512 : 16_384,
    reservedOutputTokens: 256,
    shortlist: scenario === "shortlist",
  });

  // This scripted caller stands in for a model. Search reveals one permitted schema.
  const visible = new Set(decision.initialToolNames);
  const discoveryUsed = decision.mode === "search" && visible.size === 0;
  if (discoveryUsed) {
    const prefix = "get_station";
    const match = definitions.find(({ name }) => name.startsWith(prefix));
    if (match) visible.add(match.name);
  }

  const name = "get_station";
  if (!allowedReads.has(name) || !visible.has(name)) throw new Error("Tool unavailable to this caller.");
  const response = await client.callTool({ name, arguments: { id: "WX-105" } }, { timeout });
  if (response.isError || !response.structuredContent) throw new Error("Station lookup failed.");

  console.log(JSON.stringify({ ...decision, discoveryUsed, result: response.structuredContent }, null, 2));
} finally {
  await client.close();
}
