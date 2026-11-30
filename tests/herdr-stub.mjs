// Stub of the "herdr" runtime module: readTextFile returns null for a missing file, text otherwise.
import { readFile } from "node:fs/promises";
export async function readTextFile(p) {
  try { return await readFile(p, "utf8"); }
  catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; }
}
