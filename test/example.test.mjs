import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const example = process.env.MCP_DISPATCH_EXAMPLE
  ?? fileURLToPath(new URL("../examples/observatory.mjs", import.meta.url));

for (const [scenario, mode, reasonCode, initialToolNames, discoveryUsed] of [
  ["direct", "direct", "catalog-fits", ["get_station", "list_stations", "list_sensors"], false],
  ["shortlist", "search", "read-shortlist", ["get_station"], false],
  ["discover", "search", "catalog-exceeds-budget", [], true],
]) {
  test(`the ${scenario} scenario calls a permitted tool on the MCP server`, async () => {
    const { stdout } = await run(process.execPath, [example, scenario], { timeout: 15_000 });
    const output = JSON.parse(stdout);
    assert.equal(output.mode, mode);
    assert.equal(output.reasonCode, reasonCode);
    assert.deepEqual(output.initialToolNames, initialToolNames);
    assert.equal(output.discoveryUsed, discoveryUsed);
    assert.deepEqual(output.result, { id: "WX-105", name: "Juniper Ridge", temperatureC: 12.5 });
  });
}
