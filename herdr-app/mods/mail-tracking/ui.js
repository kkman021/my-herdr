// Building blocks the tracking panel draws with: frame, buttons, chips, sections.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";

/** A clickable pill; `on` marks the selected one of a group. */
export function button(t, id, label, onClick, { on = false, tip } = {}) {
  return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
    .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
    .border_1().border_color(t.border)
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .child(label);
}

/** A square text button for the title row; clicks do not reach what is under it. */
export function iconButton(t, id, glyph, tip, onClick) {
  return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
    .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .child(glyph);
}

/** A small outlined label in one color. */
export const chip = (t, label, color) => div().flex_none().h(18).px(6).flex().items_center().rounded(9)
  .border_1().border_color(color ?? t.border).text_size(11).text_color(color ?? t.muted).child(label);

/** The panel: a title row (back arrow, title, right-side text, `actions`), a toolbar, a notice line and a scrolling body. */
export function frame(t, { id, view, title, right, actions, onBack, toolbar, notice, body }) {
  return v_flex().id(id).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
    .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .when(Boolean(onBack), (el) => el.child(div().id(`${id}-back`).w(20).cursor_pointer().text_color(t.muted).hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onBack(cx)).child("←")))
      .child(div().font_semibold().flex_none().child(title))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(right ?? ""))
      .when(Boolean(actions?.length), (el) => el.child(h_flex().flex_none().gap(2).items_center().children(actions))))
    .when(Boolean(toolbar?.length), (el) => el.child(h_flex().flex_none().flex_wrap().gap(6).px(10).py(8).border_b(1).border_color(t.border).children(toolbar)))
    .when(Boolean(notice), (el) => el.child(h_flex().flex_none().px(14).py(6).border_b(1).border_color(t.border).text_size(12).text_color(t.ansi1).child(notice)))
    .child(v_flex().id(`${id}-body-${view}`).flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8).children(body));
}

/** Plain text kept line by line, so newlines survive. */
export function paragraph(t, value, { color, size = 12.5 } = {}) {
  return v_flex().w_full().gap(1).text_size(size).text_color(color ?? t.foreground)
    .children(String(value).split(/\r?\n/).map((line) => div().w_full().min_h(16).child(line === "" ? " " : line)));
}

export function section(t, label, content) {
  return v_flex().w_full().gap(6).pt(6)
    .child(div().text_size(11.5).font_semibold().text_color(t.muted).child(label))
    .child(content);
}

export const note = (t, value, color) => div().w_full().px(4).py(6).text_size(12).text_color(color ?? t.dim).child(value);

/** A box with the chrome background, for a block of text that should stand out. */
export const box = (t, child) => v_flex().w_full().p(10).gap(4).rounded(8).bg(t.chrome).border_1().border_color(t.border).child(child);

/** Colors by meaning, taken from the theme so light and dark both read. */
export const waitingColor = (t, w) => ({ me: t.ansi3, them: t.ansi4 })[w] ?? t.dim;
export const dueColor = (t, state) => ({ overdue: t.ansi1, today: t.ansi1, soon: t.ansi3 })[state] ?? t.muted;
export const priorityColor = (t, p) => ({ high: t.ansi1, medium: t.ansi3, low: t.muted })[p] ?? t.muted;
export const kindColor = (t, kind) => ({ sent: t.ansi2, received: t.ansi4, "auto-reply": t.dim, note: t.ansi5 })[kind] ?? t.muted;

export const errorText = (e) => String(e?.message ?? e);
