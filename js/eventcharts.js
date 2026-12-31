// The pictures on an event's page (pages.js EventView), in three groups that never share a chart, except the last one:
//   official results (The Blue Alliance): skyline, bracket
//   scouting (this project's video tracking): strips, zones, trends
//   ratings (Statbotics' EPA, or The Blue Alliance's OPR when Statbotics has none): ratings
//   both, to check one against the other: agreement
// Each has a plain function that works the numbers out (tested in tests/dashboard/event_charts.test.mjs) and one that draws.
import { esc, toFt, PASS_NOTE } from "./data.js";
import { TBA, nickname, teamLink } from "./tba.js";
import { fin, fx } from "./home.js";
import { cueEdges } from "./scrollcue.js";

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const quantile = (sorted, q) => { const p = (sorted.length - 1) * q, i = Math.floor(p); return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (p - i); };
export const nth = (n) => `${n.toLocaleString("en-US")}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
// the end of an axis: the first round number at or above v
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * e).find((x) => x >= v * 0.999);
}
// how to scroll there: at once for visitors who asked for less movement
export const glide = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const teamHref = (t) => `/team/${encodeURIComponent(t)}`;
const matchHref = (r) => (r.t ? `/match/${encodeURIComponent(r.t.id)}` : null);
const isPlayed = (o) => !!o && fin(o.red.score) && fin(o.blue.score) && o.red.score >= 0 && o.blue.score >= 0;

// ------------------------------------------------------------------ official: every match, red up and blue down
export function skyline(rows) {
  return rows.filter((r) => isPlayed(r.o)).map((r) => ({ label: r.label, red: r.o.red.score, blue: r.o.blue.score, winner: r.o.winner || "", playoff: r.playoff, href: matchHref(r), soon: r.soon }));
}
export const SKY_MIN = 6; // fewer matches than this make no picture
export function skylineHtml(list) {
  if (list.length < SKY_MIN) return "";
  const n = list.length, top = Math.max(1, ...list.flatMap((m) => [m.red, m.blue])), d = {};
  const add = (c, i, y0, y1) => { (d[c] = d[c] || []).push(`M${i} ${y0}V${y1.toFixed(1)}h.78V${y0}`); };
  list.forEach((m, i) => { add(`red${m.winner === "red" ? " w" : ""}`, i, 99, 99 - (m.red / top) * 99); add(`blue${m.winner === "blue" ? " w" : ""}`, i, 101, 101 + (m.blue / top) * 99); });
  const po = list.findIndex((m) => m.playoff), best = list.reduce((a, m, i) => (Math.max(m.red, m.blue) > Math.max(list[a].red, list[a].blue) ? i : a), 0);
  return `<section class="ec-sky" data-best="${best}">
    <div class="ec-plot"><svg viewBox="0 0 ${n} 200" preserveAspectRatio="none" aria-hidden="true">${Object.entries(d).map(([c, v]) => `<path class="${c}" d="${v.join("")}"/>`).join("")}</svg><span class="ec-at"></span></div>
    <div class="ec-ends" aria-hidden="true">${po > 0 ? `<span style="width:${((po / n) * 100).toFixed(2)}%">Qualifications</span><span>Playoffs</span>` : `<span>${po === 0 ? "Playoffs" : "Qualifications"}</span>`}</div>
    <p class="ec-read" aria-live="polite"></p></section>`;
}
export function bindSkyline(root, list) {
  const sec = root.querySelector(".ec-sky");
  if (!sec) return;
  const plot = sec.querySelector(".ec-plot"), at = sec.querySelector(".ec-at"), read = sec.querySelector(".ec-read"), best = +sec.dataset.best;
  let cur = -1;
  const show = (i, first = false) => {
    if (i === cur) return;
    cur = i;
    const m = list[i], s = (a) => `<span class="${a}${m.winner === a ? " w" : ""}">${m[a]}</span>`;
    at.style.left = `${((i + 0.39) / list.length) * 100}%`;
    read.innerHTML = `${first ? "Highest score: " : ""}${m.href ? `<a href="${m.href}">${esc(m.label)}</a>` : `<b>${esc(m.label)}</b>`} ${s("red")} ${s("blue")}${m.href || m.soon ? "" : ` <span class="dim">not tracked</span>`}`;
  };
  const pick = (e) => { const b = plot.getBoundingClientRect(); show(Math.max(0, Math.min(list.length - 1, Math.floor(((e.clientX - b.left) / b.width) * list.length)))); };
  plot.addEventListener("pointermove", pick);
  plot.addEventListener("pointerdown", pick);
  show(best, true);
}

// ------------------------------------------------------------------ official: the playoff bracket
// The eight-alliance double elimination bracket every 2026 event played: for each playoff match its column (the round), its
// height in the column (in matches), and the two matches its alliances come from (W = the winner, L = the loser). A loss in the
// upper half leads to the lower half, a loss there ends the event. All 22 events with playoffs here follow it (22 Dec 2026).
const BRACKET = {
  1: [0, 0], 2: [0, 1], 3: [0, 2], 4: [0, 3], 7: [1, 0.5, "W1", "W2"], 8: [1, 2.5, "W3", "W4"], 11: [3, 1.5, "W7", "W8"],
  5: [1, 4, "L1", "L2"], 6: [1, 5, "L3", "L4"], 10: [2, 4, "W5", "L8"], 9: [2, 5, "W6", "L7"], 12: [3, 4.5, "W10", "W9"], 13: [4, 4.5, "W12", "L11"],
};
const ROUND1 = { 1: [1, 8], 2: [4, 5], 3: [2, 7], 4: [3, 6] }; // the alliances of round 1: match -> [red, blue]
const same = (a, b) => a.filter((t) => b.includes(t)).length >= 2; // one alliance, a backup robot standing in or not
export function bracket(rows, { seeds = true } = {}) {
  const po = rows.filter((r) => r.playoff && isPlayed(r.o)), sf = new Map(), alliances = [];
  for (const r of po) if (r.o.comp_level === "sf") sf.set(r.o.set, r); // a match played again: the last one counts
  const finals = po.filter((r) => r.o.comp_level === "f");
  const find = (teams) => alliances.find((a) => same(a.teams, teams)) || null;
  for (const n of [1, 2, 3, 4]) if (sf.has(n)) ["red", "blue"].forEach((c, i) => alliances.push({ id: alliances.length, seed: seeds ? ROUND1[n][i] : null, teams: sf.get(n).o[c].teams }));
  const side = (r, c) => { const a = find(r.o[c].teams); return { color: c, id: a ? a.id : null, seed: a ? a.seed : null, teams: r.o[c].teams, score: r.o[c].score, won: r.o.winner === c }; };
  const games = Object.keys(BRACKET).filter((n) => sf.has(+n)).map((n) => ({ n: +n, col: BRACKET[n][0], y: BRACKET[n][1], from: BRACKET[n].slice(2), href: matchHref(sf.get(+n)), soon: sf.get(+n).soon, sides: ["red", "blue"].map((c) => side(sf.get(+n), c)) }));
  let final = null;
  if (finals.length) {
    const first = finals[0], sides = ["red", "blue"].map((c) => ({ ...side(first, c), scores: finals.map((r) => { const o = same(r.o.red.teams, first.o[c].teams) ? "red" : "blue"; return { score: r.o[o].score, won: r.o.winner === o }; }) }));
    for (const x of sides) { x.wins = x.scores.filter((g) => g.won).length; x.won = x.wins >= 2; }
    final = { sides, games: finals.map((r, i) => ({ label: `F${i + 1}`, name: r.label, href: matchHref(r), soon: r.soon })) };
  }
  return { complete: games.length === 13 && !!final, games, final };
}
const listOf = (t) => t.map((x) => TBA.index && !(TBA.index.teams || {})[x] ? teamLink(x) : `<a class="teamlink" href="${teamHref(x)}">${esc(x)}</a>`).join(", ").replace(/, ([^,]*)$/, " and $1");
export function championHtml(B) {
  const w = B.final && B.final.sides.find((x) => x.won), l = B.final && B.final.sides.find((x) => x !== w);
  if (!w) return "";
  return `<p class="ec-champ"><b>${listOf(w.teams)}</b> won the event${w.seed ? ` as alliance ${w.seed}` : ""}, beating ${l.seed ? `alliance ${l.seed}` : listOf(l.teams)} by ${w.wins} matches to ${l.wins} in the final.</p>`;
}
const CW = 184, CG = 16, CH = 66, PITCH = 78, TOP = 24, GAP = 26, FW = 240; // card width and gap, card height and pitch, room for the headings, final's width
export function bracketHtml(B) {
  if (!B.complete) return "";
  const X = (c) => c * (CW + CG), Y = (y) => TOP + y * PITCH + (y >= 4 ? GAP : 0), mid = (g) => Y(g.y) + CH / 2, by = new Map(B.games.map((g) => [g.n, g]));
  const fin = { x: X(5), y: (mid(by.get(11)) + mid(by.get(13))) / 2 - CH / 2 }, W = X(5) + FW, H = Y(5) + CH;
  const line = (x0, y0, x1, y1) => `M${x0} ${y0}H${x1 - CG / 2}V${y1}H${x1}`;
  const lines = B.games.flatMap((g) => g.from.filter((f) => f[0] === "W").map((f) => { const p = by.get(+f.slice(1)); return line(X(p.col) + CW, mid(p), X(g.col), mid(g)); }))
    .concat([11, 13].map((n) => line(X(by.get(n).col) + CW, mid(by.get(n)), fin.x, fin.y + CH / 2))).join("");
  const sd = (x, scores) => `<span class="s ${x.color}${x.won ? " w" : ""}"${x.id === null ? "" : ` data-a="${x.id}"`}>${x.seed ? `<i>${x.seed}</i>` : ""}<span class="tm">${x.teams.map((t) => `<span>${esc(t)}</span>`).join("")}</span>${scores}</span>`;
  const cards = B.games.map((g) => {
    const lost = g.from.filter((f) => f[0] === "L").map((f) => f.slice(1)), sub = lost.length === 2 ? `losers of ${lost.join(" and ")}` : lost.length ? `with the loser of ${lost[0]}` : "";
    const inner = `<span class="h">Match ${g.n}${sub ? `<small>${sub}</small>` : ""}</span>${g.sides.map((x) => sd(x, `<b>${x.score}</b>`)).join("")}`, at = `class="gm" style="left:${X(g.col)}px;top:${Y(g.y)}px"`;
    return g.href ? `<a ${at} href="${g.href}">${inner}</a>` : `<div ${at}${g.soon ? "" : ` title="not tracked"`}>${inner}</div>`;
  }).join("");
  const F = B.final;
  // the rounds are the columns; the buttons show only where the bracket does not fit (bindBracket)
  const rounds = `<div class="jumps ec-rounds" role="group" aria-label="Scroll the bracket to a round" hidden><span aria-hidden="true">Round</span>${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="ec-more" data-x="${X(n - 1)}" aria-label="Round ${n}">${n}</button>`).join("")}<button type="button" class="ec-more" data-x="${fin.x}">Final</button></div>`;
  return `${rounds}<div class="ec-br" tabindex="0" role="group" aria-label="Playoff bracket, scrolls sideways"><div class="in" style="width:${W}px;height:${H}px">
    <svg width="${W}" height="${H}" aria-hidden="true"><path d="${lines}"/></svg>
    <p class="hd" style="top:0">Upper bracket</p><p class="hd" style="top:${Y(4)}px;width:${CW}px">Lower bracket<small>Teams with one loss. Another one and they are out.</small></p>
    ${cards}<div class="gm fin" style="left:${fin.x}px;top:${fin.y}px"><span class="h">Final<span class="gs">${F.games.map((g) => (g.href ? `<a href="${g.href}" aria-label="${esc(g.name)}">${g.label}</a>` : `<span title="${esc(g.name)}${g.soon ? "" : ", not tracked"}">${g.label}</span>`)).join("")}</span></span>${F.sides.map((x) => sd(x, x.scores.map((k) => `<b class="${k.won ? "k" : ""}">${k.score}</b>`).join(""))).join("")}</div></div></div>`;
}
// the faded edge and the buttons to a round; pointing at an alliance marks it in every match it played
export function bindBracket(root) {
  const el = root.querySelector(".ec-br");
  if (!el) return;
  const rounds = root.querySelector(".ec-rounds");
  cueEdges(el, (fits) => { rounds.hidden = fits; });
  // a round stops clear of the faded edge, with the end of the one before it in sight
  rounds.onclick = (e) => { const b = e.target.closest("[data-x]"); if (b) el.scrollTo({ left: Math.max(0, +b.dataset.x - 30), behavior: glide() }); };
  const mark = (id) => { for (const s of el.querySelectorAll(".s")) s.classList.toggle("me", id !== null && s.dataset.a === id); };
  el.addEventListener("pointerover", (e) => { const s = e.target.closest(".s[data-a]"); mark(s && e.pointerType === "mouse" ? s.dataset.a : null); });
  el.addEventListener("pointerleave", () => mark(null));
}

// ------------------------------------------------------------------ scouting: each robot's matches
export const METRICS = [
  { id: "fuel", label: "Fuel", unit: "fuel", note: "Fuel scored in a match." },
  { id: "auto", label: "Auto", unit: "fuel", note: "Fuel scored in auto." },
  { id: "att", label: "Attempts", unit: "attempts", note: "Fuel sent at the hub in a match, in or not. Matches in which it was not counted, or too little was seen, are left out." },
  { id: "pass_own", label: "Passes", unit: "passes", plain: true, note: `Fuel sent towards its own zone. ${PASS_NOTE}` },
  { id: "def_s", label: "Defence", unit: "seconds", note: "Close defence: seconds within 5 ft of an opponent on their side of the field. Blocking in the neutral zone is not counted." },
  { id: "defd_s", label: "Defended", unit: "seconds", note: "Seconds it was defended: in its own zone with an opponent within 5 ft. Blocking in the neutral zone is not counted." },
  { id: "dist_m", label: "Distance", unit: "ft", conv: toFt, note: "Feet driven in a match." },
  { id: "dead_s", label: "Stopped", unit: "seconds", note: "Seconds standing still for no visible reason." },
];
// team -> its tracked matches in order: [{id, label, playoff, <metric>: value or null}]; no-shows and doubtful slots left out
export function teamGames(rows, figs) {
  const out = new Map();
  if (!figs || !figs.get) return out;
  for (const r of rows) {
    if (!r.t) continue;
    const m = (figs.matches || {})[r.t.id] || {}, skip = new Set([...(m.dnp || []), ...(m.doubt || [])]);
    for (const [slot, team] of Object.entries(r.t.teams || {})) {
      const f = team && !skip.has(slot) ? figs.get(r.t.id, slot) : null;
      if (!f) continue;
      const g = { id: r.t.id, label: r.label, playoff: r.playoff };
      for (const k of METRICS) g[k.id] = fin(f[k.id]) ? (k.conv ? k.conv(+f[k.id]) : +f[k.id]) : null;
      if (f.att_few === 1) { g.attMin = g.att; g.att = null; } // only a floor: not in averages and charts
      if (!out.has(String(team))) out.set(String(team), []);
      out.get(String(team)).push(g);
    }
  }
  return out;
}
export const metricsOf = (games) => METRICS.filter((k) => [...games.values()].some((l) => l.some((g) => g[k.id] !== null)));
// what the list can be ordered by, and the number at the end of each row: a figure of the team's matches (keys of strips().list)
export const SORTS = [
  { id: "avg", label: "Average" },
  { id: "max", label: "Highest", note: "Highest is a team's best match." },
  { id: "min", label: "Lowest", note: "Lowest is a team's worst match: one breakdown is enough to make it low." },
  { id: "lo", label: "Middle low", note: "Middle low is the lower end of the middle half: about a quarter of a team's matches were below it." },
  { id: "hi", label: "Middle high", note: "Middle high is the upper end of the middle half: about a quarter of a team's matches were above it." },
];
export function strips(games, metric, sort = "avg") {
  const list = [];
  for (const [team, all] of games) {
    const pts = all.filter((g) => g[metric] !== null).map((g) => ({ v: g[metric], label: g.label, playoff: g.playoff }));
    if (!pts.length) continue;
    const s = pts.map((p) => p.v).sort((a, b) => a - b);
    list.push({ team, pts, avg: mean(s), lo: quantile(s, 0.25), hi: quantile(s, 0.75), min: s[0], max: s[s.length - 1] });
  }
  return { max: niceMax(Math.max(0, ...list.flatMap((t) => t.pts.map((p) => p.v)))), list: list.sort((a, b) => (metric === "pass_own" ? 0 : b[sort] - a[sort] || b.avg - a.avg) || a.team - b.team) }; // passes: by team number (PASS_NOTE)
}
const who = (t) => { const n = nickname(t); return `<span class="t"><b>${esc(t)}</b><span class="nk">${esc(n)}</span></span>`; };
const more = (n, shown, key) => (n > shown ? `<button type="button" class="ec-more" data-more="${key}">Show all ${n} teams</button>` : "");
export function stripsHtml(S, metric, shown, sort = "avg") {
  const by = SORTS.find((o) => o.id === sort), k = METRICS.find((m) => m.id === metric), x = (v) => `${((v / S.max) * 100).toFixed(1)}%`;
  return `<p class="ec-skey${k.plain ? " plain" : ""}"><span class="d">Qualification</span><span class="d po">Playoff</span><span class="av">Average</span><span class="bd">Middle half</span></p>
    <div class="ec-rows ec-strips${k.plain ? " plain" : ""}"><div class="r ax" aria-hidden="true"><span></span><span class="tr">${[0, S.max / 2, S.max].map((v) => `<i style="left:${x(v)}">${+v.toFixed(1)}</i>`).join("")}</span><span class="v">${by.label.toLowerCase()}, <span>${k.unit}</span></span></div>
    ${S.list.slice(0, shown).map((t) => `<a class="r" href="${teamHref(t.team)}">${who(t.team)}<span class="tr"><i class="bd" style="left:${x(t.lo)};right:${(100 - (t.hi / S.max) * 100).toFixed(1)}%"></i>${t.pts.map((p) => `<i class="d${p.playoff ? " po" : ""}" style="left:${x(p.v)}" title="${esc(p.label)}: ${Math.round(p.v)} ${k.unit}"></i>`).join("")}<i class="av" style="left:${x(t.avg)}"></i></span><span class="v">${t[sort] < 10 && t[sort] % 1 ? t[sort].toFixed(1) : Math.round(t[sort])}</span></a>`).join("")}
    </div>${more(S.list.length, shown, "strips")}`;
}

// ------------------------------------------------------------------ scouting: defence
// season_matches.json "def_s" (src/frc_vision_scout/defence.py): seconds of teleop within 5 ft of an opponent, both past the
// neutral zone on that opponent's side; null when the robot was seen too little to say. Of the robots that spend over a minute there, 95 % reach 10 s; of those that stay out of there none do (22 Dec 2026)
export const DEF_MIN = 10, DEF_EVENT = 20;
export const defended = (g) => g.def_s !== null && g.def_s >= DEF_MIN; // it played defence
export const wasDefended = (g) => fin(g.defd_s) && g.defd_s >= DEF_MIN; // "defd_s", the same seconds seen from the other robot
// "1 in 5"; above 3 in 10 the nearest simple fraction, "2 in 5"
export function oneIn(share) {
  if (!(share > 0)) return "none";
  if (share <= 0.3) return `1 in ${Math.round(1 / share)}`;
  const [a, b] = [[1, 1], [9, 10], [4, 5], [3, 4], [2, 3], [3, 5], [1, 2], [2, 5], [1, 3]].reduce((x, y) => (Math.abs(y[0] / y[1] - share) < Math.abs(x[0] / x[1] - share) ? y : x));
  return a === b ? "all" : `${a} in ${b}`;
}
export const DEF_NOTE = `Close defence is time within 5 ft of an opponent on their side of the field; a robot played defence in a match with at least ${DEF_MIN} seconds of it. Blocking in the neutral zone is not counted, nor is a robot that has stopped for 15 seconds.`;
// events: season.json events, those with "defence": {qm: [robots that played it, robots counted], playoff: [...], s_match}
export function defenceHtml(events, ek, games) {
  const e = (events[ek] || {}).defence;
  if (!e) return "";
  // events are compared from DEF_EVENT matches on: a finals event of 2 or 16 matches says little about how much is usual
  const big = (x) => x.defence && x.matches >= DEF_EVENT, all = Object.values(events).filter(big).map((x) => x.defence), ranked = big(events[ek]) && all.length > 2, total = [e.qm[0] + e.playoff[0], e.qm[1] + e.playoff[1]], share = ([a, n]) => (n ? a / n : null), typical = (k) => { const v = all.map((x) => share(x[k])).filter((x) => x !== null); return v.length ? mean(v) : null; };
  const rows = [["Qualifications", share(e.qm), typical("qm")], ["Playoffs", share(e.playoff), typical("playoff")]].filter((r) => r[1] !== null), top = Math.max(0.4, ...rows.flat().filter((x) => typeof x === "number")), w = (v) => `${((v / top) * 100).toFixed(1)}%`;
  const place = 1 + all.filter((x) => x.s_match > e.s_match).length, pc = (v) => `${Math.round(v * 100)}%`;
  const teams = [...games].map(([team, l]) => { const g = l.filter((x) => x.def_s !== null); return { team, n: g.length, d: g.filter(defended).length }; }).filter((t) => t.d >= 2).sort((a, b) => b.d / b.n - a.d / a.n || b.d - a.d).slice(0, 5);
  return `<p class="ec-say"><b>${oneIn(share(total))}</b> robots played defence in a match here. Together they spent ${Math.round(e.s_match)} seconds a match on it${ranked ? `, ${place === 1 ? "the most" : place === all.length ? "the least" : nth(place)} of ${all.length} events` : ""}.${big(events[ek]) ? "" : ` That is from ${events[ek].matches} matches only.`}</p>
    <div class="ec-rows ec-def">${rows.map(([n, v, t]) => `<div class="r"><span class="nm">${n}</span><span class="tr"><i style="width:${w(v)}"></i>${t !== null && all.length > 2 ? `<s style="left:${w(t)}" title="average event: ${pc(t)}"></s>` : ""}</span><span class="v">${pc(v)}</span></div>`).join("")}</div>
    ${all.length > 2 ? `<p class="ec-defkey">Share of robots playing defence <span>average event</span></p>` : ""}
    ${teams.length ? `<h3>Most often on defence</h3><div class="ec-rows ec-def">${teams.map((t) => `<a class="r" href="${teamHref(t.team)}">${who(t.team)}<span class="tr"><i style="width:${pc(t.d / t.n)}"></i></span><span class="v">${t.d} of ${t.n}</span></a>`).join("")}</div>` : ""}
    <p class="note small">${DEF_NOTE}</p>`;
}

// ------------------------------------------------------------------ scouting: where each robot spends the match
export const ZONES = [["own", "Own zone"], ["mid", "Middle"], ["opp", "Opponents' zone"]];
export function zones(season, ek, by) {
  const list = [];
  for (const [team, t] of Object.entries(season.teams)) {
    const s = t.events[ek];
    if (!s || !fin(s.z_own)) continue;
    list.push({ team, n: s.n, own: s.z_own, mid: (s.z_mid || 0) + (s.z_bump || 0), opp: s.z_opp || 0 }); // the bumps lie between the own zone and the middle
  }
  return list.sort((a, b) => b[by] - a[by] || a.team - b.team);
}
export function zonesHtml(list, by, shown) {
  return `<div class="by-${by}"><div class="ec-key" role="group" aria-label="Order the teams by">${ZONES.map(([id, name]) => `<button type="button" data-zone="${id}" class="z-${id}${id === by ? " on" : ""}" aria-pressed="${id === by}">${name}</button>`).join("")}</div>
    <div class="ec-rows ec-zones">${list.slice(0, shown).map((t) => `<a class="r" href="${teamHref(t.team)}" title="${esc(t.team)}: ${ZONES.map(([id, n]) => `${n.toLowerCase()} ${Math.round(t[id] * 100)}%`).join(", ")}">${who(t.team)}<span class="bar">${ZONES.map(([id]) => `<i class="z-${id}" style="flex-grow:${(t[id] * 1000).toFixed(0)}"></i>`).join("")}</span><span class="v">${Math.round(t[by] * 100)}%</span></a>`).join("")}</div></div>${more(list.length, shown, "zones")}`;
}

// ------------------------------------------------------------------ scouting: who scored more, or less, as the event went on
export const TREND_MIN = 6, TREND_DIFF = 10; // matches needed, and the change in fuel per match worth showing
// first half of a team's tracked qualification matches against the second half (the middle one of an odd number is in neither)
export function trends(games) {
  const list = [];
  for (const [team, all] of games) {
    const v = all.filter((g) => !g.playoff && g.fuel !== null).map((g) => g.fuel);
    if (v.length < TREND_MIN) continue;
    const h = Math.floor(v.length / 2), a = mean(v.slice(0, h)), b = mean(v.slice(-h));
    list.push({ team, v, a, b, diff: b - a });
  }
  list.sort((p, q) => q.diff - p.diff);
  return { up: list.filter((t) => t.diff >= TREND_DIFF).slice(0, 5), down: list.filter((t) => t.diff <= -TREND_DIFF).slice(-5).reverse() };
}
export function trendsHtml(T) {
  if (!T.up.length && !T.down.length) return "";
  const top = Math.max(1, ...[...T.up, ...T.down].flatMap((t) => t.v));
  const row = (t) => `<a class="r" href="${teamHref(t.team)}">${who(t.team)}<span class="sp" aria-hidden="true">${t.v.map((v) => `<i style="height:${Math.max(2, (v / top) * 100).toFixed(0)}%"></i>`).join("")}</span><span class="v">${Math.round(t.a)} to <b>${Math.round(t.b)}</b></span></a>`;
  return `<div class="ec-trends">${[["Scoring more", T.up], ["Scoring less", T.down]].filter(([, l]) => l.length).map(([h, l]) => `<div><h3>${h}</h3><div class="ec-rows">${l.map(row).join("")}</div></div>`).join("")}</div>`;
}

// ------------------------------------------------------------------ ratings: official rank beside the rating
// kind: "xP" when Match 13 xP is present, "EPA" when Statbotics has the event, else "OPR" (The Blue Alliance); null when neither has it
export function ratings(season, ek) {
  const ev = TBA.events[ek] || {}, rk = (ev.rankings && ev.rankings.teams) || {}, co = ev.coprs || {};
  const m13 = !!(season && season.statbotics && season.statbotics.source === "match13.com");
  const teams = new Set([...Object.keys(rk), ...Object.keys(co), ...Object.keys(season.teams).filter((t) => season.teams[t].events[ek])]);
  const list = [...teams].map((team) => {
    const sb = ((season.teams[team] || { events: {} }).events[ek] || {}).sb || {}, c = co[team] || {}, r = rk[team];
    return { team, rank: r ? r.rank : null, rec: r ? `${r.wins}–${r.losses}${r.ties ? `–${r.ties}` : ""}` : "", rp: r && r.sort && fin(r.sort[0]) ? r.sort[0] : null, epa: fin(sb.epa) ? sb.epa : null, epaAuto: fin(sb.auto) ? sb.auto : null, opr: fin(c.points) ? c.points : null, oprAuto: fin(c.fuel_auto) ? c.fuel_auto : null };
  });
  const kind = list.some((t) => t.epa !== null) ? (m13 ? "xP" : "EPA") : list.some((t) => t.opr !== null) ? "OPR" : null, k = kind === "EPA" || kind === "xP" ? "epa" : "opr";
  for (const t of list) { t.val = kind ? t[k] : null; t.auto = kind ? t[`${k}Auto`] : null; }
  list.filter((t) => t.val !== null).sort((a, b) => b.val - a.val).forEach((t, i) => { t.pos = i + 1; });
  return { kind, ranked: list.some((t) => t.rank !== null), list };
}
// places between the two ranks before a mark is shown: a sixth of the teams, at least five
export const farOf = (R) => Math.max(5, Math.round(R.list.length / 6));
export function ratingsHtml(R, by) {
  const none = 1e9, key = by === "rank" ? (t) => t.rank ?? none : (t) => t.pos ?? none, list = [...R.list].sort((a, b) => key(a) - key(b) || a.team - b.team);
  const far = farOf(R), top = Math.max(1, ...list.map((t) => t.val || 0)), w = (v) => `${((Math.max(0, v) / top) * 100).toFixed(1)}%`;
  return `${R.kind ? `<p class="ec-bars"><span class="au">Auto</span><span>Rest of the match</span></p>` : ""}<div class="ec-rows ec-rate"><div class="r ax"><span class="rk">Rank</span><span></span><span class="rec">Record</span><span class="rp">RP per match</span><span class="ebh">${R.kind ? `Points added per match (${R.kind})` : ""}</span><span class="pos">${R.kind ? `${R.kind} rank` : ""}</span></div>
    ${list.map((t) => { const d = t.rank && t.pos ? t.rank - t.pos : 0, auto = Math.min(Math.max(0, t.auto || 0), Math.max(0, t.val || 0));
    return `<a class="r" href="${teamHref(t.team)}"><span class="rk">${t.rank ?? "–"}</span>${who(t.team)}<span class="rec">${t.rec}</span><span class="rp">${fx(t.rp, 2)}</span><span class="eb"><i class="au" style="width:${w(auto)}"></i><i style="width:${w((t.val || 0) - auto)}"></i></span><span class="v">${fx(t.val)}</span><span class="pos">${t.pos ?? "–"}${Math.abs(d) >= far ? `<em class="${d > 0 ? "up" : "dn"}" title="rated ${Math.abs(d)} places ${d > 0 ? "above" : "below"} its rank">${d > 0 ? "▲" : "▼"}</em>` : ""}</span></a>`; }).join("")}</div>`;
}

// ------------------------------------------------------------------ our fuel estimate against the rating's
export function agreement(season, ek, R) {
  const co = (TBA.events[ek] || {}).coprs || {}, min = season.min_matches || 3, pts = [];
  for (const [team, t] of Object.entries(season.teams)) {
    const s = t.events[ek];
    if (!s || s.n < min || !fin(s.fuel)) continue;
    const x = R.kind === "EPA" ? (s.sb || {}).fuel : (co[team] || {}).fuel_total;
    if (fin(x)) pts.push({ team, x: Math.max(0, +x), y: +s.fuel });
  }
  return pts.sort((a, b) => b.x + b.y - a.x - a.y);
}
export function agreementHtml(pts, kind) {
  if (pts.length < 5) return "";
  const lab = kind === "EPA" ? "EPA" : "OPR";
  const W = 360, H = 300, L = 34, B = 34, top = niceMax(Math.max(...pts.flatMap((p) => [p.x, p.y]))), X = (v) => L + (v / top) * (W - L - 12), Y = (v) => H - B - (v / top) * (H - B - 10);
  // names: the highest first, then those furthest from the line; one that would cover another name or a dot is left out
  const boxes = pts.map((p) => [X(p.x) - 4, Y(p.y) - 4, X(p.x) + 4, Y(p.y) + 4]), off = [...pts].sort((a, b) => Math.abs(b.y - b.x) - Math.abs(a.y - a.x));
  let names = "";
  for (const p of new Set([...pts.slice(0, 8), ...off.slice(0, 8), ...pts])) {
    const w = String(p.team).length * 6.6, x = X(p.x), y = Y(p.y);
    const at = [[x + 6, y + 4], [x - 6 - w, y + 4], [x - w / 2, y - 7], [x - w / 2, y + 15]].find(([a, b]) => a > L && a + w < W && b < H - B && !boxes.some((q) => a < q[2] && a + w > q[0] && b - 9 < q[3] && b + 1 > q[1]));
    if (!at) continue;
    boxes.push([at[0], at[1] - 9, at[0] + w, at[1] + 1]);
    names += `<text x="${at[0].toFixed(1)}" y="${at[1].toFixed(1)}">${esc(p.team)}</text>`;
  }
  const ticks = [0, top / 2, top];
  return `<svg class="ec-agree" viewBox="0 0 ${W} ${H}" role="img" aria-label="Each team's fuel per match, our estimate from video against the ${lab} for fuel. Most teams lie near the line where the two are equal.">
    ${ticks.map((v) => `<path class="gr" d="M${X(v).toFixed(1)} ${Y(0)}V${Y(top)}M${X(0)} ${Y(v).toFixed(1)}H${X(top)}"/><text class="tk" x="${X(v).toFixed(1)}" y="${H - B + 14}" text-anchor="middle">${v}</text>${v ? `<text class="tk" x="${L - 5}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>` : ""}`).join("")}
    <path class="eq" d="M${X(0)} ${Y(0)}L${X(top)} ${Y(top)}"/>
    <text class="tk rt" x="${X(top)}" y="${H - 4}" text-anchor="end">${lab} for fuel</text><text class="tk sc" x="${L + 5}" y="20">Our estimate</text>
    ${pts.map((p) => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.6"><title>${esc(p.team)}: ours ${Math.round(p.y)}, ${lab} ${Math.round(p.x)}</title></circle>`).join("")}${names}</svg>`;
}
