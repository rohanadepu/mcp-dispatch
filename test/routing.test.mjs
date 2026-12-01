import assert from "node:assert/strict";
import { test } from "node:test";
import { routeRequest, schemaBytes } from "mcp-dispatch";

const model = { contextWindowTokens: 16_384, reservedOutputTokens: 768 };

function tool(name, description = "", schemaBytes = 100, access = "read") {
  return { name, description, schemaBytes, access };
}

function route(instruction, catalog, options = {}) {
  return routeRequest({ ...model, instruction, catalog, ...options });
}

test("the schema estimator counts UTF-8 bytes and compact array delimiters", () => {
  const definitions = [{ name: "get_measurement", description: "Read the Δ in °C 🌡️" }, { name: "list_stations" }];
  const catalog = definitions.map(definition => ({ ...definition, schemaBytes: schemaBytes(definition) }));
  const decision = route("Show the dashboard.", catalog);
  assert.equal(decision.catalogSchemaBytes, Buffer.byteLength(JSON.stringify(definitions)));
  assert.equal(decision.estimatedCatalogTokens, Math.ceil(decision.catalogSchemaBytes / 4));
  assert.equal(decision.mode, "direct");
  assert.deepEqual(decision.initialToolNames, definitions.map(({ name }) => name));
  assert.throws(() => schemaBytes(undefined), TypeError);
});

test("the direct limit is a quarter of the available context and capped at 2,000 tokens", () => {
  const catalog = [tool("get_station")];
  const atCap = route("Read a station.", catalog, { catalogSchemaBytes: 8_000 });
  assert.equal(atCap.directCatalogTokenLimit, 2_000);
  assert.equal(atCap.reasonCode, "catalog-fits");
  assert.equal(route("Read a station.", catalog, { catalogSchemaBytes: 8_001 }).reasonCode, "catalog-exceeds-budget");

  const atContext = route("Read a station.", catalog, {
    contextWindowTokens: 1_024, reservedOutputTokens: 256, catalogSchemaBytes: 769,
  });
  assert.equal(atContext.directCatalogTokenLimit, 192);
  assert.equal(atContext.mode, "search");
  assert.deepEqual(atContext.initialToolNames, []);
});

test("shortlisting favors an exact lookup while retaining discovery", () => {
  const catalog = [
    tool("list_stations", "Station listings."),
    tool("get_station", "Look up a station by ID."),
    tool("get_sensor", "Look up a sensor by ID."),
  ];
  const request = "Look up station WX-105 by exact ID.";
  const decision = route(request, catalog);
  assert.equal(decision.mode, "search");
  assert.equal(decision.reasonCode, "read-shortlist");
  assert.deepEqual(decision.initialToolNames, ["get_station"]);
  assert.equal(route(request, catalog, { shortlist: false }).mode, "direct");
});

test("a shortlist can fit when the full catalog exceeds the direct allowance", () => {
  const catalog = [tool("get_station", "", 450), tool("list_sensors", "", 7_900)];
  const decision = route("Look up station WX-105.", catalog);
  assert.equal(decision.reasonCode, "read-shortlist");
  assert.deepEqual(decision.initialToolNames, ["get_station"]);
  const fallback = route("Look up station WX-105.", [tool("get_station", "", 4_095), catalog[1]]);
  assert.equal(fallback.reasonCode, "catalog-exceeds-budget");
  assert.deepEqual(fallback.initialToolNames, []);
});

test("shortlisting handles ties, ambiguity, and the catalog size cutoff", () => {
  const fillers = Array.from({ length: 23 }, (_, index) => tool(`get_fixture_${index}`));
  const catalog = [tool("get_station_z"), tool("get_station_a"), ...fillers];
  const request = "Look up station WX-105.";
  assert.deepEqual(route(request, catalog).initialToolNames, ["get_station_a", "get_station_z"]);
  assert.deepEqual(route(request, [...catalog].reverse()).initialToolNames, ["get_station_a", "get_station_z"]);
  assert.equal(route(request, [...catalog, tool("list_sensors")]).reasonCode, "catalog-fits");

  const ambiguous = [tool("get_station_a"), tool("get_station_b"), tool("get_station_c"),
    tool("get_station_d"), tool("list_sensors")];
  assert.equal(route(request, ambiguous).reasonCode, "catalog-fits");
  assert.equal(route(request, ambiguous.slice(0, 3)).reasonCode, "catalog-fits");
});

test("write tools and unknown access disable shortlisting, even with MCP read-only hints", () => {
  const lookup = tool("get_station");
  const unknown = { name: "get_sensor", schemaBytes: 100, annotations: { readOnlyHint: true } };
  const write = tool("update_station", "", 100, "write");
  for (const entry of [unknown, write]) {
    const decision = route("Look up station WX-105.", [lookup, entry]);
    assert.equal(decision.reasonCode, "catalog-fits");
    assert.deepEqual(decision.initialToolNames, ["get_station", entry.name]);
  }
});

test("Code Mode needs an explicit sandbox capability and a fully verified read catalog", () => {
  const catalog = [tool("list_events")];
  const instruction = "Count diagnostic events for each station.";
  const codeMode = "sandboxed-read-only";
  assert.equal(route(instruction, catalog).reasonCode, "code-mode-disabled");
  const search = route(instruction, catalog, { catalogSchemaBytes: 9_000 });
  assert.equal(search.mode, "search");
  assert.deepEqual(search.initialToolNames, []);
  assert.equal(route(instruction, catalog, { codeMode: true }).mode, "direct");

  const selected = route(instruction, catalog, { codeMode });
  assert.equal(selected.mode, "code");
  assert.equal(selected.reasonCode, "bulk-aggregation");
  assert.equal(selected.bulkAggregation, true);
  assert.deepEqual(selected.initialToolNames, []);
  assert.equal(route("Read the first station event.", catalog, { codeMode }).mode, "direct");

  for (const unverified of [tool("clear_events", "", 100, "write"), { name: "other", schemaBytes: 100 }]) {
    const selected = route(instruction, [...catalog, unverified], { codeMode });
    assert.equal(selected.mode, "direct");
    assert.equal(selected.reasonCode, "code-mode-requires-read-only");
  }
});

test("empty catalogs and exhausted budgets produce explicit decisions", () => {
  const empty = route("Count all station events.", [], { codeMode: "sandboxed-read-only" });
  assert.equal(empty.reasonCode, "empty-catalog");
  assert.deepEqual(empty.initialToolNames, []);
  const exhausted = route("Look up station WX-105.", [tool("get_station"), tool("list_sensors")], {
    contextWindowTokens: 1, reservedOutputTokens: 1,
  });
  assert.equal(exhausted.directCatalogTokenLimit, 0);
  assert.deepEqual(exhausted.initialToolNames, []);
});

test("invalid budgets and ambiguous tool identities fail before routing", () => {
  const catalog = [tool("get_station")];
  for (const options of [
    { contextWindowTokens: Infinity }, { contextWindowTokens: 2.5 }, { contextWindowTokens: 0 },
    { reservedOutputTokens: -1 }, { reservedOutputTokens: 20_000 },
    { catalogSchemaBytes: -1 }, { catalogSchemaBytes: NaN },
  ]) {
    assert.throws(() => route("Read.", catalog, options), RangeError);
  }
  assert.throws(() => route("Read.", [tool("get_station", "", 0)]), RangeError);
  assert.throws(() => route("Read.", [tool(" ")]), TypeError);
  assert.throws(() => route("Read.", [...catalog, ...catalog]), TypeError);
});
