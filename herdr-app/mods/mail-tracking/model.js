// Pure rules for the tracking folder (index.json, items/<id>.json, bodies/<id>/*.md).
// No herdr or gpui-kit import, so node --test covers it.

export const FILTERS = ["all", "me", "them"];
/** List orders: "default" (who must act, then due date), "time" (last event), "id" (T-number). */
export const SORTS = ["default", "time", "id"];
/** The direction a sort starts in when picked: newest first for time, lowest number first for id. */
export const SORT_START_DESC = { default: false, time: true, id: false };

/** "C:\\a\\b" or "C:/a/b/" → "C:/a/b": one separator, no trailing one. */
export function normFolder(folder) {
  if (typeof folder !== "string") return "";
  const f = folder.trim().replace(/\\/g, "/");
  return f.length > 1 ? f.replace(/\/+$/, "") : f;
}

/** A path inside the tracking folder; null for an absolute path or one that leaves it. */
export function inside(folder, rel) {
  if (typeof rel !== "string" || rel === "") return null;
  const r = rel.replace(/\\/g, "/");
  if (r.startsWith("/") || /^[A-Za-z]:/.test(r) || r.split("/").includes("..")) return null;
  return `${normFolder(folder)}/${r}`;
}

/** index.json text → { updatedOn, items }; throws on text that is not an index. */
export function parseIndex(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.items)) throw new Error("index.json has no items array");
  const items = data.items.filter((x) => x && typeof x.id === "string");
  return { updatedOn: data.updatedOn ?? null, items };
}

/** Item file text → the detail object, events oldest first as stored. */
export function parseDetail(text) {
  const data = JSON.parse(text);
  if (!data || typeof data !== "object") throw new Error("item file is not an object");
  return { ...data, events: Array.isArray(data.events) ? data.events : [], cc: Array.isArray(data.cc) ? data.cc : [] };
}

/** Today as YYYY-MM-DD in local time. */
export function today(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dayNumber = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd ?? "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null;
};

/** Whole days from `from` to `to` (both YYYY-MM-DD...); null when either does not parse. */
export function daysBetween(from, to) {
  const a = dayNumber(from), b = dayNumber(to);
  return a === null || b === null ? null : b - a;
}

/** The due date against today: { state: "none" | "overdue" | "today" | "soon" | "later", label }. */
export function dueState(dueOn, now) {
  const d = daysBetween(now, dueOn);
  if (d === null) return { state: "none", label: "" };
  if (d < 0) return { state: "overdue", label: `逾期 ${-d} 天` };
  if (d === 0) return { state: "today", label: "今天到期" };
  if (d <= 3) return { state: "soon", label: `${d} 天後到期` };
  return { state: "later", label: `到期 ${dueOn.slice(5)}` };
}

/** Local HH:MM:SS of a Date. */
export function clock(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":");
}

/** "2026-12-09T12:06+08:00" → "12-09 12:06"; a date alone → "12-04"; other text unchanged. */
export function shortAt(at) {
  const m = /^\d{4}-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(at ?? "");
  if (!m) return at ?? "";
  return m[3] ? `${m[1]}-${m[2]} ${m[3]}:${m[4]}` : `${m[1]}-${m[2]}`;
}

/** How long ago an event was, in days: "今天", "昨天", "N 天前". */
export function ago(at, now) {
  const d = daysBetween(at, now);
  if (d === null) return "";
  if (d <= 0) return "今天";
  return d === 1 ? "昨天" : `${d} 天前`;
}

export const waitingLabel = (w) => ({ me: "我方處理", them: "等待對方", none: "無待辦" })[w] ?? "未知";

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const WAITING_RANK = { me: 0, them: 1, none: 2 };

/**
 * Active before closed; then waiting on me, on them, none; then priority; then the nearest
 * due date (none last); then the newest event first. Closed items newest close first.
 */
function defaultOrder(items) {
  const cmp = (a, b) => {
    const ca = a.status === "closed", cb = b.status === "closed";
    if (ca !== cb) return ca ? 1 : -1;
    if (ca) return String(b.closed?.on ?? "").localeCompare(String(a.closed?.on ?? ""));
    const w = (WAITING_RANK[a.waitingOn] ?? 3) - (WAITING_RANK[b.waitingOn] ?? 3);
    if (w) return w;
    const p = (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3);
    if (p) return p;
    if (a.dueOn !== b.dueOn) {
      if (!a.dueOn) return 1;
      if (!b.dueOn) return -1;
      return a.dueOn.localeCompare(b.dueOn);
    }
    return String(b.lastEventAt ?? "").localeCompare(String(a.lastEventAt ?? ""));
  };
  return [...items].sort(cmp);
}

/** "T-012" → 12; null when the id has no number. */
export function idNumber(id) {
  const m = /(\d+)\s*$/.exec(String(id ?? ""));
  return m ? Number(m[1]) : null;
}

const byId = (a, b) => {
  const na = idNumber(a.id), nb = idNumber(b.id);
  if (na !== null && nb !== null && na !== nb) return na - nb;
  return String(a.id).localeCompare(String(b.id));
};

/**
 * Items in the chosen order. "time" and "id" are a plain sort over everything shown, closed items
 * included, in `desc` or ascending order; an item without a last event goes last either way.
 */
export function sortItems(items, { sort = "default", desc = SORT_START_DESC[sort] ?? false } = {}) {
  if (sort === "id") return [...items].sort((a, b) => (desc ? byId(b, a) : byId(a, b)));
  if (sort === "time") {
    return [...items].sort((a, b) => {
      const ta = String(a.lastEventAt ?? ""), tb = String(b.lastEventAt ?? "");
      if (!ta !== !tb) return ta ? -1 : 1;
      const c = desc ? tb.localeCompare(ta) : ta.localeCompare(tb);
      return c || byId(a, b);
    });
  }
  return defaultOrder(items);
}

/** Items shown for a waiting filter ("all", "me", "them") and whether closed ones are included, in `sort` order. */
export function visibleItems(items, { waiting = "all", includeClosed = false, sort = "default", desc } = {}) {
  return sortItems(items.filter((x) => (includeClosed || x.status !== "closed")
    && (waiting === "all" || x.status === "closed" || x.waitingOn === waiting)), { sort, desc });
}

/** Counts for the toolbar: active items in total and per waiting side. */
export function counts(items) {
  const active = items.filter((x) => x.status !== "closed");
  return {
    active: active.length,
    me: active.filter((x) => x.waitingOn === "me").length,
    them: active.filter((x) => x.waitingOn === "them").length,
    closed: items.length - active.length,
  };
}

/** The URL the item opens in the browser: the mail conversation or the work item; null when none. */
export function itemLink(item) {
  const url = item?.mail?.link ?? item?.ado?.url ?? item?.url ?? null;
  return typeof url === "string" && /^https:\/\//.test(url) ? url : null;
}

/**
 * A body file → { meta: [[key, value]...], text }. The leading "---" block holds "key: value"
 * lines; without one the whole file is the text.
 */
export function parseBody(raw) {
  const text = String(raw ?? "").replace(/^\uFEFF/, "");
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: [], text };
  const meta = [];
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) meta.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return { meta, text: text.slice(m[0].length) };
}

/** Events newest first, keeping their stored index (a key that survives reordering). */
export function eventsNewestFirst(events) {
  return events.map((e, index) => ({ ...e, index }))
    .sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")) || b.index - a.index);
}

export const kindLabel = (kind) => ({ received: "收到", sent: "寄出", "auto-reply": "自動回覆", comment: "留言", state: "狀態", assign: "指派", created: "建立", note: "筆記" })[kind] ?? kind ?? "";
