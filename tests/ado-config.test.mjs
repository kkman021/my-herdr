// mods/ado/config.js: finding .claude/ado.json and the PAT. Imports "herdr", so it runs with the stub:
//   node --import ./tests/loader.mjs --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL, fileURLToPath } from "node:url";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const MOD = fileURLToPath(new URL("../herdr-app/mods/ado/", import.meta.url));
const { loadConfig, parentOf } = await import(pathToFileURL(path.join(MOD, "config.js")).href);

const temps = [];
async function temp(prefix) {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
test.after(async () => { for (const dir of temps) await rm(dir, { recursive: true, force: true }); });

async function repo(adoJson, settings) {
  const dir = await temp("herdr-ado-repo-");
  await mkdir(path.join(dir, ".claude"));
  await writeFile(path.join(dir, ".claude", "ado.json"), adoJson);
  if (settings !== undefined) await writeFile(path.join(dir, ".claude", "settings.local.json"), settings);
  return dir;
}

const VALID = '{"projectUrl":"https://org.visualstudio.com/Proj","patEnv":"E"}';

test("parentOf stops at a drive root, a UNC share root and /", () => {
  assert.equal(parentOf("D:\\a\\b"), "D:\\a");
  assert.equal(parentOf("D:\\a"), "D:\\");
  assert.equal(parentOf("D:\\"), null);
  assert.equal(parentOf("\\\\srv\\share"), null);
  assert.equal(parentOf("/"), null);
});

test("a complete repository resolves project and PAT", async () => {
  const dir = await repo(VALID, '{"env":{"E":"pat"}}');
  const c = await loadConfig(dir);
  assert.equal(c.missing, undefined);
  assert.equal(c.root, dir);
  assert.equal(c.collectionUrl, "https://org.visualstudio.com");
  assert.equal(c.projectName, "Proj");
  assert.equal(c.pat, "pat");
});

test("a subfolder walks up to the folder holding .claude/ado.json", async () => {
  const dir = await repo(VALID, '{"env":{"E":"pat"}}');
  const deep = path.join(dir, "src", "app");
  await mkdir(deep, { recursive: true });
  assert.equal((await loadConfig(deep)).root, dir);
});

test("no .claude/ado.json at or above -> missing=config", async () => {
  assert.equal((await loadConfig(await temp("herdr-ado-none-"))).missing, "config");
});

test(".claude/ado.json with a BOM is accepted", async () => {
  assert.equal((await loadConfig(await repo("\uFEFF" + VALID, '{"env":{"E":"pat"}}'))).missing, undefined);
});

test(".claude/ado.json not JSON -> missing=config", async () => {
  assert.equal((await loadConfig(await repo("{oops"))).missing, "config");
});

test(".claude/ado.json without patEnv -> missing=config", async () => {
  assert.match((await loadConfig(await repo('{"projectUrl":"https://org.visualstudio.com/Proj"}'))).message, /no patEnv/);
});

test("PAT absent -> missing=pat", async () => {
  assert.equal((await loadConfig(await repo(VALID))).missing, "pat");
});

test(".claude/settings.local.json broken -> missing=settings", async () => {
  assert.equal((await loadConfig(await repo(VALID, "{bad"))).missing, "settings");
});
