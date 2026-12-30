// The Events page (/events): an index of every event, one short line each, in columns by district or by week of the season.
// The events that are not processed yet (queue.js) are in it too and say only that; where each one stands is on the Queue page.
// Made for a full season (about 200 events). Reads index.json, the TBA event files and season.json, all loaded already or
// by home.js.
import { esc } from "./data.js";
import { TBA } from "./tba.js";
import { eventLine, groupLines, isHouston, whenOf } from "./eventnames.js";
import { loadSeason, officialCount, int, plural } from "./home.js";
import { seasonFigures } from "./seasonnumbers.js";
import { lineOf } from "./queue.js";

const $ = (id) => document.getElementById(id);
// the event's matches as a small chart: a bar for every official match in order, as tall as the winning score (one scale for
// all events), in the winner's colour, brighter for playoffs, grey when the match is not tracked here
const ORDER = { qm: 0, ef: 1, qf: 1, sf: 1, f: 2 };
export function bars(official, tracked) {
  return (official || []).filter((m) => m.played && m.red.score >= 0 && m.blue.score >= 0)
    .sort((a, b) => (ORDER[a.comp_level] ?? 1) - (ORDER[b.comp_level] ?? 1) || a.set - b.set || a.number - b.number)
    .map((m) => ({ top: Math.max(m.red.score, m.blue.score), cls: tracked.has(m.key) ? `${m.winner || "tie"}${m.comp_level === "qm" ? "" : " po"}` : "none" }));
}
function spark(list, scale) {
  const d = {}, n = Math.max(24, list.length);
  list.forEach((b, i) => { (d[b.cls] = d[b.cls] || []).push(`M${i} 100V${(100 - (b.top / scale) * 100).toFixed(0)}h.8V100`); });
  return `<svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" aria-hidden="true">${Object.entries(d).map(([c, v]) => `<path class="${c}" d="${v.join("")}"/>`).join("")}</svg>`;
}

// the groups a visitor has open on a phone, kept in this browser: {district: [headings], week: [headings]}; a way of grouping that is
// not there yet opens its first group. What was kept may be anything
export function openedFrom(text) {
  let v = null;
  try { v = JSON.parse(text); } catch { /* not ours */ }
  return Object.fromEntries(["district", "week"].filter((k) => v && Array.isArray(v[k])).map((k) => [k, v[k].filter((h) => typeof h === "string")]));
}
export const openGroups = (heads, kept) => new Set(kept ? heads.filter((h) => kept.includes(h)) : heads.slice(0, 1));

export class EventsView {
  constructor(app) {
    this.app = app; this.by = "district"; this.opened = {};
    try { if (localStorage.getItem("eventsBy") === "week") this.by = "week"; this.opened = openedFrom(localStorage.getItem("eventsOpen")); } catch { /* no storage */ }
  }

  async show() {
    const index = this.app.index, body = $("eventsBody");
    // asked for before the season's numbers, which are the larger file, so that the list is nearly always drawn once. Never waited for
    let season, drawn = null;
    this.soon = [];
    this.app.waiting().then((soon) => { this.soon = soon.map(lineOf); if (drawn && soon.length) drawn(); });
    try { season = await loadSeason(index); } catch (e) {
      body.innerHTML = `<p class="error">Season numbers not available (${esc(e.message)}). Build them with <code>uv run python -m frc_vision_scout.dashboard_season</code>.</p>`;
      return;
    }
    const tracked = new Set(index.partial ? season.match_ids || [] : index.matches.map((m) => m.id)), all = season.season;
    this.lines = Object.keys(season.events).filter(Boolean).map((k) => ({
      ...eventLine(k, { ...season.events[k], ...(index.events[k] || {}), type: ((TBA.events[k] || {}).event || {}).type }), n: season.events[k].matches, official: officialCount(k), bars: bars((TBA.events[k] || {}).matches, tracked),
    }));
    const nOff = this.lines.reduce((a, l) => a + (l.official || 0), 0);
    const inSeason = new Set(season.match_ids || []), missing = [...tracked].filter((id) => !inSeason.has(id)).length, gone = [...inSeason].filter((id) => !tracked.has(id)).length;
    body.innerHTML = `
      <div class="evs-top">
        <p>${int(tracked.size)}${nOff ? ` of ${int(nOff)}` : ""} matches tracked at ${plural(this.lines.length, "event")}, with ${int(all.teams)} teams. <a href="/queue">Which events come next?</a></p>
        <div class="seg" id="evsBy" role="group" aria-label="Group the events by">
          <button type="button" data-by="district">By district</button><button type="button" data-by="week">By week</button></div>
      </div>
      <div id="evsList"></div>
      ${missing || gone ? `<p class="note diff">The numbers below cover ${plural(inSeason.size, "match", "matches")}; the match list has ${int(tracked.size)}. They match again after the next export.</p>` : ""}
      ${seasonFigures(all)}`;
    $("evsBy").onclick = (e) => { const b = e.target.closest("[data-by]"); if (!b) return; this.by = b.dataset.by; try { localStorage.setItem("eventsBy", this.by); } catch { /* no storage */ } this.list(); };
    this.list();
    const box = $("evsList"); // the page as it stands now: the queue may come when the visitor has left
    drawn = () => { if (box.isConnected) this.list(); };
  }

  list() {
    const lines = [...this.lines, ...this.soon];
    for (const b of document.querySelectorAll("#evsBy [data-by]")) { b.classList.toggle("on", b.dataset.by === this.by); b.setAttribute("aria-pressed", String(b.dataset.by === this.by)); }
    const scale = Math.max(1, ...this.lines.flatMap((l) => l.bars.map((b) => b.top)));
    // a full season is a long scroll on a phone: there the first group is open, and the others open at a tap
    const groups = groupLines(lines, this.by), heads = groups.map(([h]) => h), fold = lines.length > 40 && window.matchMedia("(max-width: 700px)").matches;
    const open = fold ? openGroups(heads, this.opened[this.by]) : new Set(heads);
    $("evsList").className = this.by; // the district's name needs a wider column than the week's number
    $("evsList").innerHTML = groups.map(([head, lines]) => `<details${open.has(head) ? " open" : ""}><summary><h2>${esc(head)}</h2><span class="c">${plural(lines.length, "event")}</span><span class="m">Matches</span></summary>
      <ul>${lines.map((l) => this.line(l, scale)).join("")}</ul></details>`).join("");
    // a click (or Enter) on a heading, before the group itself changes
    $("evsList").onclick = !fold ? null : (e) => {
      const at = e.target.closest("summary"), i = at ? [...$("evsList").children].indexOf(at.parentElement) : -1;
      if (i < 0) return;
      if (at.parentElement.open) open.delete(heads[i]); else open.add(heads[i]);
      this.opened[this.by] = heads.filter((h) => open.has(h));
      try { localStorage.setItem("eventsOpen", JSON.stringify(this.opened)); } catch { /* no storage */ }
    };
  }

  line(l, scale) {
    const mid = this.by === "week" ? (isHouston(l) ? "" : l.district) : whenOf(l);
    if (l.queued) return `<li><a class="soon" href="/event/${encodeURIComponent(l.key)}"><b>${esc(l.name)}</b><span class="q">Not processed yet</span><span class="mid">${esc(mid)}</span></a></li>`;
    return `<li><a href="/event/${encodeURIComponent(l.key)}"${l.official ? ` title="${int(l.n)} of ${int(l.official)} matches tracked"` : ""}><b>${esc(l.name)}</b>${spark(l.bars, scale)}<span class="mid">${esc(mid)}</span><span class="n">${int(l.n)}</span></a></li>`;
  }
}
