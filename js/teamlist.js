// The Teams page (/teams): every team as a dot on one hill, the top teams by the same measure, a wall of the teams' icons, and all
// numbers in a fold. Everything is this project's video tracking (season.json); the icons are the teams' FIRST avatars
// (img/teams/, made by dashboard/team_avatars.py).
import { esc, toFt, loadLists } from "./data.js";
import { loadIcons, iconHtml } from "./teamicons.js";
import { nickname } from "./tba.js";
import { loadSeason, loadFigures, RankTable, fin, int } from "./home.js";
import { eventLine, isHouston } from "./eventnames.js";
import { fitCanvas } from "./draw.js";
import { cueRows } from "./scrollcue.js";
import { save, teamRows, teamsCsv, teamsFile } from "./datapage.js";
import { go } from "./route.js";
import { soonLinks } from "./queue.js";
import { averageAt, matchNumbers } from "./teampage.js";
import { eventInfo, ESTIMATES } from "./pages.js";
import { niceMax, nth } from "./eventcharts.js";

const $ = (id) => document.getElementById(id);
const href = (t) => `/team/${encodeURIComponent(t)}`;
const num = (v, dp) => (dp ? v.toFixed(dp) : v < 10 ? v.toFixed(1).replace(/\.0$/, "") : int(Math.round(v)));
// passes are not here on purpose (data.js PASS_NOTE). zero: the scale starts at 0
const MEASURES = [
  { id: "fuel", label: "Fuel", unit: "fuel a match", zero: true },
  { id: "auto", label: "Auto", unit: "fuel in auto", zero: true },
  { id: "att", label: "Attempts", unit: "scoring attempts a match, in or not", zero: true },
  { id: "def_s", label: "Defence", unit: "seconds of close defence a match", zero: true },
  { id: "defd_s", label: "Defended", unit: "seconds a match it was defended", zero: true },
  { id: "dist_m", label: "Distance", unit: "ft a match", conv: toFt },
  { id: "spd_p95", label: "Top speed", unit: "ft/s", conv: toFt, dp: 1 },
];

// ------------------------------------------------------------------ the numbers
// the places to look at: every event, one district's, or Houston's; [{id, name, eks (null: all)}]
export function places(season) {
  const by = new Map();
  for (const ek of Object.keys(season.events).filter(Boolean)) { const l = eventLine(ek, { ...season.events[ek], ...eventInfo(ek) }), k = isHouston(l) ? "Championship" : l.district; by.set(k, [...(by.get(k) || []), ek]); }
  const rank = (k) => (k === "Ontario" ? 0 : k === "Championship" ? 1 : 2);
  return [{ id: "all", name: "All events", eks: null }, ...[...by].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([name, eks]) => ({ id: name, name, eks }))];
}
// attempts and time defended are offered once enough teams have them to compare
export const measuresOf = (season) => MEASURES.filter((m) => (m.id !== "att" && m.id !== "defd_s") || Object.values(season.teams).filter((t) => fin(t.season[m.id])).length >= 10);
// the teams with enough matches there, the highest first: [{team, v, auto (of the fuel), pos}]
// numbers: teampage.js matchNumbers, for the averages at some events only
export function ranking(season, measure, eks, numbers = new Map()) {
  const min = season.min_matches || 3, k = MEASURES.find((m) => m.id === measure), c = k.conv || ((v) => v), out = [];
  for (const [team, t] of Object.entries(season.teams)) {
    const s = averageAt(t, eks, numbers.get(team), min);
    if (!s || s.n < min || !fin(s[measure]) || ((measure === "def_s" || measure === "defd_s" || measure === "att") && !(({ att: s.att_n, def_s: s.def_n, defd_s: s.defd_n })[measure] >= min))) continue;
    out.push({ team, v: c(+s[measure]), auto: fin(s.auto) ? +s.auto : 0 });
  }
  out.sort((a, b) => b.v - a.v || a.team - b.team);
  out.forEach((r, i) => { r.pos = i && out[i - 1].v === r.v ? out[i - 1].pos : i + 1; });
  return out;
}
// a dot per team, stacked over its place on the scale: fills x and y (0 at the ground) of every row, in pixels
export function stack(rows, w, h, zero) {
  const pitch = w > 700 ? 9 : 5.5, vs = rows.map((r) => r.v), hi = Math.max(...vs, 1e-9), lo = zero ? 0 : Math.min(...vs), n = Math.max(1, Math.floor((w - pitch) / pitch)), bins = new Map();
  for (const r of [...rows].reverse()) { r.bin = Math.round(((r.v - lo) / (hi - lo || 1)) * n); r.level = bins.get(r.bin) || 0; bins.set(r.bin, r.level + 1); }
  const top = Math.max(1, ...bins.values()), up = Math.min(pitch, (h - pitch) / top);
  for (const r of rows) { r.x = pitch / 2 + r.bin * pitch; r.y = pitch / 2 + r.level * up; }
  return { lo, hi, r: pitch * 0.42 };
}

// the one team that is meant by what was typed: its number, its whole name, or the only team that fits; else null
export function meant(hits, q, name) {
  const same = hits.filter((t) => t === q || name(t).toLowerCase() === q.toLowerCase());
  return hits.includes(q) ? q : same.length === 1 ? same[0] : hits.length === 1 ? hits[0] : null;
}

// ------------------------------------------------------------------ the page
export class TeamListView {
  constructor(app) {
    this.app = app; this.q = ""; this.measure = "fuel"; this.place = "all"; this.rank = null; this.top = 10; this.wall = false; this.pick = null;
    let t = null;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { if (this.app.view === "teamlist" && this.rows) this.draw(); }, 150); });
  }

  async show() {
    const app = this.app, el = $("view-teamlist"), [season, I] = await Promise.all([loadSeason(app.index).catch(() => null), loadIcons()]);
    if (app.view !== "teamlist") return;
    this.season = season; this.icons = I;
    this.teams = Object.keys(app.index.teams).sort((a, b) => +a - +b);
    if (!season) { el.innerHTML = `<h1>Teams</h1><p class="error">Season numbers not available.</p>`; return; }
    const spots = places(season), seg = (id, label, list, name) => `<div class="ec-seg" id="${id}" role="group" aria-label="${label}">${list.map((x) => `<button type="button" data-v="${esc(x.id)}">${esc(x[name])}</button>`).join("")}</div>`;
    el.innerHTML = `<h1 class="tl-h">Teams</h1>
      <p class="ec-src scout"><span>${int(this.teams.length)} teams, from our video tracking. ${ESTIMATES}</span></p>
      <label class="tl-q"><span class="sr">Find a team</span><input type="search" id="teamFilter" placeholder="Team number or name" autocomplete="off" enterkeyhint="go" value="${esc(this.q)}"></label>
      <div class="tl-found" id="tlFound"></div>
      <div class="tl-seg">${seg("tlMeasure", "What to compare", measuresOf(season), "label")}${seg("tlPlace", "Where", spots, "name")}
        <label class="tl-where">Where <select id="tlWhere">${spots.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label></div>
      <p class="ec-read tl-read" id="tlRead" aria-live="polite"></p>
      <div class="tl-hill"><canvas id="tlHill" aria-hidden="true"></canvas><p class="tl-ax" id="tlAx"></p></div>
      <p class="note small">A dot is one team; tap one to see who it is. Teams with fewer than ${season.min_matches || 3} matches there are left out.</p>
      <div id="tlTop"></div>
      <h2>All teams by number</h2><div class="tl-wall" id="tlWall"></div>
      <p class="note small">The icons are the teams' own FIRST avatars, from The Blue Alliance. A team without one gets a robot we drew.</p>
      <details class="more" id="tlTable"><summary><h2>All numbers</h2></summary><div class="tl-csv"><p>Averages per match, every team.</p><button type="button" class="dt-get" id="tlCsv" aria-label="Download team averages, CSV"><span>Download </span>CSV</button></div><div id="teamsRank"></div></details>`;
    const set = (id, key, v) => { this[key] = v; if (key === "place") $("tlWhere").value = v; for (const b of $(id).children) { b.classList.toggle("on", b.dataset.v === v); b.setAttribute("aria-pressed", String(b.dataset.v === v)); } };
    for (const [id, key] of [["tlMeasure", "measure"], ["tlPlace", "place"]]) {
      set(id, key, this[key]);
      const choose = async (v) => { set(id, key, v); await this.compute(spots); if (this.app.view === "teamlist") { this.draw(); this.paintTop(); } };
      $(id).onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) choose(b.dataset.v); };
      if (key === "place") $("tlWhere").onchange = (e) => choose(e.target.value);
    }
    cueRows(el);
    $("tlCsv").onclick = () => save(teamsFile(), teamsCsv(teamRows(season)));
    const c = $("tlHill"), at = (e) => { const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = r.height - 1 - (e.clientY - r.top); let best = null, d = 26; for (const t of this.rows) { const q = Math.hypot(t.x - x, t.y - y); if (q < d) { d = q; best = t; } } return best; };
    c.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; const t = at(e); c.style.cursor = t ? "pointer" : ""; if (t && t.team !== this.pick) { this.pick = t.team; this.draw(); } });
    c.addEventListener("click", (e) => { const t = at(e); if (t) { this.pick = t.team; this.draw(); } });
    $("tlTop").onclick = (e) => { if (e.target.closest("[data-more]")) { this.top += 40; this.paintTop(); } };
    $("tlWall").onclick = (e) => { if (e.target.closest("[data-more]")) { this.wall = true; this.paintWall(); } };
    $("teamFilter").oninput = (e) => { this.q = e.target.value.trim(); this.search(); };
    $("teamFilter").onkeydown = (e) => { const t = e.key === "Enter" && meant(this.hits(), this.q, nickname); if (t) { e.preventDefault(); go(href(t)); } };
    $("tlTable").ontoggle = () => { if ($("tlTable").open) this.table(); };
    await this.compute(spots);
    if (app.view !== "teamlist") return;
    this.search(); this.paintTop(); this.paintWall();
  }

  // every event together is in season.json; for some of them the matches' own numbers are fetched, once
  async compute(spots) {
    const place = this.place, spot = spots.find((p) => p.id === place) || spots[0];
    if (spot.eks) await loadLists(this.app.index, spot.eks);
    const numbers = spot.eks ? matchNumbers(this.app.index, await loadFigures(this.app.index)) : undefined;
    if (place !== this.place) return; // another place was chosen meanwhile
    this.spot = spot; this.numbers = numbers;
    this.rows = ranking(this.season, this.measure, this.spot.eks, this.numbers);
  }

  // digits match the start of the team number, words match the nickname
  hits() { const q = this.q.toLowerCase(); return !q ? [] : this.teams.filter((t) => t.startsWith(q) || (!/^\d+$/.test(q) && nickname(t).toLowerCase().includes(q))); }
  search() {
    const list = this.hits(), n = window.matchMedia("(max-width: 700px)").matches ? 4 : 8;
    $("tlFound").innerHTML = !this.q ? "" : list.length ? list.slice(0, n).map((t) => `<a href="${href(t)}">${iconHtml(this.icons, t)}<b>${esc(t)}</b><span>${esc(nickname(t))}</span></a>`).join("") + (list.length > n ? `<p>and ${int(list.length - n)} more</p>` : "") : `<p>No team matches \u201c${esc(this.q)}\u201d.</p>`;
    // a team that is only at events still in the queue: say where
    const q = this.q; if (!list.length && /^\d+$/.test(q)) this.app.waiting().then((all) => { const soon = all.filter((e) => e.teams.includes(q)); if (soon.length && this.q === q && $("tlFound")) $("tlFound").innerHTML = `<p>Team ${esc(q)} has no numbers yet. It played at ${soonLinks(soon)}.</p>`; });
    this.found = new Set(list);
    if (this.q) this.pick = list.length ? list[0] : null; // no match: no team is shown, not the last one
    this.draw();
    if (this.rank) { this.rank.filter = this.q ? (t) => this.found.has(String(t)) : null; this.rank.renderTable(); }
  }

  draw() {
    const { ctx: g, w, h } = fitCanvas($("tlHill")), k = MEASURES.find((m) => m.id === this.measure), rows = this.rows;
    if (!(w > 0)) return;
    g.clearRect(0, 0, w, h);
    if (!rows.length) { $("tlRead").textContent = "No team has enough matches there."; $("tlAx").innerHTML = ""; return; }
    const S = stack(rows, w, h - 22, k.zero), me = rows.find((r) => r.team === this.pick), none = this.q && !this.found.size && !this.pick, show = me || (this.pick || none ? null : rows[0]);
    for (const r of rows) { const hit = this.q && this.found.has(r.team); g.fillStyle = hit ? "#ffd83a" : "#6d7b91"; g.globalAlpha = this.q && !hit ? 0.45 : 1; g.beginPath(); g.arc(r.x, h - 1 - r.y, S.r, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
    if (show) {
      const y = h - 1 - show.y, left = show.x > w - 60;
      g.strokeStyle = "#ffd83a"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(show.x, y); g.lineTo(show.x, 16); g.stroke();
      g.fillStyle = "#ffd83a"; g.beginPath(); g.arc(show.x, y, S.r + 3, 0, Math.PI * 2); g.fill();
      g.font = "700 14px system-ui, sans-serif"; g.textBaseline = "top"; g.textAlign = left ? "right" : "left"; g.fillText(show.team, show.x + (left ? 4 : -4), 0);
    }
    const who = show ? show.team : this.pick;
    $("tlRead").innerHTML = none ? "" : `${iconHtml(this.icons, who)}<span><a href="${href(who)}">${esc(who)} ${esc(nickname(who))}</a><br>${show ? `<b>${num(show.v, k.dp)}</b> ${k.unit}, ${nth(show.pos)} of ${int(rows.length)}` : "not enough matches there"}</span>`;
    $("tlAx").innerHTML = [S.lo, (S.lo + S.hi) / 2, S.hi].map((v, i) => `<span>${num(v, k.dp)}${i === 2 ? ` ${k.unit}` : ""}</span>`).join("");
  }

  paintTop() {
    const k = MEASURES.find((m) => m.id === this.measure), rows = this.rows.slice(0, this.top), fuel = this.measure === "fuel", max = rows.length ? (k.zero ? rows[0].v : niceMax(rows[0].v)) : 1, w = (v) => `${((v / max) * 100).toFixed(1)}%`;
    $("tlTop").innerHTML = `<h2>${this.spot.id === "all" ? "Top teams of the season" : `Top teams, ${esc(this.spot.name)}`}</h2>${fuel ? `<p class="ec-bars tp-bkey"><span class="au">Auto</span><span>Rest of the match</span></p>` : ""}
      <div class="tl-top${fuel ? " fuel" : ""}">${rows.map((r) => `<a href="${href(r.team)}"><span class="p">${r.pos}</span>${iconHtml(this.icons, r.team)}<span class="t"><b>${esc(r.team)}</b><span>${esc(nickname(r.team))}</span></span><span class="b"><i style="width:${w(r.v)}">${fuel ? `<em style="width:${((Math.min(r.auto, r.v) / (r.v || 1)) * 100).toFixed(1)}%"></em>` : ""}</i></span><span class="v">${num(r.v, k.dp)}</span></a>`).join("")}</div>
      ${this.rows.length > this.top ? `<button type="button" class="ec-more" data-more>Show more</button>` : ""}`;
  }

  paintWall() {
    const first = window.matchMedia("(max-width: 700px)").matches ? 30 : 72, list = this.wall ? this.teams : this.teams.slice(0, first);
    $("tlWall").innerHTML = list.map((t) => `<a href="${href(t)}" title="${esc(nickname(t))}">${iconHtml(this.icons, t)}<b>${esc(t)}</b></a>`).join("") + (list.length < this.teams.length ? `<button type="button" class="ec-more" data-more>Show all ${int(this.teams.length)} teams</button>` : "");
  }

  table() {
    if (!this.rank) this.rank = new RankTable(this.app, null, { eventSelect: true, page: 50 });
    this.rank.el = $("teamsRank");
    this.rank.filter = this.q ? (t) => this.found.has(String(t)) : null;
    this.rank.render(this.season, null);
  }
}
