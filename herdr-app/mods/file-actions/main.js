// Context menu for one file or folder, opened as a popup by my-files with props { target }.
// ↑/↓ move, Enter runs, Esc closes.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, notify, theme } from "herdr";
import { actionsFor } from "./actions.js";

export default class FileActions extends View {
  init(_props, cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  choose(action, cx) {
    const target = props()?.target;
    this.close();
    cx.spawn(async () => {
      try {
        await action.run(target);
      } catch (e) {
        notify({ title: "File action failed", body: String(e), level: "error" });
      }
    });
  }

  render(cx) {
    const t = theme();
    const target = props()?.target;
    const list = actionsFor(target);
    return v_flex()
      .id("file-actions")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (!list.length) return;
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") return this.choose(list[this.at], cx);
        else return;
        cx.notify();
      })
      .when(!list.length, (el) => el.child(h_flex().px(8).h(31).items_center().text_color(t.dim).child("No actions")))
      .children(
        list.map((action, i) =>
          h_flex()
            .id(`fa-${action.id}`)
            .h(31)
            .px(8)
            .rounded(7)
            .items_center()
            .text_color(t.foreground)
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(action, cx))
            .child(div().flex_1().truncate().child(action.label(target))),
        ),
      );
  }
}
