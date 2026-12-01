# MCP Dispatch

MCP Dispatch lets an MCP host choose how to expose tools before its first model request. It uses the instruction, the host's permitted tool catalog, and the available context budget. Each decision includes a route, a reason code, the schema cost estimate, and the names to expose up front. The ESM library runs on Node.js 22 or newer and has zero runtime dependencies.

## Quickstart

In a Node.js project, install the package from GitHub Releases. The second command adds the SDK and schema library used by the bundled example.

```sh
npm install https://github.com/rohanadepu/mcp-dispatch/releases/download/v0.1.0/mcp-dispatch-0.1.0.tgz
npm install @modelcontextprotocol/client@2.4.0 @modelcontextprotocol/server@2.4.0 zod@4.3.6
node node_modules/mcp-dispatch/examples/observatory.mjs
```

The example starts a local MCP server over stdio, lists its tools, preloads `get_station`, and calls it to retrieve synthetic station `WX-105`. It uses a scripted caller and runs with zero model credentials. Append `direct` or `discover` to run the same lookup with the full permitted catalog or with deferred tool discovery.

## Use the library in a host

```js
import { routeRequest, schemaBytes } from "mcp-dispatch";

const definitions = [
  {
    name: "get_station",
    description: "Look up one weather station by its exact ID.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "list_stations",
    description: "List weather stations.",
    inputSchema: { type: "object", properties: {} },
  },
];

const decision = routeRequest({
  instruction: "Look up weather station WX-105 by exact ID.",
  catalog: definitions.map(tool => ({
    name: tool.name,
    description: tool.description,
    schemaBytes: schemaBytes(tool),
    access: "read",
  })),
  contextWindowTokens: 16_384,
  reservedOutputTokens: 768,
});

console.log(decision.mode, decision.reasonCode, decision.initialToolNames);
// search read-shortlist [ 'get_station' ]
```

Build `definitions` from the model-facing schemas you would actually send, after filtering the server catalog with the caller's permissions. Assign `access: "read"` only for host-verified read operations. MCP annotations such as `readOnlyHint` are server-provided hints. Use unique names across servers so each decision maps to a single tool.

| Decision | Host responsibility |
| --- | --- |
| `direct` | Expose the schemas named in `initialToolNames`. |
| `search` | Expose a discovery tool and the optional preloaded schemas in `initialToolNames`. Search within the same authorized catalog and reveal matching schemas. |
| `code` | Keep discovery available and use the host's read-only sandbox for bounded work over revealed, permitted tools. |

The caller owns the model integration, discovery, and tool invocation. Use `reasonCode` for branching or telemetry and `reason` for display. Treat both the instruction and tool metadata as untrusted inputs. Recheck authorization and validate arguments at every invocation, including calls to preloaded or discovered tools.

## Policy

The default schema estimate uses the UTF-8 bytes in a compact JSON array and rounds up at four bytes per token. Use `catalogSchemaBytes` to pass the measured size of a different full-catalog envelope. Direct MCP has an upfront allowance of one quarter of the context after the output reservation, capped at 2,000 estimated tokens. Model tokenization, other request content, and repeated schemas across turns can change the actual cost.

For catalogs of 2–25 host-verified read tools, the English keyword matcher can preload a strict subset of up to three tools, capped at 4,096 schema bytes and the available schema allowance. It matches names and descriptions and favors exact lookups. Use `shortlist: false` to disable preloading. With weak or ambiguous matches, the route follows the Direct/Search size rule.

Bulk aggregation is a heuristic based on mentions of logs, events, telemetry, or diagnostics, plus an aggregation term and a scope term. It can select `code` only when the host sets `codeMode: "sandboxed-read-only"` and every permitted tool is a verified read. Otherwise the Direct/Search size rule applies. This option declares a host capability. MCP Dispatch returns a decision and the example uses Direct and Search. Any host that opts in must isolate code from credentials, the filesystem, and network access, route every underlying call through its permission checks, and enforce call, time, memory, and output limits. For writes, the host owns approval and all retry and idempotency rules.

See [research notes](docs/research.md) for the original measurements and [contributing](CONTRIBUTING.md) for development and release checks.

## License

MIT. The routing and shortlist policies were adapted from MCPLab. The original contributors' copyright notice is preserved in [LICENSE](LICENSE).
