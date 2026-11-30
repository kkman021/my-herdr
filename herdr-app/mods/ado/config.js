// The repository's Azure DevOps settings, shared with the ado-tasks Claude Code plugin:
// .claude/ado.json { projectUrl, patEnv } and .claude/settings.local.json { env: { [patEnv]: PAT } }.
import { readTextFile } from "herdr";
import { parseProjectUrl } from "./model.js";

export const CONFIG_PATH = ".claude/ado.json";
export const LOCAL_SETTINGS_PATH = ".claude/settings.local.json";
const MAX_PARENTS = 16;
const SETUP = "Set it up below, or run /ado-tasks in Claude Code.";

const join = (dir, relative) => `${dir.replace(/[\\/]+$/, "")}/${relative}`;
const parseJson = (raw) => JSON.parse(raw.replace(/^\uFEFF/, ""));

/** The folder above `dir`, or null at a drive root, a UNC share root (\\server\share) or "/". */
export function parentOf(dir) {
  const trimmed = dir.replace(/[\\/]+$/, "");
  if (/^[A-Za-z]:$/.test(trimmed) || trimmed === "") return null;
  if (/^[\\/]{2}[^\\/]+[\\/][^\\/]+$/.test(trimmed)) return null; // \\server\share
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < 0) return null;
  if (cut === 0) return "/";
  const parent = trimmed.slice(0, cut);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}\\` : parent;
}

/**
 * The nearest folder at or above `cwd` holding .claude/ado.json, with its text; null when none.
 * A read that fails (not just a missing file) is thrown, so it is not reported as "not found".
 */
async function findConfig(cwd, on) {
  let dir = cwd;
  for (let i = 0; dir && i <= MAX_PARENTS; i++, dir = parentOf(dir)) {
    const raw = await readTextFile(join(dir, CONFIG_PATH), { on });
    if (raw !== null) return { root: dir, raw };
  }
  return null;
}

/**
 * Resolves { root, projectName, collectionUrl, projectPath, host, patEnv, pat } for the folder,
 * or { root, missing: "config" | "pat", message } when the repository is not set up.
 */
export async function loadConfig(cwd, on) {
  const found = await findConfig(cwd, on);
  if (found === null) return { root: cwd, missing: "config", message: `${CONFIG_PATH} not found at or above ${cwd}. ${SETUP}` };
  let file;
  try { file = parseJson(found.raw); }
  catch { return { root: found.root, found: true, missing: "config", message: `${CONFIG_PATH} under ${found.root} is not JSON.` }; }
  if (typeof file.projectUrl !== "string") return { root: found.root, found: true, missing: "config", message: `${CONFIG_PATH} has no projectUrl.` };
  if (typeof file.patEnv !== "string" || file.patEnv === "") return { root: found.root, found: true, missing: "config", message: `${CONFIG_PATH} has no patEnv.` };
  let ref;
  try { ref = parseProjectUrl(file.projectUrl); }
  catch (e) { return { root: found.root, found: true, missing: "config", message: String(e?.message ?? e) }; }

  const settings = await readTextFile(join(found.root, LOCAL_SETTINGS_PATH), { on });
  let pat;
  try { pat = parseJson(settings ?? "{}")?.env?.[file.patEnv]; }
  catch { return { root: found.root, ...ref, patEnv: file.patEnv, missing: "settings", message: `${LOCAL_SETTINGS_PATH} under ${found.root} is not JSON; fix it by hand.` }; }
  if (typeof pat !== "string" || pat === "") {
    return { root: found.root, ...ref, patEnv: file.patEnv, missing: "pat", message: `${file.patEnv} is empty in the env block of ${LOCAL_SETTINGS_PATH}.` };
  }
  return { root: found.root, ...ref, patEnv: file.patEnv, pat };
}
