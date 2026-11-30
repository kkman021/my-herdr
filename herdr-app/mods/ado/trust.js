// Which hosts may receive the PAT. The panel calls Azure DevOps on its own whenever the focused
// folder changes, so a committed .claude/ado.json naming another host must not silently get the
// PAT: Microsoft's hosts are trusted, any other https host once the person allows it, http never.

const KEY = "ado.trustedHosts";
const BUILT_IN = [/^dev\.azure\.com$/i, /^[a-z0-9-]+\.visualstudio\.com$/i];

/** "https://host[:port]" of a collection URL. */
export const originOf = (url) => /^(https?:\/\/[^/]+)/i.exec(url)?.[1]?.toLowerCase() ?? "";

function stored() {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; }
}

/** "trusted", "ask" (https, not yet allowed) or "refused" (http: Basic auth would be cleartext). */
export function trustOf(collectionUrl) {
  const origin = originOf(collectionUrl);
  if (!origin.startsWith("https://")) return "refused";
  const host = origin.slice("https://".length).replace(/:\d+$/, "");
  if (BUILT_IN.some((re) => re.test(host))) return "trusted";
  return stored().includes(origin) ? "trusted" : "ask";
}

export function trustHost(collectionUrl) {
  const origin = originOf(collectionUrl);
  try { localStorage.setItem(KEY, JSON.stringify([...new Set([...stored(), origin])])); }
  catch { /* not kept: asked again next time */ }
}
