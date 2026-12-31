// Season data and the pieces the list pages share: season.json and season_matches.json loading, and the sortable team rankings table (RankTable: Teams page = all events, event page = one event). Reads only index.json (already loaded), the TBA event files (already loaded),
// season.json and season_matches.json (both written by frc_vision_scout.dashboard_season); never a match's meta.json or
// frames.json.
import { dataUrl } from "./datahome.js";
import { loadJSON, esc, toFt, PASS_NOTE } from "./data.js";
import { countedIn } from "./seasonnumbers.js";
import { TBA, teamLink, nickSpan, fmtDates, offTag } from "./tba.js";
import { go } from "./route.js";

const $ = (id) => document.getElementById(id);
export const fin = (v) => v !== null && v !== undefined && Number.isFinite(+v);
export const fx = (v, d = 0) => (fin(v) ? (+v).toFixed(d) : "–");
export const int = (v) => (fin(v) ? Math.round(+v).toLocaleString("en-US") : "–");
export const pct = (v) => (fin(v) ? `${Math.round(+v * 100)}%` : "–");
export const plural = (n, w, ws = `${w}s`) => `${int(n)} ${n === 1 ? w : ws}`;

// The bucket has only the newest file, whatever version is asked for (hosting/src/worker.js). In a page opened before the last update, whose index
// names the teams of then, a newer file could put a robot's numbers beside another team: it is not used
const ofIndex = (d, entry) => { if (d.version !== entry.version) throw new Error("the site's data has been updated, load the page again"); return d; };
let seasonCache = null;
// season.json?v=<content hash from index.json>, so the hosted cache never serves an old aggregate. An index without
// the entry has no season numbers: the build failed, or they were held back (hosting/sync.py --hold-unchecked). What the bucket still has
// under that name is then of an earlier build and is not asked for
export async function loadSeason(index) {
  if (!seasonCache) {
    if (!index.season) throw new Error("not in this version of the site's data");
    seasonCache = loadJSON(dataUrl(index.season.file), index.season.version).then((d) => ofIndex(d, index.season));
    seasonCache.catch(() => { seasonCache = null; });
  }
  return seasonCache;
}

// season_matches.json: per match, the score-bar fuel per alliance and each slot's tracked numbers (fuel estimate,
// passes, dead time, distance...); asked for with the version index.json names.
// Resolves to null when index.json has no entry for it or the file is missing, so the pages show dashes instead of failing.
// Of a partial index (data.js loadLists) the numbers of the events loaded so far, which came with their lists.
let figCache = null;
export async function loadFigures(index) {
  if (!index.season_matches) return null;
  if (index.partial) return withGet(index.figures, index);
  if (!figCache) {
    figCache = loadJSON(dataUrl(index.season_matches.file), index.season_matches.version).then((d) => {
      ofIndex(d, index.season_matches);
      return withGet(d, index);
    }).catch((e) => { console.warn(`season_matches.json: ${e.message}`); return null; });
  }
  return figCache;
}

// one slot's numbers as an object: get(matchId, slot) -> {fuel, fuel_lo, ..., grade} or null. exported: of the meta.json they are shown with; null for another export's
function withGet(d, index) {
  const made = new Map(index.matches.map((m) => [m.id, m.exported_at]));
  d.get = (id, slot, exported) => {
    if (exported && exported !== made.get(id)) return null;
    const m = d.matches && d.matches[id], i = (d.slots || []).indexOf(slot);
    if (!m || i < 0 || !m.s || !m.s[i]) return null;
    return Object.fromEntries((d.fields || []).map((k, j) => [k, m.s[i][j]]));
  };
  return d;
}

// official (TBA) facts for a team: at one event, or summed over every event loaded
export function official(team, ek) {
  const evs = ek ? [ek] : Object.keys(TBA.events);
  let w = 0, l = 0, t = 0, n = 0, best = null, opr = null;
  for (const k of evs) {
    const ev = TBA.events[k];
    const rk = ev && ev.rankings && ev.rankings.teams && ev.rankings.teams[team];
    if (rk) {
      w += rk.wins; l += rk.losses; t += rk.ties; n++;
      // the same rank at two events: the one with more teams, then by key, whichever file came first
      const c = ev.rankings.count;
      if (!best || rk.rank < best.rank || (rk.rank === best.rank && (c > best.count || (c === best.count && k < best.ek)))) best = { rank: rk.rank, count: ev.rankings.count, ek: k };
    }
    if (ek && ev && ev.coprs && ev.coprs[team] && fin(ev.coprs[team].fuel_total)) opr = ev.coprs[team].fuel_total;
  }
  return n ? { w, l, t, best, events: n, opr } : { opr };
}

// columns of the rankings table: get(row) -> number for sorting (null = no value, always last)
const COLS = [
  { id: "team", label: "Team", get: (r) => +r.team, grp: "team" },
  { id: "n", label: "Matches", title: "matches tracked for this team (in this scope); per-match averages from fewer than the minimum are marked and listed last", get: (r) => r.s.n, grp: "team" },
  { id: "fuel", label: "Fuel / match", title: "estimated fuel scored per match (mean of the pipeline's per-robot estimate); range = mean of the per-match low and high", get: (r) => r.s.fuel, grp: "trk", est: true },
  { id: "auto", label: "Auto", title: "estimated auto fuel per match", get: (r) => r.s.auto, grp: "trk" },
  { id: "tele", label: "Teleop", title: "estimated teleop fuel per match", get: (r) => r.s.tele, grp: "trk" },
  { id: "att", label: "Attempts", title: "scoring attempts per match: fuel sent at its own hub, in or not, counted from the video. Over the matches in which it was counted; a dash: not counted in enough matches yet", get: (r) => r.s.att, grp: "trk" },
  { id: "hub", label: "Attempts seen", title: "fuel sent at its own hub, per match, as far as the software saw it; not all of it went in", get: (r) => r.s.hub, grp: "trk" },
  // passes and dead time: per robot-match analyses joined by the season build (season.json pass_own / dead_s; null = not
  // analysed). The older shot-detector count "pass" (launches classed as passes, any direction) stays in season.json.
  { id: "pown", label: "Passes", noSort: true, title: "passes per match: fuel the robot sent toward its own alliance zone from the neutral zone or the opponents' side (not aimed at a hub; it need not be seen landing). Counts what the software saw: the software does not see every pass. On a number: how many were seen landing inside its own zone", get: (r) => r.s.pass_own, grp: "trk" },
  { id: "shoot", label: "Scoring s", title: "seconds spent scoring or passing per match", get: (r) => r.s.shoot_s, grp: "trk" },
  { id: "dead", label: "Dead s", title: "dead time: seconds per match the robot sat still for no visible reason (still 3 s or more while not scoring or passing and not at its tower in the endgame, or stopped until the end). The auto-teleop pause and stretches of frozen video are left out. What the software saw, from tracked positions", get: (r) => r.s.dead_s, grp: "trk" },
  { id: "dist", label: "Distance ft", title: "distance driven per match, match start to end", get: (r) => r.s.dist_m, grp: "trk" },
  { id: "spd", label: "Top speed ft/s", title: "robust top speed: each match's 95th-percentile speed, then the median over the matches (one false spike cannot set it)", get: (r) => r.s.spd_p95, grp: "trk" },
  { id: "zown", label: "Own zone", title: "share of match time in its own alliance zone", get: (r) => r.s.z_own, grp: "trk" },
  { id: "zmid", label: "Neutral", title: "share of match time in the neutral zone", get: (r) => r.s.z_mid, grp: "trk" },
  { id: "zopp", label: "Opp. zone", title: "share of match time in the opponents' alliance zone", get: (r) => r.s.z_opp, grp: "trk" },
  { id: "det", label: "Detected", title: "share of frames the robot was detected (the rest is estimated position); trust distance, speed and zones in proportion", get: (r) => r.s.det, grp: "trk" },
  { id: "grade", label: "Grade A/B", title: "share of matches whose fuel estimate has confidence grade A or B", get: (r) => gradeAB(r.s), grp: "trk" },
  { id: "soft", label: "Named by software", title: "matches where the team number was read or inferred by software (grey A elsewhere), not entered by hand", get: (r) => r.s.id_soft, grp: "id" },
  { id: "flag", label: "Flagged", title: "matches where the team's alliance is flagged for an identity check", get: (r) => r.s.id_flag, grp: "id" },
  { id: "orank", label: "Rank", title: "official qualification rank (The Blue Alliance); all events: the best rank", get: (r) => (r.o.best ? r.o.best.rank : null), grp: "off", asc: true },
  { id: "orec", label: "W–L–T", title: "official qualification record (The Blue Alliance); all events: summed", get: (r) => (r.o.events ? (r.o.w + 0.5 * r.o.t) / Math.max(1, r.o.w + r.o.l + r.o.t) : null), grp: "off" },
  { id: "oopr", label: "Fuel OPR", title: "official component OPR for fuel (The Blue Alliance): fuel per match solved from alliance totals over all the team's matches at the event; one event only", get: (r) => r.o.opr, grp: "off", evOnly: true },
  // EPA, Statbotics' rating, worked out by frc_vision_scout.epa (older builds: fetched from statbotics.io), in season.json as "sb":
  // one event = the team's EPA at the end of that event; all events = its season EPA (after its last match of the year)
  { id: "sepa", label: "EPA", title: "total EPA (Statbotics' rating): points per match the team adds to its alliance's official score (includes tower / climb points, which have no column here). One event: EPA at the end of that event; all events: the team's season EPA after its last match of the year", get: (r) => sbv(r, "epa"), grp: "sb" },
  { id: "srank", label: "EPA rank", title: "rank by total EPA. One event: among the event's teams (1 = highest); all events: world rank of the season EPA (tooltip on the number: district rank)", get: (r) => sbv(r, r.ek ? "rank" : "rank_w"), grp: "sb", asc: true },
  { id: "sfuel", label: "Fuel EPA", title: "EPA of fuel points only (auto + teleop; 1 point per fuel in an active hub), comparable with Fuel / match and Fuel OPR", get: (r) => sbv(r, "fuel"), grp: "sb" },
  { id: "sauto", label: "Auto fuel", title: "EPA of auto fuel points (no tower points)", get: (r) => sbv(r, "auto"), grp: "sb" },
  { id: "stele", label: "Teleop fuel", title: "EPA of teleop fuel points: transition, the four shifts and the endgame period (no tower points)", get: (r) => sbv(r, "tele"), grp: "sb" },
];
const sbv = (r, k) => (r.sb && fin(r.sb[k]) ? +r.sb[k] : null);
const GRP_CLS = { off: " off-col", sb: " sb-col" };
const SB_SITE = "https://www.statbotics.io";
export const M13_SITE = "https://match13.com";
export const isMatch13 = (season) => !!(season && season.statbotics && season.statbotics.source === "match13.com");
function gradeAB(s) { const g = s.grades || {}; return s.n ? ((g.A || 0) + (g.B || 0)) / s.n : null; }

// how many official matches TBA lists for an event (0 when its file is missing)
export function officialCount(ek) { const ev = TBA.events[ek]; return (ev && ev.matches && ev.matches.length) || 0; }

// ------------------------------------------------------------------ team rankings (one event, or all events)
// el: the container; ek: event key or null (all events); opts.eventSelect: show the event selector (Teams page; choosing
// an event opens that event's Rankings tab); opts.filter(team) -> bool: rows to show (the Teams page search);
// opts.page: draw this many rows, with a button for as many more, in a box of its own whose column names stay in view (the Teams page);
// opts.groups: only these groups of columns (the event page keeps the video numbers and the official ones in separate tables)
export class RankTable {
  constructor(app, el, { eventSelect = false, groups = null, page = 0 } = {}) {
    this.app = app; this.page = page; this.most = page || Infinity; this.el = el; this.eventSelect = eventSelect; this.groups = groups; this.video = !groups || groups.includes("trk");
    this.sort = this.video ? { id: "fuel", desc: true } : { id: "orank", desc: false }; this.showFew = true; this.filter = null;
  }

  render(season, ek) {
    this.season = season; this.ek = ek && season.events[ek] ? ek : null;
    const min = season.min_matches || 3, s = this.ek ? season.events[this.ek] : season.season;
    this.el.innerHTML = `
      <div class="rank-ctl">
        ${this.eventSelect ? `<label class="sel">Event <select data-rank-ev><option value="">All events</option>${Object.entries(season.events).map(([k, e]) => `<option value="${esc(k)}"${k === this.ek ? " selected" : ""}>${esc(e.short_name || e.name || k || "No event")}</option>`).join("")}</select></label>` : ""}
        <label class="chk${this.video ? "" : " hidden"}"><input type="checkbox" data-rank-few${this.showFew ? " checked" : ""}> Show teams with fewer than ${min} matches</label>
      </div>
      ${this.page ? `<div class="table-wrap tall" data-rank-table tabindex="0" role="region" aria-label="All numbers, a table that scrolls"></div><div data-rank-more></div>` : `<div class="table-wrap" data-rank-table></div>`}
      <p class="note small">Click a column heading to sort (again to reverse).${!this.video ? sbNote(season, this.ek) : ` Distances in feet and speeds in ft/s. Fuel per robot is the pipeline's split of the
        score bar's alliance counter by the scoring attempts seen (TBA has alliance totals only), so it depends on partners and on what the camera sees; how
        many attempts go in is not measured. Per-match averages from fewer than ${min} tracked matches are marked <span class="few-tag">few</span> and ranked after the others.
        Robots whose slot has no team number cannot be ranked${s.slots_no_team ? `: ${plural(s.slots_no_team, "robot slot")} in ${plural(s.matches_with_unknown_slots, "match", "matches")} left out` : " (none here)"}.
        ${countedIn(s, "passes") ? `${PASS_NOTE} So they cannot be sorted by. A pass is fuel sent toward the team's own alliance zone from the neutral zone or the
        opponents' side. ` : ""}Dead time is seconds per match standing still for no visible reason. A dash: not counted; * = from only some of the team's matches.
        Identity columns count matches; no identity on this page has been confirmed by a person.${this.groups ? "" : sbNote(season, this.ek)}`}</p>`;
    const sel = this.el.querySelector("[data-rank-ev]");
    if (sel) sel.onchange = (e) => { if (e.target.value) go(`/event/${encodeURIComponent(e.target.value)}/rankings`); };
    this.el.querySelector("[data-rank-few]").onchange = (e) => { this.showFew = e.target.checked; this.renderTable(); };
    this.renderTable();
  }

  rows() {
    const season = this.season, ek = this.ek;
    const out = [];
    for (const [team, t] of Object.entries(season.teams)) {
      const s = ek ? t.events[ek] : t.season;
      if (s) out.push({ team, s, o: official(team, ek), sb: s.sb || null, ek });
    }
    return out;
  }

  renderTable() {
    const min = this.season.min_matches || 3, ek = this.ek, wrap = this.el.querySelector("[data-rank-table]");
    if (!wrap) return;
    // the counted attempts, once a team here has them; until then what the older detector saw
    const counted = Object.values(this.season.teams).some((t) => fin(((ek ? t.events[ek] : t.season) || {}).att));
    const passes = Object.values(this.season.teams).some((t) => fin(((ek ? t.events[ek] : t.season) || {}).pass_own));
    const has = (g) => !this.groups || this.groups.includes(g), cols = COLS.filter((c) => !(c.evOnly && !ek) && has(c.grp) && (this.video || c.id !== "n") && c.id !== (counted ? "hub" : "att") && (c.id !== "pown" || passes));
    const col = cols.find((c) => c.id === this.sort.id) || cols[Math.min(2, cols.length - 1)];
    const dir = this.sort.desc ? -1 : 1;
    let rows = this.rows();
    if (!this.showFew) rows = rows.filter((r) => r.s.n >= min);
    rows.sort((a, b) => {
      const fa = a.s.n < min, fb = b.s.n < min;
      if (fa !== fb) return fa ? 1 : -1;
      const va = col.get(a), vb = col.get(b);
      if (!fin(va) || !fin(vb)) return fin(va) ? -1 : fin(vb) ? 1 : +a.team - +b.team;
      return va === vb ? +a.team - +b.team : (va - vb) * dir;
    });
    // the position number counts every ranked team in the sort, also those the search hides
    let rank = 0;
    for (const r of rows) r.pos = r.s.n < min ? null : ++rank;
    const shown = this.filter ? rows.filter((r) => this.filter(r.team)) : rows;
    const span = (g) => cols.filter((c) => c.grp === g).length;
    const m13 = isMatch13(this.season);
    const colLabel = (c) => (m13 && c.id === "sepa" ? "xP (EPA)" : m13 && c.id === "srank" ? "xP rank" : c.label);
    const head1 = `<tr class="grp"><th colspan="${span("team") + 1}"></th>${has("trk") ? `<th colspan="${span("trk")}" class="g-trk">Tracked from video, per match <span class="est-tag">estimate</span></th>` : ""}
      ${has("id") ? `<th colspan="${span("id")}" class="g-id">Team identity</th>` : ""}${has("off") ? `<th colspan="${span("off")}" class="g-off off-col">${offTag()}</th>` : ""}
      ${!has("sb") ? "" : m13
        ? `<th colspan="${span("sb")}" class="g-sb sb-col"><a class="tba" href="${M13_SITE}" target="_blank" rel="noopener" title="Match 13 xP (EPA) ratings">Match 13 xP (EPA)</a></th>`
        : `<th colspan="${span("sb")}" class="g-sb sb-col"><a class="tba" href="${SB_SITE}${ek ? `/event/${encodeURIComponent(ek)}` : ""}" target="_blank" rel="noopener" title="${ek ? `${esc(ek)} on Statbotics` : "Statbotics"}: ratings from official match scores, not from video">EPA, as on Statbotics</a></th>`}</tr>`;
    const head2 = `<tr><th class="n" title="position in the current sort among teams with at least ${min} matches">#</th>${cols.map((c) => `<th class="${c.id === "team" ? "" : "n"}${GRP_CLS[c.grp] || ""}" ${c.id === col.id ? `aria-sort="${this.sort.desc ? "descending" : "ascending"}"` : ""}>
      ${c.noSort ? `<span title="${esc(c.title)}">${esc(colLabel(c))}</span>` : `<button type="button" class="sort${c.id === col.id ? " on" : ""}" data-sort="${c.id}" title="${esc(c.title || "")}">${esc(colLabel(c))}${c.id === col.id ? (this.sort.desc ? " ▾" : " ▴") : ""}</button>`}</th>`).join("")}</tr>`;
    const body = shown.slice(0, this.most).map((r) => {
      const s = r.s, few = s.n < min, o = r.o;
      const g = s.grades || {};
      const cell = {
        team: `<b>${teamLink(r.team, ek)}</b> ${nickSpan(r.team, ek)}`,
        n: `${s.n}${few ? ` <span class="few-tag" title="fewer than ${min} tracked matches: the averages are not ranked with the others">few</span>` : ""}${s.dnp ? ` <span class="dnp-sup" title="also scheduled in ${s.dnp} match${s.dnp === 1 ? "" : "es"} it did not play (not counted in the averages)">+${s.dnp} DNP</span>` : ""}${s.doubt ? ` <span class="dnp-sup" title="in ${s.doubt} match${s.doubt === 1 ? "" : "es"} it may not have played: its numbers there are left out until the video is checked (not counted in the averages)">+${s.doubt} in doubt</span>` : ""}`,
        fuel: `~${fx(s.fuel)} <span class="dim">(${fx(s.fuel_lo)}–${fx(s.fuel_hi)})</span>`,
        auto: fx(s.auto, 1), tele: fx(s.tele, 1), hub: fx(s.hub, 1), att: xCell(s, "att", fin(s.att) ? `could be ${fx(s.att_lo)} to ${fx(s.att_hi)}${s.att_few ? `; ${plural(s.att_few, "more match", "more matches")} left out, too little was seen` : ""}` : ""), shoot: fx(s.shoot_s, 1),
        pown: xCell(s, "pass_own", fin(s.pass_own_land) ? `${fx(s.pass_own_land, 1)} per match seen landing inside its own zone` : ""),
        dead: xCell(s, "dead_s", ""),
        dist: fx(toFt(s.dist_m)), spd: fx(toFt(s.spd_p95), 1),
        zown: pct(s.z_own), zmid: pct(s.z_mid), zopp: pct(s.z_opp), det: pct(s.det),
        grade: `<span title="${esc(["A", "B", "C", "D", "-"].filter((k) => g[k]).map((k) => `${k === "-" ? "no grade" : k}: ${g[k]}`).join(", "))}">${pct(gradeAB(s))}</span>`,
        soft: s.id_soft ? `<span class="idmark auto" title="named by software in ${s.id_soft} of ${s.n} matches (bumper read, elimination or vote fill); entered by hand in ${s.id_hand}">A</span> ${s.id_soft}/${s.n}` : `0/${s.n}`,
        flag: s.id_flag ? `<span class="diff" title="the team's alliance is flagged for an identity check in ${s.id_flag} match${s.id_flag === 1 ? "" : "es"}">${s.id_flag}</span>` : `<span class="dim">0</span>`,
        orank: o.best ? `${o.best.rank}<span class="dim">/${o.best.count}${!ek && o.events > 1 ? ` ${esc(shortEv(o.best.ek))}` : ""}</span>` : `<span class="dim">–</span>`,
        orec: o.events ? `${o.w}–${o.l}–${o.t}` : `<span class="dim">–</span>`,
        oopr: fin(o.opr) ? fx(o.opr) : `<span class="dim">–</span>`,
        sepa: sbCell(r, "epa"), sfuel: sbCell(r, "fuel"), sauto: sbCell(r, "auto"), stele: sbCell(r, "tele"),
        srank: sbRank(r),
      };
      return `<tr class="${few ? "few" : ""}"><td class="n dim">${r.pos ?? ""}</td>${cols.map((c) => `<td class="${c.id === "team" ? "tm" : "n"}${GRP_CLS[c.grp] || ""}">${cell[c.id]}</td>`).join("")}</tr>`;
    }).join("");
    wrap.innerHTML = shown.length ? `<table class="data rank"><thead>${head1}${head2}</thead><tbody>${body}</tbody></table>`
      : rows.length ? `<p class="dim">No team here matches the search.</p>`
        : `<p class="dim">No team has ${min} or more tracked matches here; tick "Show teams with fewer" to list them.</p>`;
    for (const b of wrap.querySelectorAll("button[data-sort]")) b.onclick = () => {
      const c = COLS.find((x) => x.id === b.dataset.sort);
      if (this.sort.id === c.id) this.sort.desc = !this.sort.desc;
      else this.sort = { id: c.id, desc: !(c.id === "team" || c.asc) };
      this.renderTable();
      if (this.page) { wrap.scrollTop = 0; wrap.querySelector(`[data-sort="${c.id}"]`)?.focus({ preventScroll: true }); }
    };
    const more = this.el.querySelector("[data-rank-more]"), left = shown.length - this.most;
    if (!more) return;
    more.innerHTML = left > 0 ? `<button type="button" class="ec-more">Show ${int(Math.min(this.page, left))} more</button> <span class="note small">${int(this.most)} of ${int(shown.length)} teams</span>` : "";
    if (left > 0) more.firstChild.onclick = () => { this.most += this.page; this.renderTable(); (more.querySelector("button") || wrap).focus({ preventScroll: true }); };
  }
}

const DASH = `<span class="dim">–</span>`;
// the matches behind a team's passes, dead time or attempts; extras_n: season files from before 23 Dec 2026
const BEHIND = { pass_own: "pass_n", dead_s: "dead_n", att: "att_n" };
export const behind = (s, k) => (fin(s[BEHIND[k]]) ? s[BEHIND[k]] : fin(s.extras_n) ? s.extras_n : s.n);
// a cell for one of them: dash without data; tooltip = extra detail and, when only some of the team's matches have the number, how many
function xCell(s, k, detail) {
  if (!fin(s[k])) return DASH;
  const n = behind(s, k), part = n < s.n ? `from ${n} of ${s.n} tracked matches` : "";
  const tip = [detail, part].filter(Boolean).join("; ");
  return tip ? `<span title="${esc(tip)}">${fx(s[k], 1)}${part ? "*" : ""}</span>` : fx(s[k], 1);
}
function sbCell(r, k) { return fin(sbv(r, k)) ? fx(sbv(r, k), 1) : DASH; }
function sbRank(r) {
  const b = r.sb;
  if (r.ek) return b && fin(b.rank) ? `${b.rank}<span class="dim">/${b.of}</span>` : DASH;
  if (!b || !fin(b.rank_w)) return DASH;
  const d = fin(b.rank_d) ? `${String(b.district || "").toUpperCase()} district ${b.rank_d} of ${b.of_d}; ` : "";
  return `<span title="${esc(`${d}world ${b.rank_w} of ${b.of_w} (season EPA)`)}">${b.rank_w}<span class="dim">/${b.of_w}</span></span>`;
}

// the ratings were worked out by the project itself (frc_vision_scout.epa), with Statbotics' method; else they are Statbotics' own
export const ownEpa = (season) => !!(season && season.statbotics && season.statbotics.source === "computed");

// one line for the note under the rankings: where the EPA columns come from and, per event, whether Statbotics had it
function sbNote(season, ek) {
  const sb = season.statbotics;
  if (isMatch13(season)) {
    const e = ek ? sb.events && sb.events[ek] : sb.season;
    return ` xP (EPA) columns: ratings from <a class="tba" href="${M13_SITE}" target="_blank" rel="noopener">Match 13</a>${e && e.fetched ? ` (fetched ${esc(e.fetched)})` : ""}, computed from official match scores, not from video tracking.`;
  }
  if (ownEpa(season)) {
    const e = ek ? sb.events && sb.events[ek] : sb.season;
    return ` EPA columns: worked out by us from official match scores, not from this project's video tracking, the way <a class="tba" href="${SB_SITE}" target="_blank" rel="noopener">Statbotics</a> does it${e && e.fetched ? ` (results of ${esc(e.fetched)})` : ""}; total EPA includes tower points, which have no column here.${e && e.ok ? "" : " None for this event yet."}`;
  }
  if (!sb) return " Statbotics EPA columns: no Statbotics data in this build.";
  const e = ek ? sb.events && sb.events[ek] : sb.season;
  const when = e && e.fetched ? ` (fetched ${esc(e.fetched)})` : "";
  const miss = !e ? " Not fetched for this event yet." : !e.ok ? ` Statbotics has no ratings for this ${ek ? "event" : "season"} (${esc(e.status || "unavailable")}).` : "";
  return ` EPA columns: ratings from <a class="tba" href="${SB_SITE}" target="_blank" rel="noopener">Statbotics</a>${when}, computed from official match scores, not from this project's video tracking; total EPA includes tower points, which have no column here.${miss}`;
}

export function shortEv(ek) {
  const e = TBA.events[ek] && TBA.events[ek].event;
  return (e && e.short_name) || ek;
}
