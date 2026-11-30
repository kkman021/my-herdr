// Side effects the panels trigger: the browser, and Claude Go in a new Claude Code tab.
import { run } from "herdr";

/** Opens an http(s) URL with the system's handler; cx.open_url refuses anything else (throws). */
export function openUrl(cx, url) {
  cx.open_url(url);
}

// Same wording as the ado-tasks plugin's Claude Go, so its skills receive what they expect.
export const taskGoPrompt = (task) =>
  `使用 ado-tasks:claude-go skill 處理 Azure DevOps ${task.type || "Work Item"} #${task.id}「${task.title}」(${task.url})`;

export const pullRequestGoPrompt = (pr) =>
  `使用 ado-tasks:claude-go-pr skill 處理 Azure DevOps Pull Request !${pr.id}「${pr.title}」(repo ${pr.repo}, ${pr.source} → ${pr.target}, ${pr.url})`;

/**
 * Starts Claude Code in a new tab of the shown space, in the repository's top folder, with the
 * prompt as its first message. focus false: the tab goes last in the space and the person stays
 * where they are. run() returns null, so there is no terminal id to report.
 */
export function openGoTab({ root, name, prompt }) {
  run("tab.new", { name, folder: root, argv: ["claude"], task: prompt, focus: false });
}
