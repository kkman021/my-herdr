// mods/ado/model.js: pure Azure DevOps data shaping (no herdr runtime needed). Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const MOD = fileURLToPath(new URL("../herdr-app/mods/ado/", import.meta.url));
const m = await import(pathToFileURL(path.join(MOD, "model.js")).href);

test("parseProjectUrl: visualstudio.com project", () => {
  assert.deepEqual(m.parseProjectUrl("https://kkman021.visualstudio.com/Demo"),
    { collectionUrl: "https://kkman021.visualstudio.com", projectPath: "Demo", projectName: "Demo" });
});
test("parseProjectUrl: pasted board URL with query is trimmed to project", () => {
  assert.equal(m.parseProjectUrl("https://kkman021.visualstudio.com/Demo/_boards/board?x=1").projectName, "Demo");
});
test("parseProjectUrl: dev.azure.com org/project, encoded name", () => {
  assert.deepEqual(m.parseProjectUrl("https://dev.azure.com/org/My%20Proj"),
    { collectionUrl: "https://dev.azure.com/org", projectPath: "My%20Proj", projectName: "My Proj" });
});
test("parseProjectUrl: dev.azure.com without org is rejected", () => {
  assert.throws(() => m.parseProjectUrl("https://dev.azure.com/Proj"), /needs \/\{organization\}/);
});
test("parseProjectUrl: non-http rejected", () => {
  assert.throws(() => m.parseProjectUrl("ftp://x/y"), /not an http/);
});

test("buildTaskWiql: default filters (@Me, open only, all iterations)", () => {
  assert.equal(m.buildTaskWiql({ owner: "@Me", includeClosed: false, iteration: "" }),
    "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed', 'Removed', 'Done') ORDER BY [System.ChangedDate] DESC");
});
test("buildTaskWiql: Everyone + include closed + iteration, quotes escaped", () => {
  const q = m.buildTaskWiql({ owner: "*", includeClosed: true, iteration: "Demo\\O'Sprint" });
  assert.ok(!q.includes("AssignedTo"));
  assert.ok(!q.includes("NOT IN"));
  assert.ok(q.includes("[System.IterationPath] UNDER 'Demo\\O''Sprint'"));
});
test("buildTaskWiql: named owner is quoted", () => {
  assert.ok(m.buildTaskWiql({ owner: "A 'B'", includeClosed: false, iteration: "" }).includes("[System.AssignedTo] = 'A ''B'''"));
});

test("buildTree: child drawn under loaded parent, context ancestors dim, guides", () => {
  const tasks = [{ id: 3, parentId: 1 }, { id: 4, parentId: 1 }, { id: 5 }];
  const ancestors = [{ id: 1 }];
  const lines = m.buildTree(tasks, ancestors).map((l) => [l.row.id, l.isContext, l.prefix]);
  assert.deepEqual(lines, [[1, true, ""], [3, false, "├─ "], [4, false, "└─ "], [5, false, ""]]);
});
test("buildTree: parent cycle does not loop or drop rows", () => {
  const lines = m.buildTree([{ id: 1, parentId: 2 }, { id: 2, parentId: 1 }], []);
  assert.equal(lines.length, 2);
});
test("buildTree: unused ancestor (no matching descendant) not drawn", () => {
  assert.deepEqual(m.buildTree([{ id: 9 }], [{ id: 1 }]).map((l) => l.row.id), [9]);
});

test("toTaskDetail: html stripped, parent from relations, children listed", () => {
  const item = {
    fields: { "System.Title": "T", "System.State": "New", "System.WorkItemType": "Bug",
      "System.AssignedTo": { displayName: "U" }, "System.Description": "<p>a &amp; b</p><br>c",
      "Microsoft.VSTS.TCM.ReproSteps": "<div>step</div>" },
    relations: [
      { rel: "System.LinkTypes.Hierarchy-Reverse", url: "https://x/_apis/wit/workItems/7" },
      { rel: "System.LinkTypes.Hierarchy-Forward", url: "https://x/_apis/wit/workItems/8" },
    ],
  };
  const d = m.toTaskDetail({ collectionUrl: "https://h", projectPath: "P" }, 5, item, { comments: [{ createdBy: { displayName: "C" }, createdDate: "2026-01-01T00:00:00Z", text: "<b>hi</b>" }] });
  assert.equal(d.description, "a & b\n\nc");
  assert.equal(d.reproSteps, "step");
  assert.equal(d.parentId, 7);
  assert.deepEqual(d.childIds, [8]);
  assert.equal(d.assignedTo, "U");
  assert.equal(d.url, "https://h/P/_workitems/edit/5");
  assert.deepEqual(d.comments, [{ by: "C", date: "2026-01-01T00:00:00Z", text: "hi" }]);
});

test("toIterationOptions: path without \\Iteration\\, current flagged", () => {
  const root = { children: [{ path: "\\Demo\\Iteration\\Sprint 1", name: "Sprint 1", attributes: { startDate: "2026-11-01T00:00:00Z", finishDate: "2026-12-10T00:00:00Z" } }] };
  assert.deepEqual(m.toIterationOptions(root, "2026-11-30"), [{ path: "Demo\\Sprint 1", label: "Sprint 1", isCurrent: true }]);
});

test("base64 matches Buffer for ASCII and UTF-8", () => {
  for (const s of [":abc", ":", ":ab", ":中文PAT😀"]) assert.equal(m.base64(s), Buffer.from(s, "utf8").toString("base64"));
});
