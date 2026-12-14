// Mail Tracking panel: the items of a tracking folder (index.json, items/<id>.json,
// bodies/<id>/*.md), as cards; a card opens its details and timeline, an event its stored mail text.
// The folder format is in FORMAT.md beside this file; example/ is a folder in that format.
// Folder: the one picked in the panel's settings (localStorage), else props.folder from the layout.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { props, theme, checking, readTextFile, watchFolder, pickFolder, appHome } from "herdr";
import {
  FILTERS, SORTS, SORT_START_DESC, normFolder, inside, parseIndex, parseDetail, parseBody, today, dueState, shortAt, ago,
  waitingLabel, visibleItems, clock, counts, itemLink, eventsNewestFirst, kindLabel,
} from "./model.js";
import {
  button, iconButton, chip, frame, paragraph, section, note, box, waitingColor, dueColor, priorityColor, kindColor, errorText,
} from "./ui.js";

const FILTER_KEY = "mail-tracking.filters";
const FOLDER_KEY = "mail-tracking.folder";
/** This mod's folder in the Herdr home: FORMAT.md and example/ ship with it. */
const modDir = () => `${normFolder(appHome())}/mods/mail-tracking`;
const FILTER_LABEL = { all: "全部", me: "我方", them: "對方" };
const SORT_LABEL = { default: "待辦優先", time: "時間", id: "編號" };
/** Fallback refresh when the folder watch is not available or was reclaimed. */
const POLL_MS = 60000;

function loadFilters() {
  try {
    const f = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "{}");
    const sort = SORTS.includes(f.sort) ? f.sort : "default";
    return {
      waiting: FILTERS.includes(f.waiting) ? f.waiting : "all", includeClosed: f.includeClosed === true,
      sort, desc: typeof f.desc === "boolean" ? f.desc : SORT_START_DESC[sort],
    };
  } catch { return { waiting: "all", includeClosed: false, sort: "default", desc: false }; }
}
function saveFilters(f) {
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* convenience only */ }
}

/** The folder picked in settings, or "" when none was picked. */
function storedFolder() {
  try { return normFolder(localStorage.getItem(FOLDER_KEY) ?? ""); } catch { return ""; }
}
function storeFolder(folder) {
  try {
    if (folder) localStorage.setItem(FOLDER_KEY, folder);
    else localStorage.removeItem(FOLDER_KEY);
  } catch { /* the folder then lasts until the mod reloads */ }
}

export default class MailTracking extends View {
  init(_props, cx) {
    this.filters = loadFilters();
    this.page = null;   // null (the tracking views), "settings" or "format"
    this.format = null; // { status, text?, error? } of FORMAT.md
    this.gen = 0;
    this.watching = null; // the pending FolderWatch of the shown folder
    this.layoutFolder = normFolder(props()?.folder);
    if (checking()) { this.useFolder(storedFolder() || this.layoutFolder, null); return; }
    this.useFolder(storedFolder() || this.layoutFolder, cx);
    cx.timer.every(POLL_MS, (cx) => { if (this.folder) this.reload(cx, { quiet: true }); });
  }

  /** Where the shown folder comes from: "picked" (settings), "layout" (props.folder) or null. */
  folderSource() {
    if (!this.folder) return null;
    return storedFolder() === this.folder ? "picked" : "layout";
  }

  /** Shows `folder` from scratch: clears what the old folder showed, then loads and watches it. */
  useFolder(folder, cx) {
    this.folder = normFolder(folder);
    this.items = []; this.updatedOn = null; this.loadedAt = null; this.status = "idle"; this.error = null; this.notice = null;
    this.detail = null; // { id, status, data?, error? }
    this.body = null;   // { id, event, status, meta?, text?, error? }
    this.gen++;
    this.watching?.cancel(); this.watching = null;
    if (!cx || !this.folder) return;
    this.reload(cx);
    this.watch(cx);
  }

  /** Saves the folder chosen in settings ("" forgets it and falls back to the layout's). */
  setFolder(folder, cx) {
    storeFolder(normFolder(folder));
    this.useFolder(normFolder(folder) || this.layoutFolder, cx);
    this.page = this.folder ? null : "settings";
    cx.notify();
  }

  choose(cx) {
    cx.spawn(async (cx) => {
      try {
        const folder = await pickFolder({ prompt: "使用此資料夾" });
        if (folder) this.setFolder(folder, cx);
      } catch (e) { this.notice = `無法開啟資料夾選擇視窗：${errorText(e)}`; cx.notify(); }
    });
  }

  /** Reloads on any change under the folder until another folder is shown; a failed watch leaves the timer to do it. */
  watch(cx) {
    const folder = this.folder;
    cx.spawn(async (cx) => {
      try {
        while (this.folder === folder) {
          this.watching = watchFolder(folder);
          const paths = await this.watching;
          if (paths.length && this.folder === folder) this.reload(cx, { quiet: true });
        }
      } catch { /* the poll timer keeps the panel current */ }
    });
  }

  /** Re-reads the index, and the open item and body, so a change on disk shows wherever you are. */
  reload(cx, { quiet = false } = {}) {
    if (!this.folder) return;
    const gen = ++this.gen;
    if (!quiet) { this.status = "loading"; cx.notify(); }
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(`${this.folder}/index.json`);
        if (gen !== this.gen) return;
        if (text === null) throw new Error(`${this.folder}/index.json not found`);
        const { items, updatedOn } = parseIndex(text);
        this.items = items; this.updatedOn = updatedOn; this.loadedAt = new Date(); this.status = "ok"; this.error = null;
      } catch (e) {
        if (gen !== this.gen) return;
        this.status = "error"; this.error = errorText(e);
      }
      cx.notify();
    });
    if (this.detail) this.loadDetail(this.detail.id, cx, { keep: true });
    if (this.body) this.loadBody(this.body.id, this.body.event, cx, { keep: true });
  }

  setFilters(change, cx) {
    this.filters = { ...this.filters, ...change };
    saveFilters(this.filters);
    cx.notify();
  }

  loadDetail(id, cx, { keep = false } = {}) {
    const current = keep && this.detail?.id === id ? this.detail : null;
    const selected = { id, status: current?.data ? "ok" : "loading", data: current?.data };
    this.detail = selected;
    cx.notify();
    const path = inside(this.folder, `items/${id}.json`);
    cx.spawn(async (cx) => {
      let next;
      try {
        const text = await readTextFile(path);
        next = text === null ? { id, status: "error", error: `${path} not found` } : { id, status: "ok", data: parseDetail(text) };
      } catch (e) { next = { id, status: "error", error: errorText(e) }; }
      if (this.detail !== selected) return;
      this.detail = next;
      cx.notify();
    });
  }

  loadBody(id, event, cx, { keep = false } = {}) {
    const current = keep && this.body?.event?.body === event.body ? this.body : null;
    const selected = { id, event, status: current?.text !== undefined ? "ok" : "loading", meta: current?.meta, text: current?.text };
    this.body = selected;
    cx.notify();
    const path = inside(this.folder, event.body);
    cx.spawn(async (cx) => {
      let next;
      try {
        if (!path) throw new Error(`Not a path inside the tracking folder: ${event.body}`);
        const raw = await readTextFile(path);
        if (raw === null) throw new Error(`${path} not found`);
        next = { id, event, status: "ok", ...parseBody(raw) };
      } catch (e) { next = { id, event, status: "error", error: errorText(e) }; }
      if (this.body !== selected) return;
      this.body = next;
      cx.notify();
    });
  }

  /** The title-row refresh: re-reads the index and whatever item or mail text is open. */
  refreshButton(t) {
    return iconButton(t, "mt-reload", this.status === "loading" ? "…" : "↻", "重新整理", (cx) => this.reload(cx));
  }

  settingsButton(t) {
    return iconButton(t, "mt-settings", "⚙", "設定資料夾", (cx) => { this.page = "settings"; cx.notify(); });
  }

  showFormat(cx) {
    this.page = "format";
    const format = { status: "loading" };
    this.format = format;
    cx.notify();
    const path = `${modDir()}/FORMAT.md`;
    cx.spawn(async (cx) => {
      let next;
      try {
        const text = await readTextFile(path);
        next = text === null ? { status: "error", error: `${path} not found` } : { status: "ok", text };
      } catch (e) { next = { status: "error", error: errorText(e) }; }
      if (this.format !== format) return;
      this.format = next;
      cx.notify();
    });
  }

  open(url, cx) {
    try { cx.open_url(url); this.notice = null; }
    catch (e) { this.notice = `Cannot open ${url}: ${errorText(e)}`; }
    cx.notify();
  }

  render(_cx) {
    const t = theme();
    if (this.page === "format") return this.renderFormat(t);
    if (this.page === "settings" || !this.folder) return this.renderSettings(t);
    if (this.body) return this.renderBody(t);
    if (this.detail) return this.renderDetail(t);
    return this.renderList(t);
  }

  // ---- list -------------------------------------------------------------------------------

  renderList(t) {
    const f = this.filters, c = counts(this.items);
    const n = { all: c.active, me: c.me, them: c.them };
    const toolbar = [
      ...FILTERS.map((w) => button(t, `mt-filter-${w}`, `${FILTER_LABEL[w]} ${n[w]}`, (cx) => this.setFilters({ waiting: w }, cx), { on: f.waiting === w })),
      button(t, "mt-closed", f.includeClosed ? `已結案 ${c.closed} ✓` : `已結案 ${c.closed}`, (cx) => this.setFilters({ includeClosed: !f.includeClosed }, cx), { on: f.includeClosed }),
      div().w(1).h(16).mx(2).flex_none().bg(t.border),
      ...SORTS.map((s) => this.sortButton(t, s)),
    ];
    const body = [];
    if (this.error) {
      body.push(note(t, this.error, t.ansi1));
      body.push(h_flex().w_full().gap(6).px(4)
        .child(button(t, "mt-error-settings", "設定資料夾", (cx) => { this.page = "settings"; cx.notify(); }))
        .child(button(t, "mt-error-format", "格式說明", (cx) => this.showFormat(cx))));
    }
    const now = today();
    const shown = visibleItems(this.items, f);
    if (this.status === "ok" && shown.length === 0) body.push(note(t, "沒有符合條件的追蹤項目。"));
    if (this.status === "loading" && this.items.length === 0) body.push(note(t, "載入中…"));
    for (const item of shown) body.push(this.card(t, item, now));
    return frame(t, {
      id: "mt", view: "list", title: "Mail Tracking", actions: [this.settingsButton(t), this.refreshButton(t)],
      right: [this.updatedOn && `資料 ${this.updatedOn}`, this.loadedAt && `讀取 ${clock(this.loadedAt)}`].filter(Boolean).join(" · "),
      toolbar, notice: this.notice, body,
    });
  }

  card(t, item, now) {
    const closed = item.status === "closed";
    const due = dueState(item.dueOn, now);
    const accent = closed ? t.dim : waitingColor(t, item.waitingOn);
    const actions = (item.nextActions ?? []).slice(0, 3);
    const link = itemLink(item);
    const content = v_flex().flex_1().min_w(0).gap(6)
      .child(h_flex().w_full().gap(6).items_center()
        .child(div().flex_none().text_size(11.5).font_semibold().text_color(t.dim).child(item.id))
        .child(chip(t, closed ? "已結案" : waitingLabel(item.waitingOn), accent))
        .when(!closed && due.state !== "none", (el) => el.child(chip(t, due.label, dueColor(t, due.state))))
        .when(Boolean(item.priority), (el) => el.child(chip(t, item.priority, priorityColor(t, item.priority))))
        .child(div().flex_1())
        .when(Boolean(item.lastEventAt), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim)
          .child(`${item.lastEventFrom ?? ""} · ${ago(item.lastEventAt, now)}`)))
        .when(Boolean(link), (el) => el.child(this.webLink(t, `mt-card-web-${item.id}`, link))))
      .child(div().w_full().text_size(13.5).font_semibold().text_color(closed ? t.muted : t.foreground).child(item.title ?? ""))
      .when(Boolean(item.summary), (el) => el.child(div().w_full().text_size(12.5).text_color(t.muted).child(item.summary)))
      .when(closed && Boolean(item.closed?.reason), (el) => el.child(div().w_full().text_size(12).text_color(t.dim).child(`結案 ${item.closed.on ?? ""}：${item.closed.reason}`)))
      .when(!closed && actions.length > 0, (el) => el.child(v_flex().w_full().gap(3).pt(2).children(actions.map((a) => this.actionLine(t, a, now)))))
      .when(Boolean(item.tags?.length), (el) => el.child(h_flex().w_full().flex_wrap().gap(4).pt(2)
        .children(item.tags.map((tag) => div().flex_none().px(6).h(18).flex().items_center().rounded(4).bg(t.background).text_size(11).text_color(t.dim).child(`#${tag}`)))));
    return h_flex().id(`mt-card-${item.id}`).w_full().flex_none().items_stretch().gap(10).p(10).pl(8).rounded(8).cursor_pointer()
      .bg(t.chrome).border_1().border_color(t.border)
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.loadDetail(item.id, cx))
      .child(div().w(3).flex_none().rounded(2).bg(accent))
      .child(content);
  }

  /** A sort choice; picking the current time or id order again flips its direction. */
  sortButton(t, sort) {
    const f = this.filters, on = f.sort === sort;
    const arrow = sort === "default" ? "" : ` ${(on ? f.desc : SORT_START_DESC[sort]) ? "↓" : "↑"}`;
    const tip = sort === "default" ? "我方 → 對方，再依 priority、期限、最新往來"
      : sort === "time" ? "依最後往來時間；再按一次反轉" : "依追蹤編號；再按一次反轉";
    return button(t, `mt-sort-${sort}`, `${SORT_LABEL[sort]}${arrow}`, (cx) => {
      if (on && sort !== "default") this.setFilters({ desc: !f.desc }, cx);
      else this.setFilters({ sort, desc: SORT_START_DESC[sort] }, cx);
    }, { on, tip });
  }

  /** One next action: who, what, and its due date when it has one. */
  actionLine(t, a, now) {
    const due = dueState(a.dueOn, now);
    return h_flex().w_full().gap(6).items_start().text_size(12)
      .child(div().flex_none().text_color(t.dim).child("▸"))
      .child(div().flex_1().min_w(0).text_color(t.foreground)
        .child(`${a.owner ? `${a.owner}：` : ""}${a.action ?? ""}`))
      .when(due.state !== "none", (el) => el.child(div().flex_none().text_size(11).text_color(dueColor(t, due.state)).child(due.label)));
  }

  webLink(t, id, url) {
    return div().id(id).flex_none().px(4).text_color(t.muted).rounded(4).tooltip("在瀏覽器開啟").hover((s) => s.bg(t.selected).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.open(url, cx); }).child("↗");
  }

  // ---- detail -----------------------------------------------------------------------------

  renderDetail(t) {
    const sel = this.detail, now = today();
    const item = this.items.find((x) => x.id === sel.id);
    const d = sel.data;
    const link = itemLink(item);
    const toolbar = [
      ...(link ? [button(t, "mt-open", item?.source === "ado" ? "開啟 Work Item ↗" : "開啟 Outlook ↗", (cx) => this.open(link, cx))] : []),
    ];
    const body = [];
    if (sel.status === "loading") body.push(note(t, "載入中…"));
    if (sel.status === "error") body.push(note(t, sel.error, t.ansi1));
    if (item) body.push(...this.header(t, item, now));
    if (d) body.push(...this.facts(t, item, d));
    if (d) body.push(this.timeline(t, sel.id, d.events));
    return frame(t, {
      id: "mt", view: `detail-${sel.id}`, title: sel.id, right: item?.mail?.folder ?? item?.source ?? "", actions: [this.refreshButton(t)],
      onBack: (cx) => { this.detail = null; this.notice = null; cx.notify(); },
      toolbar, notice: this.notice, body,
    });
  }

  header(t, item, now) {
    const closed = item.status === "closed";
    const due = dueState(item.dueOn, now);
    const out = [
      h_flex().w_full().flex_wrap().gap(6).items_center()
        .child(chip(t, closed ? "已結案" : waitingLabel(item.waitingOn), closed ? t.dim : waitingColor(t, item.waitingOn)))
        .when(due.state !== "none", (el) => el.child(chip(t, `${due.label}（${item.dueOn}）`, dueColor(t, due.state))))
        .when(Boolean(item.priority), (el) => el.child(chip(t, `priority ${item.priority}`, priorityColor(t, item.priority))))
        .when(Boolean(item.nextCheckOn), (el) => el.child(chip(t, `下次檢查 ${item.nextCheckOn}`)))
        .children((item.tags ?? []).map((tag) => chip(t, `#${tag}`))),
      div().w_full().text_size(15).font_semibold().child(item.title ?? ""),
    ];
    if (item.summary) out.push(box(t, paragraph(t, item.summary)));
    if (item.dueNote) out.push(div().w_full().text_size(12).text_color(t.muted).child(`期限：${item.dueNote}`));
    if (closed && item.closed) out.push(div().w_full().text_size(12).text_color(t.muted).child(`結案 ${item.closed.on ?? ""}：${item.closed.reason ?? ""}`));
    const draft = item.mail?.pendingDraft;
    if (draft) {
      out.push(box(t, v_flex().w_full().gap(2)
        .child(div().text_size(12).font_semibold().text_color(t.ansi3).child(`草稿未寄出（${shortAt(draft.savedAt)}${draft.to ? ` → ${draft.to}` : ""}）`))
        .child(paragraph(t, draft.summary ?? "", { color: t.muted }))));
    }
    if (item.nextActions?.length) {
      out.push(section(t, `下一步（${item.nextActions.length}）`, v_flex().w_full().gap(4).children(item.nextActions.map((a) => this.actionLine(t, a, now)))));
    }
    return out;
  }

  facts(t, item, d) {
    const out = [];
    const goal = item?.goal;
    if (goal) out.push(section(t, "目標", paragraph(t, goal)));
    if (d.background) out.push(section(t, "背景", paragraph(t, d.background)));
    const people = [
      ...(item?.counterparts ?? []).map((p) => [p.name, p.role]),
      ...(d.initiator ? [[d.initiator, "發起人"]] : []),
    ];
    const rows = people.map(([name, role]) => h_flex().w_full().gap(8).text_size(12.5)
      .child(div().flex_none().font_semibold().child(name ?? ""))
      .child(div().flex_1().min_w(0).text_color(t.muted).child(role ?? "")));
    if (d.cc.length) rows.push(h_flex().w_full().gap(8).text_size(12).child(div().flex_none().text_color(t.dim).child("Cc")).child(div().flex_1().min_w(0).text_color(t.muted).child(d.cc.join("、"))));
    const dates = [d.startedOn && `開始 ${d.startedOn}`, d.joinedOn && d.joinedOn !== d.startedOn && `加入 ${d.joinedOn}`, item?.lastCheckedOn && `上次檢查 ${item.lastCheckedOn}`].filter(Boolean);
    if (dates.length) rows.push(div().w_full().text_size(12).text_color(t.dim).child(dates.join(" · ")));
    if (rows.length) out.push(section(t, "相關人員", v_flex().w_full().gap(4).children(rows)));
    return out;
  }

  /** Events newest first as a vertical timeline; one with a stored body opens it. */
  timeline(t, id, events) {
    const list = eventsNewestFirst(events);
    const entries = list.map((e, i) => {
      const color = kindColor(t, e.kind), last = i === list.length - 1, hasBody = Boolean(e.body);
      return h_flex().id(`mt-ev-${e.index}`).w_full().gap(10).items_stretch()
        .child(v_flex().w(12).flex_none().items_center()
          .child(div().mt(5).size(9).flex_none().rounded_full().bg(color))
          .when(!last, (el) => el.child(div().w(1).flex_1().bg(t.border))))
        .child(v_flex().flex_1().min_w(0).gap(3).pb(12).px(6).py(4).rounded(6)
          .when(hasBody, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.loadBody(id, e, cx)))
          .child(h_flex().w_full().gap(6).items_center().text_size(11.5)
            .child(div().flex_none().text_color(t.dim).child(shortAt(e.at)))
            .child(div().flex_none().font_semibold().text_color(t.foreground).child(e.from ?? ""))
            .child(chip(t, kindLabel(e.kind), color))
            .child(div().flex_1())
            .when(hasBody, (el) => el.child(div().flex_none().text_color(t.dim).child("原文 →"))))
          .child(div().w_full().text_size(12.5).text_color(e.kind === "auto-reply" ? t.dim : t.muted).child(e.summary ?? "")));
    });
    return section(t, `時間軸（${events.length}）`, v_flex().w_full().children(entries.length ? entries : [note(t, "沒有事件。")]));
  }

  // ---- body -------------------------------------------------------------------------------

  renderBody(t) {
    const b = this.body, e = b.event;
    const body = [];
    if (b.status === "loading") body.push(note(t, "載入中…"));
    if (b.status === "error") body.push(note(t, b.error, t.ansi1));
    if (b.meta?.length) {
      body.push(box(t, v_flex().w_full().gap(3).children(b.meta.map(([k, v]) => h_flex().w_full().gap(8).text_size(12)
        .child(div().w(76).flex_none().text_color(t.dim).child(k))
        .child(div().flex_1().min_w(0).text_color(k === "subject" ? t.foreground : t.muted).child(v))))));
    }
    if (b.text !== undefined) body.push(div().w_full().px(4).child(TextView.markdown("mt-body-text", b.text).selectable(true)));
    return frame(t, {
      id: "mt", view: `body-${b.id}-${e.index ?? e.body}`, title: `${b.id} · ${e.from ?? ""}`, right: shortAt(e.at), actions: [this.refreshButton(t)],
      onBack: (cx) => { this.body = null; cx.notify(); },
      body,
    });
  }

  // ---- settings and format ----------------------------------------------------------------

  renderSettings(t) {
    const source = this.folderSource(), stored = storedFolder();
    const example = `${modDir()}/example`;
    const body = [
      section(t, "追蹤資料夾", box(t, v_flex().w_full().gap(4)
        .child(div().w_full().text_size(12.5).text_color(this.folder ? t.foreground : t.ansi3).child(this.folder || "尚未設定"))
        .child(div().w_full().text_size(11.5).text_color(t.dim).child(
          source === "picked" ? "自行指定（存在本機，Herdr 重啟後保留）"
            : source === "layout" ? "來自 layout 區塊的 props.folder"
              : "選一個含有 index.json 的資料夾")))),
      h_flex().w_full().flex_wrap().gap(6)
        .child(button(t, "mt-pick", "選擇資料夾…", (cx) => this.choose(cx), { on: true }))
        .child(button(t, "mt-example", "使用範例資料夾", (cx) => this.setFolder(example, cx), { tip: example }))
        .when(Boolean(stored), (el) => el.child(button(t, "mt-forget", this.layoutFolder ? "改用 layout 設定" : "清除", (cx) => this.setFolder("", cx),
          { tip: this.layoutFolder || "忘記自行指定的資料夾" }))),
    ];
    if (this.folder && this.status === "error") body.push(note(t, this.error, t.ansi1));
    if (this.folder && this.status === "ok") body.push(note(t, `讀到 ${this.items.length} 個追蹤項目。`, t.ansi2));
    body.push(section(t, "資料夾格式", v_flex().w_full().gap(6)
      .child(paragraph(t, [
        "<資料夾>/",
        "  index.json              追蹤項目列表（卡片的內容）",
        "  items/<id>.json         每個項目的明細與事件時間軸",
        "  bodies/<id>/<檔名>.md   每封信的原文（事件的 body 指向這裡）",
      ].join("\n"), { color: t.muted }))
      .child(paragraph(t, "這些檔案由你自己的流程產生（例如請 Claude Code 依格式整理信件），本面板只讀不寫。欄位定義見格式說明；範例資料夾是一份可直接參考的完整樣本。", { color: t.muted }))
      .child(h_flex().gap(6).child(button(t, "mt-format", "格式說明", (cx) => this.showFormat(cx))))));
    return frame(t, {
      id: "mt", view: "settings", title: "設定",
      onBack: this.folder ? (cx) => { this.page = null; cx.notify(); } : undefined,
      notice: this.notice, body,
    });
  }

  renderFormat(t) {
    const f = this.format ?? { status: "loading" };
    const body = [];
    if (f.status === "loading") body.push(note(t, "載入中…"));
    if (f.status === "error") body.push(note(t, f.error, t.ansi1));
    if (f.text !== undefined) body.push(div().w_full().px(4).child(TextView.markdown("mt-format-text", f.text).selectable(true)));
    return frame(t, {
      id: "mt", view: "format", title: "格式說明", right: "FORMAT.md",
      onBack: (cx) => { this.page = this.folder && this.status !== "error" ? null : "settings"; cx.notify(); },
      body,
    });
  }
}
