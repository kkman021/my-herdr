// Azure DevOps panels for the focused folder's repository, configured like the ado-tasks
// Claude Code plugin (.claude/ado.json). props.view: "work-items" (default) or "pull-requests".
import { View } from "gpui-kit";
import { props, theme, checking } from "herdr";
import { loadConfig } from "./config.js";
import { location, locationKey } from "./location.js";
import { trustOf } from "./trust.js";
import { configVersion } from "./setup.js";
import { WorkItemsPanel } from "./work-items.js";
import { PullRequestsPanel } from "./pull-requests.js";
import { errorText } from "./ui.js";

/** Same project and PAT: switching panes inside one repository keeps the loaded list. */
const sameProject = (a, b) => Boolean(a && b) && a.root === b.root && a.missing === b.missing
  && a.collectionUrl === b.collectionUrl && a.projectName === b.projectName && a.pat === b.pat;

/** A config whose host may not receive the PAT is shown as a setup gap instead of being used. */
function gated(config) {
  if (config.missing) return config;
  const trust = trustOf(config.collectionUrl);
  if (trust === "trusted") return config;
  const { pat: _pat, ...rest } = config;
  return trust === "refused"
    ? { ...rest, missing: "host", message: `${config.collectionUrl} is not https; the PAT is not sent over plain http.` }
    : { ...rest, missing: "trust", message: `${config.collectionUrl} is not an Azure DevOps Services host. Allow sending the PAT in ${config.patEnv} to it?` };
}

export default class AdoPanel extends View {
  init(_props, cx) {
    const host = { reloadConfig: (cx) => this.follow(cx, true) };
    this.panel = props()?.view === "pull-requests" ? new PullRequestsPanel(host) : new WorkItemsPanel(host);
    this.key = null;
    this.config = null;
    this.load = 0;
    this.version = configVersion();
    if (checking()) return; // `herdr-app check` runs init for real: no file reads or network there.
    this.follow(cx);
    // Render reruns on focus changes; the timer catches a pane's folder changing under it (cd).
    cx.timer.every(1000, (cx) => this.follow(cx));
  }

  /** Re-reads the repository's config when the followed folder changes (or on Retry). */
  follow(cx, force = false) {
    const loc = location(), key = locationKey(loc);
    if (!force && key === this.key) return;
    this.key = key;
    const load = ++this.load;
    cx.spawn(async (cx) => {
      let config;
      try {
        config = !loc.cwd
          ? { root: null, missing: "config", message: "No folder: focus a terminal in a repository." }
          : gated(await loadConfig(loc.cwd, loc.on));
      } catch (e) {
        config = { root: loc.cwd, missing: "read", message: `Cannot read the repository's settings: ${errorText(e)}` };
      }
      config = { ...config, on: loc.on ?? null };
      if (load !== this.load) return;
      if (!force && sameProject(this.config, config)) return;
      this.config = config;
      this.panel.attach(config, cx);
      cx.notify();
    });
  }

  render(cx) {
    // Never start work inside render: check the folder on the next turn.
    if (!checking()) {
      // Setup in either panel bumps the shared version: both re-read the config.
      const version = configVersion();
      if (version !== this.version) { this.version = version; cx.timer.after(0, (cx) => this.follow(cx, true)); }
      else if (locationKey(location()) !== this.key) cx.timer.after(0, (cx) => this.follow(cx));
    }
    return this.panel.render(theme(), cx);
  }
}
