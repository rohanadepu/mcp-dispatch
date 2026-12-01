import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

const stations = [
  { id: "WX-105", name: "Juniper Ridge", temperatureC: 12.5 },
  { id: "WX-219", name: "Silver Creek", temperatureC: 8 },
];

const server = new McpServer({ name: "synthetic-observatory", version: "0.1.0" });
const readOnly = { readOnlyHint: true };

function result(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
}

server.registerTool("get_station", {
  description: "Look up one weather station by its exact ID.",
  inputSchema: z.object({ id: z.string() }).strict(),
  annotations: readOnly,
}, ({ id }) => {
  const station = stations.find(item => item.id === id);
  if (station) return result(station);
  return { isError: true, content: [{ type: "text", text: "Unknown station ID." }] };
});

server.registerTool("list_stations", {
  description: "List the weather stations in the observatory.",
  inputSchema: z.object({}).strict(),
  annotations: readOnly,
}, () => result({ stations }));

server.registerTool("list_sensors", {
  description: "List the sensors supported by the observatory.",
  inputSchema: z.object({}).strict(),
  annotations: readOnly,
}, () => result({ sensors: ["temperature", "rainfall"] }));

server.registerTool("get_service_label", {
  description: "Read the observatory service label.",
  inputSchema: z.object({}).strict(),
  annotations: readOnly,
}, () => result({ label: "Local demo" }));

await server.connect(new StdioServerTransport());
