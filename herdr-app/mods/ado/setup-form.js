// The setup steps a panel shows while its repository is not usable: the project URL form, the PAT
// form, or (for other gaps) the reason with Retry / Allow. The writes live in setup.js.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { saveProjectUrl, savePat, setupRoot } from "./setup.js";
import { trustOf, trustHost } from "./trust.js";
import { CONFIG_PATH, LOCAL_SETTINGS_PATH } from "./config.js";
import { button, frame, note, setupFrame, errorText } from "./ui.js";

export class SetupForm {
  /** Create in the panel's init: the input states are native and live as long as the panel. */
  constructor(host) {
    this.host = host; // { reloadConfig(cx) }
    this.url = InputState.new({ placeholder: "https://dev.azure.com/{organization}/{project}" });
    this.pat = InputState.new({ placeholder: "Personal access token (Work Items Read; Code Read for PRs)" });
    this.pat.set_masked(true);
    this.url.on("submit", (_e, cx) => this.saveUrl(cx));
    this.pat.on("submit", (_e, cx) => this.savePat(cx));
    this.reset();
  }

  /** A different repository: forget the last result (the typed URL stays; the PAT field is cleared). */
  reset() {
    this.config = null; this.busy = false; this.error = null; this.done = null;
    this.pat.set_value("");
  }

  saveUrl(cx) {
    const config = this.config;
    if (this.busy || config?.missing !== "config") return;
    // A broken .claude/ado.json is rewritten where it is; a new one goes to the repository's top folder.
    const typed = this.url.value();
    this.run(cx, async () => saveProjectUrl(config.found ? config.root : await setupRoot(config.root), typed));
  }

  savePat(cx) {
    const config = this.config;
    if (this.busy || config?.missing !== "pat") return;
    const typed = this.pat.value();
    this.run(cx, async () => {
      const report = await savePat(config, typed);
      this.pat.set_value("");
      return report;
    });
  }

  run(cx, work) {
    this.busy = true; this.error = null; this.done = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { this.done = await work(); }
      catch (e) { this.error = errorText(e); }
      this.busy = false;
      cx.notify();
      // The panels re-read their config on the shared version change setup.js announced.
    });
  }

  field(t, id, state) {
    return div().id(id).w_full().h(32).px(10).flex().items_center().rounded(8).border_1().border_color(t.border).bg(t.background)
      .cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Input.new(state).w_full().h_full().text_size(12.5).text_color(t.foreground));
  }

  render(t, { id, title, config }) {
    this.config = config;
    if (config.missing !== "config" && config.missing !== "pat") {
      return setupFrame(t, { id, title, config, reloadConfig: this.host.reloadConfig, trustHost });
    }
    const retry = button(t, `${id}-retry`, "Retry", (cx) => this.host.reloadConfig(cx));
    const status = [];
    if (this.busy) status.push(note(t, "Working…"));
    if (this.error) status.push(note(t, this.error, t.ansi1));
    if (this.done) status.push(note(t, this.done, t.ansi2));

    if (config.on) {
      return frame(t, { id, view: "setup", title, toolbar: [retry], body: [note(t, `${config.message}\nSetup from the panel writes on this computer only; run /ado-tasks in Claude Code on ${config.on}.`, t.ansi3)] });
    }

    if (config.missing === "config") {
      return frame(t, {
        id, view: "setup-config", title, toolbar: [retry],
        body: [
          note(t, config.message, t.ansi3),
          v_flex().w_full().gap(6).pt(6)
            .child(div().text_size(12).font_semibold().text_color(t.muted).child("Step 1 of 2 · Azure DevOps project URL"))
            .child(this.field(t, `${id}-url`, this.url))
            .child(div().text_size(11.5).text_color(t.dim).child(`Writes ${CONFIG_PATH} at the repository's top folder and adds ${LOCAL_SETTINGS_PATH} to .gitignore.`))
            .child(h_flex().gap(6).child(button(t, `${id}-save-url`, "Save", (cx) => this.saveUrl(cx), { primary: true, disabled: this.busy }))),
          ...status,
        ],
      });
    }

    // missing === "pat": the PAT only goes to a host the person trusts, and is checked before it is saved.
    const trust = trustOf(config.collectionUrl);
    const body = [
      note(t, config.message, t.ansi3),
      v_flex().w_full().gap(4).pt(6)
        .child(div().text_size(12).font_semibold().text_color(t.muted).child(`Step 2 of 2 · PAT for ${config.projectName}`))
        .child(div().text_size(11.5).text_color(t.dim).child(`${config.collectionUrl} · saved as ${config.patEnv} in ${LOCAL_SETTINGS_PATH} (git-ignored)`)),
    ];
    if (trust === "refused") {
      body.push(note(t, `${config.collectionUrl} is not https; the panel does not send a PAT over plain http.`, t.ansi1));
    } else if (trust === "ask") {
      body.push(h_flex().gap(6).pt(4).child(button(t, `${id}-allow`, `Allow sending the PAT to ${config.collectionUrl}`, (cx) => { trustHost(config.collectionUrl); cx.notify(); }, { primary: true })));
    } else {
      body.push(v_flex().w_full().gap(6).pt(4)
        .child(this.field(t, `${id}-pat`, this.pat))
        .child(h_flex().gap(6).child(button(t, `${id}-save-pat`, "Check and save", (cx) => this.savePat(cx), { primary: true, disabled: this.busy }))));
    }
    body.push(...status);
    return frame(t, { id, view: "setup-pat", title, right: config.projectName, toolbar: [retry], body });
  }
}
