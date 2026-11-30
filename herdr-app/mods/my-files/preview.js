// One file shown in the Files panel: read it, show it (Markdown rendered or as source), let a
// local file be edited and saved. The Files view owns one of these at a time.
import { div } from "gpui-kit";
import { h_flex, Editor, EditorState, TextView } from "gpui-base";
import { readTextFile, writeTextFile, notify } from "herdr";
import { MOST, isMarkdown, readonlyReason, shown, lineEnding, toDisk, isDirty } from "./edit.js";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html", markdown: "md", mdx: "md" };

export class FilePreview {
  // root/path: the panel's folder and the file under it ("/"-separated). on: remote machine or null.
  // draft: { text, base } kept from an earlier visit with unsaved changes, or null.
  constructor({ root, on, path, draft }) {
    this.root = root; this.on = on; this.path = path; this.draft = draft ?? null;
    this.full = `${root}/${path}`;
    this.markdown = isMarkdown(path);
    this.mode = this.markdown ? "rendered" : "source";
    this.state = null; this.error = null; this.readonly = null;
    this.base = null; this.eol = "\n"; this.value = "";
    this.dirty = false; this.saving = false;
    this.conflict = null; // { disk }: the file changed on disk under unsaved edits.
  }

  // Unsaved edits, shown or still waiting to be shown (a draft not yet loaded, or one that
  // could not be shown because the file is now binary or too large).
  get unsaved() {
    return this.dirty || (!this.state && Boolean(this.draft));
  }

  release() {
    this.state?.release();
    this.state = null;
  }

  // Reads the file. alive(): whether this preview is still the one shown.
  load(cx, theme, alive) {
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(this.full, { on: this.on });
        if (!alive()) return;
        const draft = this.draft;
        if (text === null) {
          if (!draft) { this.error = "This file is no longer available"; return; }
          // The file went away under unsaved edits: show them; Save makes the file again.
          this.readonly = this.on ? readonlyReason({ on: this.on, text: draft.text }) : null;
          this.base = null; this.eol = lineEnding(draft.base ?? draft.text);
          this.create(draft.text, theme);
          this.draft = null;
          notify({ title: "檔案已不存在", body: `${this.path}：保留未儲存的內容，儲存會重新建立檔案`, level: "warning" });
          return;
        }
        if (text.includes("\0")) { this.error = "Binary file · no text preview"; return; }
        this.readonly = readonlyReason({ on: this.on, text });
        this.eol = lineEnding(text);
        const restore = !this.readonly ? draft : null;
        if (draft && !restore) { this.error = `${this.readonly}，未儲存的內容無法在此顯示`; return; }
        this.base = restore ? restore.base : text;
        if (restore && text !== restore.base) this.conflict = { disk: text };
        this.create(restore ? restore.text : shown(text), theme);
        this.draft = null;
      } catch { if (alive()) this.error = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  create(value, t) {
    this.release();
    const ext = this.path.includes(".") ? this.path.split(".").pop().toLowerCase() : "txt";
    this.state = EditorState.new({ language: LANG[ext] ?? ext, readonly: Boolean(this.readonly), value,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
    this.value = value;
    this.track();
    this.state.on("change", (_e, cx) => { this.track(); cx.notify(); });
  }

  track() {
    if (!this.state) return;
    this.value = this.state.value();
    this.dirty = !this.readonly && isDirty(this.value, this.base);
  }

  // What to keep when the panel moves to another folder with unsaved changes.
  keep() {
    if (this.dirty) return { text: this.value, base: this.base };
    return this.state ? null : this.draft;
  }

  // Saves. expected: what the file must still be (the read text, or the disk text to overwrite).
  save(cx, expected = this.base) {
    if (!this.state || this.readonly || this.saving || (!this.dirty && expected === this.base)) return;
    // A cut file is never written back (readonly covers it; this is the backstop).
    if ((this.base?.length ?? 0) > MOST || (typeof expected === "string" && expected.length > MOST)) return;
    const text = toDisk(this.state.value(), this.eol);
    this.saving = true;
    cx.spawn(async cx => {
      try {
        await writeTextFile(this.full, text, expected);
        this.base = text; this.conflict = null;
        this.track();
      } catch (e) {
        const disk = await readTextFile(this.full, { on: this.on }).catch(() => undefined);
        if (typeof disk === "string" && disk !== this.base) this.conflict = { disk };
        else if (disk === null) { this.base = null; this.track(); notify({ title: "檔案已被刪除", body: this.path, level: "warning" }); }
        else notify({ title: `無法儲存 ${this.path}`, body: String(e?.message ?? e), level: "error" });
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  // Throws away the edits and shows the file as it is on disk now.
  reload(disk, t) {
    if (this.saving || typeof disk !== "string") return;
    this.conflict = null;
    if (disk.includes("\0")) { this.release(); this.dirty = false; this.error = "Binary file · no text preview"; return; }
    this.readonly = readonlyReason({ on: this.on, text: disk });
    this.base = disk; this.eol = lineEnding(disk);
    this.create(shown(disk), t);
  }

  // Header controls: the Markdown toggle and Save.
  controls(t) {
    const button = (id, label, on, act) => div().id(id).px(8).h(24).flex_none().flex().items_center().rounded(6).cursor_pointer()
      .text_size(12).border_1().border_color(t.border).text_color(on ? t.foreground : t.muted).bg(on ? t.selected : t.background)
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => { act(cx); cx.notify(); }).child(label);
    const out = [];
    if (this.markdown && this.state) {
      out.push(this.mode === "rendered"
        ? button("files-md-source", "原始碼", false, () => { this.mode = "source"; })
        : button("files-md-rendered", "預覽", false, () => { this.mode = "rendered"; }));
    }
    if (this.state && this.readonly) out.push(div().flex_none().text_size(11).text_color(t.dim).child("唯讀"));
    else if (this.state && (this.dirty || this.saving)) out.push(button("files-save", this.saving ? "儲存中…" : "儲存", true, cx => this.save(cx)));
    return out;
  }

  // The bar shown when the file changed on disk under unsaved edits.
  conflictBar(t) {
    const disk = this.conflict?.disk;
    if (typeof disk !== "string") return null;
    const act = (id, label, fn) => div().id(id).px(8).h(22).flex().items_center().rounded(6).cursor_pointer().border_1().border_color(t.border)
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => { fn(cx); cx.notify(); }).child(label);
    return h_flex().flex_none().px(12).py(6).gap(8).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(div().flex_1().min_w(0).text_color(t.ansi3).child(this.saving ? "儲存中…" : "檔案已在外部變更"))
      .when(!this.saving, el => el
        .child(act("files-conflict-reload", "重新載入", () => this.reload(disk, t)))
        .child(act("files-conflict-overwrite", "覆寫", cx => this.save(cx, disk))));
  }

  body(t, font) {
    if (!this.state) return div().p(12).text_color(t.dim).child(this.error || "Loading file…");
    if (this.markdown && this.mode === "rendered") {
      return div().id("files-md").flex_1().min_h(0).overflow_y_scrollbar().px(14).py(10)
        .child(TextView.markdown("files-md-text", this.value).selectable(true));
    }
    return Editor.new(this.state).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0);
  }
}
