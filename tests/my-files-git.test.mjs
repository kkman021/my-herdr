// mods/my-files/git-marks.js and icons.js: git status parsing and icon choice. Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const MOD = fileURLToPath(new URL("../herdr-app/mods/my-files/", import.meta.url));
const g = await import(pathToFileURL(path.join(MOD, "git-marks.js")).href);
const icons = await import(pathToFileURL(path.join(MOD, "icons.js")).href);

test("norm: separators, trailing slash, Windows case", () => {
  assert.equal(g.norm("C:\\Works\\X\\", true), "c:/works/x");
  assert.equal(g.norm("C:/Works/X", true), "c:/works/x");
  assert.equal(g.norm("/home/a/B/", false), "/home/a/B");
  assert.equal(g.norm("/", false), "/");
});

test("kindOf: porcelain XY codes", () => {
  assert.equal(g.kindOf("??"), "untracked");
  assert.equal(g.kindOf(" M"), "modified");
  assert.equal(g.kindOf("M "), "modified");
  assert.equal(g.kindOf("A "), "added");
  assert.equal(g.kindOf(" D"), "deleted");
  assert.equal(g.kindOf("UU"), "conflict");
  assert.equal(g.kindOf("AA"), "conflict");
});

test("parseStatus: marks, folder rollup with the most pressing kind, ignored folders once", () => {
  const out = ["?? src/new.txt", " M src/app/main.js", "!! node_modules/", "!! debug.log", "A  docs/a.md", ""].join("\0");
  const s = g.parseStatus(out, "C:/Repo", true);
  assert.equal(s.marks["c:/repo/src/new.txt"], "untracked");
  assert.equal(s.marks["c:/repo/src/app/main.js"], "modified");
  assert.equal(s.changed["c:/repo/src"], "modified");
  assert.equal(s.changed["c:/repo/src/app"], "modified");
  assert.equal(s.changed["c:/repo/docs"], "added");
  assert.equal(s.changed["c:/repo"], undefined);
  assert.ok(s.ignored.has("c:/repo/node_modules"));
  assert.ok(s.ignored.has("c:/repo/debug.log"));
});

test("rowState: ignored wins and is inherited; folders get no letter", () => {
  const s = g.parseStatus(["!! out/", " M a.txt", "?? d/x", ""].join("\0"), "/r", false);
  assert.deepEqual(g.rowState(s, "/r/out", true, false), { kind: null, ignored: true, letter: null });
  assert.equal(g.rowState(s, "/r/out/x.js", false, true).ignored, true);
  assert.deepEqual(g.rowState(s, "/r/a.txt", false, false), { kind: "modified", ignored: false, letter: "M" });
  assert.deepEqual(g.rowState(s, "/r/d", true, false), { kind: "untracked", ignored: false, letter: null });
  assert.deepEqual(g.rowState(s, "/r/clean.txt", false, false), { kind: null, ignored: false, letter: null });
});

test("parseStatus against a real repository with ignored, untracked and modified files", async (t) => {
  try { execFileSync("git", ["--version"]); } catch { t.skip("git not installed"); return; }
  const dir = await mkdtemp(path.join(os.tmpdir(), "my-files-git-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  await writeFile(path.join(dir, ".gitignore"), "build/\n*.log\n");
  await writeFile(path.join(dir, "kept.txt"), "1");
  git("add", "."); git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
  await writeFile(path.join(dir, "kept.txt"), "2");
  await mkdir(path.join(dir, "build"));
  await writeFile(path.join(dir, "build", "o.bin"), "x");
  await writeFile(path.join(dir, "a.log"), "x");
  await writeFile(path.join(dir, "new.txt"), "x");
  // As main.js does: rows are matched through git's own top folder and prefix, not the folder's
  // spelling here (os.tmpdir() can be an 8.3 name that git writes out in full).
  await mkdir(path.join(dir, "sub"));
  await writeFile(path.join(dir, "sub", "s.txt"), "x");
  const [root, prefix] = git("rev-parse", "--show-toplevel", "--show-prefix").split(/\r?\n/);
  const out = git("--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching");
  const win = process.platform === "win32", s = g.parseStatus(out, root, win);
  const base = g.norm(prefix ? `${root}/${prefix}` : root, win), at = (p) => `${base}/${g.norm(p, win)}`;
  assert.equal(prefix, "");
  const [, subPrefix] = execFileSync("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd: path.join(dir, "sub"), encoding: "utf8" }).split(/\r?\n/);
  assert.equal(`${g.norm(`${root}/${subPrefix}`, win)}/s.txt`, at("sub/s.txt"));
  assert.equal(g.rowState(s, at("sub/s.txt"), false, false).kind, "untracked");
  assert.equal(g.rowState(s, at("kept.txt"), false, false).kind, "modified");
  assert.equal(g.rowState(s, at("new.txt"), false, false).kind, "untracked");
  assert.equal(g.rowState(s, at("a.log"), false, false).ignored, true);
  assert.equal(g.rowState(s, at("build"), true, false).ignored, true);
  assert.equal(g.rowState(s, at(".gitignore"), false, false).kind, null);
});

test("icons: names, extensions, folders and open folders resolve to files that exist", () => {
  const exists = (p) => existsSync(fileURLToPath(new URL(`../herdr-app/${p}`, import.meta.url)));
  const cases = [
    [icons.fileIcon("Program.cs", null, true), "csharp"],
    [icons.fileIcon("App.csproj", null, true), "visualstudio"],
    [icons.fileIcon("README.md", null, true), "readme"],
    [icons.fileIcon("notes.md", null, true), "markdown"],
    [icons.fileIcon("types.d.ts", null, true), "typescript-def"],
    [icons.fileIcon("package.json", null, true), "nodejs"],
    [icons.fileIcon("deploy.ps1", null, true), "powershell"],
    [icons.fileIcon("weird.zzz", null, true), "file"],
    [icons.folderIcon("src", null, false, true), "folder-src"],
    [icons.folderIcon("src", null, true, true), "folder-src-open"],
    [icons.folderIcon("whatever", null, false, true), "folder"],
    [icons.folderIcon("workflows", ".github", false, true), "folder-gh-workflows"],
  ];
  for (const [p, name] of cases) {
    assert.equal(p, `mods/my-files/icons/${name}.svg`);
    assert.ok(exists(p), p);
  }
});
