// The list pages and the headers that tie the site together (laid out like The Blue Alliance: events -> an event's
// matches -> a match; teams -> a team's matches across the season):
//   EventView     /event/<event>[/scouting|matches|rankings] (pictures: eventcharts.js)
//   matchHeader   the breadcrumb, previous / next and score box above a match's Playback / Robots / Auto tabs
//   (the team page is teampage.js)
// Reads only index.json, the TBA event files, season.json and season_matches.json; never a match's meta.json or
// frames.json (those load on the match page only).
import { hasCounts, countCell, countSeg, countKey } from "./fuelcount.js";
import { esc, hiddenSay, isHidden } from "./data.js";
import { TBA, teamLink, eventUrl, fmtDates, matchKeyLink } from "./tba.js";
import { loadSeason, loadFigures, RankTable, official, int, officialCount, ownEpa, M13_SITE } from "./home.js";
import { seasonFigures } from "./seasonnumbers.js";
import { placeOf, seasonWeek } from "./eventnames.js";
import { cueRows } from "./scrollcue.js";
import * as C from "./eventcharts.js";

const $ = (id) => document.getElementById(id);
export const SB_SITE = "https://www.statbotics.io";
const LEVEL = { qm: 0, ef: 1, qf: 2, sf: 3, f: 4 };
const SLOT_ORDER = { red: ["R1", "R2", "R3"], blue: ["B1", "B2", "B3"] };

// ------------------------------------------------------------------ matches of an event, in play order
function keyParts(k) {
  const x = /^([a-z]+)(\d+)(?:m(\d+))?$/.exec(String(k || "").split("_").pop()) || [];
  return { lv: x[1] || "", set: +(x[2] || 0), num: +(x[3] || 0) };
}
// "Qual 12" -> "Qualification 12" (TBA's short labels elsewhere stay as they are)
export const longLabel = (label) => String(label || "").replace(/^Qual\b/, "Qualification");

// every official match TBA lists for the event (tracked or not) plus tracked matches TBA does not list, as
// {key, label, o (TBA match or null), t (index.json match or null), playoff}, qualifications then playoffs
export function eventRows(app, ek, ev = TBA.events[ek]) {
  const tracked = app.index.matches.filter((m) => (m.event_key || "") === ek);
  const byKey = new Map(tracked.filter((m) => m.tba_match_key).map((m) => [m.tba_match_key, m]));
  const rows = [], used = new Set();
  for (const o of (ev && ev.matches) || []) {
    const t = byKey.get(o.key) || null;
    if (t) used.add(t.id);
    rows.push({ key: o.key, label: o.label, o, t });
  }
  for (const t of tracked) if (!used.has(t.id)) rows.push({ key: t.tba_match_key || t.id, label: t.tba_label || t.id, o: null, t });
  for (const r of rows) { const p = keyParts(r.key); r.rank = [LEVEL[p.lv] ?? 9, p.set, p.num]; r.playoff = p.lv !== "qm"; }
  rows.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2] || String(a.key).localeCompare(String(b.key)));
  return rows;
}

// the teams of one alliance of a row: [{team (string or null), slot, sur, dq}]
function allianceOf(r, a) {
  if (r.o) {
    const x = r.o[a];
    return x.teams.map((n) => ({ team: String(n), sur: x.surrogates.includes(n), dq: x.dqs.includes(n) }));
  }
  return SLOT_ORDER[a].map((s) => ({ team: (r.t.teams || {})[s] || null, slot: s }));
}
export const played = (o) => !!o && o.red.score !== null && o.blue.score !== null && o.red.score !== undefined && o.blue.score !== undefined;
function whyUntracked(o) {
  if (o && !played(o)) return "not played";
  if (o && Array.isArray(o.videos) && !o.videos.length) return "no video";
  return "not tracked";
}

// the bonus ranking points an alliance earned in a qualification match: its ranking points less the 3 for a win or 1 for a tie
// (the event file has the total only, not which bonuses they were); null in the playoffs
export function bonusRp(o, a) {
  const rp = o && o[a].rp;
  return rp === null || rp === undefined ? null : Math.max(0, rp - (o.winner === a ? 3 : o.winner ? 0 : 1));
}
const rpDots = (n, rp) => (n === null ? "" : `<span class="rps" role="img" aria-label="${n} bonus, ${rp} ranking points" title="${n} bonus ranking point${n === 1 ? "" : "s"}, ${rp} in total">${[0, 1, 2].map((i) => `<i${i < n ? ` class="on"` : ""}></i>`).join("")}</span>`);

// ------------------------------------------------------------------ one match row (event page and team page)
// a row of an event that is not processed yet (r.soon, soonpage.js) is no less than its neighbours: not greyed, and no "not tracked"
// opts: {ek, figs (season_matches.json or null), team (the team page's team: outlined, with its result)}
function matchRow(r, opts) {
  const { ek, figs, team } = opts, o = r.o, t = r.t;
  const isPlayed = played(o), win = o && isPlayed ? o.winner || "" : "";
  const mine = team && o ? ["red", "blue"].find((a) => o[a].teams.includes(+team) || o[a].surrogates.includes(+team)) || null : null;
  // teams that did not play (season_matches.json "dnp": slots the tracker's no-show rule emptied; team via index.json)
  const fmDnp = t && figs && figs.matches && figs.matches[t.id] ? figs.matches[t.id].dnp || [] : [];
  const dnpTeams = new Set(fmDnp.map((sl) => String((t.teams || {})[sl] || "")).filter(Boolean));
  // teams that may not have played (season_matches.json "doubt": possible no-shows; their numbers are left out)
  const fmDoubt = t && figs && figs.matches && figs.matches[t.id] ? figs.matches[t.id].doubt || [] : [];
  const doubtTeams = new Set(fmDoubt.map((sl) => String((t.teams || {})[sl] || "")).filter(Boolean));
  const cells = (a) => allianceOf(r, a).map((x, i) => {
    const me = team && x.team === String(team), dnp = x.team && dnpTeams.has(x.team), maybe = x.team && !dnp && doubtTeams.has(x.team);
    const html = x.team ? `${teamLink(x.team, ek)}${x.sur ? `<sup title="surrogate">S</sup>` : ""}${x.dq ? `<sup title="disqualified">DQ</sup>` : ""}${dnp ? `<sup class="dnp-sup" title="did not play this match (not on the field)">DNP</sup>` : ""}`
      : `<span class="team-unknown" title="no team number for this robot">${esc(x.slot || "?")}</span>`;
    return `<div class="mc a-${a[0]}${i + 1} ${a}${win === a ? " w" : ""}${me ? " me" : ""}${dnp ? " dnp" : ""}${maybe ? " maybe" : ""}"${maybe ? ` title="${esc(x.team)} may not have played this match, was out of sight, or its fuel could not be counted or told from a partner's: its numbers are left out"` : ""}>${html}</div>`;
  }).join("");
  const score = (a) => opts.fuel ? `<div class="mc a-${a[0]}s sc ${a}${win === a ? " w" : ""}">${countCell(fm, a === "red" ? 0 : 1)}</div>` : `<div class="mc a-${a[0]}s sc ${a}${win === a ? " w" : ""}">${isPlayed ? `${rpDots(bonusRp(o, a), o[a].rp)}${o[a].score}` : `<span class="dim">–</span>`}</div>`;
  const fm = t && figs && figs.matches ? figs.matches[t.id] : null;
  const href = t ? `/match/${encodeURIComponent(t.id)}` : null;
  const why = t || (r.soon && isPlayed) ? "" : whyUntracked(o);
  const res = !isPlayed || !mine ? "" : win === mine ? "W" : win ? "L" : "T";
  // the whole cell opens the replay; under the name (beside it on a wide screen) the team's result, or why there is no replay
  const RES = { W: ["W", "on"], L: ["L", "ost"], T: ["T", "ied"] }[res], sub = RES ? `<span class="sub res ${res}">${RES[0]}<span>${RES[1]}</span></span>` : why ? `<span class="sub why">${esc(why)}</span>` : "";
  const name = href ? `<a class="mc a-nm" href="${href}" title="Open the replay"><span class="lb">${esc(r.label)}</span>${sub}</a>` : `<div class="mc a-nm"${why ? ` title="${esc(why)}"` : ""}><span class="lb">${esc(r.label)}</span>${sub}</div>`;
  return `<div class="mrow${t || r.soon ? "" : " untracked"}">${name}${cells("red")}${cells("blue")}${score("red")}${score("blue")}</div>`;
}

export function matchTable(rows, opts) {
  const head = `<div class="mrow mhead" aria-hidden="true"><div class="mc a-nm">Match</div><div class="mc h-red">Red alliance</div><div class="mc h-blue">Blue alliance</div><div class="mc h-sc">${opts.fuel ? "Fuel" : "Score"}</div></div>`;
  return `<div class="mtable ev" role="list">${head}${rows.map((r) => matchRow(r, opts)).join("")}</div>`;
}

// ------------------------------------------------------------------ sub-tabs (real links, so Back and new tabs work)
// the Scouting tab, this project's own numbers, carries the yellow of its source line (class "own")
export function subTabs(items, on, label) {
  return `<nav class="subtabs" aria-label="${esc(label)}">${items.map(([id, text, href, off]) => off ? `<span class="st off" title="${esc(off)}">${esc(text)}</span>`
    : `<a class="st${id === "scouting" ? " own" : ""}${id === on ? " on" : ""}" href="${href}"${id === on ? ` aria-current="page"` : ""}>${text}</a>`).join("")}</nav>`;
}

function eventName(ek, short = false) {
  const e = (TBA.events[ek] && TBA.events[ek].event) || (TBA.index && TBA.index.events && TBA.index.events[ek]) || {};
  return (short ? e.short_name || e.name : e.name || e.short_name) || ek || "No event";
}
export function eventInfo(ek) { return (TBA.events[ek] && TBA.events[ek].event) || (TBA.index && TBA.index.events && TBA.index.events[ek]) || {}; }

// ------------------------------------------------------------------ event page
// Three tabs, one source of numbers each: Scouting (this project's video tracking; the first and default), Matches (official results) and Rankings
// (official ranking, and ratings worked out from official scores). Until Dec 2026 there were Teams and Numbers tabs too.
export const ESTIMATES = `Numbers for one robot are estimates. <a href="/data#before-you-use-it">How good are they?</a>`;
// every team link on an event's page opens the team's page with that event chosen
export const inEvent = (html, ek) => html.replace(/ href="(\/team\/\d+)"/g, ` href="$1?event=${encodeURIComponent(ek)}"`);
class EventTable extends RankTable {
  renderTable() { super.renderTable(); for (const a of this.el.querySelectorAll('a[href^="/team/"]')) a.href = `${a.pathname}?event=${encodeURIComponent(this.ek)}`; }
}
const OLD_TABS = { teams: "rankings", numbers: "scouting" };
const SOURCE = { scouting: ["scout", `From our video tracking. ${ESTIMATES}`], rankings: ["rate", "From official results, not from our video."] };
export class EventView {
  constructor(app) { this.app = app; this.metric = "fuel"; this.sort = "avg"; this.zone = "own"; this.order = "rank"; }

  async show(ek, tab) {
    const app = this.app, el = $("view-event");
    const known = (app.index.events && app.index.events[ek]) || TBA.events[ek] || app.index.matches.some((m) => m.event_key === ek);
    if (!known) { el.innerHTML = `<p class="error">No event "${esc(ek)}" on this site. <a href="/events">All events</a></p>`; return; }
    const [season, figs] = await Promise.all([loadSeason(app.index).catch(() => null), loadFigures(app.index)]);
    const e = eventInfo(ek), rows = eventRows(app, ek), week = seasonWeek(ek, e.start_date);
    const nT = rows.filter((r) => r.t).length, nOff = officialCount(ek);
    const where = placeOf(e);
    const base = `/event/${encodeURIComponent(ek)}`;
    const scouted = !!(nT && season && season.events[ek]); // an event with nothing tracked opens with its matches
    tab = OLD_TABS[tab] || (["matches", "scouting", "rankings"].includes(tab) ? tab : scouted ? "scouting" : "matches");
    if (ek !== this.ek) { this.ek = ek; this.open = new Set(); }
    el.innerHTML = `
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/events">Events</a><span aria-hidden="true">›</span><span>${esc(eventName(ek, true))}</span></nav>
      <div class="page-head">
        <h1>${esc(eventName(ek))}</h1>
        <p class="dim">${esc([week ? `Week ${week}` : "", fmtDates(e), where].filter(Boolean).join(", "))}. <span class="nb">${int(nT)}${nOff ? ` of ${int(nOff)}` : ""} matches tracked.</span></p>
      </div>
      ${subTabs([["scouting", "Scouting", scouted ? base : `${base}/scouting`], ["matches", "Matches", `${base}/matches`], ["rankings", "Rankings", `${base}/rankings`]], tab, "Event pages")}
      ${SOURCE[tab] ? `<p class="ec-src ${SOURCE[tab][0]}"><span>${SOURCE[tab][1]}</span></p>` : ""}
      <div id="eventBody"></div>`;
    const body = $("eventBody");
    if (tab === "matches") this.matches(body, ek, rows, figs);
    else if (!season) body.innerHTML = `<p class="error">Season numbers not available. Build them with <code>uv run python -m frc_vision_scout.dashboard_season</code>.</p>`;
    else if (tab === "scouting") this.scouting(body, ek, rows, figs, season);
    else this.rankings(body, ek, season);
  }

  matches(body, ek, rows, figs) {
    if (!rows.length) { body.innerHTML = `<p class="dim">No matches for this event.</p>`; return; }
    const ev = TBA.events[ek], opts = { ek, figs }, sky = C.skyline(rows), B = C.bracket(rows, { seeds: !ek.endsWith("cmptx") });
    const q = rows.filter((r) => !r.playoff), p = rows.filter((r) => r.playoff);
    // two columns side by side on a wide screen, each reading downwards
    const table = (list) => { const h = Math.ceil(list.length / 2); return `<div class="ec-two">${[list.slice(0, h), list.slice(h)].filter((l) => l.length).map((l) => matchTable(l, opts)).join("")}</div>`; };
    const can = hasCounts(rows, figs), fuel = (opts.fuel = can && this.count === "fuel");
    body.innerHTML = inEvent(`${can ? countSeg(fuel ? "fuel" : "score") : ""}${fuel ? countKey(rows, figs) : ""}${!ev || !ev.matches ? `<p class="note">No official match list for this event here (${esc((TBA.index.events[ek] || {}).status || "no TBA file")}); only the tracked matches are listed.</p>` : ""}
      ${!fuel && sky.length >= C.SKY_MIN ? `<h2>Every score</h2>${C.skylineHtml(sky)}` : ""}
      ${p.length ? `<h2>Playoffs</h2>${fuel ? table(p) : `${C.championHtml(B)}${C.bracketHtml(B) || table(p)}`}` : ""}
      ${q.length ? `<h2>Qualification matches</h2>${!fuel && q.some((r) => bonusRp(r.o, "red") !== null) ? `<p class="ec-dots"><span class="rps"><i class="on"></i></span> A yellow dot is a bonus ranking point. A win is worth 3 more.</p>` : ""}${table(q)}` : ""}
      <p class="note small">Results from <a class="tba" href="${esc(eventUrl(ek))}" target="_blank" rel="noopener">The Blue Alliance</a>. Greyed matches have no replay here.</p>`, ek);
    cueRows(body);
    if (can) body.querySelector("[data-seg=count]").onclick = (e) => { const b = e.target.closest("[data-c]"); if (b) { this.count = b.dataset.c; this.matches(body, ek, rows, figs); } };
    if (!fuel) C.bindSkyline(body, sky);
    C.bindBracket(body);
  }

  scouting(body, ek, rows, figs, season) {
    const s = season.events[ek], games = C.teamGames(rows, figs);
    if (!s || !games.size) { body.innerHTML = `<p class="dim">No tracked matches at this event.</p>`; return; }
    const metrics = C.metricsOf(games), metric = metrics.some((m) => m.id === this.metric) ? this.metric : "fuel";
    const first = window.matchMedia("(max-width: 700px)").matches ? 12 : 16, shown = (k) => (this.open.has(k) ? Infinity : first);
    const R = C.ratings(season, ek), aKind = R.kind === "EPA" ? "EPA" : "OPR", agree = C.agreementHtml(C.agreement(season, ek, R), aKind), trend = C.trendsHtml(C.trends(games)), defence = C.defenceHtml(season.events, ek, games);
    body.innerHTML = inEvent(`<div class="ec-grid">
        <section><h2>Each robot, match by match</h2>
          <div class="ec-seg" id="ecMetric" role="group" aria-label="What to show">${metrics.map((m) => `<button type="button" data-m="${m.id}">${m.label}</button>`).join("")}</div>
          <div class="ec-sort" id="ecSortRow"><span id="ecSortBy">Sort by</span><div class="ec-seg" id="ecSort" role="group" aria-labelledby="ecSortBy">${C.SORTS.map((o) => `<button type="button" data-s="${o.id}">${o.label}</button>`).join("")}</div></div>
          <div id="ecStrips"></div>
          <p class="note small"><span id="ecNote"></span> A dot is one match.</p></section>
        ${trend ? `<section><h2>As the event went on</h2>${trend}<p class="note small">Average fuel per match in the first and second half of a robot's qualification matches. A bar is one match.</p></section>` : ""}
        <section><h2>Where they spend the match</h2><div id="ecZones"></div></section>
        ${defence ? `<section><h2>How much defence is played</h2>${defence}</section>` : ""}
        ${agree ? `<section><h2>Does it match the ratings?</h2>${agree}<p class="note small">Fuel per match, one dot per team. On the line, our estimate and the ${aKind} agree. Both share out the same alliance scores: ours by the scoring seen on video, the ${aKind} by comparing results across matches.</p></section>` : ""}
      </div>
      <details class="more" id="ecTable"><summary><h2>All scouting numbers</h2></summary><div></div></details>
      ${seasonFigures(s)}`, ek);
    const press = (el, on) => { for (const b of el.children) { b.classList.toggle("on", on(b)); b.setAttribute("aria-pressed", String(on(b))); } };
    // passes are not ranked (PASS_NOTE): no choice of order, and the average at the end of the row
    const drawStrips = (m) => {
      this.metric = m;
      const k = metrics.find((x) => x.id === m), sort = k.plain ? "avg" : this.sort, by = C.SORTS.find((o) => o.id === sort);
      $("ecNote").textContent = [k.note, by.note].filter(Boolean).join(" ");
      press($("ecMetric"), (b) => b.dataset.m === m);
      press($("ecSort"), (b) => b.dataset.s === sort);
      $("ecSortRow").hidden = !!k.plain;
      $("ecStrips").innerHTML = inEvent(C.stripsHtml(C.strips(games, m, sort), m, shown("strips"), sort), ek);
    };
    const drawZones = () => { $("ecZones").innerHTML = inEvent(C.zonesHtml(C.zones(season, ek, this.zone), this.zone, shown("zones")), ek); };
    $("ecMetric").onclick = (e) => { const b = e.target.closest("[data-m]"); if (b) drawStrips(b.dataset.m); };
    $("ecSort").onclick = (e) => { const b = e.target.closest("[data-s]"); if (b) { this.sort = b.dataset.s; drawStrips(this.metric); } };
    $("ecStrips").onclick = (e) => { if (e.target.closest("[data-more]")) { this.open.add("strips"); drawStrips(this.metric); } };
    $("ecZones").onclick = (e) => { const b = e.target.closest("[data-zone]"); if (b) this.zone = b.dataset.zone; else if (e.target.closest("[data-more]")) this.open.add("zones"); else return; drawZones(); };
    drawStrips(metric);
    cueRows(body);
    drawZones();
    this.table($("ecTable"), season, ek, ["team", "trk", "id"]);
  }

  rankings(body, ek, season) {
    const R = C.ratings(season, ek), sb = `<a class="tba" href="${SB_SITE}/event/${encodeURIComponent(ek)}" target="_blank" rel="noopener">Statbotics</a>`, m13 = `<a class="tba" href="${M13_SITE}" target="_blank" rel="noopener">Match 13</a>`, tba = `<a class="tba" href="${esc(eventUrl(ek))}" target="_blank" rel="noopener">The Blue Alliance</a>`;
    if (!R.ranked && !R.kind) { body.innerHTML = `<p class="dim">This event has no qualification ranking and no ratings: only playoff matches were played.</p>`; return; }
    const both = R.ranked && R.kind, by = !R.ranked ? "rating" : !R.kind ? "rank" : this.order;
    body.innerHTML = `<p class="ec-lead">${R.ranked ? `<b>Rank</b> is the official qualification ranking. ` : ""}${R.kind === "xP" ? `<b>xP</b> is the rating from ${m13}: the points a robot adds to its alliance's score.` : R.kind === "EPA" ? `<b>EPA</b> is the points a robot adds to its alliance's score: a version of Elo from ${sb}${ownEpa(season) ? ", worked out here the same way from official results" : ""}.` : R.kind ? `<b>OPR</b> is the rating of ${tba}: the points a robot adds to its alliance's score. ${sb} has no ratings for this event here.` : ""}</p>
      ${both ? `<div class="ec-seg" id="ecOrder" role="group" aria-label="Order by"><button type="button" data-o="rank">By rank</button><button type="button" data-o="rating">By ${R.kind}</button></div>` : ""}
      <div id="ecRate"></div>
      <p class="note small">${both ? `▲ or ▼: rated at least ${C.farOf(R)} places above or below its rank, often down to its schedule and partners. ` : ""}Ranks from ${tba}.</p>
      <details class="more" id="ecTable"><summary><h2>All ranking numbers</h2></summary><div></div></details>`;
    const draw = (o) => { $("ecRate").innerHTML = inEvent(C.ratingsHtml(R, o), ek); if (both) for (const b of $("ecOrder").children) { b.classList.toggle("on", b.dataset.o === o); b.setAttribute("aria-pressed", String(b.dataset.o === o)); } };
    if (both) $("ecOrder").onclick = (e) => { const b = e.target.closest("[data-o]"); if (b) draw((this.order = b.dataset.o)); };
    draw(by);
    if (season.events[ek]) this.table($("ecTable"), season, ek, ["team", "off", "sb"]); else $("ecTable").remove();
  }

  // the full table of one kind of number, made when it is first opened
  table(box, season, ek, groups) {
    box.addEventListener("toggle", () => { if (box.open && !box.dataset.made) { box.dataset.made = "1"; new EventTable(this.app, box.querySelector("div"), { groups }).render(season, ek); } });
  }
}

// ------------------------------------------------------------------ match page header (above Playback / Robots / Auto)
// ranking points beside the official score (qualification matches only; playoffs have none).
// The three dots are the bonus points in The Blue Alliance's order, filled when earned; they are
// drawn by matchHeaderBonus once the match's own file, which names the bonuses, has loaded.
const RP_BONUS = ["Energized", "Supercharged", "Traversal"];
const hasRp = (rp) => rp !== null && rp !== undefined;
const rpHtml = (a, rp) => !hasRp(rp) ? "" :
  `<span class="sb-rp" data-rp="${a}" title="${rp} ranking points"><span class="rp-dots" aria-hidden="true"></span><b>${rp}</b> RP<span class="sr rp-sr"></span></span>`;

export function matchHeaderBonus(meta) {
  // teams that may not have played (possible no-show, meta.robots[slot].doubtful): dotted underline and a tooltip
  for (const r of Object.values((meta && meta.robots) || {})) {
    if (!r || !r.doubtful || r.absent || !r.team) continue;
    for (const el of document.querySelectorAll("#matchHead .sb-teams a")) {
      if (el.textContent.trim() !== String(r.team) || el.classList.contains("maybe-team")) continue;
      el.classList.add("maybe-team");
      el.title = `${r.team} ${isHidden(r) ? hiddenSay(r) : "may not have played this match."} ${r.doubt_note || ""}`.trim();
    }
  }
  // teams that did not play (tracker no-show rule, meta.robots[slot].absent): number crossed out plus "DNP"
  for (const r of Object.values((meta && meta.robots) || {})) {
    if (!r || !r.absent || !r.team) continue;
    for (const el of document.querySelectorAll("#matchHead .sb-teams a")) {
      if (el.textContent.trim() !== String(r.team) || el.classList.contains("dnp-team")) continue;
      el.classList.add("dnp-team");
      const why = `${r.team} did not play this match. ${r.absent_note || "Not on the field."}`;   // short; the long reason is on the Robots card
      el.title = why;
      el.insertAdjacentHTML("afterend", `<sup class="dnp-sup" title="${esc(why)}">DNP</sup>`);
    }
  }
  const t = meta && meta.tba;
  for (const a of ["red", "blue"]) {
    const el = document.querySelector(`#matchHead .sb-rp[data-rp="${a}"]`), x = t && t[a];
    if (!el || !x || !hasRp(x.rp) || !Array.isArray(x.bonus_rp)) continue;
    const got = RP_BONUS.filter((b) => x.bonus_rp.includes(b));
    const words = got.length ? `Bonus earned: ${got.join(", ")}.` : "No bonus earned.";
    el.querySelector(".rp-dots").innerHTML = RP_BONUS.map((b) => `<i class="rp-dot${got.includes(b) ? " on" : ""}"></i>`).join("");
    el.title = `${x.rp} ranking points. ${words} Dots: ${RP_BONUS.join(", ")}.`;
    el.querySelector(".rp-sr").textContent = `. ${words}`;
  }
}

// the match's six teams on the Compare page
const compareLink = (row) => { const [r, b] = ["red", "blue"].map((a) => allianceOf(row, a).filter((x) => x.team).map((x) => encodeURIComponent(x.team)).join(",")); return r && b ? `<a class="cmp-link" href="/compare/${r}/${b}">Compare</a>` : ""; };
export function matchHeader(app, id, tab) {
  const m = app.matchById.get(id), el = $("matchHead");
  if (!m) { el.innerHTML = ""; return; }
  const ek = m.event_key || "";
  const evRows = eventRows(app, ek), row = evRows.find((r) => r.t && r.t.id === id) || { o: null, t: m, label: m.tba_label || m.id };
  const tracked = evRows.filter((r) => r.t), i = tracked.findIndex((r) => r.t.id === id);
  const prev = i > 0 ? tracked[i - 1] : null, next = i >= 0 && i < tracked.length - 1 ? tracked[i + 1] : null;
  const label = longLabel(row.label || m.id), o = row.o, isPlayed = played(o);
  const base = `/match/${encodeURIComponent(id)}`;
  const side = (a) => {
    const w = isPlayed && o.winner === a;
    return `<div class="sb-row ${a}${w ? " w" : ""}"><span class="sb-teams">${allianceOf(row, a).map((x) => x.team ? teamLink(x.team, ek) : `<span class="team-unknown">${esc(x.slot)}</span>`).join("")}</span>
      ${w ? `<span class="win">win</span>` : ""}<span class="sb-score">${isPlayed ? o[a].score : "–"}</span>${isPlayed ? rpHtml(a, o[a].rp) : ""}</div>`;
  };
  const result = !o ? `<span class="dim">no official result here</span>` : !isPlayed ? `<span class="dim">not played</span>` : o.winner ? "" : `<b>Tie</b>`;
  const pn = (r, dir) => r ? `<a class="pn" href="/match/${encodeURIComponent(r.t.id)}${tab !== "play" ? `/${tab}` : ""}" rel="${dir}" title="${dir === "prev" ? "Previous" : "Next"} tracked match at this event">${dir === "prev" ? "‹ " : ""}<span class="pn-l">${esc(r.label)}</span>${dir === "next" ? " ›" : ""}</a>`
    : `<span class="pn off">${dir === "prev" ? "‹ first" : "last ›"}</span>`;
  el.innerHTML = `${compareLink(row)}
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/events">Events</a><span aria-hidden="true">›</span>${ek ? `<a href="/event/${encodeURIComponent(ek)}">${esc(eventName(ek, true))}</a><span aria-hidden="true">›</span>` : ""}<span>${esc(label)}</span></nav>
    <div class="mh-grid">
      <div class="mh-title"><h1>${esc(label)}</h1>${m.tba_match_key ? `<span class="mh-tba" title="This match on The Blue Alliance">${matchKeyLink(m.tba_match_key, "TBA")}</span>` : ""}
        <div class="mh-nav">${pn(prev, "prev")}${pn(next, "next")}</div></div>
      <div class="scorebox">${side("red")}${side("blue")}${result ? `<div class="sb-foot">${result}</div>` : ""}</div>
    </div>
    ${subTabs([["play", "Playback", base], ["robots", "Robots", `${base}/robots`], ["auto", "Auto", `${base}/auto`]], tab, "Match views")}`;
}
