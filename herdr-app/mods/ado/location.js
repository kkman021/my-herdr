// Which folder the panels follow: the focused pane's live folder, else its space's folder
// (the same rule the Files panel uses).
import { spaces, panes, focused } from "herdr";

export function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on };
}

export const locationKey = (loc) => JSON.stringify([loc.on, loc.cwd]);
