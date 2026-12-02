/** Marks every terminal this shim creates. */
export const SHIM_LABEL = "tmux-shim=1";

/**
 * Lower-case token safe for hc names and label values.
 * @param {string} value
 * @param {number} max
 */
export function sanitize(value, max) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max);
}

/**
 * Teammates hang under the leader's terminal as sub-agents. They take no tab
 * unless HC_TMUX_TAB=1, which opens them as tabs in the leader's space.
 * @param {{ get(address: string): import("./hc.mjs").HcTerminal | null }} hc
 * @param {NodeJS.ProcessEnv} env
 * @returns {{ parent?: string, labels: string[] }}
 *   `parent`: hc terminal the calling Claude session runs in; absent in a plain CLI.
 */
export function resolveLeaderPlacement(hc, env) {
  const parent = env.HC_TERMINAL_ID?.trim() || undefined;
  /** @type {string[]} */
  const labels = [];
  if (env.HC_TMUX_TAB === "1" && parent) {
    const space = hc.get(parent)?.labels?.["herdr.space"];
    if (space) labels.push(`herdr.space=${space}`);
  }
  return { parent, labels };
}
