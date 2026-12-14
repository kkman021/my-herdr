// mods/mail-tracking/model.js: tracking folder rules (paths, sorting, due dates, body front matter). Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const MOD = fileURLToPath(new URL("../herdr-app/mods/mail-tracking/", import.meta.url));
const m = await import(pathToFileURL(path.join(MOD, "model.js")).href);

test("normFolder: forward slashes, no trailing separator; non-strings are empty", () => {
  assert.equal(m.normFolder("C:\\Works\\MailHandle\\Tracking\\"), "C:/Works/MailHandle/Tracking");
  assert.equal(m.normFolder(" /home/x/ "), "/home/x");
  assert.equal(m.normFolder("/"), "/");
  assert.equal(m.normFolder(undefined), "");
});

test("inside: relative paths only, never one that leaves the folder", () => {
  assert.equal(m.inside("C:/T", "bodies/T-001/a.md"), "C:/T/bodies/T-001/a.md");
  assert.equal(m.inside("C:\\T\\", "bodies\\T-001\\a.md"), "C:/T/bodies/T-001/a.md");
  assert.equal(m.inside("C:/T", "../secret.txt"), null);
  assert.equal(m.inside("C:/T", "bodies/../../x"), null);
  assert.equal(m.inside("C:/T", "C:/Windows/x"), null);
  assert.equal(m.inside("C:/T", "/etc/passwd"), null);
  assert.equal(m.inside("C:/T", ""), null);
  assert.equal(m.inside("C:/T", null), null);
});

test("parseIndex: items with an id; a file without items throws", () => {
  const r = m.parseIndex(JSON.stringify({ updatedOn: "2026-12-14", items: [{ id: "T-001" }, null, { title: "no id" }] }));
  assert.equal(r.updatedOn, "2026-12-14");
  assert.deepEqual(r.items.map((x) => x.id), ["T-001"]);
  assert.throws(() => m.parseIndex("{}"), /items/);
  assert.throws(() => m.parseIndex("not json"));
});

test("parseDetail: missing events and cc read as empty lists", () => {
  const d = m.parseDetail(JSON.stringify({ id: "T-001" }));
  assert.deepEqual(d.events, []);
  assert.deepEqual(d.cc, []);
});

test("daysBetween and dueState: overdue, today, soon, later, none", () => {
  assert.equal(m.daysBetween("2026-12-14", "2026-12-16"), 2);
  assert.equal(m.daysBetween("2026-12-31", "2027-01-01"), 1);
  assert.equal(m.daysBetween("2026-12-14T23:59+08:00", "2026-12-14"), 0);
  assert.equal(m.daysBetween(null, "2026-12-14"), null);
  const now = "2026-12-14";
  assert.deepEqual(m.dueState("2026-12-12", now), { state: "overdue", label: "逾期 2 天" });
  assert.equal(m.dueState("2026-12-14", now).state, "today");
  assert.equal(m.dueState("2026-12-17", now).state, "soon");
  assert.deepEqual(m.dueState("2026-12-20", now), { state: "later", label: "到期 12-20" });
  assert.equal(m.dueState(null, now).state, "none");
});

test("shortAt and ago", () => {
  assert.equal(m.shortAt("2026-12-09T12:06+08:00"), "12-09 12:06");
  assert.equal(m.shortAt("2026-12-04"), "12-04");
  assert.equal(m.shortAt("soon"), "soon");
  assert.equal(m.shortAt(null), "");
  assert.equal(m.ago("2026-12-14T09:00+08:00", "2026-12-14"), "今天");
  assert.equal(m.ago("2026-12-13", "2026-12-14"), "昨天");
  assert.equal(m.ago("2026-12-09T12:06+08:00", "2026-12-14"), "5 天前");
});

test("sortItems: active first; me, them, none; priority; nearest due; newest event", () => {
  const items = [
    { id: "closed-old", status: "closed", closed: { on: "2026-11-01" } },
    { id: "them", status: "active", waitingOn: "them", dueOn: null, lastEventAt: "2026-12-10" },
    { id: "me-nodue-new", status: "active", waitingOn: "me", dueOn: null, lastEventAt: "2026-12-11" },
    { id: "me-nodue-old", status: "active", waitingOn: "me", dueOn: null, lastEventAt: "2026-12-01" },
    { id: "me-due-late", status: "active", waitingOn: "me", dueOn: "2026-12-20" },
    { id: "me-due-soon", status: "active", waitingOn: "me", dueOn: "2026-12-15" },
    { id: "me-high", status: "active", waitingOn: "me", priority: "high", dueOn: null },
    { id: "closed-new", status: "closed", closed: { on: "2026-12-01" } },
    { id: "none", status: "active", waitingOn: "none" },
  ];
  assert.deepEqual(m.sortItems(items).map((x) => x.id), [
    "me-high", "me-due-soon", "me-due-late", "me-nodue-new", "me-nodue-old", "them", "none", "closed-new", "closed-old",
  ]);
});

test("sortItems by id: numeric T-number, ascending or descending", () => {
  const items = [{ id: "T-010" }, { id: "T-002" }, { id: "T-1000" }, { id: "T-001" }];
  assert.deepEqual(m.sortItems(items, { sort: "id" }).map((x) => x.id), ["T-001", "T-002", "T-010", "T-1000"]);
  assert.deepEqual(m.sortItems(items, { sort: "id", desc: true }).map((x) => x.id), ["T-1000", "T-010", "T-002", "T-001"]);
  assert.equal(m.idNumber("T-012"), 12);
  assert.equal(m.idNumber("x"), null);
});

test("sortItems by time: newest first by default, closed items mixed in, no event last", () => {
  const items = [
    { id: "T-001", status: "active", lastEventAt: "2026-12-09T12:06+08:00" },
    { id: "T-002", status: "closed", lastEventAt: "2026-12-11T17:23+08:00" },
    { id: "T-003", status: "active", lastEventAt: null },
    { id: "T-004", status: "active", lastEventAt: "2026-12-05" },
    { id: "T-005", status: "active", lastEventAt: "2026-12-09T12:06+08:00" },
  ];
  assert.deepEqual(m.sortItems(items, { sort: "time" }).map((x) => x.id), ["T-002", "T-001", "T-005", "T-004", "T-003"]);
  assert.deepEqual(m.sortItems(items, { sort: "time", desc: false }).map((x) => x.id), ["T-004", "T-001", "T-005", "T-002", "T-003"]);
});

test("visibleItems passes the sort through", () => {
  const items = [{ id: "T-002", status: "active", waitingOn: "them" }, { id: "T-001", status: "active", waitingOn: "them" }, { id: "T-003", status: "active", waitingOn: "me" }];
  assert.deepEqual(m.visibleItems(items, { sort: "id" }).map((x) => x.id), ["T-001", "T-002", "T-003"]);
  assert.deepEqual(m.visibleItems(items).map((x) => x.id), ["T-003", "T-002", "T-001"]);
});

test("visibleItems and counts: waiting filter keeps closed items only when included", () => {
  const items = [
    { id: "a", status: "active", waitingOn: "me" },
    { id: "b", status: "active", waitingOn: "them" },
    { id: "c", status: "closed", waitingOn: "none", closed: { on: "2026-12-01" } },
  ];
  assert.deepEqual(m.visibleItems(items).map((x) => x.id), ["a", "b"]);
  assert.deepEqual(m.visibleItems(items, { waiting: "them" }).map((x) => x.id), ["b"]);
  assert.deepEqual(m.visibleItems(items, { waiting: "me", includeClosed: true }).map((x) => x.id), ["a", "c"]);
  assert.deepEqual(m.counts(items), { active: 2, me: 1, them: 1, closed: 1 });
});

test("itemLink: https mail or ado link only", () => {
  assert.equal(m.itemLink({ mail: { link: "https://outlook.cloud.microsoft/mail/id/x" } }), "https://outlook.cloud.microsoft/mail/id/x");
  assert.equal(m.itemLink({ ado: { url: "https://dev.azure.com/o/p/_workitems/edit/1" } }), "https://dev.azure.com/o/p/_workitems/edit/1");
  assert.equal(m.itemLink({ mail: { link: "file:///C:/x" } }), null);
  assert.equal(m.itemLink({}), null);
  assert.equal(m.itemLink(undefined), null);
});

test("parseBody: front matter as key/value pairs, the rest as text", () => {
  const raw = "\uFEFF---\r\nat: 2026-12-02T14:49+08:00\r\nfrom: Robin\r\nsubject: Re: a: b\r\n---\r\n\r\nDear all,\r\n";
  const b = m.parseBody(raw);
  assert.deepEqual(b.meta, [["at", "2026-12-02T14:49+08:00"], ["from", "Robin"], ["subject", "Re: a: b"]]);
  assert.equal(b.text, "\r\nDear all,\r\n");
  assert.deepEqual(m.parseBody("no header"), { meta: [], text: "no header" });
});

test("eventsNewestFirst: by time, stored order breaks ties, index kept", () => {
  const ev = [{ at: "2026-12-02T14:49+08:00" }, { at: "2026-12-04" }, { at: "2026-12-04" }, { at: "2026-12-03T09:00+08:00" }];
  assert.deepEqual(m.eventsNewestFirst(ev).map((e) => e.index), [2, 1, 3, 0]);
});

test("example/ follows FORMAT.md's checklist: items with ids, an item file each, bodies inside and present, last event matches", async () => {
  const { readFile, access } = await import("node:fs/promises");
  const dir = path.join(MOD, "example");
  const { items } = m.parseIndex(await readFile(path.join(dir, "index.json"), "utf8"));
  assert.ok(items.length > 0);
  for (const item of items) {
    const detail = m.parseDetail(await readFile(path.join(dir, "items", `${item.id}.json`), "utf8"));
    assert.equal(detail.id, item.id);
    for (const e of detail.events) {
      if (e.body === null) continue;
      const p = m.inside(dir, e.body);
      assert.ok(p, `${item.id}: body path refused: ${e.body}`);
      await access(p);
      assert.ok(m.parseBody(await readFile(p, "utf8")).meta.length > 0, `${e.body}: no front matter`);
    }
    const newest = m.eventsNewestFirst(detail.events)[0];
    assert.equal(item.lastEventAt, newest.at, `${item.id}: lastEventAt`);
    assert.equal(item.lastEventFrom, newest.from, `${item.id}: lastEventFrom`);
  }
});
