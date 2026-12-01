// Pure Azure DevOps data shaping: no fetch, no UI. Mirrors the ado-tasks Claude Code plugin
// (hooks/ado.ts, hooks/tree.ts) so both panels show the same rows.

export const CLOSED_STATES = ["Closed", "Removed", "Done"];
export const MAX_TASKS = 200;
export const MAX_ANCESTOR_LEVELS = 3;
export const MAX_PULL_REQUESTS = 100;
export const LIST_FIELDS = ["System.Id", "System.Title", "System.State", "System.WorkItemType", "System.AssignedTo", "System.ChangedDate", "System.Parent"];
export const REVIEW_STATUS = { genre: "ai-review", name: "claude-code-review" };
export const ME = "@Me";
export const ANY_OWNER = "*";

const PARENT_LINK = "System.LinkTypes.Hierarchy-Reverse";
const CHILD_LINK = "System.LinkTypes.Hierarchy-Forward";

export const text = (v) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));

// ---- project reference ----------------------------------------------------------------

/** `https://host/collection/Project` (or a pasted board URL) → { collectionUrl, projectPath, projectName }. */
export function parseProjectUrl(raw) {
  const withoutQuery = text(raw).trim().split(/[?#]/)[0] ?? "";
  const match = /^(https?:\/\/[^/]+)(\/.*)?$/i.exec(withoutQuery);
  if (!match) throw new Error(`projectUrl is not an http(s) URL: ${raw}`);
  let path = match[2] ?? "";
  const routeStart = path.indexOf("/_");
  if (routeStart >= 0) path = path.slice(0, routeStart);
  const segments = path.split("/").filter(Boolean);
  const last = segments.pop();
  if (last === undefined) throw new Error(`projectUrl names no project: ${raw}`);
  if (/^https?:\/\/dev\.azure\.com$/i.test(match[1]) && segments.length === 0) throw new Error(`projectUrl on dev.azure.com needs /{organization}/{project}: ${raw}`);
  const projectName = decodeURIComponent(last);
  return { collectionUrl: [match[1], ...segments].join("/"), projectPath: encodeURIComponent(projectName), projectName };
}

export const workItemUrl = (ref, id) => `${ref.collectionUrl}/${ref.projectPath}/_workitems/edit/${id}`;
export const pullRequestUrl = (ref, repo, id) => `${ref.collectionUrl}/${ref.projectPath}/_git/${encodeURIComponent(repo)}/pullrequest/${id}`;

// ---- work items -----------------------------------------------------------------------

export const wiqlString = (value) => `'${value.replace(/'/g, "''")}'`;
const isMe = (owner) => owner.trim() === "" || /^@me$/i.test(owner.trim());
const isAnyOwner = (owner) => ["*", "all"].includes(owner.trim().toLowerCase());

/** options: { owner, includeClosed, iteration }. */
export function buildTaskWiql({ owner, includeClosed, iteration }) {
  const clauses = ["[System.TeamProject] = @project"];
  if (!isAnyOwner(owner)) clauses.push(`[System.AssignedTo] = ${isMe(owner) ? "@Me" : wiqlString(owner.trim())}`);
  if (iteration.trim() !== "") clauses.push(`[System.IterationPath] UNDER ${wiqlString(iteration.trim())}`);
  if (!includeClosed) clauses.push(`[System.State] NOT IN (${CLOSED_STATES.map(wiqlString).join(", ")})`);
  return `SELECT [System.Id] FROM WorkItems WHERE ${clauses.join(" AND ")} ORDER BY [System.ChangedDate] DESC`;
}

export const wiqlIds = (result) => (result?.workItems ?? []).map((item) => item.id).slice(0, MAX_TASKS);

function identityName(value) {
  if (typeof value === "string") return value;
  return value?.displayName ?? value?.uniqueName ?? "";
}

function toRow(ref, id, fields) {
  const parent = fields["System.Parent"];
  return {
    id,
    title: text(fields["System.Title"]),
    state: text(fields["System.State"]),
    type: text(fields["System.WorkItemType"]),
    assignedTo: identityName(fields["System.AssignedTo"]),
    changed: text(fields["System.ChangedDate"]),
    url: workItemUrl(ref, id),
    ...(typeof parent === "number" && parent > 0 ? { parentId: parent } : {}),
  };
}

/** Rows in the WIQL order (the batch answer does not keep it); ids the answer lacks (deleted, no access) are left out. */
export function toTaskRows(ref, ids, batch) {
  const byId = new Map((batch?.value ?? []).filter((item) => item && typeof item.id === "number").map((item) => [item.id, item]));
  return ids.flatMap((id) => (byId.has(id) ? [toRow(ref, id, byId.get(id).fields ?? {})] : []));
}

/** Parent ids the rows name that `known` lacks: the next ancestor level to fetch. */
export function missingParentIds(rows, known) {
  const have = new Set(known.map((row) => row.id));
  const missing = new Set();
  for (const row of rows) if (row.parentId !== undefined && !have.has(row.parentId)) missing.add(row.parentId);
  return [...missing].slice(0, MAX_TASKS);
}

export const assigneesOf = (rows) => [...new Set(rows.map((row) => row.assignedTo).filter(Boolean))];

/** `\Project\Iteration\Sprint 1` → `Project\Sprint 1`, as WIQL spells System.IterationPath. */
function iterationPathOf(nodePath) {
  const segments = nodePath.split("\\").filter(Boolean);
  if (segments[1] === "Iteration") segments.splice(1, 1);
  return segments.join("\\");
}

export function toIterationOptions(root, today) {
  const options = [];
  const walk = (nodes, depth) => {
    for (const node of nodes) {
      if (typeof node.path !== "string") continue;
      const start = node.attributes?.startDate?.slice(0, 10), finish = node.attributes?.finishDate?.slice(0, 10);
      options.push({
        path: iterationPathOf(node.path),
        label: `${"  ".repeat(depth)}${node.name ?? node.path}`,
        isCurrent: start !== undefined && finish !== undefined && start <= today && today <= finish,
      });
      walk(node.children ?? [], depth + 1);
    }
  };
  walk(root?.children ?? [], 0);
  return options;
}

export function stripHtml(html) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function linkedIds(relations, rel) {
  return relations.flatMap((relation) => {
    if (relation.rel !== rel) return [];
    const id = Number(/\/workItems\/(\d+)$/i.exec(relation.url ?? "")?.[1]);
    return Number.isInteger(id) && id > 0 ? [id] : [];
  });
}

export function toTaskDetail(ref, id, item, comments) {
  const fields = item?.fields ?? {}, relations = item?.relations ?? [];
  const row = toRow(ref, id, fields);
  const parentId = row.parentId ?? linkedIds(relations, PARENT_LINK)[0];
  return {
    ...row,
    ...(parentId === undefined ? {} : { parentId }),
    childIds: linkedIds(relations, CHILD_LINK),
    createdBy: identityName(fields["System.CreatedBy"]),
    description: stripHtml(text(fields["System.Description"])),
    acceptanceCriteria: stripHtml(text(fields["Microsoft.VSTS.Common.AcceptanceCriteria"])),
    reproSteps: stripHtml(text(fields["Microsoft.VSTS.TCM.ReproSteps"])),
    areaPath: text(fields["System.AreaPath"]),
    iterationPath: text(fields["System.IterationPath"]),
    tags: text(fields["System.Tags"]),
    comments: (comments?.comments ?? []).map((c) => ({ by: identityName(c.createdBy), date: text(c.createdDate), text: stripHtml(text(c.text)) })),
  };
}

/**
 * The parent/child forest in drawing order with tree guides. A row whose parent is loaded is
 * drawn under it; siblings keep the order of their earliest matching row (newest change first).
 * `childCount` is the number of children drawn under a row (0 for a leaf); the descendants of an
 * id in `collapsed` are left out and its line says `collapsed`.
 */
export function buildTree(tasks, ancestors, collapsed = new Set()) {
  const nodes = new Map();
  tasks.forEach((row, index) => nodes.set(row.id, { row, isContext: false, children: [], rank: index }));
  for (const row of ancestors) if (!nodes.has(row.id)) nodes.set(row.id, { row, isContext: true, children: [], rank: Infinity });

  const createsCycle = (node) => {
    const seen = new Set([node.row.id]);
    let parentId = node.row.parentId;
    while (parentId !== undefined) {
      if (seen.has(parentId)) return true;
      seen.add(parentId);
      parentId = nodes.get(parentId)?.row.parentId;
    }
    return false;
  };

  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.row.parentId === undefined ? undefined : nodes.get(node.row.parentId);
    if (parent === undefined || createsCycle(node)) roots.push(node);
    else parent.children.push(node);
  }
  const rankOf = (node) => {
    for (const child of node.children) node.rank = Math.min(node.rank, rankOf(child));
    return node.rank;
  };
  roots.forEach(rankOf);

  const lines = [];
  const drawn = (siblings) => siblings.filter((n) => n.rank !== Infinity).sort((a, b) => a.rank - b.rank);
  const emit = (siblings, guide, isRoot) => {
    const ordered = drawn(siblings);
    ordered.forEach((node, index) => {
      const isLast = index === ordered.length - 1;
      const children = drawn(node.children);
      const isCollapsed = children.length > 0 && collapsed.has(node.row.id);
      lines.push({ row: node.row, isContext: node.isContext, prefix: isRoot ? "" : `${guide}${isLast ? "└─ " : "├─ "}`, childCount: children.length, collapsed: isCollapsed });
      if (!isCollapsed) emit(children, isRoot ? "" : `${guide}${isLast ? "   " : "│  "}`, false);
    });
  };
  emit(roots, "", true);
  return lines;
}

/** Ids of the rows that have children in the full tree: what "collapse all" folds. */
export const parentIdsOf = (tasks, ancestors) => buildTree(tasks, ancestors).filter((line) => line.childCount > 0).map((line) => line.row.id);

/** Pinned ids in pin order: `id` added at the end, or removed when already there. */
export const togglePin = (pins, id) => (pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id]);

/** The pinned section's entries in pin order: { id, row } when the row is known, else { id } (deleted, no access, not loaded yet). */
export function pinnedEntries(pins, rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return pins.map((id) => (byId.has(id) ? { id, row: byId.get(id) } : { id }));
}

/** A stored list of work item ids (localStorage JSON); anything else is dropped. */
export const idList = (value) => (Array.isArray(value) ? [...new Set(value.filter((id) => Number.isInteger(id) && id > 0))] : []);

// ---- pull requests --------------------------------------------------------------------

const branchName = (ref) => text(ref).replace(/^refs\/heads\//, "");

function toPullRequestRow(ref, pr) {
  const id = pr?.pullRequestId, repoId = text(pr?.repository?.id), repo = text(pr?.repository?.name);
  if (typeof id !== "number" || repoId === "" || repo === "") return undefined;
  return {
    repoId, repo, id,
    title: text(pr.title),
    source: branchName(pr.sourceRefName),
    target: branchName(pr.targetRefName),
    isDraft: pr.isDraft === true,
    createdBy: identityName(pr.createdBy),
    url: pullRequestUrl(ref, repo, id),
  };
}

/** Active PRs by repository name, newest first within one. */
export function toPullRequestRows(ref, result) {
  return (result?.value ?? [])
    .flatMap((pr) => { const row = toPullRequestRow(ref, pr); return row ? [row] : []; })
    .sort((a, b) => a.repo.localeCompare(b.repo) || b.id - a.id);
}

/** The Claude Code Review pipeline's latest status: `<verdict> - <counts>`. */
export function reviewOf(statuses) {
  const latest = (statuses?.value ?? [])
    .filter((s) => s.context?.genre === REVIEW_STATUS.genre && s.context?.name === REVIEW_STATUS.name)
    .reduce((last, s) => (last === undefined || Number(s.id) > Number(last.id) ? s : last), undefined);
  if (latest === undefined) return undefined;
  const state = text(latest.state), description = text(latest.description).trim();
  const match = /^(.+?)\s+-\s+(.*)$/.exec(description);
  const reportUrl = text(latest.targetUrl);
  return {
    state,
    verdict: state === "pending" ? "reviewing" : (match?.[1] ?? description),
    counts: state === "pending" ? "" : (match?.[2] ?? ""),
    ...(typeof latest.iterationId === "number" ? { iterationId: latest.iterationId } : {}),
    ...(reportUrl === "" ? {} : { reportUrl }),
  };
}

const threadProperty = (thread, name) => text(thread.properties?.[`ClaudeReview.${name}`]?.$value);
const withoutMarkupComments = (content) => content.replace(/<!--[\s\S]*?-->/g, "").trim();
const SEVERITY_ORDER = ["Critical", "Warning", "Suggestion"];
const severityRank = (s) => { const i = SEVERITY_ORDER.indexOf(s); return i < 0 ? SEVERITY_ORDER.length : i; };
export const FIXED_STATUS = "fixed";

function toFinding(prUrl, thread) {
  if (typeof thread.id !== "number") return undefined;
  const [first = "", ...rest] = withoutMarkupComments(text(thread.comments?.[0]?.content)).split(/\r?\n/);
  const filePath = text(thread.threadContext?.filePath), line = thread.threadContext?.rightFileStart?.line;
  return {
    threadId: thread.id,
    severity: threadProperty(thread, "Severity") || (/^\[(\w+)\]/.exec(first)?.[1] ?? ""),
    rule: threadProperty(thread, "RuleKey"),
    title: first.replace(/^\[\w+\]\s*/, ""),
    body: rest.join("\n").trim(),
    ...(filePath === "" ? {} : { filePath }),
    ...(typeof line === "number" ? { line } : {}),
    status: text(thread.status),
    url: `${prUrl}?discussionId=${thread.id}`,
  };
}

function reviewThreadsOf(prUrl, threads) {
  const list = (threads?.value ?? []).filter((t) => t.isDeleted !== true);
  const summary = list
    .filter((t) => threadProperty(t, "Kind") === "summary")
    .reduce((last, t) => (last === undefined || Number(t.id) > Number(last.id) ? t : last), undefined);
  const findings = list
    .filter((t) => threadProperty(t, "Kind") === "finding")
    .flatMap((t) => { const f = toFinding(prUrl, t); return f ? [f] : []; })
    .sort((a, b) => (a.status === FIXED_STATUS) - (b.status === FIXED_STATUS) || severityRank(a.severity) - severityRank(b.severity) || a.threadId - b.threadId);
  return { summary: withoutMarkupComments(text(summary?.comments?.[0]?.content)), findings };
}

/** The summary's prose before its findings table, markdown emphasis removed. */
export function summaryLead(summary) {
  const lines = [];
  for (const line of summary.split(/\r?\n/)) {
    if (line.trim().startsWith("|")) break;
    lines.push(line.replace(/^#+\s*/, "").replace(/\*\*/g, ""));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function toPullRequestDetail(ref, { pr, statuses, threads, iterations, workItems }) {
  const row = toPullRequestRow(ref, pr ?? {});
  if (row === undefined) throw new Error("the pull request answer names no id or repository");
  const { summary, findings } = reviewThreadsOf(row.url, threads);
  const heading = summary.split(/\r?\n/)[0] ?? "";
  const summaryVerdict = /[（(]\s*([A-Za-z-]+)\s*[)）]\s*$/.exec(heading)?.[1];
  const review = reviewOf(statuses) ?? (summaryVerdict === undefined ? undefined : { state: "", verdict: summaryVerdict, counts: "" });
  const iterationIds = (iterations?.value ?? []).map((i) => i.id).filter((id) => typeof id === "number");
  return {
    ...row,
    ...(review === undefined ? {} : { review }),
    description: text(pr.description),
    ...(iterationIds.length ? { latestIterationId: Math.max(...iterationIds) } : {}),
    summary,
    findings,
    workItemIds: (workItems?.value ?? []).map((w) => Number(w.id)).filter((id) => Number.isInteger(id) && id > 0),
  };
}

/** The review ran on an older iteration than the PR's newest: later pushes are unreviewed. */
export const isReviewStale = (d) => d.review?.iterationId !== undefined && d.latestIterationId !== undefined && d.review.iterationId < d.latestIterationId;

const VERDICT_LABELS = { "fix first": "Warning" };
export function reviewLabel(row) {
  if (row.review !== undefined) { const v = row.review.verdict || row.review.state; return VERDICT_LABELS[v] ?? v; }
  return row.reviewError === undefined ? "no review" : "?";
}

/** `Critical 0 / Warning 2 / Suggestion 0` → `Warning 2`. */
export const nonZeroCounts = (counts) => counts.split("/").map((p) => p.trim()).filter((p) => p !== "" && !/\s0$/.test(p)).join(" / ");

/** PRs under their repository: { kind: "repo", repo, count } | { kind: "pr", row, prefix }. */
export function buildPullRequestLines(rows) {
  const byRepo = new Map();
  for (const row of rows) byRepo.set(row.repo, [...(byRepo.get(row.repo) ?? []), row]);
  return [...byRepo].flatMap(([repo, prs]) => [
    { kind: "repo", repo, count: prs.length },
    ...prs.map((row, i) => ({ kind: "pr", row, prefix: i === prs.length - 1 ? "└─ " : "├─ " })),
  ]);
}

// ---- encoding -------------------------------------------------------------------------

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 of the string's UTF-8 bytes (the script runtime has no btoa). */
export function base64(value) {
  const bytes = [];
  for (const ch of value) {
    const c = ch.codePointAt(0);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = bytes.slice(i, i + 3);
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}
