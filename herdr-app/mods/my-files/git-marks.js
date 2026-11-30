// What git says about each row: parsing `git status --porcelain=v1 -z --no-renames
// --untracked-files=all --ignored=matching`. No herdr imports, so `node --test` covers it.

// A path in one comparable form: "/" separators, no trailing slash; on Windows also lower case
// (git answers "C:/Works/x", a pane's folder is "C:\Works\x", and the file system ignores case).
export function norm(path, windows) {
  const p = String(path).replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  return windows ? p.toLowerCase() : p;
}

// The kinds a changed file can be, the most pressing first: a folder shows its most pressing child's.
export const KINDS = ["conflict", "modified", "deleted", "added", "untracked"];
export const LETTER = { conflict: "!", modified: "M", deleted: "D", added: "A", untracked: "U" };

export function kindOf(xy) {
  if (xy === "??") return "untracked";
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "conflict";
  if (xy.includes("M") || xy.includes("T")) return "modified";
  if (xy.includes("D")) return "deleted";
  if (xy.includes("A")) return "added";
  return "modified";
}

const worse = (a, b) => (!a ? b : KINDS.indexOf(b) < KINDS.indexOf(a) ? b : a);

// root: the repository's top folder as git gives it. Returns
//   marks:   { path: kind } for changed files,
//   changed: { folder: kind } for folders that hold one (up to, not including, root),
//   ignored: Set of ignored paths (a folder is listed once, not file by file).
// Paths are norm()'d and absolute.
export function parseStatus(stdout, root, windows, most = Infinity) {
  const top = norm(root, windows), marks = {}, changed = {}, ignored = new Set();
  let n = 0;
  for (const entry of String(stdout).split("\0")) {
    if (entry.length < 4 || n++ >= most) continue;
    const xy = entry.slice(0, 2), path = norm(`${top}/${entry.slice(3)}`, windows);
    if (xy === "!!") { ignored.add(path); continue; }
    const kind = kindOf(xy);
    marks[path] = kind;
    for (let dir = path.slice(0, path.lastIndexOf("/")); dir.length > top.length; dir = dir.slice(0, dir.lastIndexOf("/"))) {
      changed[dir] = worse(changed[dir], kind);
    }
  }
  return { marks, changed, ignored };
}

// What one row shows. abs: the row's norm()'d path; inIgnored: a folder above it is ignored.
//   { kind: a KINDS entry or null, ignored: boolean, letter: string or null }
export function rowState(git, abs, dir, inIgnored) {
  const ignored = inIgnored || git.ignored.has(abs);
  if (ignored) return { kind: null, ignored: true, letter: null };
  const kind = (dir ? git.changed[abs] ?? git.marks[abs] : git.marks[abs]) ?? null;
  return { kind, ignored: false, letter: kind && !dir ? LETTER[kind] : null };
}

export const EMPTY = Object.freeze({ marks: {}, changed: {}, ignored: new Set() });
