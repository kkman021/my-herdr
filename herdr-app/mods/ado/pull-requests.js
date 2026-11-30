// The Pull Requests panel: the project's active PRs by repository with the Claude Code Review
// verdict, and one PR's review (summary and findings).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { settings } from "herdr";
import { createClient } from "./client.js";
import { FIXED_STATUS, MAX_PULL_REQUESTS, buildPullRequestLines, isReviewStale, nonZeroCounts, reviewLabel, summaryLead } from "./model.js";
import { openUrl, pullRequestGoPrompt } from "./actions.js";
import { ClaudeGo } from "./go.js";
import { SetupForm } from "./setup-form.js";
import { button, frame, note, paragraph, section, reviewColor, severityColor, errorText, clock, monoFont } from "./ui.js";

export class PullRequestsPanel {
  constructor(host) {
    this.host = host; // { reloadConfig(cx) }
    this.go = new ClaudeGo();
    this.setup = new SetupForm(host);
    this.config = null;
    this.client = null;
    this.gen = 0; // bumped by every list load and every attach; a result from an older one is dropped
  }

  attach(config, cx) {
    this.gen++;
    this.config = config;
    this.client = config.missing ? null : createClient(config);
    this.rows = []; this.status = "idle"; this.error = null; this.notice = null; this.selected = null; this.fetchedAt = null;
    this.go.reset(); this.setup.reset();
    if (this.client) this.refresh(cx);
  }

  /** Reloads the list; after a failure it re-reads the config first (a rotated PAT, a fixed file). */
  refreshOrReload(cx) {
    if (this.status === "error") this.host.reloadConfig(cx);
    else this.refresh(cx);
  }

  refresh(cx) {
    if (!this.client) return;
    const gen = ++this.gen, client = this.client;
    const current = () => gen === this.gen && client === this.client;
    this.status = "loading"; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const rows = await client.listPullRequests();
        if (!current()) return;
        this.rows = rows; this.status = "ok"; this.fetchedAt = new Date();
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
      try { next = { id, status: "ok", detail: await client.getPullRequest(id) }; }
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
    if (!this.config) return frame(t, { id: "ado-pr", title: "Pull Requests", body: [note(t, "Loading…")] });
    if (this.config.missing) return this.setup.render(t, { id: "ado-pr", title: "Pull Requests", config: this.config });
    return this.selected ? this.renderDetail(t) : this.renderList(t);
  }

  renderList(t) {
    const toolbar = [button(t, "ado-pr-refresh", this.status === "loading" ? "Loading…" : "Refresh", (cx) => this.refreshOrReload(cx), { primary: true })];
    const body = [];
    if (this.error) body.push(note(t, this.error, t.ansi1));
    if (this.status === "ok" && this.rows.length === 0) body.push(note(t, "No active pull requests."));
    if (this.status === "loading" && this.rows.length === 0) body.push(note(t, "Loading pull requests…"));
    const mono = monoFont(settings());
    for (const line of buildPullRequestLines(this.rows)) {
      if (line.kind === "repo") {
        body.push(div().pt(6).px(6).text_size(12).font_semibold().text_color(t.muted).child(`${line.repo} (${line.count})`));
        continue;
      }
      const row = line.row;
      body.push(h_flex().id(`ado-pr-row-${row.id}`).h(26).flex_none().px(6).gap(6).items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.openDetail(row.id, cx))
        .child(div().flex_none().text_color(t.dim).font_family(mono).child(line.prefix))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(`!${row.id}`))
        .child(div().flex_none().text_size(11).font_semibold().text_color(reviewColor(t, row.review?.state)).child(reviewLabel(row)))
        .child(div().flex_1().min_w(0).truncate().text_color(row.isDraft ? t.dim : t.foreground).child(row.isDraft ? `[Draft] ${row.title}` : row.title))
        .child(div().id(`ado-pr-web-${row.id}`).flex_none().px(4).text_color(t.muted).rounded(4).hover((s) => s.bg(t.selected))
          .on_click((_e, cx) => { cx.stop_propagation(); this.open(row.url, cx); }).child("↗")));
    }
    if (this.fetchedAt) {
      const more = this.rows.length >= MAX_PULL_REQUESTS ? "+" : "";
      body.push(note(t, `${this.rows.length}${more} active · updated ${clock(this.fetchedAt)} · click a row for the review, ↗ opens the browser`));
    }
    return frame(t, { id: "ado-pr", view: "list", title: "Pull Requests", right: this.config.projectName, toolbar, notice: this.notice, body });
  }

  renderDetail(t) {
    const sel = this.selected;
    const d = sel.status === "ok" ? sel.detail : null;
    const row = d ?? this.rows.find((r) => r.id === sel.id);
    const review = d?.review ?? row?.review;
    const job = row ? { root: this.config.root, name: `!${row.id} PR`, prompt: pullRequestGoPrompt(row) } : null;
    const toolbar = [
      ...(job ? this.go.buttons(t, "ado-pr", job) : []),
      button(t, "ado-pr-reload", "Reload", (cx) => this.openDetail(sel.id, cx)),
      ...(row?.url ? [button(t, "ado-pr-open", "PR ↗", (cx) => this.open(row.url, cx))] : []),
      ...(review?.reportUrl ? [button(t, "ado-pr-build", "Build ↗", (cx) => this.open(review.reportUrl, cx))] : []),
    ];
    const body = [];
    const goStatus = this.go.status(t);
    if (goStatus) body.push(goStatus);
    if (sel.status === "loading") body.push(note(t, "Loading…"));
    if (sel.status === "error") body.push(note(t, sel.error, t.ansi1));
    if (row) {
      body.push(div().w_full().pt(4).text_size(14).font_semibold().child(row.isDraft ? `[Draft] ${row.title}` : row.title));
      body.push(paragraph(t, `${row.repo} · ${row.source} → ${row.target}${row.createdBy ? ` · ${row.createdBy}` : ""}`, { color: t.muted }));
      body.push(h_flex().gap(8).items_center().pt(4)
        .child(div().text_size(12).font_semibold().text_color(reviewColor(t, review?.state)).child(reviewLabel({ review, reviewError: row.reviewError })))
        .when(Boolean(review?.counts), (el) => el.child(div().text_size(12).text_color(t.dim).child(nonZeroCounts(review.counts) || "no findings"))));
    }
    if (d) {
      if (isReviewStale(d)) body.push(note(t, `Review ran on iteration ${d.review.iterationId}; the PR is at ${d.latestIterationId}. Later pushes are unreviewed.`, t.ansi3));
      if (d.workItemIds.length) body.push(paragraph(t, `Work items: ${d.workItemIds.map((id) => `#${id}`).join(", ")}`, { color: t.muted }));
      const lead = summaryLead(d.summary);
      if (lead) body.push(section(t, "Review summary", paragraph(t, lead)));
      const open = d.findings.filter((f) => f.status !== FIXED_STATUS), fixed = d.findings.filter((f) => f.status === FIXED_STATUS);
      body.push(section(t, `Findings (${d.findings.length})`, v_flex().w_full().gap(8).children([
        ...(d.findings.length === 0 ? [note(t, "No findings.")] : []),
        ...open.map((f) => this.finding(t, f)),
        ...(fixed.length ? [div().pt(4).text_size(11.5).text_color(t.dim).child(`Fixed (${fixed.length})`)] : []),
        ...fixed.map((f) => this.finding(t, f)),
      ])));
      if (d.description) body.push(section(t, "Description", paragraph(t, d.description)));
    }
    return frame(t, {
      id: "ado-pr", view: `detail-${sel.id}`, title: `!${sel.id}`, right: this.config.projectName,
      onBack: (cx) => { this.selected = null; this.notice = null; this.go.reset(); cx.notify(); },
      toolbar, notice: this.notice, body,
    });
  }

  finding(t, f) {
    const where = f.filePath ? `${f.filePath}${f.line !== undefined ? `:${f.line}` : ""}` : "";
    return v_flex().id(`ado-pr-finding-${f.threadId}`).w_full().gap(2).px(6).py(4).rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.open(f.url, cx))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_none().text_size(11).font_semibold().text_color(severityColor(t, f.severity)).child(f.severity || "?"))
        .child(div().flex_1().min_w(0).truncate().text_color(f.status === FIXED_STATUS ? t.dim : t.foreground).child(f.title))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(f.status)))
      .when(Boolean(where || f.rule), (el) => el.child(div().text_size(11).text_color(t.dim).truncate().child([f.rule, where].filter(Boolean).join(" · "))));
  }
}
