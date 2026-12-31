// Auto view: the autonomous period only.
//  - /match/<match>/auto: the auto video with the live overlay (shared with Playback) synced to a scrubber over the
//    auto period, all six auto paths on the field (camera orientation), and one card per robot with its routine.
// (A team's autos over its matches are on its own page, teampage.js, which uses autoPoints, ownXY and quality from here.)
// The field beside the video is the 2D map (default) or the 3D replay, switched by the "Field: 3D | 2D"
// row as on the match page (js/field3d.js FieldView with this view as its clock; the choice is kept under its own
// key, "frcdash.autoFieldView").
// The facts (zones in order, scoring bursts, start lane, ...) come from the exporter (meta.auto, metres and seconds);
// this file only words them and converts units (data.js).
import { SLOTS, slotOrder, loadMatch, trackAt, shootingAt, fuelActionAt, teamShort, teamText, isAbsent, isDoubtful, doubtShort, esc, moveLabel, notSeenAt, notSeenText, zoneWord, throwsNote, launchKind, mostlyPasses } from "./data.js";
import { STYLE, slotColor, slotShape, context2d, fitCanvas, fieldTransform, drawField, drawMarker, drawRays, drawLabel, labelSize, placeLabels, markerPath, drawViewMark } from "./draw.js";
import { drawVideoOverlay, shapeSvg, buildVideoControls, syncVideoControls, LAYERS, snapToVideo, NOT_SEEN_ALPHA, NOT_SEEN_LABEL_ALPHA, drawLane, SCORING, PASSING } from "./playback.js";
import { Player, loadPref, savePref } from "./player.js";
import { bindTimelinePointer } from "./touch.js";
import { barHtml } from "./stats.js";
import { partlyShown, isReplayed, REPLAYED } from "./fuelcount.js";
import { FieldView, AUTO_STORE_KEY } from "./field3d.js";

const $ = (id) => document.getElementById(id);
const SRC_W = 1920;
const TICK_S = 5; // time ticks along the paths

// ------------------------------------------------------------------ geometry and wording
// The REBUILT field is point-symmetric between the alliances (towers, depots, outposts and AprilTags of one alliance
// are those of the other rotated 180 degrees about the field centre; a mirror would swap the depot and outpost
// sides). So a blue robot's path is rotated into the red frame: own wall at x = length (drawn on the left), outpost
// near side (bottom), depot far side (top). The exporter uses the same transform for lanes (dashboard_export.own_xy).
export function ownXY(field, x, y, alliance) {
  return alliance === "blue" ? [field.length - x, field.width - y] : [x, y];
}

const fmtS = (t) => (Number.isFinite(t) ? t.toFixed(1) : "–");
// path quality from the share of auto frames with a matched detection and the longest estimated gap
export function quality(r) {
  if (!r || !r.has_track) return "uncertain";
  if (r.detected_frac >= 0.8 && r.longest_gap_s <= 2.5) return "good";
  if (r.detected_frac >= 0.5) return "partial";
  return "uncertain";
}
// auto path samples: [{x, y, d (detected), t (s from auto start; lead: autoLead), f (frame)}] or null for gaps
export function autoPoints(r, auto, field, own = false, lead = 0) {
  const p = r.path, out = [];
  if (!p) return out;
  for (let i = 0; i < p.x.length; i++) {
    if (p.x[i] === null) { out.push(null); continue; }
    const [x, y] = own ? ownXY(field, p.x[i], p.y[i], r.alliance) : [p.x[i], p.y[i]];
    const f = p.f0 + i * p.step;
    out.push({ x, y, d: p.status[i] === "d", t: (f - auto.a0) / auto.fps + lead, f });
  }
  return out;
}

// the stretches of auto in which a robot sent fuel off (the export's bursts), each with pass: passing, else scoring.
// With the loaded match (m) it is what the timeline shows: passing where its passing runs cover more of the stretch than its scoring runs do.
// A page without the match's frames (team pages) counts the same rule (data.js mostlyPasses) from the auto's own rows; where fuel landed is not in them,
// so there a stretch may read differently now and then (34 of 5,230 stretches in a sample of 2,555 robot autos, 26 Dec 2026).
export function autoBursts(r, A, m = null) {
  const near = 5 / A.fps + 0.01, inside = (runs, a, b) => runs.reduce((n, [x, y]) => n + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);
  return (r.bursts || []).map((b) => {
    if (m) { const a = A.a0 + b.t0 * A.fps, z = A.a0 + b.t1 * A.fps, p = inside(m.passRuns[r.slot], a, z); return { ...b, pass: p > inside(m.shootRuns[r.slot], a, z) - p }; }
    return { ...b, pass: mostlyPasses((r.launches || []).filter(([t]) => t >= b.t0 - near && t <= b.t1 + near).map(([, x, , target]) => launchKind({ alliance: r.alliance, launch_x: x, land_x: null, target }))) };
  });
}

export const LANES = { depot_trench: "Depot trench", depot_bump: "Depot bump", hub: "In front of the hub", outpost_bump: "Outpost bump", outpost_trench: "Outpost trench" };
// a dark field: both ends in their alliance's shade (both), or in grey with the own end lighter (red frame: own wall on the left):
// the whole field ("own"), or without the opponents' pieces, for a picture that is cut off before them
export function darkField(g, field, T, both = false) {
  const zb = field.zone_bounds, box = (x0, y0, x1, y1, c) => { const [a, b] = T.px(x1, y0), [d, e] = T.px(x0, y1); g.fillStyle = c; g.fillRect(a, b, d - a, e - b); };
  g.fillStyle = "#121316"; g.fillRect(0, 0, T.w, T.h);
  box(0, 0, field.length, field.width, "#202329");
  box(zb.red_alliance_zone[0], 0, field.length, field.width, both === true ? "#38262b" : "#2b2f37");
  if (both === true) box(0, 0, zb.blue_alliance_zone[1], field.width, "#232f45");
  for (const e of field.elements) {
    if (e.alliance === "blue" && !both) continue;
    g.beginPath(); e.poly.forEach(([x, y], i) => { const p = T.px(x, y); if (i) g.lineTo(...p); else g.moveTo(...p); }); g.closePath();
    g.fillStyle = e.kind === "hub" ? "#6b7280" : e.kind === "bump" ? "#3a3f49" : e.kind === "trench" ? "#2a2d34" : "#444a55"; g.fill();
    if (e.kind === "trench") { g.strokeStyle = "#4a505c"; g.lineWidth = 1; g.stroke(); }
  }
  { const [x, y0] = T.px(field.center_x, 0), [, y1] = T.px(field.center_x, field.width); g.strokeStyle = "#4a505c"; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke(); }
}
// a dark field, own wall on the left, with the paths of one or more autos in the own-alliance frame (blue ones turned round)
export function drawAutos(canvas, field, autos, ends = false) {
  const { ctx: g, w, h } = fitCanvas(canvas), T = fieldTransform(field, w, h, 0.1, 0), one = autos.length === 1;
  darkField(g, field, T, ends);
  g.lineCap = g.lineJoin = "round";
  const paths = autos.map((a) => ({ a, pts: autoPoints(a.r, a.A, field, true) }));
  for (const { pts } of paths) for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    if (!p || !q) continue;
    const seen = p.d && q.d;
    g.strokeStyle = "#fff"; g.globalAlpha = one ? (seen ? 1 : 0.45) : seen ? 0.32 : 0.12; g.lineWidth = one ? 2 : 1.6; g.setLineDash(one && !seen ? [2, 4] : []);
    g.beginPath(); g.moveTo(...T.px(p.x, p.y)); g.lineTo(...T.px(q.x, q.y)); g.stroke();
  }
  g.setLineDash([]);
  for (const { a, pts } of paths) {
    g.globalAlpha = one ? 1 : 0.6;
    if (!a.r.launches_false) for (const b of autoBursts(a.r, a.A, a.m)) { const p = T.px(...ownXY(field, b.x, b.y, a.r.alliance)); drawRays(g, ...p, one ? 3 : 2, one ? 8 : 5, b.pass ? PASSING : SCORING, one ? 2 : 1.4); }
    const s = pts.find((p) => p);
    if (s && !startUnknown(a.r)) { g.globalAlpha = one ? 1 : 0.8; g.fillStyle = "#63c98b"; g.beginPath(); g.arc(...T.px(s.x, s.y), one ? 4.5 : 3, 0, Math.PI * 2); g.fill(); }
  }
  g.globalAlpha = 1;
}


// path: detected segments solid, estimated (coasted) segments dashed and thinner; chevrons show the direction
function strokePath(g, T, pts, color, { lw = 2.4, alpha = 1, chevrons = false, upto = Infinity, skip = null } = {}) {
  g.save(); g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = color;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    if (!p || !q || q.f > upto || (skip && (skip(p.f) || skip(q.f)))) continue;
    const est = !p.d || !q.d;
    g.globalAlpha = alpha * (est ? 0.6 : 1);
    g.setLineDash(est ? [Math.max(3, lw * 1.6), Math.max(3, lw * 1.6)] : []);
    g.lineWidth = est ? Math.max(1, lw * 0.6) : lw;
    const a = T.px(p.x, p.y), b = T.px(q.x, q.y);
    g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
  }
  g.setLineDash([]);
  if (chevrons) {
    let acc = 0;
    const every = 1.6; // metres of path between arrowheads
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      if (!p || !q) continue;
      const dl = Math.hypot(q.x - p.x, q.y - p.y);
      acc += dl;
      if (acc < every || dl < 0.02) continue;
      acc = 0;
      const a = T.px(p.x, p.y), b = T.px(q.x, q.y), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const s = Math.max(3.5, lw * 1.8), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      g.globalAlpha = alpha * (p.d && q.d ? 1 : 0.6);
      g.beginPath();
      g.moveTo(cx + s * Math.cos(ang), cy + s * Math.sin(ang));
      g.lineTo(cx + s * Math.cos(ang + 2.5), cy + s * Math.sin(ang + 2.5));
      g.lineTo(cx + s * Math.cos(ang - 2.5), cy + s * Math.sin(ang - 2.5));
      g.closePath(); g.fillStyle = color; g.fill(); g.lineWidth = 1; g.strokeStyle = "rgba(20,20,20,0.8)"; g.stroke();
    }
  }
  g.restore();
}

// start: marker in the start's status style (filled = seen, hollow + dashed ring = estimated) inside a solid
// double ring; end: a cross
function startMarker(g, x, y, color, detected, size, shapeOf = null) {
  g.save();
  g.beginPath(); g.arc(x, y, size * 2.05, 0, Math.PI * 2); g.lineWidth = 3.5; g.strokeStyle = "#fff"; g.stroke();
  g.lineWidth = 1.6; g.strokeStyle = "#111"; g.stroke();
  g.restore();
  if (shapeOf) drawMarker(g, x, y, shapeOf, size, { coasted: !detected, outline: "#111", ring: size * 1.55 });
  else {
    g.save(); g.beginPath(); g.arc(x, y, size, 0, Math.PI * 2);
    if (detected) { g.fillStyle = color; g.fill(); g.lineWidth = 1.5; g.strokeStyle = "#111"; g.stroke(); }
    else { g.lineWidth = 2.2; g.strokeStyle = color; g.setLineDash([3, 2]); g.stroke(); }
    g.restore();
  }
}
function endMarker(g, x, y, color, s = 4.5) {
  g.save(); g.lineCap = "round";
  for (const [lw, c] of [[4, "#111"], [2, color]]) {
    g.lineWidth = lw; g.strokeStyle = c; g.beginPath();
    g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke();
  }
  g.restore();
}
function tickDots(g, T, pts, color, { labels = false, fs = 10, dur = 20 } = {}) {
  g.save();
  for (let t = TICK_S; t < dur - 0.5; t += TICK_S) {
    let best = null;
    for (const p of pts) if (p && (!best || Math.abs(p.t - t) < Math.abs(best.t - t))) best = p;
    if (!best || Math.abs(best.t - t) > 0.25) continue;
    const [x, y] = T.px(best.x, best.y);
    g.beginPath(); g.arc(x, y, 3.6, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 1.8; g.strokeStyle = color; g.stroke();
    if (labels) {
      g.font = `700 ${fs}px system-ui, sans-serif`; g.textAlign = "left"; g.textBaseline = "middle";
      g.lineWidth = 3; g.strokeStyle = "rgba(255,255,255,0.9)"; g.strokeText(`${t}s`, x + 5, y - 6);
      g.fillStyle = "#1a1a1a"; g.fillText(`${t}s`, x + 5, y - 6);
    }
  }
  g.restore();
}
function burstMarks(g, T, bursts, falseL = false) {
  for (const b of bursts) {
    const [x, y] = T.px(b.x, b.y);
    drawRays(g, x, y, 5, 10, falseL ? STYLE.shoot_false_color : b.pass ? PASSING : SCORING, 2);
  }
}

// seconds at the start of the match in which the broadcast did not show the field: where the robots started is not known then
export const notShown = (r) => (r.start && r.start.not_shown_s) || 0;
// no starting place: the start was not shown, or the export found the robot on the other alliance's half, where no robot starts (start.other_half)
export const startUnknown = (r) => !!notShown(r) || !!(r.start && r.start.other_half);
// the same for a match: the longest of its robots
export const matchNotShown = (meta) => Math.max(0, ...Object.values((meta.auto && meta.auto.robots) || {}).map(notShown));
// seconds to add to the auto times of the export (bursts, path, frames), which count from the first frame of auto on the video. Where the video begins
// after the match did, events.match_start lies before that frame (it is negative). 0 where the video ran from the start but showed something else: its times are match time already
export function autoLead(meta) {
  const A = meta.auto, ms = meta.events && meta.events.match_start;
  return A && Number.isFinite(ms) && ms < 0 && matchNotShown(meta) ? (A.a0 - ms) / A.fps : 0;
}
// when a robot scored (or passed) in auto: "3 to 6 s and 12 to 18 s", "" for never
function timesAt(r, bursts, pass, lead = 0) {
  const t = (v) => Math.round(v + lead), at = r.launches_false ? [] : bursts.filter((x) => !!x.pass === pass).map((x) => (t(x.t0) === t(x.t1) ? `${t(x.t0)} s` : `${t(x.t0)} to ${t(x.t1)} s`));
  return at.length > 1 ? `${at.slice(0, -1).join(", ")} and ${at[at.length - 1]}` : at[0] || "";
}
// the same for the picked robot, the line under the Auto map: "610 scores at 7 to 11 s and 18 to 20 s, and passes at 3 s."
export function autoTimesLine(team, r, bursts, lead = 0) {
  const sc = timesAt(r, bursts, false, lead), ps = timesAt(r, bursts, true, lead);
  return `${team}${sc ? ` scores at ${sc}` : ""}${sc && ps ? ", and" : ""}${ps ? ` passes at ${ps}` : ""}${sc || ps ? "" : ": no scoring or passing times in auto"}.`;
}
// where a robot started and when it scored and passed in auto (bursts: autoBursts), in words: "Starts at the depot bump. Scoring at 3 to 6 s and 12 to 18 s. Passing at 8 s."
export function autoWords(r, bursts, lead = 0) {
  const lane = (r.start && LANES[r.start.lane]) || LANES.hub, no = notShown(r), start = no ? `The broadcast did not show the first ${no < 1.5 ? "second" : `${Math.round(no)} seconds`}.` : startUnknown(r) ? "Where it started is not known." : `Starts ${lane === LANES.hub ? "" : "at the "}${lane.toLowerCase()}.`;
  const when = (what, pass) => { const at = timesAt(r, bursts, pass, lead); return at ? ` ${what} at ${at}.` : ""; };
  return `${start}${when("Scoring", false)}${when("Passing", true)}${quality(r) === "uncertain" ? " The camera lost it for much of auto." : ""}`;
}
// the official fuel in auto, in a sentence; not beside the auto of a play that was stopped and played again
export function officialAuto(meta) {
  if (isReplayed(meta)) return REPLAYED;
  const off = meta.tba && meta.tba.periods && meta.tba.periods.find((r) => r.period === "auto");
  return off && [off.red, off.blue].every((x) => x && Number.isFinite(x.official)) ? `Official fuel in auto: red <b>${off.red.official}</b>, blue <b>${off.blue.official}</b>.` : "";
}
// the slot of a team in a match ("R2"), or null when it is not in it
export const slotOfTeam = (meta, team) => (team && SLOTS.find((s) => String((meta.robots[s] || {}).team ?? "") === String(team).trim())) || null;
// ================================================================== the view
export class AutoView {
  constructor(app) {
    this.app = app;
    this.overlay = $("aOverlay"); this.mapC = $("aMap"); this.scC = $("aScrub");
    this.m = null; this.frame = 0;
    this.mapStatic = null; this.scStatic = null;
    this.loopOn = loadPref("autoLoop", false); this.crop = loadPref("autoCrop", true);
    this.overlayOn = loadPref("overlayOn", false);
    this.player = new Player({ wrap: $("aVideoWrap"), video: $("aVideo"), ytBox: $("aYtBox"), msg: $("aVideoMsg"),
      onFrame: (f) => this.onFrame(f), onState: () => this.onState(), startWait: () => (this.fv ? this.fv.waitForBalls() : null) });
    this.bind();
    // the field: 2D map (default) or the 3D replay, driven by this view's player (js/field3d.js)
    this.fv = new FieldView(app, { page: () => this, storeKey: AUTO_STORE_KEY, defaultView: "2d",
      els: { seg: $("aFieldSeg"), note: $("aFieldNote"), box: $("aField3d"), root: $("aField3dRoot"),
        loading: $("aField3dLoading"), map2d: [$("aMapWrap"), $("aMapTools")], pick: null,
        cam: $("aFieldCam"), labels: $("aFieldLabels") } });
    const ro = new ResizeObserver(() => this.layout());
    for (const el of [$("aVideoWrap"), this.mapC, $("aScrubWrap")]) ro.observe(el);
  }

  get pb() { return this.app.pb; }
  get layers() { return this.pb.layers; }
  get auto() { return this.m && this.m.meta.auto; }
  get lead() { return this.m ? autoLead(this.m.meta) : 0; }
  get selected() { return this.app.selected; }
  visible(s) { return this.pb.visible(s); }
  active() { return this.app.view === "auto" && this.m && this.auto; }

  // ------------------------------------------------------------------ controls
  bind() {
    buildVideoControls("a", this, { layers: LAYERS.filter(([k]) => k !== "flights") });
    $("aBackBtn").onclick = () => this.step(-1);
    $("aFwdBtn").onclick = () => this.step(1);
    $("aBack1Btn").onclick = () => this.seekSeconds(-1);
    $("aFwd1Btn").onclick = () => this.seekSeconds(1);
    $("aPrevBtn").onclick = () => this.jumpTick(-1);
    $("aNextBtn").onclick = () => this.jumpTick(1);
    $("aLoopBtn").onclick = () => { this.loopOn = !this.loopOn; savePref("autoLoop", this.loopOn); this.onState(); };
    this.overlay.addEventListener("click", (e) => this.pick(e, this.vMarks, this.overlay, 30));
    this.mapC.addEventListener("click", (e) => this.pick(e, this.mMarks, this.mapC, 28));
    $("aRobotPick").addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) this.app.select(b.dataset.pick === "" || b.dataset.pick === this.selected ? null : b.dataset.pick); });
    $("aCards").addEventListener("click", (e) => { const c = e.target.closest(".acard"); if (c) this.app.select(c.dataset.slot === this.selected ? null : c.dataset.slot); });
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-auto]"); if (!b) return;
      this.app.selected = b.dataset.slot || null; this.app.go("auto", b.dataset.auto);
    });
    this.bindScrub();
    this.onState();
  }
  onState() {
    syncVideoControls("a", this);
    $("aLoopBtn").classList.toggle("on", this.loopOn);
    $("aLoopBtn").setAttribute("aria-pressed", String(this.loopOn));
    if (this.active()) this.render(true);
  }
  toggleLayer(k) { this.pb.toggleLayer(k); }
  toggleOverlay() { this.pb.toggleOverlay(); }
  toggleCrop() { if (this.player.mode !== "local") return; this.crop = !this.crop; savePref("autoCrop", this.crop); this.onState(); }
  toggleMute() { this.player.toggleMute(); }
  bumpRate(dir) {
    const opts = this.player.rates(), i = opts.indexOf(this.player.rate);
    this.player.setRate(opts[Math.max(0, Math.min(opts.length - 1, (i < 0 ? opts.indexOf(1) : i) + dir))]);
  }
  pick(e, marks, el, radius) {
    if (!marks) return;
    const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = radius;
    for (const k of marks) { const d = Math.hypot(k.x - x, k.y - y); if (d < bd) { bd = d; best = k.s; } }
    if (best) this.app.select(best === this.selected ? null : best);
  }

  // ------------------------------------------------------------------ match
  async showMatch(id, startFrame = null) {
    const m = await loadMatch(id);
    const same = this.m === m;
    this.m = m;
    const A = m.meta.auto;
    // nothing of the match shown before stays: neither its video and maps nor its cards
    $("autoMatch").classList.toggle("no-auto", !A);
    if (!A) {
      this.pause(); this.fv.leave();
      $("autoNote").textContent = "No auto numbers for this match."; return;
    }
    $("autoNote").innerHTML = officialAuto(m.meta);
    const hp = throwsNote(m.meta);
    if (hp) $("autoNote").insertAdjacentHTML("beforeend", ` ${esc(hp)}`);
    $("aTEnd").textContent = `${fmtS(A.duration_s + this.lead)} s`;
    const f0 = startFrame !== null ? Math.max(A.a0, Math.min(A.a1 - 1, startFrame)) : A.a0;
    if (!same) {
      this.frame = f0;
      this.mapStatic = null; this.scStatic = null;
      this.player.setMatch(m, f0);
      this.renderCards();
      this.renderMapKey();
      this.renderPick();
    } else {
      this.renderCards();
      if (startFrame !== null) this.seekFrame(f0);
    }
    this.layout();
    if (this.active()) this.fv.showMatch(m); // mounts the 3D view (or keeps it) only when the visitor chose 3D
  }
  renderPick() {
    const m = this.m;
    const order = slotOrder(m.meta);
    $("aRobotPick").innerHTML = order.map((s) => `<button type="button" class="pick${isAbsent(m.meta, s) ? " dnp" : isDoubtful(m.meta, s) ? " maybe" : ""}" data-pick="${s}" title="${isAbsent(m.meta, s) ? `${esc(teamText(m.meta, s))}: not on the field this match` : `Select ${esc(teamText(m.meta, s))}`} (key ${order.indexOf(s) + 1})"><svg width="14" height="14" aria-hidden="true">${shapeSvg(s, 7, 7, 5.5)}</svg>${esc(teamShort(m.meta, s))}${isAbsent(m.meta, s) ? ` <span class="pk-dnp">DNP</span>` : ""}</button>`).join("") +
      `<button type="button" class="pick clear" data-pick="" title="Clear the selection (Esc)">Clear</button>`;
    this.renderPickState();
  }
  renderPickState() {
    for (const b of $("aRobotPick").querySelectorAll("[data-pick]")) {
      if (b.dataset.pick === "") { b.disabled = !this.selected; continue; } // Clear: only when a robot is selected
      const on = b.dataset.pick === this.selected; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    }
  }

  // ------------------------------------------------------------------ clock (js/player.js), limited to the auto period
  get paused() { return this.player.paused; }
  play() {
    if (!this.active()) return;
    const A = this.auto;
    if (this.frame >= A.a1 - 1) this.seekFrame(A.a0);
    this.player.play();
  }
  pause() { this.player.pause(); }
  togglePlay() { if (this.paused) { this.play(); snapToVideo("autoMatch"); } else this.pause(); }
  step(df) { this.player.pause(); this.seekFrame(this.frame + df); }
  seekSeconds(ds) { this.seekFrame(this.frame + ds * this.m.fps); }
  jumpTick(dir) {
    const A = this.auto, t = (this.frame - A.a0) / A.fps + this.lead;
    const k = dir > 0 ? Math.floor(t / TICK_S + 1e-6) + 1 : Math.ceil(t / TICK_S - 1e-6) - 1;
    this.seekFrame(A.a0 + (Math.max(0, k * TICK_S) - this.lead) * A.fps);
  }
  seekFrame(f, opts) {
    if (!this.m || !this.auto) return;
    const A = this.auto;
    f = Math.max(A.a0, Math.min(A.a1 - 1, Math.round(f)));
    this.onFrame(f, true);
    this.player.seekFrame(f, opts);
  }
  onFrame(f, force = false) {
    if (!this.m || !this.auto) return;
    const A = this.auto;
    if (!this.paused && f >= A.a1 - 1) {
      // end of auto: loop (keeps playing) or stop on the last auto frame
      if (this.loopOn) { this.seekFrame(A.a0); return; }
      this.player.pause(); f = A.a1 - 1;
      this.player.seekFrame(f);
    }
    if (f < A.a0 && !this.paused) f = A.a0; // e.g. YouTube's own controls moved before auto
    f = Math.max(0, Math.min(this.m.n - 1, f));
    if (f === this.frame && !force) return;
    this.frame = f;
    this.render(force);
  }

  // ------------------------------------------------------------------ render (match)
  layout() {
    this.mapStatic = null; this.scStatic = null;
    if (this.app.view === "auto") { this.render(true); this.drawCards(); }
  }
  render(force = false) {
    if (!this.active()) return;
    this.vMarks = null;
    if (this.player.mode === "local" && this.overlayOn) { // the video overlay: local file only, when switched on
      const { ctx, w, h } = fitCanvas(this.overlay);
      ctx.clearRect(0, 0, w, h);
      this.vMarks = drawVideoOverlay(ctx, w, h, this.m, this.frame, { layers: { ...this.pb.layers, flights: false }, visible: (s) => this.visible(s), selected: this.selected });
    }
    this.drawMap();
    this.drawScrub();
    if (this.fv) this.fv.onFrame(this.frame); // the 3D field view follows this frame (js/field3d.js)
    const A = this.auto;
    $("aTNow").textContent = `${fmtS((this.frame - A.a0) / A.fps + this.lead)} s`;
    if (force || this.lastSel !== this.selected) {
      this.lastSel = this.selected;
      this.renderPickState();
      for (const c of document.querySelectorAll("#aCards .acard")) { const on = c.dataset.slot === this.selected; c.classList.toggle("is-sel", on); c.setAttribute("aria-pressed", String(on)); }
      const line = this.timesText(this.selected);
      if ($("aTimes").textContent !== line) $("aTimes").textContent = line;
    }
  }
  // the line under the map; it keeps its place when no robot is picked, so the buttons below do not move under the finger
  timesText(s) {
    if (!s) return "Pick a robot to see when it scores.";
    const why = this.noAuto(s), r = this.auto.robots[s], team = teamShort(this.m.meta, s);
    return why ? `${team}: ${why[0].toLowerCase()}${why.slice(1)}.` : autoTimesLine(team, r, autoBursts(r, this.auto, this.m), this.lead);
  }
  // why a robot has no auto to show, "" when it has one
  noAuto(s) {
    const meta = this.m.meta, r = this.auto.robots[s] || {};
    return isAbsent(meta, s) ? "Did not play this match" : isDoubtful(meta, s) ? doubtShort(meta, s, true) : r.has_track ? "" : r.not_shown ? (partlyShown(meta, "auto") ? "Mostly not shown in the broadcast" : "Not shown in the broadcast") : "Not seen in auto";
  }

  drawMap() {
    const { ctx, w, h, dpr } = fitCanvas(this.mapC);
    if (!(w > 0 && h > 0)) { this.mMarks = null; return; } // the 2D map is hidden while the 3D field view is shown
    const field = this.app.field, T = fieldTransform(field, w, h), A = this.auto, m = this.m, sel = this.selected;
    const hiddenKey = SLOTS.filter((s) => !this.visible(s)).join(",");
    const key = `${w}x${h}|${sel}|${hiddenKey}|${m.id}`;
    const size = Math.max(5, T.s * 0.28), fs = Math.max(9, Math.min(12, T.s * 0.3));
    if (!this.mapStatic || this.mapStatic.key !== key) {
      const c = document.createElement("canvas");
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = context2d(c); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawField(g, field, T, { labels: true });
      g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(0, 0, w, h);
      const order = SLOTS.filter((s) => this.visible(s) && s !== sel).concat(sel && this.visible(sel) ? [sel] : []);
      this.pts = {};
      for (const s of SLOTS) { const r = A.robots[s]; this.pts[s] = r && r.has_track ? autoPoints(r, A, field, false, this.lead) : []; }
      for (const s of order) {
        const r = A.robots[s]; if (!r || !r.has_track) continue;
        const dim = sel && sel !== s;
        // the whole auto path, faint: the part already driven is drawn bold on top each frame
        strokePath(g, T, this.pts[s], slotColor(s), { lw: 2.2, alpha: dim ? 0.18 : 0.42, chevrons: !dim });
        g.globalAlpha = dim ? 0.3 : 1;
        tickDots(g, T, this.pts[s], slotColor(s), { labels: !dim && (sel === s || (!sel && T.s > 34)), fs: fs - 1, dur: A.duration_s + this.lead });
        burstMarks(g, T, autoBursts(r, A, m), r.launches_false);
        const p0 = this.pts[s].find((p) => p), p1 = [...this.pts[s]].reverse().find((p) => p);
        if (p1) endMarker(g, ...T.px(p1.x, p1.y), slotColor(s));
        if (p0 && !startUnknown(r)) startMarker(g, ...T.px(p0.x, p0.y), slotColor(s), p0.d, size * 0.85, s);
        g.globalAlpha = 1;
      }
      this.mapStatic = { c, key };
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.mapStatic.c, 0, 0); ctx.restore();
    // driven so far: bold; current positions (full frame rate) with shooting rays and labels
    const f = this.frame, marks = [];
    for (const s of SLOTS) {
      if (!this.visible(s) || !this.pts[s] || !this.pts[s].length) continue;
      const dim = sel && sel !== s;
      // not seen (data.js notSeenAt): the bold path stops at the last seen spot and leaves the not-seen stretches
      // out; a faint hollow marker stays there
      const cur = trackAt(m, s, f), ns = cur && cur.notSeen ? notSeenAt(m, s, f) : null;
      const skip = m.notSeenRuns[s].length ? (k) => { const t = trackAt(m, s, k); return !!(t && t.notSeen); } : null;
      strokePath(ctx, T, this.pts[s], slotColor(s), { lw: sel === s ? 3.4 : 2.8, alpha: dim ? 0.35 : 1, upto: ns ? ns.lastFrame : f, skip });
      if (ns) { if (ns.last && Number.isFinite(ns.last.x)) { const [x, y] = T.px(ns.last.x, ns.last.y); marks.push({ s, x, y, coasted: true, ns: true }); } }
      else if (cur && Number.isFinite(cur.x)) { const [x, y] = T.px(cur.x, cur.y); marks.push({ s, x, y, coasted: cur.coasted, view: cur.inView }); }
    }
    for (const k of marks) {
      ctx.globalAlpha = (sel && sel !== k.s ? 0.5 : 1) * (k.ns ? NOT_SEEN_ALPHA : 1);
      if (this.pb.layers.shooting && !k.ns && shootingAt(m, k.s, f)) drawRays(ctx, k.x, k.y, size * 1.9, size * 3, m.falseSlots.has(k.s) ? STYLE.shoot_false_color : fuelActionAt(m, k.s, f) === "passing" ? PASSING : SCORING, Math.max(2, size * 0.28));
      if (sel === k.s) { ctx.beginPath(); ctx.arc(k.x, k.y, size * 2.4, 0, Math.PI * 2); ctx.lineWidth = 2.5; ctx.strokeStyle = "#111"; ctx.stroke(); }
      drawMarker(ctx, k.x, k.y, k.s, size, { coasted: k.coasted, outline: "#111", ring: size * 1.7 });
      if (k.view) drawViewMark(ctx, k.x + size * 1.15, k.y + size * 1.05, size);   // seen in an alliance camera
      ctx.globalAlpha = 1;
    }
    if (this.pb.layers.labels) {
      const items = marks.map((k) => { const { text: t, name } = moveLabel(m, k.s, f), sz = labelSize(ctx, t, fs); return { s: k.s, t, name, c: k.coasted, x: k.x - sz.w / 2, y: k.y - size * 1.9 - sz.h, w: sz.w, h: sz.h, anchor: [k.x, k.y] }; });
      const obst = marks.map((k) => ({ x: k.x - size * 1.7, y: k.y - size * 1.7, w: size * 3.4, h: size * 3.4 }));
      const placed = placeLabels(items, obst, [0, 0, w, h]);
      items.forEach((it, i) => { ctx.globalAlpha = (sel && sel !== it.s ? 0.55 : 1) * (marks[i].ns ? NOT_SEEN_LABEL_ALPHA : 1); drawLabel(ctx, it.t, placed[i].x, placed[i].y, it.s, it.c, fs, it.name); });
      ctx.globalAlpha = 1;
    }
    this.mMarks = marks;
  }
  renderMapKey() {
    $("aMapKey").innerHTML = `<span class="k"><svg width="20" height="20"><circle cx="10" cy="10" r="8" fill="none" stroke="#fff" stroke-width="3"/><circle cx="10" cy="10" r="8" fill="none" stroke="#111" stroke-width="1.3"/><circle cx="10" cy="10" r="4" fill="#bbb"/></svg>start</span>
      <span class="k"><svg width="12" height="12"><path d="M2 2L10 10M10 2L2 10" stroke="#bbb" stroke-width="2"/></svg>end</span>
      <span class="k"><svg width="12" height="12"><circle cx="6" cy="6" r="3.6" fill="#fff" stroke="#bbb" stroke-width="1.8"/></svg>every ${TICK_S} s</span>
      <span class="k"><svg width="26" height="10"><line x1="1" y1="5" x2="25" y2="5" stroke="#bbb" stroke-width="1.5" stroke-dasharray="4 4"/></svg>position estimated</span>`;
  }

  // ------------------------------------------------------------------ scrubber (auto period only, seconds from auto start)
  scLayout(w) {
    const narrow = w < 560, G = narrow ? 76 : 104, R = narrow ? 10 : 16, top = 4, rows = {};
    const lane = matchMedia("(pointer: coarse)").matches ? 24 : 20;
    let y = top;
    rows.axis = [y, 16]; y += 20;
    for (const s of slotOrder(this.m.meta)) { rows[s] = [y, lane]; y += lane + 3; }
    const A = this.auto, f0 = A.a0 - this.lead * A.fps, n = A.a1 - f0; // f0: the start of the match, before the first frame where the video begins late
    return { G, R, rows, H: y + 2, narrow, f0, x: (f) => G + ((f - f0) / Math.max(1, n - 1)) * (w - G - R), f: (x) => f0 + ((x - G) / (w - G - R)) * (n - 1) };
  }
  drawScrub() {
    const wrap = $("aScrubWrap");
    const L0 = this.scLayout(wrap.clientWidth || 800);
    this.scC.style.height = L0.H + "px";
    const { ctx, w, h, dpr } = fitCanvas(this.scC);
    if (!(w > 0 && h > 0)) return; // no room yet, or hidden; the next resize draws it
    const L = this.scLayout(w);
    this.sc = L;
    const key = `${w}x${h}|${this.selected}|${this.m.id}|${SLOTS.filter((s) => !this.visible(s)).join(",")}`;
    if (!this.scStatic || this.scStatic.key !== key) {
      const c = document.createElement("canvas");
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = context2d(c); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawScrubStatic(g, L, w, h);
      this.scStatic = { c, key };
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.scC.width, this.scC.height); ctx.drawImage(this.scStatic.c, 0, 0); ctx.restore();
    const x = L.x(this.frame);
    ctx.fillStyle = "#fff"; ctx.fillRect(Math.round(x) - 0.75, L.rows.axis[0] + 12, 1.5, h - L.rows.axis[0] - 12);
    ctx.beginPath(); ctx.moveTo(x - 5, L.rows.axis[0] + 10); ctx.lineTo(x + 5, L.rows.axis[0] + 10); ctx.lineTo(x, L.rows.axis[0] + 16); ctx.closePath(); ctx.fill();
  }
  drawScrubStatic(g, L, w, h) {
    const m = this.m, A = this.auto, css = getComputedStyle(document.documentElement), sel = this.selected;
    const text = css.getPropertyValue("--text").trim() || "#e8e8ea", text2 = css.getPropertyValue("--text-2").trim() || "#a9adb5";
    const grid = css.getPropertyValue("--grid").trim() || "#2c2f35";
    const X = L.x;
    // axis: seconds of auto
    const [ay] = L.rows.axis;
    g.font = "10px system-ui, sans-serif"; g.textBaseline = "middle"; g.textAlign = "center";
    for (let t = 0; t <= A.duration_s + this.lead + 1e-6; t += 1) {
      const x = X(L.f0 + t * A.fps), major = t % TICK_S === 0;
      g.fillStyle = major ? text2 : grid;
      g.fillRect(Math.round(x), ay + 10, 1, major ? 6 : 3);
      if (major || (w > 900 && t % 1 === 0)) { g.fillStyle = major ? text : text2; g.fillText(`${t}`, x, ay + 4); }
      if (major) { g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(Math.round(x), ay + 16, 1, h - ay - 16); }
    }
    g.textAlign = "right"; g.fillStyle = text2; g.fillText("Seconds", L.G - 8, ay + 4);
    for (const s of SLOTS) {
      const [y, hh] = L.rows[s], vis = this.visible(s), dim = (sel && sel !== s) || !vis;
      g.globalAlpha = 1;
      if (sel === s) { g.fillStyle = "rgba(255,255,255,0.10)"; g.fillRect(0, y - 1, w, hh + 2); }
      g.globalAlpha = dim ? 0.35 : 1;
      g.save(); markerPath(g, 12, y + hh / 2, slotShape(s), 5); g.fillStyle = slotColor(s); g.fill(); g.lineWidth = 1; g.strokeStyle = "#fff"; g.stroke(); g.restore();
      g.fillStyle = sel === s ? text : text2; g.font = `${sel === s ? 700 : 500} 11px system-ui, sans-serif`; g.textAlign = "left";
      g.fillText(teamShort(m.meta, s), 22, y + hh / 2 + 0.5);
      drawLane(g, m, s, X, y, hh, A.a0, A.a1 - 1);
      g.globalAlpha = 1;
    }
    // the start of the match that the broadcast did not show: hatched over all lanes, with its name (upright where it is narrow)
    const no = matchNotShown(m.meta);
    if (no) {
      const x0 = X(L.f0), x1 = X(L.f0 + no * A.fps), order = slotOrder(this.m.meta), y0 = L.rows[order[0]][0], y1 = L.rows[order[5]][0] + L.rows[order[5]][1], bw = x1 - x0, bh = y1 - y0;
      g.save(); g.beginPath(); g.rect(x0, y0, bw, bh); g.clip(); g.strokeStyle = grid; g.lineWidth = 1; g.beginPath();
      for (let x = x0 - bh; x < x1; x += 7) { g.moveTo(x, y1); g.lineTo(x + bh, y0); }
      g.stroke(); g.font = "600 11px system-ui, sans-serif"; g.textAlign = "center"; g.fillStyle = text2;
      const t = "Not shown", tw = g.measureText(t).width; g.translate((x0 + x1) / 2, (y0 + y1) / 2); if (tw + 12 > bw) g.rotate(-Math.PI / 2);
      g.save(); g.fillStyle = css.getPropertyValue("--bg").trim() || "#121316"; g.fillRect(-tw / 2 - 4, -8, tw + 8, 16); g.restore(); g.fillText(t, 0, 0.5); g.restore();
    }
  }
  bindScrub() {
    bindTimelinePointer(this.scC, $("aTip"), {
      layout: () => (this.active() && this.sc ? this.sc : null),
      rowAt: (y) => { if (!this.sc) return null; for (const [k, [y0, hh]] of Object.entries(this.sc.rows)) if (y >= y0 - 1 && y <= y0 + hh + 1) return k; return null; },
      onGutter: (r) => { if (SLOTS.includes(r)) this.app.select(r === this.selected ? null : r); },
      seek: (f, scrub) => { if (scrub && !this.paused) this.pause(); this.seekFrame(f, { scrub }); },
      tipHtml: (x, y, row) => {
        const A = this.auto, at = this.sc.f(x), sec = (at - this.sc.f0) / A.fps;
        if (sec < matchNotShown(this.m.meta)) return `<b>${fmtS(Math.max(0, sec))} s</b> into auto<br>Not shown by the broadcast`;
        const f = Math.max(A.a0, Math.min(A.a1 - 1, Math.round(at)));
        let s = `<b>${fmtS((f - this.sc.f0) / A.fps)} s</b> into auto`;
        if (SLOTS.includes(row)) {
          const t = trackAt(this.m, row, f), ns = t && t.notSeen ? notSeenAt(this.m, row, f) : null;
          s += `<br><b>${esc(teamText(this.m.meta, row))}</b>: ${ns ? `${notSeenText(ns)} ` : t ? zoneWord(t.zone, this.m.meta.robots[row].alliance).toLowerCase() : "no track"}`;
          if (shootingAt(this.m, row, f)) s += `, ${fuelActionAt(this.m, row, f)}`;
        }
        return s;
      },
    });
  }
  // ------------------------------------------------------------------ robot cards
  renderCards() {
    const m = this.m, A = this.auto;
    if (!A) return;
    const ok = (s) => A.robots[s] && A.robots[s].has_track && !isAbsent(m.meta, s) && !isDoubtful(m.meta, s), full = Math.max(1, ...SLOTS.filter(ok).map((s) => (A.robots[s].fuel || {}).fuel_high || 0));
    $("aCards").innerHTML = slotOrder(m.meta).map((s) => {
      const r = A.robots[s] || { has_track: false }, al = m.meta.robots[s].alliance, fu = r.fuel || {}, why = this.noAuto(s);
      return `<button type="button" class="acard ${al}" data-slot="${s}" aria-pressed="false"><span class="fld"><canvas data-s="${why ? "" : s}"></canvas></span>
        <span class="cp"><b>${esc(teamShort(m.meta, s))}</b>${!why && Number.isFinite(fu.fuel_est) ? `<span><b>${fu.fuel_est}</b> fuel</span>` : ""}</span>${!why && Number.isFinite(fu.fuel_est) ? barHtml(fu.fuel_est, [fu.fuel_low, fu.fuel_high], full) : ""}
        <small>${why || autoWords(r, autoBursts(r, A, m), autoLead(m.meta))}</small></button>`;
    }).join("");
    this.drawCards();
    for (const c of document.querySelectorAll("#aCards .acard")) { const on = c.dataset.slot === this.selected; c.classList.toggle("is-sel", on); c.setAttribute("aria-pressed", String(on)); }
  }
  drawCards() {
    const A = this.auto;
    if (!A || !this.active()) return;
    for (const c of $("aCards").querySelectorAll("canvas")) { const r = A.robots[c.dataset.s]; if (c.clientWidth) drawAutos(c, this.app.field, r ? [{ r, A, m: this.m }] : []); }
  }

  // ------------------------------------------------------------------ keyboard (same conventions as Playback)
  onKey(e, k) {
    if (!this.active()) return false;
    const slotKeys = Object.fromEntries(slotOrder(this.m.meta).map((s, i) => [i + 1, s])); // 1-6: the robots in the order of their buttons
    const A = this.auto, handled = () => { e.preventDefault(); return true; };
    if (k === " " || k === "k" || k === "K") { this.togglePlay(); return handled(); }
    if (k === "ArrowLeft") { e.shiftKey ? this.seekSeconds(-1) : this.step(-1); return handled(); }
    if (k === "ArrowRight") { e.shiftKey ? this.seekSeconds(1) : this.step(1); return handled(); }
    if (k === ",") { this.step(-1); return handled(); }
    if (k === ".") { this.step(1); return handled(); }
    if (k === "j" || k === "J") { this.seekSeconds(-5); return handled(); }
    if (k === "l" || k === "L") { this.seekSeconds(5); return handled(); }
    if (k === "PageUp") { this.jumpTick(-1); return handled(); }
    if (k === "PageDown") { this.jumpTick(1); return handled(); }
    if (k === "Home") { this.seekFrame(A.a0); return handled(); }
    if (k === "End") { this.seekFrame(A.a1 - 1); return handled(); }
    if (k === "[") { this.bumpRate(-1); return handled(); }
    if (k === "]") { this.bumpRate(1); return handled(); }
    if (slotKeys[k]) { this.app.select(this.selected === slotKeys[k] ? null : slotKeys[k]); return handled(); }
    if (k === "Escape" || k === "0") { this.app.select(null); return handled(); }
    if ("bBtTnNsS".includes(k) && k.length === 1) { this.toggleLayer({ b: "boxes", t: "trails", n: "labels", s: "shooting" }[k.toLowerCase()]); return handled(); }
    if (k === "v" || k === "V") { this.toggleCrop(); return handled(); }
    if (k === "o" || k === "O") { this.toggleOverlay(); return handled(); }
    if (k === "m" || k === "M") { this.toggleMute(); return handled(); }
    return false;
  }
}
