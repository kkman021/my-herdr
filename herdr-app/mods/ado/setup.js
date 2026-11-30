// Sets a repository up for Azure DevOps from the panel, writing the same files as the ado-tasks
// plugin's /ado-tasks setup (hooks/register.tsx saveProjectUrl / savePat):
//   1. .claude/ado.json            { projectUrl, patEnv }  (other keys such as `confirm` kept)
//   2. .gitignore                  ignores .claude/settings.local.json (before any PAT is written)
//   3. .claude/settings.local.json env[patEnv] = PAT       (other keys kept; not-JSON is refused)
import { exec, readTextFile, writeTextFile, setShared, shared } from "herdr";
import { CONFIG_PATH, LOCAL_SETTINGS_PATH } from "./config.js";
import { base64, parseProjectUrl } from "./model.js";
import { trustOf } from "./trust.js";

const GITIGNORE_PATH = ".gitignore";
const IGNORING_LINES = new Set([
  ".claude/settings.local.json", "/.claude/settings.local.json", "**/.claude/settings.local.json",
  ".claude/", "/.claude/", ".claude", "/.claude",
]);
const VERSION_KEY = "ado.configVersion";

const join = (dir, relative) => `${dir.replace(/[\\/]+$/, "")}/${relative}`;
const stripBom = (text) => text.replace(/^﻿/, "");

/** Every panel re-reads its repository's config when this changes. */
export const configVersion = () => Number(shared(VERSION_KEY) ?? 0);
const announce = () => setShared(VERSION_KEY, configVersion() + 1);

/** `ADO_PAT_<PROJECT>`, so two repositories of different projects never share a variable. */
export function defaultPatEnv(ref) {
  const name = ref.projectName.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return `ADO_PAT_${name === "" ? "PROJECT" : name}`;
}

/** `previous` is the file being replaced, if any: its other keys are kept. */
export function repoConfigText(projectUrl, patEnv, previous) {
  let kept = {};
  try {
    const parsed = previous == null ? undefined : JSON.parse(stripBom(previous));
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) kept = parsed;
  } catch { kept = {}; }
  return `${JSON.stringify({ ...kept, projectUrl: projectUrl.trim(), patEnv }, null, 2)}\n`;
}

/** The local settings with env[name] = pat, every other key kept; a file that is not a JSON object is refused. */
export function withLocalPat(settingsText, name, pat) {
  let settings = {};
  if (settingsText != null && settingsText.trim() !== "") {
    let parsed;
    try { parsed = JSON.parse(stripBom(settingsText)); }
    catch { throw new Error(`${LOCAL_SETTINGS_PATH} is not JSON; fix it by hand, nothing was written`); }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error(`${LOCAL_SETTINGS_PATH} is not a JSON object; fix it by hand, nothing was written`);
    }
    settings = parsed;
  }
  const env = typeof settings.env === "object" && settings.env !== null ? settings.env : {};
  return `${JSON.stringify({ ...settings, env: { ...env, [name]: pat } }, null, 2)}\n`;
}

export const hasGitignoreEntry = (text) => text.split(/\r?\n/).some((line) => IGNORING_LINES.has(line.trim()));

export function withGitignoreEntry(text) {
  const base = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  return `${base}${base === "" ? "" : "\n"}# Claude Code local settings (holds the Azure DevOps PAT)\n${LOCAL_SETTINGS_PATH}\n`;
}

/** The git work tree's top folder holding `cwd`, or null outside a repository. */
async function gitTop(cwd) {
  const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd }).catch(() => null);
  return r?.code === 0 ? r.stdout.trim() : null;
}

/** Where a new .claude/ado.json goes: the repository's top folder, else the folder itself. */
export async function setupRoot(cwd) {
  return (await gitTop(cwd)) ?? cwd;
}

/** Makes .gitignore ignore the local settings; says what it did. Outside a repository nothing is written. */
async function ensureGitignore(root) {
  if ((await gitTop(root)) === null) return "not a git repository, so no .gitignore was written";
  const path = join(root, GITIGNORE_PATH);
  const text = await readTextFile(path);
  if (text !== null && hasGitignoreEntry(text)) return `${GITIGNORE_PATH} already ignores ${LOCAL_SETTINGS_PATH}`;
  await writeTextFile(path, withGitignoreEntry(text ?? ""), text);
  return `added ${LOCAL_SETTINGS_PATH} to ${GITIGNORE_PATH}`;
}

/** Step 1: writes .claude/ado.json under `root`. Returns a one-line report. */
export async function saveProjectUrl(root, raw) {
  const ref = parseProjectUrl(raw);
  const patEnv = defaultPatEnv(ref);
  const path = join(root, CONFIG_PATH);
  const previous = await readTextFile(path);
  await writeTextFile(path, repoConfigText(raw, patEnv, previous), previous);
  const ignored = await ensureGitignore(root);
  announce();
  return `Wrote ${CONFIG_PATH} (${ref.projectName}, PAT variable ${patEnv}); ${ignored}.`;
}

/** Who the PAT signs in as; throws when Azure DevOps rejects it. Only for a trusted host. */
async function verifyPat(config, pat) {
  if (trustOf(config.collectionUrl) !== "trusted") throw new Error(`${config.collectionUrl} is not allowed to receive the PAT`);
  const response = await fetch(`${config.collectionUrl}/_apis/connectionData?api-version=7.1-preview`, {
    headers: { Authorization: `Basic ${base64(`:${pat}`)}`, Accept: "application/json" },
  });
  // A rejected PAT is answered 203 with the HTML sign-in page, not 401.
  if (response.status === 203 || response.status === 401) throw new Error(`Azure DevOps rejected this PAT (HTTP ${response.status}): wrong, expired, or not for this organization`);
  if (!response.ok) throw new Error(`HTTP ${response.status} from connectionData`);
  const user = (await response.json())?.authenticatedUser;
  return user?.customDisplayName || user?.providerDisplayName || "unknown user";
}

/** Step 2: checks the PAT, then writes it to .claude/settings.local.json beside the config. */
export async function savePat(config, raw) {
  const pat = raw.trim();
  if (pat === "") throw new Error("The PAT is empty.");
  const who = await verifyPat(config, pat);
  // Ignore first, so the PAT never sits in a file git would pick up.
  const ignored = await ensureGitignore(config.root);
  const path = join(config.root, LOCAL_SETTINGS_PATH);
  const current = await readTextFile(path);
  await writeTextFile(path, withLocalPat(current, config.patEnv, pat), current);
  announce();
  return `Signed in as ${who}. Saved ${config.patEnv} to ${LOCAL_SETTINGS_PATH}; ${ignored}.`;
}
