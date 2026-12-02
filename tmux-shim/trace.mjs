import { appendFileSync } from "node:fs";

/**
 * Optional call trace: set HC_TMUX_LOG to a file path.
 * @param {string[]} argv
 * @param {number} exitCode
 * @param {number} startedMs
 * @param {string} [note]
 */
export function trace(argv, exitCode, startedMs, note = "") {
  const file = process.env.HC_TMUX_LOG?.trim();
  if (!file) return;
  try {
    appendFileSync(
      file,
      `${new Date().toISOString()} exit=${exitCode} ms=${Date.now() - startedMs}${note ? ` note=${JSON.stringify(note)}` : ""} ${JSON.stringify(argv)}\n`,
    );
  } catch {
    // tracing must never change the command outcome
  }
}
