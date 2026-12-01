import type { DispatchTool } from "./index.js";

const MAX_CATALOG_SIZE = 25;
const MAX_SHORTLIST_SIZE = 3;
const MAX_SHORTLIST_BYTES = 4_096;

const generic = new Set(
  "get list search find read lookup fetch retrieve query show report return give use from with the a an of on to in for and or by its as is id exact record data item all each result".split(" "),
);

function keywords(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z]{2,}/g) ?? [])
    .map(word => word.replace(/ies$/, "y").replace(/(?<!s)s$/, ""))
    .filter(word => !generic.has(word)));
}

export function chooseShortlist(
  instruction: string,
  catalog: readonly DispatchTool[],
  tokenBudget: number,
): string[] {
  if (catalog.length < 2 || catalog.length > MAX_CATALOG_SIZE) return [];

  const request = keywords(instruction);
  const exactLookup = /\b(?:look up|lookup|fetch|by (?:exact )?id)\b/i.test(instruction);
  const ranked = catalog.flatMap(tool => {
    const name = [...keywords(tool.name)];
    const nameOverlap = name.filter(word => request.has(word)).length;
    if (nameOverlap === 0) return [];

    const action = tool.name.split("_")[0] ?? "";
    const actionMatch = /^[a-z]+$/i.test(action)
      && new RegExp(`\\b${action}\\b`, "i").test(instruction);
    const descriptionOverlap = [...keywords(tool.description ?? "")]
      .filter(word => request.has(word)).length;
    const score = 5 * nameOverlap + Math.min(descriptionOverlap, 4)
      + (actionMatch ? 3 : 0)
      + (exactLookup && action === "get" ? 4 : 0)
      - 3 * (name.length - nameOverlap);
    return [{ tool, score }];
  });

  const topScore = ranked.reduce((top, entry) => Math.max(top, entry.score), 0);
  const candidates = ranked.filter(entry => entry.score >= Math.max(7, topScore - 2));
  if (candidates.length === 0 || candidates.length > MAX_SHORTLIST_SIZE
    || candidates.length === catalog.length) return [];

  const bytes = 1 + candidates.reduce((total, { tool }) => total + tool.schemaBytes + 1, 0);
  if (bytes > Math.min(MAX_SHORTLIST_BYTES, tokenBudget * 4)) return [];

  // Break equal scores by name so a server's enumeration order doesn't affect the result.
  candidates.sort((a, b) => b.score - a.score
    || (a.tool.name < b.tool.name ? -1 : a.tool.name > b.tool.name ? 1 : 0));
  return candidates.map(({ tool }) => tool.name);
}
