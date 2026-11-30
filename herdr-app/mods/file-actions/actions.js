// The actions offered for one file or folder. Add an action by appending an entry.
// target: { path: absolute local path, dir: boolean, on: machine name or null (this computer) }.
import { window } from "herdr";
import { revealInExplorer } from "./explorer.js";
import { openInVSCode } from "./vscode.js";

const localWindows = (target) => !target.on && window()?.platform === "windows";

const ACTIONS = [
  {
    id: "reveal",
    label: (target) => (target.dir ? "在檔案總管中開啟" : "在檔案總管中顯示"),
    available: localWindows,
    run: revealInExplorer,
  },
  {
    id: "vscode",
    label: () => "以 VS Code 開啟",
    available: localWindows,
    run: openInVSCode,
  },
];

export const actionsFor = (target) => (target?.path ? ACTIONS.filter((a) => a.available(target)) : []);
