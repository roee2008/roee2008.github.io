// Addresses. Each page of the app has a plain path (/events, /match/2026onwat_f1m2/play, /team/610); the server answers
// every one of them with app.html (dashboard/server.py locally, hosting/ on the site) and app.js shows the page.
// Until 22 Dec 2026 the pages were app.html#/events and so on, and before that /#/events: those links are turned into the
// new address here and in front-door.js, without a history entry.

// the first word of every address that is a page of the app; the same list is in server.py (APP_PAGES) and hosting/
export const PAGES = ["events", "event", "match", "teams", "team", "compare", "training"];
// pages at one address only, with nothing under it: /data is the Data page, /data/... are the data files; /queue is the processing queue (EXACT_PAGES in server.py)
export const EXACT_PAGES = ["data", "queue"];
export const isAppPath = (path) => PAGES.includes(path.split("/")[1]) || EXACT_PAGES.includes(path.slice(1));

// "/match/x/play" -> ["match", "x", "play"]; an escape that is not valid stays as it is
export const partsOf = (path) => path.split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });

const enc = encodeURIComponent;
// the address for an old "#/..." route (also the forms from before the page structure of Dec 2026), or null
export function fromHash(hash) {
  if (!hash.startsWith("#/")) return null;
  const parts = partsOf(hash.slice(1)), [v, a, f] = parts, fr = /^\d{1,6}$/.test(f || "") ? f : null;
  if (!v) return "/events";
  if (v === "home") return a ? `/event/${enc(a)}` : "/events";
  if (v === "play" && a) return `/match/${enc(a)}${fr ? `/play/${fr}` : ""}`;
  if (v === "robots" && a) return `/match/${enc(a)}/robots`;
  if (v === "auto" && a) return `/match/${enc(a)}/auto${fr ? `/${fr}` : ""}`;
  if (v === "autoteam" && a) return `/team/${enc(a)}/auto`;
  return PAGES.includes(v) ? `/${parts.map(enc).join("/")}` : "/events";
}

let onRoute = () => {}, shown = "";
const here = () => location.pathname + location.search;
export function go(path, { replace = false } = {}) {
  if (path !== location.pathname + location.search || location.hash) history[replace ? "replaceState" : "pushState"](null, "", path);
  shown = here();
  return onRoute();
}

// another address for the page as it stands (a choice made on it): no history entry, and nothing is built again
export function setAddress(path) { history.replaceState(null, "", path); shown = here(); }

// `show` is called for every address: following a link inside the app, Back and Forward
export function startRouting(show) {
  onRoute = show;
  shown = here();
  // another part of the page that is already open (/data#spreadsheets): the browser scrolls there, the page is not built again
  window.addEventListener("popstate", () => { if (here() === shown && fromHash(location.hash) === null) return; shown = here(); show(); });
  window.addEventListener("hashchange", () => { const p = fromHash(location.hash); if (p) go(p, { replace: true }); });
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    if (a.origin !== location.origin || !isAppPath(a.pathname)) return;
    if (a.hash.length > 1 && a.pathname + a.search === here()) return;   // the browser's own jump within the page
    e.preventDefault();
    go(a.pathname + a.search + a.hash);
  });
}
