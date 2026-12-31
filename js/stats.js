// The match page's Robots tab: the six robots side by side, then one of them in detail (where it was, its fuel shift by
// shift), and the full tables in a fold. Everything here is this project's video tracking; passes and defence come from
// season_matches.json, the rest from the match's meta.json.
import { SLOTS, slotOrder, periodsOf, scoutRow, summaryRow, fuelRows, teamLabel, teamShort, teamHtml, isAbsent, absentWhy, isDoubtful, doubtWhy, doubtShort, esc, ftNum, fuelMethod, nameShares, attemptsOf, PASS_NOTE, throwsNote } from "./data.js";
import { fitCanvas, fieldTransform } from "./draw.js";
import { darkField } from "./autoview.js";
import { drawHeat } from "./heat.js";
import { ZONES, niceMax } from "./eventcharts.js";
import { teamLink, nickname } from "./tba.js";

const fin = Number.isFinite;
const fmt = (v, d = 0) => (v === null || v === undefined || !fin(+v) ? "–" : (+v).toFixed(d));
// a robot's team as a link, or its slot when the team is not known
export const teamOf = (meta, s) => (meta.robots[s].team ? teamLink(teamLabel(meta, s), meta.event_key) : teamHtml(meta, s, String));
const pct = (v) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
// the pipeline's shift1 is the 10 s transition, shift2 to shift5 the four alliance shifts, shift6 the end game
export const PERIOD_NAME = { auto: "Auto", shift1: "Transition", shift2: "Shift 1", shift3: "Shift 2", shift4: "Shift 3", shift5: "Shift 4", shift6: "End game", post: "After the buzzer", total: "Total", teleop: "Teleop" };
const PERIOD_SHORT = { ...PERIOD_NAME, shift1: "Trans.", shift6: "End", post: "After" };

function fuelByPeriod(meta, s) {
  const by = {};
  for (const r of fuelRows(meta, s)) by[r.period] = r;
  return by;
}

// ------------------------------------------------------------------ side by side
// one robot's numbers; null where there is none (no figures, or the robot's numbers are left out)
export function robotNumbers(meta, s, figs) {
  if (isAbsent(meta, s) || isDoubtful(meta, s)) return null;
  const sc = scoutRow(meta, s) || {}, sm = summaryRow(meta, s) || {}, f = (figs && figs.get(meta.id, s, meta.exported_at)) || {}, at = attemptsOf(meta, s);
  const n = (v) => (fin(v) ? v : null), ft = +ftNum(sm.distance_m ?? sc.distance_m);
  return { fuel: n(sc.total_fuel_est), auto: n(sc.auto_fuel_est), range: { fuel: [sc.total_fuel_low, sc.total_fuel_high], auto: [sc.auto_fuel_low, sc.auto_fuel_high], att: at && !at.few ? [at.lo, at.hi] : null }, att: at && at.n, few: !!(at && at.few), pass: n(f.pass_own), def: n(f.def_s), defd: n(f.defd_s), ft: n(ft) };
}
// attempts and passes are columns only where a robot of the match has them; a dash in them means not counted
const ALL = [["fuel", "Fuel", ""], ["auto", "In auto", ""], ["att", "Attempts", ""], ["pass", "Passes", ""], ["def", "Defence", " s"], ["defd", "Defended", " s"], ["ft", "Distance", " ft"]];
// a bar with how low and how high the estimate could be as a thin line through its end
export function barHtml(v, range, full) {
  const x = (q) => ((q / (full || 1)) * 100).toFixed(1), [lo, hi] = range || [];
  return `<span class="eb-bar"><i style="width:${v && full ? Math.max(1.5, +x(v)) : 0}%"></i>${fin(lo) && hi > lo ? `<u style="left:${x(lo)}%;width:${x(hi - lo)}%" title="could be ${lo} to ${hi}"></u>` : ""}</span>`;
}
// the row under an alliance's robots: all its fuel, and what of it no robot in the rows above has, so that the rows add up to it.
// null without a count (an older export)
export function allianceTotal(meta, a) {
  const r = (meta.tables.alliance_fuel || []).find((x) => x.alliance === a && x.period === "total");
  if (!r) return null;
  const n = r.counter_balls, mine = SLOTS.filter((s) => meta.robots[s].alliance === a && !isAbsent(meta, s) && !isDoubtful(meta, s));
  if (!fin(n)) return { n: null, why: "Not known" };
  if (mine.length && mine.every((s) => !fin((scoutRow(meta, s) || {}).total_fuel_est))) return { n, why: "Not known which robot scored how much" };
  const parts = [["robot left out", r.robots_in_doubt], ["human player", r.human_player], ["not known", r.unattributed]].filter(([, v]) => v > 0).map(([name, v]) => `<span class="nb">${name} ${v}</span>`);
  return { n, why: parts.length ? `with ${parts.join(", ")}` : "" };
}
function totalHtml(meta, a) {
  const t = allianceTotal(meta, a);
  return t ? `<div class="r tot ${a}"><b class="tm"><span class="sr">${a === "red" ? "Red" : "Blue"} alliance, </span>Total</b><b class="c"><span class="sr">Fuel </span>${t.n ?? "–"}</b><span class="why">${t.why}</span></div>` : "";
}
// narrower columns for the seconds of defence; on a phone no distance, and no passes when all seven columns are there (both are under "All numbers")
const widths = (cols) => cols.map(([k]) => `minmax(0,${k === "def" || k === "defd" ? 0.78 : 1}fr)`).join(" ");
export function compareHtml(meta, figs, sel) {
  const rows = slotOrder(meta).map((s) => [s, robotNumbers(meta, s, figs)]), has = (k) => rows.some(([, n]) => n && n[k] !== null), COLS = ALL.filter(([k]) => (k !== "att" && k !== "pass" && k !== "defd") || has(k));
  const top = Object.fromEntries(COLS.map(([k]) => [k, Math.max(0, ...rows.map(([, n]) => (n && n[k]) || 0))]));
  // the fuel columns are drawn to the highest any estimate could be, so every range fits; seconds of defence to 10 at least, and fewer than 5 are not worth a highlight
  const SECONDS = ["def", "defd"], least = (k) => (SECONDS.includes(k) ? 5 : 0);
  const full = Object.fromEntries(COLS.map(([k]) => [k, Math.max(top[k], SECONDS.includes(k) ? 10 : 0, ...rows.map(([, n]) => (n && n.range[k] && n.range[k][1]) || 0))]));
  return `<div class="rb-cmp${COLS.length > 5 ? " many" : ""}${COLS.length > 6 ? " most" : ""}" style="--cols:${widths(COLS)};--cols-s:${widths(COLS.filter(([k]) => !(COLS.length > 5 && k === "ft") && !(COLS.length > 6 && k === "pass")))}"><div class="r ax"><span>Team</span>${COLS.map(([k, name]) => `<span class="k-${k}">${name}</span>`).join("")}</div>
    ${rows.map(([s, n], i) => `<button type="button" class="r ${meta.robots[s].alliance}${s === sel ? " on" : ""}" data-slot="${s}" aria-pressed="${s === sel}"><b class="tm">${esc(teamShort(meta, s))}</b>${n
      ? COLS.map(([k, name, u]) => { const v = n[k]; return `<span class="c${k === "ft" || k === "pass" ? ` k-${k}` : ""}${v !== null && v > 0 && v >= least(k) && v === top[k] && k !== "pass" ? " top" : ""}"><span class="sr">${name} </span>${v === null ? `<span title="not counted">–</span>` : `${k === "att" && n.few ? `<span class="sr">at least </span>` : ""}${Math.round(v)}<small>${k === "att" && n.few ? "+" : u}</small>`}${barHtml(v, n.range[k], full[k])}</span>`; }).join("")
      : `<span class="no">${isAbsent(meta, s) ? "Did not play this match" : doubtShort(meta, s)}</span>`}</button>${i % 3 === 2 ? totalHtml(meta, meta.robots[s].alliance) : ""}`).join("")}</div>`;
}
// what the reader of the table has to know, only about the columns that are there
export function compareNote(meta, figs) {
  const N = SLOTS.map((s) => robotNumbers(meta, s, figs)).filter(Boolean), att = N.filter((n) => n.att !== null);
  return ["Pick a robot to see its match below. The highest in a column is yellow. The thin line on a bar shows how far off the estimate could be.",
    att.length ? `Attempts are fuel sent at the hub, in or not.${att.some((n) => n.few) ? " A + means at least that many: too few were seen to count them all." : ""}${att.length < N.length ? " A dash: not counted." : ""}` : "",
    N.some((n) => n.pass !== null) ? PASS_NOTE : "", throwsNote(meta)].filter(Boolean).join(" ");
}
// a broadcast that showed one camera's picture over the whole frame, without the two close views of the hubs (meta.broadcast and
// meta.alliance_views, written by the pipeline for every match): what that means for the numbers. Where there are close views but no
// robot's attempts were counted, only that: the table has no column for them then. Else ""
export function oneCamera(meta) {
  const b = meta.broadcast, v = meta.alliance_views;
  return !!b && b.end_views === false && !!v && v.note === "layout without alliance views";
}
export function cameraNote(meta) {
  const counted = SLOTS.some((s) => attemptsOf(meta, s));
  if (!oneCamera(meta)) return counted || !meta.broadcast || !meta.alliance_views ? "" : "Scoring attempts were not counted in this match.";
  return `One camera only: ${counted ? "" : "scoring attempts could not be counted, and "}robots behind the hub can be out of sight.`;
}
// where each of the six was, as small heat maps: the quick look, and another way to pick a robot
export function mapsHtml(meta) {
  const on = slotOrder(meta).filter((s) => meta.robots[s].heat && !isAbsent(meta, s) && !isDoubtful(meta, s));
  return on.length ? `<h2 class="rb-h">Where each robot was</h2><div class="rb-maps">${on.map((s) => `<button type="button" class="${meta.robots[s].alliance}" data-slot="${s}"><b>${esc(teamShort(meta, s))}</b><canvas data-heat="${s}" role="img" aria-label="Where ${esc(teamShort(meta, s))} spent the match, red end on the left"></canvas></button>`).join("")}</div>` : "";
}
// the robot shown first: the one with the most fuel
export function topRobot(meta) {
  const v = (s) => { const n = robotNumbers(meta, s, null); return n ? n.fuel ?? 0 : -1; };
  return SLOTS.reduce((a, b) => (v(b) > v(a) ? b : a));
}

// ------------------------------------------------------------------ one robot
function periodBars(meta, s) {
  const by = fuelByPeriod(meta, s), list = periodsOf(meta);
  if (!Object.keys(by).length) return `<p class="dim">No fuel estimate for this match.</p>`;
  const hub = (meta.hub_active_by_period || {})[meta.robots[s].alliance] || {}, est = (p) => (by[p] && by[p].fuel_est) || 0, gone = Object.values(by).some((r) => r.fuel_not_known === true), lost = (p) => gone && (!by[p] || by[p].fuel_not_known === true) || (by[p] && !fin(by[p].fuel_est)) || !(meta.tables.robot_fuel || []).some((r) => r.period === p); // no robot has a row: that shift was not told apart
  const top = niceMax(Math.max(5, ...list.map((p) => (by[p] && by[p].fuel_high) || 0))), h = (v) => `${((v / top) * 100).toFixed(1)}%`;
  const off = (p) => hub[p] !== undefined && hub[p] <= 0;
  if (list.every(lost)) return `<p class="dim">Not known${gone && !meta.not_shown ? ": the scoreboard in the video broke" : " for this match"}.</p>`;
  return `<div class="rb-per">${list.map((p) => { if (lost(p)) return `<div title="${PERIOD_NAME[p]}: not known"><b>–</b><span class="pl"></span><em>${PERIOD_SHORT[p]}</em></div>`;
    const r = by[p], e = est(p), lo = r ? r.fuel_low ?? e : 0, hi = r ? r.fuel_high ?? e : 0;
    return `<div class="${off(p) ? "off" : ""}" title="${esc(`${PERIOD_NAME[p]}: about ${e} fuel${r ? `, could be ${lo} to ${hi}` : ""}${off(p) ? "; its hub was not counting" : ""}`)}"><b>${e}</b><span class="pl"><i class="${p === "auto" ? "au" : ""}" style="height:${h(e)}"></i>${hi > lo ? `<u style="bottom:${h(lo)};height:${h(hi - lo)}"></u>` : ""}</span><em>${PERIOD_SHORT[p]}</em></div>`; }).join("")}</div>`;
}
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
  const sc = scoutRow(meta, s) || {}, sm = summaryRow(meta, s) || {};
  const at = attemptsOf(meta, s), tries = !at ? "" : at.few ? `At least <b>${at.n}</b> scoring attempts were seen.` : `It took about <b>${at.n} scoring attempts</b>${fin(at.lo) ? `, between ${at.lo} and ${at.hi}` : ""}.`;
  const say = [sc.fuel_not_known ? `Its fuel is not known: the scoreboard in the video broke.${fin(sc.auto_fuel_est) ? ` In auto it scored ${sc.auto_fuel_est > 0 ? `about <b>${sc.auto_fuel_est}</b>` : "none"}.` : ""}` : fin(sc.total_fuel_est) ? `About <b>${sc.total_fuel_est} fuel</b>${fin(sc.total_fuel_low) ? `, somewhere between ${sc.total_fuel_low} and ${sc.total_fuel_high}` : ""}${sc.share_of_alliance_fuel > 0 ? `: ${pct(sc.share_of_alliance_fuel)} of its alliance's` : ""}.` : "", tries,
    fin(sm.distance_m) ? `Drove <b>${ftNum(sm.distance_m)} ft</b>, ${ftNum(sm.mean_speed_mps, 1)} ft/s on average.` : "", sureText(meta, s)].filter(Boolean);
  return `${head}<p class="ec-lead">${say.join(" ")}</p>
    <div class="ec-grid rb-two">
      <section><h3>Fuel through the match</h3>${periodBars(meta, s)}
        <p class="note small">The thin line shows how far off an estimate could be. A greyed shift is one in which its hub was not counting.</p></section>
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
  const order = slotOrder(meta), rows = (meta.tables.scouting_summary || []).slice().sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  if (!rows.length) return `<p class="dim">No numbers for this match.</p>`;
  const rng = (e, l, h) => !fin(e) ? "–" : `${fmt(e)} <span class="dim">(${fmt(l)}–${fmt(h)})</span>`;
  // the season file's columns, so nothing the comparison leaves out on a phone is lost
  const nums = Object.fromEntries(rows.map((r) => [r.slot, robotNumbers(meta, r.slot, figs)])), more = [["pass", "Passes"], ["def", "Defence s"], ["defd", "Defended s"]].filter(([k]) => Object.values(nums).some((n) => n && n[k] !== null)), span = 7 + more.length;
  return `<table class="data"><thead><tr><th>Team</th><th class="n">Distance ft</th><th class="n">Seen</th><th class="n">Scoring or passing s</th>
    <th class="n">Auto fuel</th><th class="n">Teleop fuel</th><th class="n">Total fuel</th><th class="n">Share of alliance</th>${more.map(([, name]) => `<th class="n">${name}</th>`).join("")}
    </tr></thead><tbody>
    ${rows.map((r) => isAbsent(meta, r.slot) ? `<tr class="absent"><td><b>${teamOf(meta, r.slot)}</b></td><td colspan="${span}" class="dim">did not play</td></tr>` : isDoubtful(meta, r.slot) ? `<tr class="doubt"><td><b>${teamOf(meta, r.slot)}</b></td><td colspan="${span}" class="dim">numbers left out</td></tr>` : `<tr><td><b>${teamOf(meta, r.slot)}</b></td><td class="n">${ftNum(r.distance_m)}</td><td class="n">${pct(r.detected_frac)}</td>
      <td class="n">${fmt(r.seconds_shooting, 1)}</td><td class="n">${rng(r.auto_fuel_est, r.auto_fuel_low, r.auto_fuel_high)}</td>
      <td class="n">${rng(r.teleop_fuel_est, r.teleop_fuel_low, r.teleop_fuel_high)}</td><td class="n">${rng(r.total_fuel_est, r.total_fuel_low, r.total_fuel_high)}</td>
      <td class="n">${pct(r.share_of_alliance_fuel)} <span class="dim">(${pct(r.share_low)}–${pct(r.share_high)})</span></td>${more.map(([k]) => `<td class="n">${fmt(nums[r.slot] ? nums[r.slot][k] : null)}</td>`).join("")}</tr>`).join("")}
    </tbody></table>
    ${periodTable(meta)}`;
}

function periodTable(meta) {
  const rf = meta.tables.robot_fuel || [];
  if (!rf.length) return "";
  const PERIODS = periodsOf(meta);
  return `<table class="data"><thead><tr><th>Team</th>${PERIODS.map((p) => `<th class="n">${PERIOD_NAME[p]}</th>`).join("")}<th class="n">Total</th></tr></thead><tbody>
    ${slotOrder(meta).map((s) => {
      if (isAbsent(meta, s)) return `<tr class="absent"><td><b>${teamOf(meta, s)}</b></td><td colspan="${PERIODS.length + 1}" class="dim">did not play</td></tr>`;
      if (isDoubtful(meta, s)) return `<tr class="doubt"><td><b>${teamOf(meta, s)}</b></td><td colspan="${PERIODS.length + 1}" class="dim">numbers left out</td></tr>`;
      const by = fuelByPeriod(meta, s);
      const cell = (p) => (by[p] && fin(by[p].fuel_est) ? `${fmt(by[p].fuel_est)} <span class="dim">(${fmt(by[p].fuel_low)}–${fmt(by[p].fuel_high)})</span>` : "–");
      return `<tr><td><b>${teamOf(meta, s)}</b></td>${PERIODS.map((p) => `<td class="n">${cell(p)}</td>`).join("")}<td class="n">${cell("total")}</td></tr>`;
    }).join("")}</tbody></table><p class="note small">In brackets, how low and how high each estimate could be.</p>`;
}

export function allianceTable(meta) {
  const rows = meta.tables.alliance_fuel || [];
  if (!rows.length) return "";
  // human-player and unattributed low-high are the spread over the pipeline's alternative assumptions, not the kind of
  // range the robots have since 14 Dec 2026; beside the new robot ranges they are left out
  const spread = !fuelMethod(meta).range, gone = (r) => ((meta.not_shown || {}).periods || []).includes(r.period); // nobody saw who scored then: a dash, not 0
  return `<table class="data"><thead><tr><th>Alliance</th><th>Period</th><th class="n">Counted</th><th class="n">Robots</th><th class="n">Human player</th><th class="n">Not known</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.alliance)}</td><td>${esc(PERIOD_NAME[r.period] || r.period)}</td><td class="n">${fmt(r.counter_balls)}</td><td class="n">${gone(r) ? "–" : fmt(r.robots_est)}</td>
      <td class="n">${gone(r) ? "–" : fmt(r.human_player)}${spread && !gone(r) ? ` <span class="dim">(${fmt(r.human_player_low)}–${fmt(r.human_player_high)})</span>` : ""}</td>
      <td class="n">${fmt(r.unattributed)}${spread ? ` <span class="dim">(${fmt(r.unattributed_low)}–${fmt(r.unattributed_high)})</span>` : ""}</td></tr>`).join("")}
    </tbody></table><p class="note small">The count comes from the score on the broadcast; who scored it is our estimate. Fuel is placed in the shift it was sent in.</p>${doubtNote(rows)}`;
}

// alliance_fuel "robots_in_doubt" (export, possible no-show): balls the estimate credits to a robot that may not have
// played; they stay in the robots' column (the counter is exact) but are not shown for any robot
function doubtNote(rows) {
  const parts = rows.filter((r) => r.period === "total" && r.robots_in_doubt > 0).map((r) => `${r.robots_in_doubt} of the ${esc(r.alliance)} robots' ${fmt(r.robots_est)}`);
  return parts.length ? `<p class="note small">Robots includes fuel credited to a robot whose numbers are left out (${parts.join("; ")}). It is not shown for any robot and not given to the others.</p>` : "";
}
