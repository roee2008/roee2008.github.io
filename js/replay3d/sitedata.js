// The compact replay file built in the browser from the site's own per-match files (frames.json + meta.json), so the
// site does not need a second copy of every match. A line-for-line port of build_data.py build() (same fields, same
// rounding: Python's round() rounds halves to even), so both inputs give the same object and the same simulation.
// Not ported back (yet): the did-not-play slot (meta.robots[slot].absent) and the slot with no x value at all, see
// buildFromSite below.
// No DOM, no side effects: safe to import anywhere.
import { SLOTS } from "./sim.js";

const OVERLAY_KEYS = ["timer_s", "phase", "shift_num", "shift_timer_s", "red_score", "blue_score", "red_fuel",
  "blue_fuel", "red_fuel_target", "blue_fuel_target", "red_arrow", "blue_arrow"];
const TGT = { own_hub: "h", pass: "p", unknown: "u" };
const LANE_M = 1.40, DET_MIN = 0.6;

// Python round(x) for a double: nearest integer, exact halves to the even neighbour
function pyRound(x) {
  const f = Math.floor(x), d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
// Python round(x, 2): correctly rounded from the double's exact value; an exact tie goes to the even last digit
function pyRound2(x) {
  // toFixed also rounds the exact binary value, but breaks an exact tie upward. A double is exactly halfway between
  // two hundredths only when it is an odd multiple of 1/8 (k/200 with k odd is a binary fraction only if 25 | k);
  // multiplying by 8 is exact, so the test is exact too.
  const e = x * 8;
  if (Number.isInteger(e) && Math.abs(e % 2) === 1) {
    const lo = Math.floor(x * 100);                       // exact: x*100 = 12.5 * e
    return (lo % 2 === 0 ? lo : lo + 1) / 100;
  }
  return Number(x.toFixed(2));
}

function trenchPasses(field, x, y, st, a, b) {
  const W = field.width, out = [];
  for (const e of field.elements) {
    if (e.kind !== "trench") continue;
    const xs = e.poly.map((p) => p[0]);
    const far = Math.min(...e.poly.map((p) => p[1])) < 0.1;
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const lane = (v) => (far ? v < LANE_M : v > W - LANE_M);
    let i = a;
    while (i < b) {
      if (!(x0 <= x[i] && x[i] <= x1)) { i++; continue; }
      let j = i;
      while (j + 1 < b && x0 <= x[j + 1] && x[j + 1] <= x1) j++;
      if (i - 1 >= a && j + 1 < b) {
        const xa = x[i - 1], xb = x[j + 1];
        const through = (xa < x0 && xb > x1) || (xa > x1 && xb < x0);
        let inLane = through;
        for (let k = i - 1; inLane && k <= j + 1; k++) if (!lane(y[k])) inLane = false;
        if (inLane) {
          const w0 = Math.max(a, i - 5), w1 = Math.min(b, j + 6);
          let det = 0;
          for (let k = w0; k < w1; k++) if (st[k] === "d") det++;
          if (det / (w1 - w0) >= DET_MIN) out.push([i, j - i + 1]);
        }
      }
      i = j + 1;
    }
  }
  return out;
}

function runs(s, ch, offset = 0) {
  const out = [];
  let a = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === ch && a < 0) a = i;
    else if (c !== ch && a >= 0) { out.push([a + offset, i + offset]); a = -1; }
  }
  if (a >= 0) out.push([a + offset, s.length + offset]);
  return out;
}

// run-length pairs [[char, length], ...] of a string ("" gives [])
function rle(s) {
  const out = [];
  for (let i = 0; i < s.length;) { let j = i; while (j < s.length && s[j] === s[i]) j++; out.push([s[i], j - i]); i = j; }
  return out;
}

function deltas(vals) {
  const out = new Array(vals.length);
  let prev = 0;
  for (let i = 0; i < vals.length; i++) { const c = pyRound(vals[i] * 100); out[i] = c - prev; prev = c; }
  return out;
}

// Which way round the video shows the field: true when red is on its right, false on its left. Measured from the tracks:
// how a robot's place along the field (x: 0 at the blue wall, metres) goes with its column in the picture (u, pixels),
// about +1 with red on the right and -1 with red on the left. With too few points, or no clear answer, the side the
// score bar has its alliances on (meta.broadcast.bar_swap: blue first); with neither, red on the left
const SIDE_STEP = 5, SIDE_MIN = 200, SIDE_R = 0.5;
export function redOnRight(frames, meta) {
  let n = 0, sx = 0, su = 0, sxx = 0, suu = 0, sxu = 0;
  for (const t of Object.values(obj(obj(frames).tracks))) {
    const X = obj(t).x || [], U = obj(t).u || [];
    for (let i = 0; i < Math.min(X.length, U.length); i += SIDE_STEP) {
      const x = X[i], u = U[i];
      if (!Number.isFinite(x) || !Number.isFinite(u)) continue;
      n++; sx += x; su += u; sxx += x * x; suu += u * u; sxu += x * u;
    }
  }
  if (n >= SIDE_MIN) {
    const r = (n * sxu - sx * su) / Math.sqrt((n * sxx - sx * sx) * (n * suu - su * su));
    if (Math.abs(r) >= SIDE_R) return r > 0;
  }
  return obj(obj(meta).broadcast).bar_swap === true;
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const truthy = (v) => !(v === null || v === undefined || v === false || v === 0 || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length));

// frames, meta: the parsed site files of one match; field: the season field.json (data/dashboard/field.json or ours);
// teamTypes: team_types.json (optional: every robot is "tall" without it). Returns the compact match object.
export function buildFromSite(frames, meta, field, teamTypes = null, matchId = null) {
  const fr = frames || {}, me = meta || {};
  const f0 = fr.tracks_f0;
  if (!Number.isFinite(f0)) throw new Error("frames.json has no tracks_f0");
  const tt = obj(obj(teamTypes).teams);
  const id = matchId || me.id || fr.id || "";
  const tba = obj(me.tba);
  const out = {
    v: 1, id, event: me.event_key ?? null, fps: fr.fps, frames: fr.frames, f0,
    label: tba.label || String(id).split("_").pop(),
    events: "events" in me ? me.events : {}, final: me.final ?? null,
    shifts: (me.shift_changes || []).map((s) => [s.frame, s.shift]),
  };
  // the match window (meta.match_window, match_window.py): where the match ends and how the score bar was read up to
  // the buzzer. The replay shows the match's final values (out.final) from that last frame on, see replay.js. Only
  // added when the site has it, so a match without it converts to the same object as before
  if (me.match_window) out.match_window = me.match_window;
  // measured headings (frames.json headings, docs/headings.md), as they are: its own frame grid, read by sim.js
  // headingEntries. Only added when the export has it, so a match without it converts to the same object as before
  if (truthy(fr.headings)) out.headings = fr.headings;
  // the side of the field the video is filmed from, for the Broadcast view. Only added when red is on the right
  if (redOnRight(fr, me)) out.red_right = true;
  const off = {};
  for (const al of ["red", "blue"]) {
    const t = obj(tba[al]), o = obj(obj(me.official)[al]);
    off[al] = { score: t.score ?? null, auto_fuel: o.auto ?? null, teleop_fuel: o.teleop ?? null, fuel: obj(t.hub).totalCount ?? null };
  }
  out.official = off;
  out.robots = {};
  // A slot whose team did not play the match ("no-show"): meta.robots[slot].absent === true, with absent_reason. Its
  // track is all empty and nothing is credited to it. It gets an empty track, no trench passes, no shooting runs, no
  // fuel rows, and any launch row given to it is left out (left_out.absent_slot). The keys absent / absent_reason are
  // only added for such a slot, so every other match converts to the same object as before.
  const dnp = {};
  for (const s of SLOTS) {
    const r = obj(obj(me.robots)[s]);
    const chk = obj(obj(me.identity_check)[r.alliance || ""]).needs_check || false;
    const ty = obj(tt[String(r.team ?? "None")]);
    out.robots[s] = { team: r.team ?? null, alliance: r.alliance || (s[0] === "R" ? "red" : "blue"),
      id: r.identity_method || (truthy(r.team) ? "bumper_read" : null), check: !!truthy(chk), type: ty.type ?? "tall",
      type_ev: [ty.matches_with_pass ?? 0, ty.matches ?? 0] };
    if (r.absent === true) {
      dnp[s] = true;
      out.robots[s].absent = true;
      out.robots[s].absent_reason = typeof r.absent_reason === "string" ? r.absent_reason : null;
    }
  }
  // ---- tracks
  const tr = {}, ev = obj(me.events);
  const trk = obj(fr.tracks);
  for (const s of SLOTS) {
    const t = obj(trk[s]);
    const xs = Array.from(t.x || []), ys = Array.from(t.y || []);
    const n = xs.length;
    // no track: a did-not-play slot, or a slot whose x has no value at all (no measured position). An n: 0 track, which
    // decode() parks behind the driver station and leaves out of the view (instead of a robot at field (0, 0))
    if (dnp[s] || (n > 0 && xs.every((v) => v === null || v === undefined))) {
      tr[s] = { n: 0, x: [], y: [], est: [], gap: [], sp: [] };
      out.robots[s].trench_passes = [];
      continue;
    }
    for (const arr of [xs, ys]) {
      let last = arr.find((v) => v !== null && v !== undefined);
      if (last === undefined) last = 0.0;
      for (let i = 0; i < arr.length; i++) { if (arr[i] === null || arr[i] === undefined) arr[i] = last; else last = arr[i]; }
    }
    const spAll = t.sp || [], sp = [];
    for (let i = 0; i < spAll.length; i += 3) sp.push(pyRound((spAll[i] || 0) * 100));
    const status = typeof t.status === "string" ? t.status : "";
    // where the robot was seen (frames.json tracks[slot].pos_state, written only when the tracker used the two alliance
    // cameras; indexed like status): d field detection, v seen only in an alliance camera, c estimated, - no row. A v
    // frame is c in status but counts as seen, so the estimated runs (est, which the not-seen rule runs over) come from
    // pos_state when it is there and as long as status, and the v runs are carried as view. Without it: status alone,
    // and the output is as before
    const pos = typeof t.pos_state === "string" && t.pos_state.length === status.length ? t.pos_state : null;
    tr[s] = { n, x: deltas(xs), y: deltas(ys), est: runs(pos || status, "c", f0), gap: runs(status, "-", f0), sp };
    if (pos) tr[s].view = runs(pos, "v", f0);
    // how sure the name is, per frame (frames.json tracks[slot].id_state: C confirmed, P probable, U unknown, "-" no
    // track or no name; indexed like status), as run-length pairs [[char, length], ...] of the raw string (decode()
    // smooths it for display). Only added when the export has it, so every other match converts as before
    if (typeof t.id_state === "string" && t.id_state.length === status.length) tr[s].ids = rle(t.id_state);
    const a = Math.max(1, (ev.match_start || f0) - f0);
    const b = Math.min(n - 1, (ev.match_end || (f0 + n)) - f0 + 1);
    out.robots[s].trench_passes = trenchPasses(field, xs, ys, status, a, b).map(([i, k]) => [i + f0, k]);
  }
  out.tracks = tr;
  const shoot = fr.shooting;
  out.shooting = truthy(shoot) ? Object.fromEntries(SLOTS.map((s) => [s, dnp[s] ? [] : runs(shoot[s] || "", "1")])) : {};
  // ---- launches
  const LA = obj(fr.launches), F = LA.fields || [];
  const rows = [], skipped = {};
  for (const r of LA.rows || []) {
    const o = {};
    F.forEach((k, i) => (o[k] = r[i]));
    const why = o.unassigned_reason || "", best = o.best_slot || "";
    if (why === "hub_exit" || why === "robots_disabled" || best.startsWith("HUBX") || !best) {
      const key = why || best || "none";
      skipped[key] = (skipped[key] || 0) + 1;
      continue;
    }
    const src = o.slot || best;
    if (dnp[src]) { skipped.absent_slot = (skipped.absent_slot || 0) + 1; continue; }
    const att = o.slot || why === "human_player" ? 1 : 0;
    const cm = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : pyRound(v * 100));
    rows.push([o.launch_frame, o.end_frame, src, att, TGT[o.target] || "u", cm(o.launch_x), cm(o.launch_y), cm(o.land_x), cm(o.land_y),
      pyRound2(o.conf || 0)]);
  }
  rows.sort((p, q) => p[0] - q[0]);
  out.launches = { fields: ["launch_frame", "end_frame", "src", "attributed", "target", "launch_x_cm", "launch_y_cm", "land_x_cm",
    "land_y_cm", "conf"], rows, left_out: skipped };
  const ovIn = obj(fr.overlay);
  out.overlay = {};
  for (const k of OVERLAY_KEYS) if (k in ovIn) out.overlay[k] = ovIn[k];
  out.fuel = {};
  for (const s of SLOTS) {
    const st = dnp[s] ? [] : obj(fr.fuel)[s] || [];
    out.fuel[s] = st.map(([f, v]) => (truthy(v) ? [f, ...v] : [f, null, null, null]));
  }
  return out;
}
