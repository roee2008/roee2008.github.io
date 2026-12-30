// The match page's Robots tab: the six robots side by side, then one of them in detail (where it was, its fuel shift by
// shift), and the full tables in a fold. Everything here is this project's video tracking; passes and defence come from
// season_matches.json, the rest from the match's meta.json.
import { SLOTS, slotOrder, scoutRow, summaryRow, teamLabel, teamShort, teamHtml, isAbsent, absentWhy, isDoubtful, doubtWhy, doubtShort, esc, ftNum, nameShares } from "./data.js";
import { fitCanvas, fieldTransform } from "./draw.js";
import { darkField } from "./autoview.js";
import { drawHeat } from "./heat.js";
import { ZONES } from "./eventcharts.js";
import { teamLink, nickname } from "./tba.js";

const fin = Number.isFinite;
const fmt = (v, d = 0) => (v === null || v === undefined || !fin(+v) ? "–" : (+v).toFixed(d));
// a robot's team as a link, or its slot when the team is not known
export const teamOf = (meta, s) => (meta.robots[s].team ? teamLink(teamLabel(meta, s), meta.event_key) : teamHtml(meta, s, String));
const pct = (v) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
export const PERIOD_NAME = { auto: "Auto", shift1: "Transition", shift2: "Shift 1", shift3: "Shift 2", shift4: "Shift 3", shift5: "Shift 4", shift6: "End game", post: "After the buzzer", total: "Total", teleop: "Teleop" };

// ------------------------------------------------------------------ side by side
// one robot's non-ball numbers; null where there is none (no figures, or the robot's numbers are left out)
export function robotNumbers(meta, s, figs) {
  if (isAbsent(meta, s) || isDoubtful(meta, s)) return null;
  const sc = scoutRow(meta, s) || {}, sm = summaryRow(meta, s) || {}, f = (figs && figs.get(meta.id, s, meta.exported_at)) || {};
  const n = (v) => (fin(v) ? v : null), ft = +ftNum(sm.distance_m ?? sc.distance_m), spd = +ftNum(sm.p95_speed_mps, 1);
  return { ft: n(ft), spd: n(spd), def: n(f.def_s), defd: n(f.defd_s), dead: n(f.dead_s) };
}
const ALL = [["ft", "Distance", " ft"], ["spd", "Top speed", " ft/s"], ["def", "Defence", " s"], ["defd", "Defended", " s"], ["dead", "Stopped", " s"]];
// a bar for one number
export function barHtml(v, range, full) {
  const x = (q) => ((q / (full || 1)) * 100).toFixed(1), [lo, hi] = range || [];
  return `<span class="eb-bar"><i style="width:${v && full ? Math.max(1.5, +x(v)) : 0}%"></i>${fin(lo) && hi > lo ? `<u style="left:${x(lo)}%;width:${x(hi - lo)}%" title="could be ${lo} to ${hi}"></u>` : ""}</span>`;
}
const widths = (cols) => cols.map(([k]) => `minmax(0,${k === "def" || k === "defd" || k === "dead" ? 0.85 : 1}fr)`).join(" ");
export function compareHtml(meta, figs, sel) {
  const rows = slotOrder(meta).map((s) => [s, robotNumbers(meta, s, figs)]), has = (k) => rows.some(([, n]) => n && n[k] !== null), COLS = ALL.filter(([k]) => (k !== "defd" && k !== "dead") || has(k));
  const top = Object.fromEntries(COLS.map(([k]) => [k, Math.max(0, ...rows.map(([, n]) => (n && n[k]) || 0))]));
  const SECONDS = ["def", "defd", "dead"], least = (k) => (SECONDS.includes(k) ? 5 : 0);
  const full = Object.fromEntries(COLS.map(([k]) => [k, Math.max(top[k], SECONDS.includes(k) ? 10 : 0)]));
  return `<div class="rb-cmp" style="--cols:${widths(COLS)};--cols-s:${widths(COLS.filter(([k]) => !(COLS.length > 4 && k === "dead")))}"><div class="r ax"><span>Team</span>${COLS.map(([k, name]) => `<span class="k-${k}">${name}</span>`).join("")}</div>
    ${rows.map(([s, n]) => `<button type="button" class="r ${meta.robots[s].alliance}${s === sel ? " on" : ""}" data-slot="${s}" aria-pressed="${s === sel}"><b class="tm">${esc(teamShort(meta, s))}</b>${n
      ? COLS.map(([k, name, u]) => { const v = n[k]; return `<span class="c k-${k}${v !== null && v > 0 && v >= least(k) && v === top[k] && k !== "dead" ? " top" : ""}"><span class="sr">${name} </span>${v === null ? `<span title="not counted">–</span>` : `${k === "spd" ? v.toFixed(1) : Math.round(v)}<small>${u}</small>`}${barHtml(v, null, full[k])}</span>`; }).join("")
      : `<span class="no">${isAbsent(meta, s) ? "Did not play this match" : doubtShort(meta, s)}</span>`}</button>`).join("")}</div>`;
}
// what the reader of the table has to know
export function compareNote() {
  return "Pick a robot to see its match below. The highest in a column is yellow. A dash means not counted.";
}
export function oneCamera(meta) {
  const b = meta.broadcast, v = meta.alliance_views;
  return !!b && b.end_views === false && !!v && v.note === "layout without alliance views";
}
export function cameraNote(meta) {
  return oneCamera(meta) ? "One camera only: robots behind the hub can be out of sight." : "";
}
// where each of the six was, as small heat maps: the quick look, and another way to pick a robot
export function mapsHtml(meta) {
  const on = slotOrder(meta).filter((s) => meta.robots[s].heat && !isAbsent(meta, s) && !isDoubtful(meta, s));
  return on.length ? `<h2 class="rb-h">Where each robot was</h2><div class="rb-maps">${on.map((s) => `<button type="button" class="${meta.robots[s].alliance}" data-slot="${s}"><b>${esc(teamShort(meta, s))}</b><canvas data-heat="${s}" role="img" aria-label="Where ${esc(teamShort(meta, s))} spent the match, red end on the left"></canvas></button>`).join("")}</div>` : "";
}
// the robot shown first: the one that drove the furthest
export function topRobot(meta) {
  const v = (s) => { const n = robotNumbers(meta, s, null); return n ? n.ft ?? 0 : -1; };
  return SLOTS.reduce((a, b) => (v(b) > v(a) ? b : a));
}

// ------------------------------------------------------------------ one robot
function zoneBar(meta, s) {
  const sm = summaryRow(meta, s);
  if (!sm) return "";
  const own = meta.robots[s].alliance, opp = own === "red" ? "blue" : "red", v = (k) => sm[`s_${k}`] || 0;
  const z = { own: v(`${own}_alliance_zone`), mid: v("neutral_zone") + v("red_hub_bump_trench") + v("blue_hub_bump_trench"), opp: v(`${opp}_alliance_zone`) }, tot = z.own + z.mid + z.opp;
  if (!(tot > 0)) return "";
  return `<div class="by-opp"><p class="ec-bars tp-zkey">${ZONES.map(([id, n]) => `<span class="z-${id}">${n}</span>`).join("")}</p>
    <div class="ec-zones tp-zones"><span class="bar">${ZONES.map(([id, n]) => `<i class="z-${id}" style="flex-grow:${(z[id] / tot * 1000).toFixed(0)}" title="${n}: ${fmt(z[id])} seconds">${z[id] / tot >= 0.12 ? `${fmt(z[id])} s` : ""}</i>`).join("")}</span></div></div>`;
}
// how far to trust a robot's numbers, in a sentence or two
export function sureText(meta, s) {
  const q = nameShares(meta, s), seen = (summaryRow(meta, s) || {}).detected_frac;
  return `${fin(seen) ? `The software saw it directly for ${pct(seen)} of the match.` : ""}${q ? ` It was sure of the number for ${pct(q.pc)} of the robot's time on the field.` : ""}`.trim();
}
// the note on a robot that did not play, without how that was checked (its tooltip on the score box keeps it)
export const shortNote = (t) => String(t || "").split(/ Checked by /)[0];
export function robotDetail(meta, s, mode) {
  const nick = meta.robots[s].team ? nickname(teamLabel(meta, s), meta.event_key) : "";
  const head = `<h2 class="rb-h ${meta.robots[s].alliance}">${teamOf(meta, s)}${nick ? ` <span class="t-nick">${esc(nick)}</span>` : ""}</h2>`;
  if (isAbsent(meta, s) || isDoubtful(meta, s)) {
    const w = isAbsent(meta, s) ? absentWhy(meta, s) : doubtWhy(meta, s);
    return `${head}<p class="ec-lead">${isAbsent(meta, s) ? "Did not play this match. " : ""}${esc(shortNote(w.note))}</p>`;
  }
  const sm = summaryRow(meta, s) || {};
  const say = [fin(sm.distance_m) ? `Drove <b>${ftNum(sm.distance_m)} ft</b>, ${ftNum(sm.mean_speed_mps, 1)} ft/s on average${fin(sm.p95_speed_mps) ? ` (top speed <b>${ftNum(sm.p95_speed_mps, 1)} ft/s</b>)` : ""}.` : "", sureText(meta, s)].filter(Boolean);
  return `${head}<p class="ec-lead">${say.join(" ")}</p>
    <div class="rb-one">
      <section><div class="rb-t"><h3>Where it was</h3><div class="ec-seg" id="mapModeSeg" role="group" aria-label="Field view"><button type="button" data-mode="heat" class="${mode === "heat" ? "on" : ""}">Time spent</button><button type="button" data-mode="path" class="${mode === "path" ? "on" : ""}">Path</button></div></div>
        <canvas class="rb-map" id="rbMap" aria-label="${mode === "heat" ? "Where the robot spent the match" : "The robot's path"} on the field, red end on the left"></canvas>
        <p class="note small">${mapNote(mode)}</p>
        ${zoneBar(meta, s)}
        <button type="button" class="ec-more" data-play="${esc(meta.id)}" data-slot="${s}">Watch it in the replay</button></section>
    </div>`;
}

// ------------------------------------------------------------------ the field picture (red end on the left, as in the replay)
export function drawRobotMap(canvas, field, meta, s, mode) {
  const { ctx: g, w, h } = fitCanvas(canvas);
  if (!(w > 0 && h > 0)) return;
  const T = fieldTransform(field, w, h, 0.1, 0), rob = meta.robots[s];
  darkField(g, field, T, true);
  if (mode === "heat") drawHeat(g, T, rob.heat); else drawPath(g, T, rob);
}
function drawPath(g, T, rob) {
  const p = rob.path, n = p.x.length;
  let first = null, last = null;
  g.save(); g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#fff"; g.lineWidth = 1.5;
  for (let i = 1; i < n; i++) {
    if (p.x[i - 1] === null || p.x[i] === null) continue;
    const a = T.px(p.x[i - 1], p.y[i - 1]), b = T.px(p.x[i], p.y[i]), guess = p.status[i] === "c" || p.status[i - 1] === "c";
    if (!first) first = a; last = b;
    g.globalAlpha = guess ? 0.35 : 0.8; g.setLineDash(guess ? [2, 4] : []);
    g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
  }
  g.globalAlpha = 1; g.setLineDash([]);
  for (const [at, c] of [[first, "#63c98b"], [last, "#ffd83a"]]) if (at) { g.fillStyle = c; g.beginPath(); g.arc(...at, 5, 0, Math.PI * 2); g.fill(); }
  g.restore();
}
const mapNote = (mode) => (mode === "heat" ? "Yellow is where it spent the most time." : "It starts at the green dot and ends at the yellow one. Dotted where the camera lost it.");

// ---------------------------------------------------------------- tables
export function scoutingTable(meta, figs = null) {
  const order = slotOrder(meta), src = (meta.tables.robot_summary || meta.tables.scouting_summary || []).slice().sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  if (!src.length) return `<p class="dim">No numbers for this match.</p>`;
  const nums = Object.fromEntries(src.map((r) => [r.slot, robotNumbers(meta, r.slot, figs)]));
  const more = [["def", "Defence s"], ["defd", "Defended s"], ["dead", "Stopped s"]].filter(([k]) => Object.values(nums).some((n) => n && n[k] !== null)), span = 3 + more.length;
  return `<table class="data"><thead><tr><th>Team</th><th class="n">Distance ft</th><th class="n">Top speed ft/s</th><th class="n">Seen</th>${more.map(([, name]) => `<th class="n">${name}</th>`).join("")}
    </tr></thead><tbody>
    ${src.map((r) => isAbsent(meta, r.slot) ? `<tr class="absent"><td><b>${teamOf(meta, r.slot)}</b></td><td colspan="${span}" class="dim">did not play</td></tr>` : isDoubtful(meta, r.slot) ? `<tr class="doubt"><td><b>${teamOf(meta, r.slot)}</b></td><td colspan="${span}" class="dim">numbers left out</td></tr>` : `<tr><td><b>${teamOf(meta, r.slot)}</b></td><td class="n">${ftNum(r.distance_m)}</td><td class="n">${ftNum(r.p95_speed_mps, 1)}</td><td class="n">${pct(r.detected_frac)}</td>${more.map(([k]) => `<td class="n">${fmt(nums[r.slot] ? nums[r.slot][k] : null)}</td>`).join("")}</tr>`).join("")}
    </tbody></table>`;
}
