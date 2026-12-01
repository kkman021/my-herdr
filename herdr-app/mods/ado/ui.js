// Small building blocks both panels draw with.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";

/** A square icon button for the title row and rows; clicks do not reach the row under it. */
export function iconButton(t, id, icon, tip, onClick, { size = 22, iconSize = 14, color } = {}) {
  return div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
    .text_color(color ?? t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(svg(icon).size(iconSize));
}

/** A clickable pill; `primary` fills it, `disabled` greys it out and ignores clicks. */
export function button(t, id, label, onClick, { primary = false, disabled = false } = {}) {
  return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12)
    .bg(primary && !disabled ? t.selected : t.chrome)
    .text_color(disabled ? t.dim : primary ? t.foreground : t.muted)
    .border_1().border_color(t.border)
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)))
    .child(label);
}

/**
 * The panel frame: a title row (with optional back arrow, right-side text and `actions` after it),
 * a toolbar, an optional notice line, an optional `top` area (its own scroll, at most `topMaxH`
 * high) and a body. `view` names the scroll areas, so each view keeps its own.
 */
export function frame(t, { id, view = "main", title, right, actions, onBack, toolbar, notice, top, topMaxH = 220, body }) {
  return v_flex().id(id).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
    .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .when(Boolean(onBack), (el) => el.child(div().id(`${id}-back`).w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => onBack(cx)).child("←")))
      .child(div().font_semibold().flex_none().child(title))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(right ?? ""))
      .when(Boolean(actions?.length), (el) => el.child(h_flex().flex_none().gap(2).items_center().children(actions))))
    .when(Boolean(toolbar?.length), (el) => el.child(h_flex().flex_none().flex_wrap().gap(6).px(10).py(8).border_b(1).border_color(t.border).children(toolbar)))
    .when(Boolean(notice), (el) => el.child(h_flex().flex_none().px(14).py(6).border_b(1).border_color(t.border).text_size(12).text_color(t.ansi1).child(notice)))
    .when(Boolean(top?.length), (el) => el.child(v_flex().id(`${id}-top-${view}`).flex_none().max_h(topMaxH).overflow_y_scrollbar().p(8).gap(2).border_b(1).border_color(t.border).children(top)))
    .child(v_flex().id(`${id}-body-${view}`).flex_1().min_h(0).overflow_y_scrollbar().p(8).gap(2).children(body));
}

/** Plain text kept line by line, so newlines in descriptions and comments survive. */
export function paragraph(t, value, { color } = {}) {
  return v_flex().w_full().gap(1).text_size(12.5).text_color(color ?? t.foreground)
    .children(value.split(/\r?\n/).map((line) => div().w_full().min_h(16).child(line === "" ? " " : line)));
}

export function section(t, label, content) {
  return v_flex().w_full().gap(4).pt(10).child(div().text_size(12).font_semibold().text_color(t.muted).child(label)).child(content);
}

export const note = (t, value, color) => div().px(6).py(6).text_size(12).text_color(color ?? t.dim).child(value);

/** Work item type colors from the theme, so light and dark themes both read. */
export const typeColor = (t, type) => ({ Bug: t.ansi1, "User Story": t.ansi4, "Product Backlog Item": t.ansi4, Requirement: t.ansi4, Task: t.ansi3, Epic: t.ansi5, Feature: t.ansi6 })[type] ?? t.muted;
/** Short type labels, so the title keeps the row's width. */
export const typeTag = (type) => ({ "User Story": "Story", "Product Backlog Item": "PBI" })[type] ?? (type || "?");

export function reviewColor(t, state) {
  if (state === "failed" || state === "error") return t.ansi1;
  if (state === "succeeded") return t.ansi2;
  return state === "pending" ? t.ansi3 : t.dim;
}

export const severityColor = (t, severity) => ({ Critical: t.ansi1, Warning: t.ansi3 })[severity] ?? t.muted;

export const errorText = (e) => String(e?.message ?? e);

const pad = (n) => String(n).padStart(2, "0");

/** Local HH:MM:SS. */
export const clock = (date) => [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(":");

/** An ISO timestamp (UTC) as local YYYY-MM-DD HH:MM; the input unchanged when it does not parse. */
export function localDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The terminal font for tree guides, with the fallback the Changes panel uses. */
export const monoFont = (settings) => settings.font_family ?? "JetBrains Mono";

/**
 * The frame for a repository that is not usable yet: the reason, Retry, and for a host the
 * person has not allowed yet, the button that allows it.
 */
export function setupFrame(t, { id, title, config, reloadConfig, trustHost }) {
  const toolbar = [];
  if (config.missing === "trust") {
    toolbar.push(button(t, `${id}-trust`, `Allow ${config.collectionUrl}`, (cx) => { trustHost(config.collectionUrl); reloadConfig(cx); }, { primary: true }));
  }
  toolbar.push(button(t, `${id}-retry`, "Retry", (cx) => reloadConfig(cx), { primary: config.missing !== "trust" }));
  return frame(t, { id, view: "setup", title, right: config.projectName ?? "", toolbar, body: [note(t, config.message, t.ansi3)] });
}
