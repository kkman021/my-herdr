// Azure DevOps REST calls for one configured project. Read-only: the panels never write.
import {
  LIST_FIELDS, MAX_ANCESTOR_LEVELS, MAX_PULL_REQUESTS, MAX_TASKS,
  base64, buildTaskWiql, missingParentIds, reviewOf, toIterationOptions,
  toPullRequestDetail, toPullRequestRows, toTaskDetail, toTaskRows, wiqlIds,
} from "./model.js";

const API = "api-version=7.1";
const COMMENTS_API = "api-version=7.1-preview.4";
const WORK_ITEMS_SCOPE = "Work Items (Read)";
const CODE_SCOPE = "Code (Read)";
/** Status requests in flight at once, so a project with many PRs is not throttled (HTTP 429). */
const STATUS_CONCURRENCY = 6;

export function createClient(config) {
  const api = (path) => `${config.collectionUrl}/${config.projectPath}/_apis/${path}`;
  const authorization = `Basic ${base64(`:${config.pat}`)}`;

  async function send(method, url, { body, scope = WORK_ITEMS_SCOPE } = {}) {
    const headers = { Authorization: authorization, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    // A rejected PAT is answered 203 with the HTML sign-in page, not 401.
    if (response.status === 203 || response.status === 401) {
      throw new Error(`Azure DevOps rejected the PAT in ${config.patEnv} (HTTP ${response.status}): wrong, expired or missing the ${scope} scope`);
    }
    const raw = await response.text();
    let parsed;
    try { parsed = raw === "" ? undefined : JSON.parse(raw); }
    catch { throw new Error(`HTTP ${response.status} from ${method} ${url} is not JSON`); }
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${typeof parsed?.message === "string" ? parsed.message : raw.slice(0, 300)}`);
    return parsed;
  }

  const batch = async (ids) => toTaskRows(config, ids, await send("POST", api(`wit/workitemsbatch?${API}`), { body: { ids, fields: LIST_FIELDS } }));

  return {
    /** options: { owner, includeClosed, iteration } → { tasks, ancestors }. */
    async listTasks(options) {
      const ids = wiqlIds(await send("POST", api(`wit/wiql?$top=${MAX_TASKS}&${API}`), { body: { query: buildTaskWiql(options) } }));
      if (ids.length === 0) return { tasks: [], ancestors: [] };
      const tasks = await batch(ids);
      const ancestors = [];
      let level = tasks;
      for (let depth = 0; depth < MAX_ANCESTOR_LEVELS; depth++) {
        const parentIds = missingParentIds(level, [...tasks, ...ancestors]);
        if (parentIds.length === 0) break;
        level = await batch(parentIds);
        ancestors.push(...level);
      }
      return { tasks, ancestors };
    },

    /** List rows for the given ids (the pinned items), whatever the filters; a deleted or unreadable id is left out. */
    async getTaskRows(ids) {
      const wanted = ids.slice(0, MAX_TASKS);
      if (wanted.length === 0) return [];
      return toTaskRows(config, wanted, await send("POST", api(`wit/workitemsbatch?${API}`), { body: { ids: wanted, fields: LIST_FIELDS, errorPolicy: "omit" } }));
    },

    /** Every iteration; empty when the PAT may not read them, so the list still loads. */
    async listIterations() {
      try { return toIterationOptions(await send("GET", api(`wit/classificationnodes/Iterations?$depth=10&${API}`)), new Date().toISOString().slice(0, 10)); }
      catch { return []; }
    },

    async getTask(id) {
      const [item, comments] = await Promise.all([
        send("GET", api(`wit/workitems/${id}?$expand=relations&${API}`)),
        send("GET", api(`wit/workItems/${id}/comments?$top=20&${COMMENTS_API}`)),
      ]);
      return toTaskDetail(config, id, item, comments);
    },

    /** Active PRs of every repository, each with its review verdict (or the error loading it). */
    async listPullRequests() {
      const rows = toPullRequestRows(config, await send("GET", api(`git/pullrequests?searchCriteria.status=active&$top=${MAX_PULL_REQUESTS}&${API}`), { scope: CODE_SCOPE }));
      const out = [];
      for (let start = 0; start < rows.length; start += STATUS_CONCURRENCY) {
        out.push(...await Promise.all(rows.slice(start, start + STATUS_CONCURRENCY).map(async (row) => {
          try {
            const review = reviewOf(await send("GET", api(`git/repositories/${encodeURIComponent(row.repoId)}/pullRequests/${row.id}/statuses?${API}`), { scope: CODE_SCOPE }));
            return review === undefined ? row : { ...row, review };
          } catch (e) {
            return { ...row, reviewError: String(e?.message ?? e) };
          }
        })));
      }
      return out;
    },

    async getPullRequest(id) {
      const pr = await send("GET", api(`git/pullrequests/${id}?${API}`), { scope: CODE_SCOPE });
      const repoId = String(pr?.repository?.id ?? "");
      if (repoId === "") throw new Error(`pull request ${id} names no repository`);
      const base = `git/repositories/${encodeURIComponent(repoId)}/pullRequests/${id}`;
      const [statuses, threads, iterations, workItems] = await Promise.all(
        ["statuses", "threads", "iterations", "workitems"].map((part) => send("GET", api(`${base}/${part}?${API}`), { scope: CODE_SCOPE })),
      );
      return toPullRequestDetail(config, { pr, statuses, threads, iterations, workItems });
    },
  };
}
