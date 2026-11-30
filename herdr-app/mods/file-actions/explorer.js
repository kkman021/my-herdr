// Windows File Explorer: open a folder, or open a file's folder with the file selected.
import { exec } from "herdr";

// explorer.exe exits with 1 even when it succeeds, so only a failed start is an error.
// "/select," and the path must be separate arguments: joined, the argument is quoted
// as a whole and Explorer ignores the path (opens Documents instead).
export async function revealInExplorer({ path, dir }) {
  await exec("explorer.exe", dir ? [path] : ["/select,", path], { timeout: 10000 });
}
