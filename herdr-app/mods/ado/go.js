// Claude Go: one click starts Claude Code in a new tab of the shown space, in the repository's
// top folder, with the skill prompt as its first message (focus stays where it is).
import { h_flex } from "gpui-base";
import { openGoTab } from "./actions.js";
import { button, errorText } from "./ui.js";

export class ClaudeGo {
  constructor() { this.reset(); }

  /** Back to the plain button; call when the item changes. */
  reset() { this.message = null; this.failed = false; }

  /** job: { root, name, prompt }. */
  open(job, cx) {
    try {
      openGoTab(job);
      this.message = `Opened tab "${job.name}" in ${job.root} (last tab of this space).`; this.failed = false;
    } catch (e) {
      this.message = `No tab opened: ${errorText(e)}`; this.failed = true;
    }
    cx.notify();
  }

  /** Toolbar buttons; job: { root, name, prompt }. */
  buttons(t, idPrefix, job) {
    return [button(t, `${idPrefix}-go`, "Claude Go", (cx) => this.open(job, cx), { primary: true })];
  }

  /** The result line under the toolbar, or null. */
  status(t) {
    if (!this.message) return null;
    return h_flex().px(2).pb(4).text_size(11.5).text_color(this.failed ? t.ansi1 : t.ansi2).child(this.message);
  }
}
