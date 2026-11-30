// The Work Items panel: the hierarchy of the repository's work items, filters, and one item's details.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { settings } from "herdr";
import { createClient } from "./client.js";
import { ANY_OWNER, ME, assigneesOf, buildTree } from "./model.js";
import { openUrl, taskGoPrompt } from "./actions.js";
import { ClaudeGo } from "./go.js";
import { SetupForm } from "./setup-form.js";
import { button, frame, note, paragraph, section, typeColor, typeTag, errorText, clock, localDateTime, monoFont } from "./ui.js";

const DEFAULT_FILTERS = { owner: ME, includeClosed: false, iteration: "" };

function loadFilters(key) {
  try { return { ...DEFAULT_FILTERS, ...JSON.parse(localStorage.getItem(key) ?? "{}") }; }
  catch { return { ...DEFAULT_FILTERS }; }
}
function saveFilters(key, filters) {
  try { localStorage.setItem(key, JSON.stringify(filters)); } catch { /* per-viewer convenience only */ }
}

const ownerLabel = (owner) => (owner === ME ? "Me" : owner === ANY_OWNER ? "Everyone" : owner);

export class WorkItemsPanel {
  constructor(host) {
    this.host = host; // { reloadConfig(cx) }
    this.go = new ClaudeGo();
    this.setup = new SetupForm(host);
    this.config = null;
    this.client = null;
    this.gen = 0; // bumped by every list load and every attach; a result from an older one is dropped
  }

  /** A new repository (or the same one after a config change): start over. */
  attach(config, cx) {
    this.gen++;
    this.config = config;
    this.client = config.missing ? null : createClient(config);
    this.filterKey = `ado.workitems.filters:${config.collectionUrl}/${config.projectName}`;
    this.filters = loadFilters(this.filterKey);
    this.tasks = []; this.ancestors = []; this.iterations = [];
    this.status = "idle"; this.error = null; this.notice = null; this.picker = null; this.selected = null; this.fetchedAt = null;
    this.go.reset(); this.setup.reset();
    if (!this.client) return;
    this.refresh(cx);
    const client = this.client;
    cx.spawn(async (cx) => {
      const iterations = await client.listIterations();
      if (this.client === client) { this.iterations = iterations; cx.notify(); }
    });
  }

  /** Reloads the list; after a failure it re-reads the config first (a rotated PAT, a fixed file). */
  refreshOrReload(cx) {
    if (this.status === "error") this.host.reloadConfig(cx);
    else this.refresh(cx);
  }

  refresh(cx, change = {}) {
    if (!this.client) return;
    this.filters = { ...this.filters, ...change };
    saveFilters(this.filterKey, this.filters);
    const gen = ++this.gen, client = this.client, filters = this.filters;
    const current = () => gen === this.gen && client === this.client;
    this.status = "loading"; this.error = null; this.picker = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { tasks, ancestors } = await client.listTasks(filters);
        if (!current()) return;
        this.tasks = tasks; this.ancestors = ancestors; this.status = "ok"; this.fetchedAt = new Date();
      } catch (e) {
        if (!current()) return;
        this.status = "error"; this.error = errorText(e);
      }
      cx.notify();
    });
  }

  openDetail(id, cx) {
    const client = this.client;
    const selected = { id, status: "loading" };
    this.selected = selected; this.go.reset();
    cx.notify();
    cx.spawn(async (cx) => {
      let next;
      try { next = { id, status: "ok", detail: await client.getTask(id) }; }
      catch (e) { next = { id, status: "error", error: errorText(e) }; }
      if (this.selected !== selected || this.client !== client) return;
      this.selected = next;
      cx.notify();
    });
  }

  open(url, cx) {
    try { openUrl(cx, url); this.notice = null; }
    catch (e) { this.notice = `Cannot open ${url}: ${errorText(e)}`; }
    cx.notify();
  }

  render(t, cx) {
    if (!this.config) return frame(t, { id: "ado-wi", title: "Work Items", body: [note(t, "Loading…")] });
    if (this.config.missing) return this.setup.render(t, { id: "ado-wi", title: "Work Items", config: this.config });
    if (this.picker) return this.renderPicker(t);
    if (this.selected) return this.renderDetail(t);
    return this.renderList(t);
  }

  renderList(t) {
    const f = this.filters, loading = this.status === "loading";
    const toolbar = [
      button(t, "ado-wi-refresh", loading ? "Loading…" : "Refresh", (cx) => this.refreshOrReload(cx), { primary: true }),
      button(t, "ado-wi-owner", `Owner: ${ownerLabel(f.owner)}`, (cx) => { this.picker = "owner"; cx.notify(); }),
      button(t, "ado-wi-iteration", `Iteration: ${f.iteration === "" ? "All" : f.iteration.split("\\").pop()}`, (cx) => { this.picker = "iteration"; cx.notify(); }),
      button(t, "ado-wi-closed", f.includeClosed ? "Open only" : "Include closed", (cx) => this.refresh(cx, { includeClosed: !f.includeClosed })),
    ];
    const body = [];
    if (this.error) body.push(note(t, this.error, t.ansi1));
    const lines = buildTree(this.tasks, this.ancestors);
    if (this.status === "ok" && lines.length === 0) body.push(note(t, "No work items match this filter."));
    if (loading && lines.length === 0) body.push(note(t, "Loading work items…"));
    const mono = monoFont(settings());
    for (const line of lines) body.push(this.row(t, line, mono));
    if (this.fetchedAt) body.push(note(t, `${this.tasks.length} items · updated ${clock(this.fetchedAt)} · click a row for details, ↗ opens the browser`));
    return frame(t, { id: "ado-wi", view: "list", title: "Work Items", right: this.config.projectName, toolbar, notice: this.notice, body });
  }

  row(t, line, mono) {
    const { row, isContext, prefix } = line;
    return h_flex().id(`ado-wi-row-${row.id}`).h(26).flex_none().px(6).gap(6).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.openDetail(row.id, cx))
      .when(prefix !== "", (el) => el.child(div().flex_none().text_color(t.dim).font_family(mono).child(prefix)))
      .child(div().flex_none().text_size(11).font_semibold().text_color(isContext ? t.dim : typeColor(t, row.type)).child(typeTag(row.type)))
      .child(div().flex_none().text_size(12).text_color(t.dim).child(`#${row.id}`))
      .child(div().flex_1().min_w(0).truncate().text_color(isContext ? t.dim : t.foreground).child(row.title))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(row.state))
      .child(div().id(`ado-wi-web-${row.id}`).flex_none().px(4).text_color(t.muted).rounded(4).hover((s) => s.bg(t.selected))
        .on_click((_e, cx) => { cx.stop_propagation(); this.open(row.url, cx); }).child("↗"));
  }

  renderPicker(t) {
    const isOwner = this.picker === "owner", f = this.filters;
    let choices;
    if (isOwner) {
      choices = [{ value: ME, label: "Me (@Me)" }, { value: ANY_OWNER, label: "Everyone" }, ...assigneesOf([...this.tasks, ...this.ancestors]).map((n) => ({ value: n, label: n }))];
      if (!choices.some((c) => c.value === f.owner)) choices.push({ value: f.owner, label: f.owner });
    } else {
      choices = [{ value: "", label: "All iterations" }, ...this.iterations.map((o) => ({ value: o.path, label: o.isCurrent ? `${o.label} (current)` : o.label }))];
      if (f.iteration !== "" && !choices.some((c) => c.value === f.iteration)) choices.push({ value: f.iteration, label: f.iteration });
    }
    const current = isOwner ? f.owner : f.iteration;
    const body = choices.map((c, i) => h_flex().id(`ado-wi-pick-${i}`).h(26).flex_none().px(8).gap(6).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).when(c.value === current, (el) => el.bg(t.selected))
      .on_click((_e, cx) => this.refresh(cx, isOwner ? { owner: c.value } : { iteration: c.value }))
      .child(div().flex_1().min_w(0).truncate().child(c.label)));
    if (!isOwner && this.iterations.length === 0) body.push(note(t, "No iterations loaded (the PAT may lack access)."));
    return frame(t, {
      id: "ado-wi", view: `pick-${this.picker}`, title: isOwner ? "Owner" : "Iteration", right: this.config.projectName,
      onBack: (cx) => { this.picker = null; cx.notify(); },
      body,
    });
  }

  renderDetail(t) {
    const sel = this.selected;
    const d = sel.status === "ok" ? sel.detail : null;
    const row = d ?? [...this.tasks, ...this.ancestors].find((r) => r.id === sel.id);
    const job = row ? { root: this.config.root, name: `#${row.id} ${typeTag(row.type)}`, prompt: taskGoPrompt(row) } : null;
    const toolbar = [
      ...(job ? this.go.buttons(t, "ado-wi", job) : []),
      button(t, "ado-wi-reload", "Reload", (cx) => this.openDetail(sel.id, cx)),
      ...(row?.url ? [button(t, "ado-wi-open", "Open ↗", (cx) => this.open(row.url, cx))] : []),
    ];
    const body = [];
    const goStatus = this.go.status(t);
    if (goStatus) body.push(goStatus);
    if (sel.status === "loading") body.push(note(t, "Loading…"));
    if (sel.status === "error") body.push(note(t, sel.error, t.ansi1));
    if (row) {
      body.push(h_flex().gap(8).items_center().pt(4)
        .child(div().text_size(12).font_semibold().text_color(typeColor(t, row.type)).child(row.type || "?"))
        .child(div().text_size(12).text_color(t.dim).child(`${row.state}${row.assignedTo ? ` · ${row.assignedTo}` : ""}`)));
      body.push(div().w_full().pt(2).text_size(14).font_semibold().child(row.title));
    }
    if (d) {
      const meta = [
        d.areaPath && `Area: ${d.areaPath}`,
        d.iterationPath && `Iteration: ${d.iterationPath}`,
        d.tags && `Tags: ${d.tags}`,
        d.createdBy && `Created by: ${d.createdBy}`,
        d.parentId !== undefined && `Parent: #${d.parentId}`,
        d.childIds.length > 0 && `Children: ${d.childIds.map((id) => `#${id}`).join(", ")}`,
      ].filter(Boolean);
      body.push(paragraph(t, meta.join("\n"), { color: t.muted }));
      if (d.description) body.push(section(t, "Description", paragraph(t, d.description)));
      if (d.acceptanceCriteria) body.push(section(t, "Acceptance criteria", paragraph(t, d.acceptanceCriteria)));
      if (d.reproSteps) body.push(section(t, "Repro steps", paragraph(t, d.reproSteps)));
      body.push(section(t, `Comments (${d.comments.length})`, v_flex().w_full().gap(8).children(
        d.comments.length === 0 ? [note(t, "No comments.")] : d.comments.map((c) => v_flex().w_full().gap(2)
          .child(div().text_size(11.5).text_color(t.dim).child(`${c.by} · ${localDateTime(c.date)}`))
          .child(paragraph(t, c.text))),
      )));
    }
    return frame(t, {
      id: "ado-wi", view: `detail-${sel.id}`, title: `#${sel.id}`, right: this.config.projectName,
      onBack: (cx) => { this.selected = null; this.notice = null; this.go.reset(); cx.notify(); },
      toolbar, notice: this.notice, body,
    });
  }
}
