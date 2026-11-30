// mods/my-files/edit.js: preview rules (Markdown detection, read-only reasons, line endings). Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";

const MOD = fileURLToPath(new URL("../herdr-app/mods/my-files/", import.meta.url));
const e = await import(pathToFileURL(path.join(MOD, "edit.js")).href);

test("isMarkdown: md, markdown, mdx in any case; not other files or dotfiles", () => {
  assert.equal(e.isMarkdown("README.md"), true);
  assert.equal(e.isMarkdown("docs/Guide.MARKDOWN"), true);
  assert.equal(e.isMarkdown("a/b.mdx"), true);
  assert.equal(e.isMarkdown("notes.txt"), false);
  assert.equal(e.isMarkdown(".md"), false);
  assert.equal(e.isMarkdown("md/file"), false);
});

test("readonlyReason: remote and oversized files are read-only, local ones editable", () => {
  assert.equal(e.readonlyReason({ on: null, text: "x" }), null);
  assert.match(e.readonlyReason({ on: "server", text: "x" }), /遠端/);
  assert.match(e.readonlyReason({ on: null, text: "x".repeat(e.MOST + 1) }), /過大/);
  assert.equal(e.readonlyReason({ on: null, text: "x".repeat(e.MOST) }), null);
});

test("shown: cuts only past MOST", () => {
  assert.equal(e.shown("abc"), "abc");
  assert.ok(e.shown("x".repeat(e.MOST + 5)).endsWith("(file truncated)"));
});

test("toDisk keeps the file's line ending whatever the editor hands back", () => {
  assert.equal(e.lineEnding("a\r\nb"), "\r\n");
  assert.equal(e.lineEnding("a\nb"), "\n");
  assert.equal(e.toDisk("a\nb\n", "\r\n"), "a\r\nb\r\n");
  assert.equal(e.toDisk("a\r\nb\n", "\r\n"), "a\r\nb\r\n");
  assert.equal(e.toDisk("a\r\nb", "\n"), "a\nb");
});

test("isDirty ignores line endings (mixed files too) and treats a deleted file as dirty", () => {
  assert.equal(e.isDirty("a\nb", "a\r\nb"), false);
  assert.equal(e.isDirty("a\nb\nc", "a\r\nb\nc"), false);
  assert.equal(e.isDirty("a\nbc", "a\r\nb"), true);
  assert.equal(e.isDirty("a", null), true);
});
