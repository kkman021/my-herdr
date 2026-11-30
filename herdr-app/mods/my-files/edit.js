// Pure rules for the preview: which files render as Markdown, which can be edited, and how the
// editor's text goes back to disk. No herdr or gpui-kit imports, so `node --test` covers it.

export const MOST = 400000; // Longer files are shown cut, and a cut file is never saved.
const MARKDOWN = new Set(["md", "markdown", "mdx"]);

export const extensionOf = (path) => {
  const name = path.split("/").pop() ?? "";
  const at = name.lastIndexOf(".");
  return at > 0 ? name.slice(at + 1).toLowerCase() : "";
};

export const isMarkdown = (path) => MARKDOWN.has(extensionOf(path));

// Why the file can't be edited, or null. `on`: a remote machine (writeTextFile is this computer only).
export function readonlyReason({ on, text }) {
  if (on) return "遠端檔案僅供預覽";
  if (text.length > MOST) return "檔案過大，僅顯示前 400,000 字元";
  return null;
}

// The text the editor starts with.
export const shown = (text) => (text.length > MOST ? text.slice(0, MOST) + "\n… (file truncated)" : text);

// The file's line ending, kept on save: the editor may hand back "\n" only.
export const lineEnding = (text) => (/\r\n/.test(text) ? "\r\n" : "\n");

export function toDisk(value, eol) {
  const lf = value.replace(/\r\n/g, "\n");
  return eol === "\r\n" ? lf.replace(/\n/g, "\r\n") : lf;
}

// Whether the editor's value differs from the file, line endings aside: a file with mixed endings
// is not dirty just for being opened. base null: the file is gone.
const lf = (text) => text.replace(/\r\n/g, "\n");
export const isDirty = (value, base) => base === null || lf(value) !== lf(base);
