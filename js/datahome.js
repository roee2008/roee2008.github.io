// Where the site's data files are. On frcscout.app they come straight from Cloudflare's cache in front of the public bucket, at
// data.frcscout.app, which other apps may use too; anywhere else (dashboard/server.py) from /data/ of the same server.
// The robot photos and their lists (library/) are not in the public bucket: always /data/library/.
export const PUBLIC_DATA = "https://data.frcscout.app/";
export const dataHome = (host = globalThis.location ? location.hostname : "") => (host === "frcscout.app" ? PUBLIC_DATA : "/data/");
// path: "field.json", "2026oncmp1_qm1/meta.json". version: the export it is of (index.json), kept for a year under that address
export const dataUrl = (path, version = null, host) => `${dataHome(host)}${path}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
// The pages read each JSON file from br/, where the same file lies packed as small as it gets (hosting/sync.py): about a third less to load.
// The plain file is for other apps, and for a page when the packed one is missing or cannot be read
export const packedUrl = (url) => (url.startsWith(PUBLIC_DATA) && /\.json(?:\?|$)/.test(url) ? `${PUBLIC_DATA}br/${url.slice(PUBLIC_DATA.length)}` : url);
export async function fetchJson(url, options = {}) {
  const small = packedUrl(url);
  if (small !== url) {
    try { const r = await fetch(small, options); if (r.ok) return await r.json(); } catch { /* the plain file, then */ }
  }
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}
