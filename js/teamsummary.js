// The team page's opening lines: a team in a few sentences, each written by fixed rules from numbers further down the page, with
// a link to them. A sentence is there only when its number says something; nothing is guessed (no loading, climbing or
// how well it defends: those are not measured).
import { esc, toFt } from "./data.js";
import { LANES } from "./autoview.js";
import { oneIn } from "./eventcharts.js";

const pct = (v) => `${Math.round(v * 100)}%`, fin = Number.isFinite;
const jump = (to, html, metric) => `<a class="jump" href="#${to}" data-jump="${to}"${metric ? ` data-metric="${metric}"` : ""}>${html}</a>`;
const n0 = (v) => (v < 10 ? v.toFixed(1).replace(/\.0$/, "") : String(Math.round(v)));

// the season in words. s: its season numbers; list: its place among the others (teampage.js standing); typical: the share of
// robots that play defence in a match; def: { d, n } matches with defence, of those it was counted in;
// got, usual: the same for being defended itself; played: { n: its tracked matches, missed: those it did not play }
export const FEW = 8; // fewer tracked matches than this: the summary starts with that
export function seasonWords(team, s, list, def, typical, got = null, usual = null, played = null) {
  const at = (k) => list.find((m) => m.k === k), above = (m) => (m && m.of >= 20 ? (m.of - m.rank) / m.of : null); // the share of teams it is better than
  const out = [], f = above(at("fuel")), T = `<b>${esc(team)}</b>`;
  const few = played && played.n > 0 && played.n < FEW, missed = (played && played.missed) || 0;
  if (few) out.push(`<b>Only ${played.n} ${played.n === 1 ? "match" : "matches"}.</b>${missed >= 2 ? ` It did not play in ${missed} others.` : ""} These numbers can still move a lot.`);
  if (fin(s.fuel)) {
    out.push(`${T} scores about ${jump("tpMatch", `${n0(s.fuel)} fuel a match`, "fuel")}${f !== null && f >= 0.1 ? `, more than ${jump("tpAgainst", `${Math.floor(f * 100)}% of the teams`)} here` : ""}${fin(s.auto) && s.auto >= 1 ? `, with ${jump("tpMatch", `${n0(s.auto)} of it in auto`, "auto")}` : ""}.`);
  }
  if (!few && missed >= 2) out.push(`It did not play in ${missed} other matches.`);
  if (fin(s.z_own)) {
    const mid = (s.z_mid || 0) + (s.z_bump || 0), opp = s.z_opp || 0, z = (t) => jump("tpZones", t);
    out.push(opp >= 0.2 ? `It is often in the opponents' zone, ${z(`${pct(opp)} of its time`)}.`
      : `It spends the most time ${s.z_own >= mid ? "in its own zone" : "in the middle of the field"}, ${z(pct(Math.max(s.z_own, mid)))}.`);
  }
  if (def && def.n >= 3) {
    const r = def.d / def.n, m = jump("tpDefence", `${def.d} of ${def.n} matches`), avg = fin(typical) ? ` The average robot does in ${oneIn(typical)}.` : "";
    out.push(!def.d ? `It ${jump("tpDefence", "played no defence")} in ${def.n} matches.`
      : r >= 0.6 ? `It plays defence most of the time, in ${m}.${avg}` : r >= 0.35 ? `It often plays defence, in ${m}.${avg}` : `It ${r >= 0.15 ? "sometimes" : "rarely"} plays defence, in ${m}.`);
  }
  if (got && got.n >= 5 && got.d / got.n >= 0.4) out.push(`Opponents often defend it, in ${jump("tpDefended", `${got.d} of ${got.n} matches`)}.${fin(usual) ? ` The average robot is defended in ${oneIn(usual)}.` : ""}`);
  const sp = at("spd_p95"), st = at("dead_s");
  if (above(sp) >= 0.9 && above(sp) !== null) out.push(`It is one of the fastest robots here, with a ${jump("tpAgainst", `top speed of ${n0(toFt(s.spd_p95))} ft/s`)}.`);
  if (above(st) !== null && above(st) <= 0.15) out.push(`It stood still for ${jump("tpMatch", `${n0(s.dead_s)} seconds a match`, "dead_s")}, more than most.`);
  return out.join(" ");
}

// the parts of the field a robot can favour in teleop, in the own-alliance frame (own wall at x = length)
export const SPOTS = { depot: "the depot side of its own zone", tower: "the middle of its own zone", outpost: "the outpost side of its own zone", cross: "its own bumps and trenches", near: "the middle, on its own half", far: "the middle, on the opponents' half", opp: "the opponents' zone" };
// { spot, share, dense }: the part with the most time for its size, its share of the time, and how many times the average that is
export function favouriteSpot(field, heat) {
  const zb = field.zone_bounds, own = zb.red_alliance_zone[0], hub = zb.neutral_zone[1], opp = zb.blue_alliance_zone[1], t = {}, cells = {}; // cells: how big each part is
  let all = 0;
  heat.frames.forEach((v, i) => {
    const x = ((i % heat.nx) + 0.5) * heat.cell_m, y = (Math.floor(i / heat.nx) + 0.5) * heat.cell_m;
    const k = x >= own ? (y < field.width / 3 ? "depot" : y < (field.width * 2) / 3 ? "tower" : "outpost") : x >= hub ? "cross" : x < opp ? "opp" : x >= field.center_x ? "near" : "far";
    t[k] = (t[k] || 0) + v; cells[k] = (cells[k] || 0) + 1; all += v;
  });
  if (!all) return null;
  const [spot, dense] = Object.keys(t).map((k) => [k, t[k] / all / (cells[k] / heat.frames.length)]).sort((a, b) => b[1] - a[1])[0];
  return { spot, share: t[spot] / all, dense };
}
// one event (or the season) in words. starts: teampage.js byStart; autos: how many; heat: heat.js teleopHeat; query: "?event=..." for the link to its autos
export function eventWords(team, where, field, { starts, autos, heat, query = "" }) {
  const out = [], top = starts[0];
  if (top && autos >= 3) {
    const r = top.list.length / autos, name = top.lane === "hub" ? "in front of the hub" : `at the ${LANES[top.lane].toLowerCase()}`, a = (t) => `<a class="jump" href="/team/${encodeURIComponent(team)}/auto${query}">${t}</a>`;
    out.push(r >= 0.4 ? `it ${r === 1 ? "always started" : r >= 0.6 ? "usually started" : "most often started"} ${name}, ${a(`${top.list.length} of ${autos} autos`)}` : `it started its autos ${a("in different places")}`);
  }
  const S = heat.matches >= 3 ? favouriteSpot(field, heat) : null;
  if (S && S.dense >= 1.4 && S.share >= 0.1) out.push(`its favourite place in teleop was ${jump("tpMaps", SPOTS[S.spot])}, ${pct(S.share)} of the time`);
  if (!out.length) return "";
  return `${where} ${out.join(", and ")}.`;
}
