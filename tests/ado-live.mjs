// Read-only check of mods/ado/client.js against a real Azure DevOps project. Not part of `node --test`:
// it needs a repository set up for ado-tasks (.claude/ado.json + PAT in .claude/settings.local.json).
//   node --import ./tests/loader.mjs tests/ado-live.mjs <repository folder> [work item id]
// Prints ids, titles and errors only, never the PAT.
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const MOD = fileURLToPath(new URL("../herdr-app/mods/ado/", import.meta.url));
const imp = (f) => import(pathToFileURL(path.join(MOD, f)).href);
const { loadConfig } = await imp("config.js");
const { createClient } = await imp("client.js");
const { buildTree, reviewLabel } = await imp("model.js");

const folder = process.argv[2];
if (!folder) { console.error("usage: ado-live.mjs <repository folder> [work item id]"); process.exit(2); }
const config = await loadConfig(folder.replace(/\\/g, "/"));
if (config.missing) { console.error(`not set up: ${config.message}`); process.exit(1); }
const client = createClient(config);
console.log(`project ${config.projectName} at ${config.collectionUrl}`);

for (const [name, filters] of Object.entries({
  "Me, open": { owner: "@Me", includeClosed: false, iteration: "" },
  "Everyone, open": { owner: "*", includeClosed: false, iteration: "" },
})) {
  const { tasks, ancestors } = await client.listTasks(filters);
  console.log(`\n${name}: ${tasks.length} items, ${ancestors.length} context ancestors`);
  for (const l of buildTree(tasks, ancestors)) console.log(`  ${l.prefix}${l.isContext ? "(ctx) " : ""}${l.row.type} #${l.row.id} ${l.row.state} | ${l.row.title}`);
}
{
  // Pinned rows: fetched by id whatever the filters; an id that does not exist is left out, not an error.
  const { tasks } = await client.listTasks({ owner: "*", includeClosed: true, iteration: "" });
  const ids = [...tasks.slice(0, 3).map((t) => t.id), 2147483000];
  const rows = await client.getTaskRows(ids);
  console.log(`\npinned rows for ${ids.join(",")}: ${rows.map((r) => `#${r.id} ${r.type} ${r.state}`).join(", ") || "none"}`);
}
console.log(`\niterations:${(await client.listIterations()).map((i) => i.path + (i.isCurrent ? " (current)" : "")).join(", ") || "none"}`);

const id = Number(process.argv[3] ?? 0);
if (id) {
  const d = await client.getTask(id);
  console.log(`\n#${d.id} ${d.type} ${d.state}: ${d.title}; parent ${d.parentId ?? "-"}; children ${d.childIds.join(",") || "-"}; comments ${d.comments.length}`);
}

const prs = await client.listPullRequests();
console.log(`\nactive pull requests: ${prs.length}`);
for (const r of prs) console.log(`  ${r.repo} !${r.id} ${reviewLabel(r)} | ${r.title}${r.reviewError ? ` (review error: ${r.reviewError})` : ""}`);
