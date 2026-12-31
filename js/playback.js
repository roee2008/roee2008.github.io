// Playback view: the match video (YouTube's player by default, or the local file, or a virtual clock; js/player.js),
// a top-down field map, a timeline (phases/shifts, hub counting, shooting per robot, fuel counters) and live per-robot
// readouts, all synced to the frame the video shows. In local-file mode an optional canvas overlay can be drawn on the
// video (off by default, so both modes look alike); nothing is ever drawn over YouTube's player.
import { SLOTS, slotOrder, trackAt, shootingAt, fuelActionAt, fuelAt, ovAt, fmtClock, fmtVideoTime, teamShort, teamText, isAbsent, isDoubtful, esc, fmtFtps, moveLabel, notSeenAt, notSeenText, NOT_SEEN_S, zoneWord, shiftName } from "./data.js";
import { STYLE, slotColor, slotShape, allianceColor, context2d, fitCanvas, fieldTransform, drawField, drawMarker, drawRays, drawTrail, drawLabel, labelSize, placeLabels, markerPath, withAlpha, drawViewMark, VIEW_MARK_SVG } from "./draw.js";
import { Player, loadPref, savePref } from "./player.js";
import { bindTimelinePointer } from "./touch.js";

const $ = (id) => document.getElementById(id);
const SRC_W = 1920; // tracks' u_px/v_px are full-frame pixels of the 1920x1080 broadcast
export const LAYERS = [
  ["boxes", "Boxes", "B", true], ["trails", "Trails", "T", false], ["labels", "Names", "N", false], ["shooting", "Scoring", "S", false],
  ["flights", "Flights", "F", true],
]; // [key, label, shortcut, video overlay only]
const PHASE_NAME = { pre: "PRE-MATCH", auto: "AUTO", transition: "AUTO → TELEOP", teleop: "TELEOP", post: "MATCH OVER" };
const SRC_LABEL = { youtube: "YouTube", local: "Local file" };
// desktop divider between the video and the field view (Playback, > 1100 px): its column width (px; style.css
// .pv-split), the default split (the video column's share of the width, as the old 1.75fr / 1fr columns) and the
// narrowest each side may get (the video: YouTube's player needs 200 px high, 360 x 202 at 16:9)
const SPLIT_W = 12, SPLIT_MIN_V = 360, SPLIT_MIN_SIDE = 320;
// default split (video's share of the width): half and half in a wide window, more for the video in a narrower one.
// A split of null means "no choice made": the default then follows the window's width.
const SPLIT_WIDE_PX = 1600;
const splitDefault = () => (window.innerWidth >= SPLIT_WIDE_PX ? 0.5 : 1.75 / 2.75);

// Phones and other stacked layouts: pressing play brings the video to the top of the screen, where it stays pinned, so
// the video, the score line and the field are in view together. It only ever scrolls down, and only when the video
// is not at the top yet.
export function snapToVideo(viewId) {
  if (!window.matchMedia("(max-width: 1100px) and (min-height: 521px)").matches) return;
  const pin = document.querySelector(`#${viewId} .player-pin`);
  if (!pin) return;
  const y = pin.getBoundingClientRect().top;
  if (!(y > 1)) return; // already pinned at the top
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: Math.round(window.scrollY + y), behavior: calm ? "auto" : "smooth" });
}

// the sound button's icon: a speaker with sound waves (on) or with a cross (off)
function soundIcon(muted) {
  const more = muted
    ? `<path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>`
    : `<path d="M15 9a4.2 4.2 0 0 1 0 6M17.6 6.4a8 8 0 0 1 0 11.2"/>`;
  return `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="none"/>`
    + `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${more}</g></svg>`;
}

// transport / source / layer controls of one view (ids prefixed "" for Playback, "a" for Auto)
export function buildVideoControls(p, view, { layers = LAYERS } = {}) {
  const id = (s) => $(p ? p + s[0].toUpperCase() + s.slice(1) : s);
  id("srcSeg").innerHTML = `<span class="seg-lab">Video</span>` + ["youtube", "local"].map((k) => `<button type="button" data-src="${k}">${SRC_LABEL[k]}</button>`).join("");
  id("srcSeg").addEventListener("click", (e) => { const b = e.target.closest("[data-src]"); if (b && !b.disabled && view.player.mode !== b.dataset.src) view.player.setMode(b.dataset.src); });
  id("layerToggles").innerHTML = layers.map(([k, lab, key, vonly]) => `<button type="button" class="chip" data-layer="${k}" ${vonly ? "data-vonly" : ""} title="${lab} (${key})${vonly ? " — on the video only" : ""}">${lab}</button>`).join("");
  id("layerToggles").addEventListener("click", (e) => { const b = e.target.closest("[data-layer]"); if (b) view.toggleLayer(b.dataset.layer); });
  id("overlayBtn").onclick = () => view.toggleOverlay();
  id("speedSel").onchange = (e) => view.player.setRate(+e.target.value);
  id("playBtn").onclick = () => view.togglePlay();
  id("cropBtn").onclick = () => view.toggleCrop();
  id("muteBtn").onclick = () => view.player.toggleMute();
  // phones: the bar is one row; this opens a second one above it with the frame and phase (5 s mark) buttons
  id("moreBtn").onclick = () => id("moreBtn").setAttribute("aria-expanded", String(id("transport").classList.toggle("more")));
}
export function syncVideoControls(p, view) {
  const id = (s) => $(p ? p + s[0].toUpperCase() + s.slice(1) : s);
  const pl = view.player, mode = pl.mode, local = mode === "local", ov = local && view.overlayOn;
  const pb = id("playBtn");
  // "…": starts as soon as the 3D view has its balls (Player.startWait)
  pb.textContent = pl.waiting ? "…" : pl.paused ? "▶" : "❚❚"; pb.setAttribute("aria-label", pl.waiting ? "Getting the 3D view ready" : pl.paused ? "Play" : "Pause");
  const sel = id("speedSel"), rates = pl.rates();
  const want = rates.map(String).join(",");
  if (sel.dataset.rates !== want) { sel.dataset.rates = want; sel.innerHTML = rates.map((r) => `<option value="${r}">${r}×</option>`).join(""); }
  if (!rates.includes(pl.rate)) { const near = rates.reduce((a, b) => (Math.abs(b - pl.rate) < Math.abs(a - pl.rate) ? b : a), rates[0]); if (near !== pl.rate) { pl.rate = near; } }
  sel.value = String(pl.rate);
  for (const b of id("srcSeg").querySelectorAll("[data-src]")) {
    const k = b.dataset.src, ok = pl.avail[k];
    b.classList.toggle("on", mode === k); b.disabled = !ok;
    b.title = ok ? (k === "youtube" ? "Play the match on YouTube's player (the full-field video)" : "Play the analysed video file from this computer") : pl.problem[k] || "not available";
  }
  // the source is chosen automatically (js/player.js setMatch); the switch stays built but is never shown, and the
  // row under the video holds only the local-file controls, so it is hidden with YouTube or the virtual clock
  id("srcSeg").classList.add("hidden");
  id("vControls").classList.toggle("hidden", !local);
  id("overlayBtn").classList.toggle("hidden", !local);
  id("overlayBtn").classList.toggle("on", view.overlayOn);
  for (const b of id("layerToggles").querySelectorAll("[data-layer]")) {
    b.classList.toggle("on", !!view.layers[b.dataset.layer]);
    b.classList.toggle("hidden", b.hasAttribute("data-vonly") && !ov);
  }
  id("cropBtn").classList.toggle("hidden", !local);
  id("cropBtn").textContent = view.crop ? "Full frame" : "Field cam only";
  pl.wrap.classList.toggle("crop", local && view.crop);
  view.overlay.classList.toggle("hidden", !ov);
  const mb = id("muteBtn"), mState = pl.muted ? "off" : "on";
  if (mb.dataset.sound !== mState) { // a speaker icon in place of the words; the words stay as the label
    mb.dataset.sound = mState;
    mb.innerHTML = soundIcon(pl.muted);
    mb.setAttribute("aria-label", pl.muted ? "Sound is off: turn it on" : "Sound is on: turn it off");
    mb.title = (pl.muted ? "Sound off" : "Sound on") + " (M)";
    mb.setAttribute("aria-pressed", String(!pl.muted));
  }
  id("muteBtn").classList.toggle("hidden", mode === "virtual");
}

export class Playback {
  constructor(app) {
    this.app = app;
    this.overlay = $("overlay"); this.mapC = $("map"); this.tlC = $("timeline");
    this.m = null; this.frame = 0;
    this.layers = Object.assign({ boxes: true, trails: true, labels: true, shooting: true, flights: false }, loadPref("layers", {}));
    this.hidden = new Set(loadPref("hiddenSlots", []));
    this.crop = loadPref("crop", true);
    this.overlayOn = loadPref("overlayOn", false); // the video overlay (local file only) starts off: both modes look alike
    this.lastDom = 0; this.tlStatic = null; this.mapStatic = null;
    this.player = new Player({ wrap: $("videoWrap"), video: $("video"), ytBox: $("ytBox"), msg: $("videoMsg"),
      onFrame: (f) => this.onFrame(f), onState: () => this.onState(),
      startWait: () => (this.app.field3d ? this.app.field3d.waitForBalls() : null) });
    this.buildControls();
    this.initSplit();
    const ro = new ResizeObserver(() => this.layout());
    for (const el of [$("videoWrap"), this.mapC, $("timelineWrap")]) ro.observe(el);
  }

  get selected() { return this.app.selected; }
  visible(s) { return !this.hidden.has(s); }

  // ------------------------------------------------------------------ controls
  buildControls() {
    buildVideoControls("", this);
    $("backBtn").onclick = () => this.step(-1);
    $("fwdBtn").onclick = () => this.step(1);
    $("back5Btn").onclick = () => this.seekSeconds(-5);
    $("fwd5Btn").onclick = () => this.seekSeconds(5);
    $("prevBtn").onclick = () => this.jumpBoundary(-1);
    $("nextBtn").onclick = () => this.jumpBoundary(1);
    this.overlay.addEventListener("click", (e) => this.pickOnVideo(e));
    this.mapC.addEventListener("click", (e) => this.pickOnMap(e));
    $("robotPick").addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) this.app.select(b.dataset.pick === "" || b.dataset.pick === this.selected ? null : b.dataset.pick); });
    this.bindTimeline();
    this.onState();
  }
  onState() {
    syncVideoControls("", this);
    if (this.m) this.render(true);
  }
  toggleLayer(k) { this.layers[k] = !this.layers[k]; savePref("layers", this.layers); this.onState(); if (this.app.av) this.app.av.onState(); }
  toggleOverlay() { this.overlayOn = !this.overlayOn; savePref("overlayOn", this.overlayOn); this.onState(); if (this.app.av) { this.app.av.overlayOn = this.overlayOn; this.app.av.onState(); } }
  toggleCrop() { if (this.player.mode !== "local") return; this.crop = !this.crop; savePref("crop", this.crop); this.onState(); }
  toggleMute() { this.player.toggleMute(); }
  toggleSlot(s) {
    this.hidden.has(s) ? this.hidden.delete(s) : this.hidden.add(s);
    savePref("hiddenSlots", [...this.hidden]);
    this.tlStatic = null; this.render(true);
  }
  bumpRate(dir) {
    const opts = this.player.rates(), i = opts.indexOf(this.player.rate);
    this.player.setRate(opts[Math.max(0, Math.min(opts.length - 1, (i < 0 ? opts.indexOf(1) : i) + dir))]);
  }

  // ------------------------------------------------------------------ match
  setMatch(m, startFrame = null) {
    this.m = m; this.tlStatic = null;
    this.frame = startFrame ?? Math.max(0, (m.meta.events.match_start ?? m.f0) - Math.round(m.fps));
    this.player.setMatch(m, this.frame);
    this.renderMapKey();
    this.renderPick();
    this.layout();
  }

  // ------------------------------------------------------------------ clock (js/player.js)
  get paused() { return this.player.paused; }
  play() { this.player.play(); snapToVideo("view-play"); }
  pause() { this.player.pause(); }
  togglePlay() { const was = this.player.paused; this.player.togglePlay(); if (was) snapToVideo("view-play"); }
  step(df) { this.player.pause(); this.seekFrame(this.frame + df); }
  seekFrame(f, opts) {
    if (!this.m) return;
    f = Math.max(0, Math.min(this.m.n - 1, Math.round(f)));
    this.onFrame(f, true);
    this.player.seekFrame(f, opts);
  }
  seekSeconds(ds) { this.seekFrame(this.frame + ds * this.m.fps); }
  jumpBoundary(dir) {
    const b = this.m.boundaries;
    const f = this.frame;
    const t = dir > 0 ? b.find((x) => x > f + 1) : [...b].reverse().find((x) => x < f - 1);
    if (t !== undefined) this.seekFrame(t);
  }
  onFrame(f, force = false) {
    if (!this.m) return;
    f = Math.max(0, Math.min(this.m.n - 1, f));
    if (f === this.frame && !force) return;
    this.frame = f;
    this.render(force);
  }

  // ------------------------------------------------------------------ layout / render
  layout() {
    if (!this.m) return;
    this.mapStatic = null; this.tlStatic = null;
    this.render(true);
    this.fitDesktop(); // after render: the score strip is empty (not shown) until the first render fills it
  }

  // ------------------------------------------------------------------ desktop two-column layout (> 1100 px)
  // The video column's width is the visitor's split (the divider between the columns), but never wider than the
  // height left in the window allows: the video (16:9), the score strip and the transport under it, and on the right
  // the field view (3D or 2D, as tall as the video, edges lined up) with its switch row and the robot buttons under
  // it, all fit the window without scrolling. Sets --pv-vw (video column) and --pv-fh (field view height) on
  // #view-play with .pv-fit; nothing is set in the one-column layouts (phones, tablets), which are left as they are.
  initSplit() {
    const grid = document.querySelector("#view-play .play-grid"), side = grid && grid.querySelector(".side-col");
    if (!side) return;
    const sp = document.createElement("div");
    sp.className = "pv-split"; sp.id = "pvSplit"; sp.tabIndex = 0;
    sp.setAttribute("role", "separator"); sp.setAttribute("aria-orientation", "vertical");
    sp.setAttribute("aria-controls", "videoWrap"); sp.setAttribute("aria-label", "Width of the video and the field view");
    sp.title = "Drag to give the video or the field view more room (arrow keys too); double-click to reset";
    grid.insertBefore(sp, side);
    this.split = { el: sp, grid, frac: this.loadSplit(), w: 0, inner: 0, maxW: 0, drag: null, raf: 0 };
    const S = this.split;
    const inner = () => S.inner || Math.max(1, grid.clientWidth - SPLIT_W);
    const end = (e) => {
      if (!S.drag) return;
      S.drag = null; document.body.classList.remove("pv-dragging");
      try { if (e && sp.hasPointerCapture(e.pointerId)) sp.releasePointerCapture(e.pointerId); } catch { /* already released */ }
      this.saveSplit();
    };
    sp.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      // pointer capture keeps the drag on the divider while the pointer is over the YouTube frame or the 3D canvas;
      // .pv-dragging also turns their pointer events off for the drag (a frame would otherwise swallow them)
      try { sp.setPointerCapture(e.pointerId); } catch { /* not supported: the window listeners below still follow */ }
      S.drag = { id: e.pointerId }; document.body.classList.add("pv-dragging");
      sp.focus({ preventScroll: true });
    });
    sp.addEventListener("pointermove", (e) => {
      if (!S.drag) return;
      const x = e.clientX - grid.getBoundingClientRect().left - SPLIT_W / 2;
      this.setSplitWidth(x);
    });
    sp.addEventListener("pointerup", end); sp.addEventListener("pointercancel", end); sp.addEventListener("lostpointercapture", end);
    window.addEventListener("pointerup", end); window.addEventListener("blur", () => end(null));
    sp.addEventListener("dblclick", () => { S.frac = null; this.saveSplit(); this.fitDesktop(); });
    sp.addEventListener("keydown", (e) => {
      const step = (e.shiftKey ? 0.1 : 0.025) * inner();
      let w = null;
      if (e.key === "ArrowLeft") w = S.w - step;
      else if (e.key === "ArrowRight") w = S.w + step;
      else if (e.key === "Home") w = SPLIT_MIN_V;
      else if (e.key === "End") w = S.maxW;
      else if (e.key === "Enter") { S.frac = null; this.saveSplit(); this.fitDesktop(); }
      else return;
      e.preventDefault(); e.stopPropagation(); // the page's own arrow keys step frames: not while the divider has them
      if (w !== null) { this.setSplitWidth(w); this.saveSplit(); }
    });
    // the window's height matters too (the video is limited by it), which no element's ResizeObserver sees
    window.addEventListener("resize", () => {
      if (S.raf) return;
      S.raf = requestAnimationFrame(() => { S.raf = 0; this.fitDesktop(); });
    });
  }
  loadSplit() { const f = Number(loadPref("playSplit", null)); return f > 0.05 && f < 0.95 ? f : null; }
  saveSplit() { const f = this.split.frac; savePref("playSplit", f === null ? null : Math.round(f * 1000) / 1000); }
  // the divider moved to video width w (px): kept between the minimum and the most the window's height allows
  setSplitWidth(w) {
    const S = this.split;
    if (!S || !S.inner) return;
    w = Math.max(SPLIT_MIN_V, Math.min(S.maxW, w));
    S.frac = w / S.inner;
    this.fitDesktop();
  }
  fitDesktop() {
    const S = this.split, view = $("view-play");
    if (!S) return;
    const desk = window.matchMedia("(min-width: 1101px)").matches;
    if (!desk) {
      if (view.classList.contains("pv-fit")) { view.classList.remove("pv-fit"); view.style.removeProperty("--pv-vw"); view.style.removeProperty("--pv-fh"); S.w = 0; }
      return;
    }
    if (this.app.view !== "play" || view.classList.contains("hidden")) return;
    const grid = S.grid, wrap = $("videoWrap"), f3 = $("field3d");
    for (let pass = 0; pass < 3; pass++) {
      const inner = grid.clientWidth - SPLIT_W;
      if (!(inner > 0)) return;
      const g = grid.getBoundingClientRect(), top = g.top + window.scrollY;
      const noVideo = wrap.classList.contains("none") || !wrap.offsetWidth;
      const ratio = noVideo ? 9 / 16 : wrap.offsetHeight / wrap.offsetWidth || 9 / 16;
      const vH = noVideo ? 0 : wrap.offsetHeight;
      const fieldEl = f3 && !f3.classList.contains("hidden") ? f3 : $("mapWrap");
      // what is under the video (score strip, transport) and under the field view (switch row, map key, robot buttons)
      const leftBelow = $("transport").getBoundingClientRect().bottom - g.top - vH;
      const rightBelow = $("robotPick").getBoundingClientRect().bottom - g.top - fieldEl.offsetHeight;
      const availH = document.documentElement.clientHeight - top - Math.max(leftBelow, rightBelow) - 12;
      const byHeight = Math.floor(availH / ratio);
      const maxW = Math.max(SPLIT_MIN_V, Math.min(inner - SPLIT_MIN_SIDE, byHeight));
      const w = Math.round(Math.max(SPLIT_MIN_V, Math.min(maxW, (S.frac ?? splitDefault()) * inner)));
      const fh = Math.round(w * ratio);
      S.inner = inner; S.maxW = maxW;
      const same = view.classList.contains("pv-fit") && Math.abs(w - S.w) < 1 && Math.abs(fh - (S.fh || 0)) < 1;
      if (!same) {
        S.w = w; S.fh = fh;
        view.style.setProperty("--pv-vw", `${w}px`); view.style.setProperty("--pv-fh", `${fh}px`);
        view.classList.add("pv-fit");
      }
      const pct = (x) => String(Math.round((x / inner) * 100));
      S.el.setAttribute("aria-valuemin", pct(SPLIT_MIN_V)); S.el.setAttribute("aria-valuemax", pct(maxW));
      S.el.setAttribute("aria-valuenow", pct(w)); S.el.setAttribute("aria-valuetext", `Video ${pct(w)}% of the width`);
      if (same) break; // the rows under the video may wrap at the new width: measure again until nothing changes
    }
  }
  render(force = false) {
    if (!this.m || this.app.view !== "play") return;
    this.drawOverlay();
    this.drawMap();
    this.drawTimeline();
    if (this.app.field3d) this.app.field3d.onFrame(this.frame); // the 3D field view follows this frame (js/field3d.js)
    const now = performance.now();
    if (force || this.paused || now - this.lastDom > 120) { this.lastDom = now; this.renderReadouts(); this.renderPickState(); this.app.renderDetail(); }
  }

  // robot picker: one button per robot + clear (touch path for keys 1-6 / Esc); the page's only team picker (the 3D
  // view's own team buttons show only in its full screen). Its shape icons show only with the 2D map (js/field3d.js
  // sets .f3d on #robotPick while the 3D view is shown)
  renderPick() {
    const m = this.m, noTrack = new Set(SLOTS.filter((s) => m.detRuns && !(m.detRuns[s] || []).length && !(m.coastRuns[s] || []).length));
    $("robotPick").innerHTML = pickHtml(m.meta, noTrack);
    this.renderPickState();
  }
  renderPickState() {
    for (const b of $("robotPick").querySelectorAll("[data-pick]")) {
      if (b.dataset.pick === "") { b.disabled = !this.selected; continue; } // clear (✕): only when a robot is selected
      const on = b.dataset.pick === this.selected; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    }
  }

  // ------------------------------------------------------------------ video overlay (local file only, when switched on)
  drawOverlay() {
    if (this.player.mode !== "local" || !this.overlayOn) { this.vMarks = null; return; }
    const { ctx, w, h } = fitCanvas(this.overlay);
    ctx.clearRect(0, 0, w, h);
    this.vMarks = drawVideoOverlay(ctx, w, h, this.m, this.frame, { layers: this.layers, visible: (s) => this.visible(s), selected: this.selected });
  }

  pickOnVideo(e) {
    if (!this.vMarks) return;
    const r = this.overlay.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 30;
    for (const k of this.vMarks) { const d = Math.hypot(k.x - x, k.y - y); if (d < bd) { bd = d; best = k.s; } }
    if (best) this.app.select(best === this.selected ? null : best);
  }
  // ------------------------------------------------------------------ field map
  drawMap() {
    const { ctx, w, h, dpr } = fitCanvas(this.mapC);
    if (!(w > 0 && h > 0)) return; // the 2D map is hidden while the 3D field view is shown (js/field3d.js)
    const field = this.app.field;
    const T = fieldTransform(field, w, h);
    if (!this.mapStatic || this.mapStatic.w !== w || this.mapStatic.h !== h) {
      const c = document.createElement("canvas");
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = context2d(c); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawField(g, field, T, { labels: true });
      this.mapStatic = { c, w, h };
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.mapStatic.c, 0, 0); ctx.restore();
    const m = this.m, f = this.frame, sel = this.selected;
    const trailN = Math.round((STYLE.trail_s || 2) * m.fps);
    const size = Math.max(5, T.s * 0.3);
    // selected robot: its whole path so far (faint)
    if (sel && this.visible(sel)) {
      const pts = [];
      const start = Math.max(m.f0, m.meta.events.match_start ?? m.f0);
      for (let k = start; k <= f; k += 2) { const t = trackAt(m, sel, k); pts.push(t && !t.notSeen && Number.isFinite(t.x) ? [...T.px(t.x, t.y), t.coasted] : null); }
      ctx.save(); ctx.globalAlpha = 0.55; ctx.strokeStyle = slotColor(sel); ctx.lineWidth = 1.5;
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i]; if (!p || !q) continue;
        ctx.setLineDash(p[2] || q[2] ? [3, 3] : []);
        ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
      }
      ctx.restore();
    }
    const marks = [];
    for (const s of SLOTS) {
      if (!this.visible(s)) continue;
      let cur = trackAt(m, s, f) || startPlace(m, s, f), ns = null, fEnd = f;
      if (cur && cur.notSeen) {   // not seen (a gap over a second, data.js notSeenAt): faint, held at the last seen position, trail frozen
        ns = notSeenAt(m, s, f);
        if (!ns || !ns.last || !Number.isFinite(ns.last.x)) continue;
        cur = { ...cur, x: ns.last.x, y: ns.last.y, coasted: true }; fEnd = ns.lastFrame;
      }
      if (!cur || !Number.isFinite(cur.x)) continue;
      // a robot that may not have played (possible no-show): drawn dashed and fainter, like an estimated position
      const maybe = isDoubtful(m.meta, s), faint = (ns ? NOT_SEEN_ALPHA : 1) * (maybe ? 0.6 : 1);
      ctx.globalAlpha = (sel && sel !== s ? 0.45 : 1) * faint;
      if (this.layers.trails) {
        const pts = [];
        for (let k = fEnd - trailN; k <= fEnd; k++) { const t = trackAt(m, s, k); pts.push(t && !t.notSeen && Number.isFinite(t.x) ? [...T.px(t.x, t.y), t.coasted || maybe] : null); }
        drawTrail(ctx, pts, slotColor(s), 2.5, T.s * 3);
      }
      ctx.globalAlpha = 1;
      const [x, y] = T.px(cur.x, cur.y);
      marks.push({ s, x: Math.min(Math.max(x, 2), w - 2), y: Math.min(Math.max(y, 2), h - 2), coasted: cur.coasted || maybe, maybe, faint, ns: !!ns, view: !ns && cur.inView });
    }
    for (const k of marks) {
      ctx.globalAlpha = (sel && sel !== k.s ? 0.45 : 1) * k.faint;
      if (this.layers.shooting && !k.ns && shootingAt(m, k.s, f)) drawRays(ctx, k.x, k.y, size * 1.9, size * 3, m.falseSlots.has(k.s) ? STYLE.shoot_false_color : STYLE.shoot_color, Math.max(2, size * 0.28));
      if (sel === k.s) { ctx.beginPath(); ctx.arc(k.x, k.y, size * 2.4, 0, Math.PI * 2); ctx.lineWidth = 2.5; ctx.strokeStyle = "#111"; ctx.stroke(); }
      drawMarker(ctx, k.x, k.y, k.s, size, { coasted: k.coasted, outline: "#111", ring: size * 1.7 });
      if (k.view) drawViewMark(ctx, k.x + size * 1.15, k.y + size * 1.05, size);   // seen in an alliance camera
      ctx.globalAlpha = 1;
    }
    if (this.layers.labels) {
      const fs = Math.max(9, Math.min(13, T.s * 0.34));
      const items = marks.map((k) => { const { text: t, name } = moveLabel(m, k.s, Math.max(f, m.f0)), sz = labelSize(ctx, t, fs); return { s: k.s, t, name, c: k.coasted, x: k.x - sz.w / 2, y: k.y - size * 1.9 - sz.h, w: sz.w, h: sz.h, anchor: [k.x, k.y] }; });
      const obst = marks.map((k) => ({ x: k.x - size * 1.7, y: k.y - size * 1.7, w: size * 3.4, h: size * 3.4 }));
      const placed = placeLabels(items, obst, [0, 0, w, h]);
      items.forEach((it, i) => { ctx.globalAlpha = (sel && sel !== it.s ? 0.55 : 1) * (marks[i].ns ? NOT_SEEN_LABEL_ALPHA : 1); drawLabel(ctx, it.t, placed[i].x, placed[i].y, it.s, it.c, fs, it.name); });
      ctx.globalAlpha = 1;
    }
    this.mMarks = marks;
  }
  pickOnMap(e) {
    if (!this.mMarks) return;
    const r = this.mapC.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 24;
    for (const k of this.mMarks) { const d = Math.hypot(k.x - x, k.y - y); if (d < bd) { bd = d; best = k.s; } }
    if (best) this.app.select(best === this.selected ? null : best);
  }
  renderMapKey() {
    const m = this.m;
    const nk = $("nameKey");
    if (nk) { nk.innerHTML = nameKeyHtml(m); nk.classList.toggle("hidden", !m.hasNames); }
    $("mapKey").innerHTML = mapKeyHtml(m);
  }

  // ------------------------------------------------------------------ timeline
  tlLayout(w) {
    const narrow = w < 560, coarse = matchMedia("(pointer: coarse)").matches;
    const G = narrow ? 76 : 104, R = narrow ? 50 : 78, top = 4, lane = coarse ? 22 : 15;
    const rows = {};
    let y = top;
    rows.phase = [y, 18]; y += 22;
    rows.red = [y, 9]; y += 11;
    rows.blue = [y, 9]; y += 15;
    slotOrder(this.m.meta).forEach((s) => { rows[s] = [y, lane]; y += lane + 2; });
    y += 6;
    rows.fuel = [y, narrow ? 60 : 70]; y += narrow ? 64 : 74;
    rows.axis = [y, 16]; y += 18;
    return { G, R, rows, H: y, narrow, x: (f) => G + (f / Math.max(1, this.m.n - 1)) * (w - G - R), f: (x) => ((x - G) / (w - G - R)) * (this.m.n - 1) };
  }
  drawTimeline() {
    const wrap = $("timelineWrap");
    const L0 = this.tlLayout(wrap.clientWidth || 800);
    this.tlC.style.height = L0.H + "px";
    const { ctx, w, h, dpr } = fitCanvas(this.tlC);
    if (!(w > 0 && h > 0)) return;   // no room yet (the page is still being laid out); the next resize draws it
    const L = this.tlLayout(w);
    this.tl = L;
    if (!this.tlStatic || this.tlStatic.w !== w || this.tlStatic.h !== h || this.tlStatic.sel !== this.selected) {
      const c = document.createElement("canvas");
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      const g = context2d(c); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawTimelineStatic(g, L, w, h);
      this.tlStatic = { c, w, h, sel: this.selected };
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.tlC.width, this.tlC.height); ctx.drawImage(this.tlStatic.c, 0, 0); ctx.restore();
    // each robot's fuel so far, at the end of its lane; a dash where it is not known
    ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.font = "700 12.5px system-ui, sans-serif";
    for (const s of SLOTS) {
      if (isAbsent(this.m.meta, s) || isDoubtful(this.m.meta, s)) continue;
      const [y, hh] = L.rows[s], fu = fuelSoFar(this.m, s, this.frame);
      ctx.globalAlpha = (this.selected && this.selected !== s) || !this.visible(s) ? 0.45 : 1;
      ctx.fillStyle = "#e8e8ea"; ctx.fillText(fu ? String(fu.est) : "–", w - 12, y + hh / 2 + 0.5);
    }
    ctx.globalAlpha = 1;
    const x = L.x(this.frame);
    ctx.fillStyle = "#fff"; ctx.fillRect(Math.round(x) - 0.75, 0, 1.5, L.rows.axis[0]);
    ctx.beginPath(); ctx.moveTo(x - 5, 0); ctx.lineTo(x + 5, 0); ctx.lineTo(x, 6); ctx.closePath(); ctx.fill();
  }
  drawTimelineStatic(g, L, w, h) {
    const m = this.m, css = getComputedStyle(document.documentElement);
    const text = css.getPropertyValue("--text").trim() || "#e8e8ea", text2 = css.getPropertyValue("--text-2").trim() || "#a9adb5";
    const grid = css.getPropertyValue("--grid").trim() || "#2c2f35";
    const X = L.x, sel = this.selected;
    g.font = "11px system-ui, sans-serif"; g.textBaseline = "middle";
    // gutter labels
    const label = (t, y, col = text2, bold = false) => { g.fillStyle = col; g.font = `${bold ? 600 : 400} 11px system-ui, sans-serif`; g.textAlign = "right"; g.fillText(t, L.G - 8, y); };
    // phases / shifts
    const [py, ph] = L.rows.phase;
    const shade = { none: "#26282d", pre: "#26282d", post: "#26282d", auto: "#4b4f58", transition: "#33363c", teleop: "#3f434b" };
    m.phaseRuns.forEach((r) => {
      const isShift = /^S\d/.test(r.value);
      g.fillStyle = isShift ? (+r.value.slice(1) % 2 ? "#40444c" : "#4b4f58") : shade[r.value] || "#26282d";
      const x0 = X(r.start), x1 = X(r.end);
      g.fillRect(x0, py, Math.max(1, x1 - x0 - 1), ph);
      const n = isShift ? +r.value.slice(1) : 0, names = n ? [shiftName(n), n === 1 ? "Trans." : n === 6 ? "End" : String(n - 1)] : r.value === "auto" ? ["Auto"] : [];
      g.font = "600 10px system-ui, sans-serif"; g.textAlign = "center";
      const lab = names.find((t) => g.measureText(t).width + 4 < x1 - x0);
      if (lab) { g.fillStyle = text; g.fillText(lab, (x0 + x1) / 2, py + ph / 2 + 0.5); }
    });
    label("Shift", py + ph / 2);
    g.fillText(L.narrow ? "Fuel" : "Fuel so far", w - 12, py + ph / 2);
    // hub counting
    for (const a of ["red", "blue"]) {
      const [y, hh] = L.rows[a];
      g.fillStyle = "rgba(255,255,255,0.04)"; g.fillRect(L.G, y, w - L.G - L.R, hh);
      g.fillStyle = allianceColor(a);
      for (const [s0, s1] of m.hubRuns[a]) g.fillRect(X(s0), y, Math.max(1, X(s1) - X(s0)), hh);
      label(`${a === "red" ? "Red" : "Blue"} hub${L.narrow ? "" : " counting"}`, y + hh / 2);
    }
    // robot lanes
    for (const s of SLOTS) {
      const [y, hh] = L.rows[s];
      const vis = this.visible(s), dim = (sel && sel !== s) || !vis;
      g.globalAlpha = 1;
      if (sel === s) { g.fillStyle = "rgba(255,255,255,0.10)"; g.fillRect(0, y - 1, w, hh + 2); }
      g.globalAlpha = dim ? 0.35 : 1;
      // gutter: marker + slot + team
      g.save(); markerPath(g, 12, y + hh / 2, slotShape(s), 5); g.fillStyle = slotColor(s); g.fill(); g.lineWidth = 1; g.strokeStyle = "#fff"; g.stroke(); g.restore();
      g.fillStyle = sel === s ? text : text2; g.font = `${sel === s ? 700 : 500} 11px system-ui, sans-serif`; g.textAlign = "left";
      g.fillText(teamShort(m.meta, s) + (isAbsent(m.meta, s) ? " DNP" : ""), 22, y + hh / 2 + 0.5);
      drawLane(g, m, s, X, y, hh, 0, m.n - 1);
      g.globalAlpha = 1;
    }
    // fuel counters (score bar) and the selected robot's estimate with its range
    const [fy, fh] = L.rows.fuel;
    const series = [["red", m.ov.red_fuel], ["blue", m.ov.blue_fuel]];
    let ymax = 10;
    for (const [, arr] of series) if (arr) for (let i = 0; i < arr.length; i++) if (arr[i] > ymax) ymax = arr[i];
    const step = niceStep(ymax / 3);
    ymax = Math.ceil(ymax / step) * step;
    const Y = (v) => fy + fh - (v / ymax) * fh;
    g.lineWidth = 1; g.strokeStyle = grid; g.fillStyle = text2; g.textAlign = "right"; g.font = "10px system-ui, sans-serif";
    for (let v = 0; v <= ymax; v += step) {
      g.beginPath(); g.moveTo(L.G, Math.round(Y(v)) + 0.5); g.lineTo(w - L.R, Math.round(Y(v)) + 0.5); g.stroke();
      g.fillText(String(v), L.G - 8, Y(v));
    }
    g.textAlign = "left"; g.fillText("Fuel", 6, fy + 2);
    if (sel && m.fuel) {
      const F = m.fuel[sel];
      g.fillStyle = withAlpha(SCORING, 0.25);
      g.beginPath();
      let started = false; const lows = [];
      for (let i = 0; i < m.n; i += 2) { if (F.high[i] < 0) continue; const x = X(i); started ? g.lineTo(x, Y(F.high[i])) : g.moveTo(x, Y(F.high[i])); started = true; lows.push([x, Y(F.low[i])]); }
      for (let k = lows.length - 1; k >= 0; k--) g.lineTo(lows[k][0], lows[k][1]);
      g.closePath(); if (started) g.fill();
      stepLine(g, m.fuel[sel].est, X, Y, SCORING, 2, true);
    }
    for (const [a, arr] of series) if (arr) stepLine(g, arr, X, Y, allianceColor(a), sel ? 1.5 : 2);
    // direct labels at the right end
    const ends = [];
    for (const [a, arr] of series) { if (!arr) continue; const v = lastFinite(arr); if (v !== null) ends.push({ t: L.narrow ? String(v) : `${a === "red" ? "Red" : "Blue"} ${v}`, v, c: allianceColor(a) }); }
    if (sel && m.fuel) { const v = lastFinite(m.fuel[sel].est, -1); if (v !== null) ends.push({ t: L.narrow ? `~${v}` : `${teamShort(m.meta, sel)} ~${v}`, v, c: SCORING }); }
    ends.sort((a, b) => b.v - a.v);
    let lastY = -1e9;
    g.textAlign = "left"; g.font = "600 10px system-ui, sans-serif";
    for (const e of ends) { let y = Math.max(Y(e.v), lastY + 11); lastY = y; g.fillStyle = e.c; g.fillRect(w - L.R + 4, y - 1, 6, 2); g.fillStyle = text; g.fillText(e.t, w - L.R + 12, y); }
    // time axis (video time) + match events
    const [ay] = L.rows.axis;
    const pxPerS = (X(m.fps) - X(0));
    const tstep = [5, 10, 15, 30, 60].find((s) => s * pxPerS > 52) || 60;
    g.fillStyle = text2; g.textAlign = "center"; g.font = "10px system-ui, sans-serif";
    for (let t = 0; t * m.fps < m.n; t += tstep) {
      const x = X(t * m.fps);
      g.fillRect(Math.round(x), ay, 1, 4);
      g.fillText(fmtClock(t), x, ay + 10);
    }
    const ev = m.meta.events || {};
    g.strokeStyle = "rgba(255,255,255,0.25)"; g.setLineDash([2, 3]); g.lineWidth = 1;
    for (const k of ["match_start", "teleop_start", "match_end"]) if (Number.isFinite(ev[k])) { const x = Math.round(X(ev[k])) + 0.5; g.beginPath(); g.moveTo(x, L.rows.red[0]); g.lineTo(x, ay); g.stroke(); }
    g.setLineDash([]);
    
  }

  bindTimeline() {
    bindTimelinePointer(this.tlC, $("tlTip"), {
      layout: () => (this.m && this.tl ? this.tl : null),
      rowAt: (y) => { if (!this.tl) return null; for (const [k, [y0, hh]] of Object.entries(this.tl.rows)) if (y >= y0 - 2 && y <= y0 + hh + 2) return k; return null; },
      onGutter: (r) => { if (SLOTS.includes(r)) this.app.select(r === this.selected ? null : r); },
      seek: (f, scrub) => this.seekFrame(f, { scrub }),
      tipHtml: (x, y, row) => this.tipHtml(Math.max(0, Math.min(this.m.n - 1, Math.round(this.tl.f(x)))), row),
    });
  }
  tipHtml(f, row) {
    const m = this.m, o = ovAt(m, f);
    const ph = o.phase === "teleop" && o.shift_num >= 1 ? shiftName(o.shift_num).toLowerCase() : (o.phase || "-");
    let s = `<b>${fmtVideoTime(f / m.fps)}</b> <br>${fmtClock(o.timer_s)} left, ${esc(ph)}`;
    if (row === "red" || row === "blue") s += `<br>${row} hub ${o[`${row}_arrow`] === 1 ? "counting" : "not counting"}`;
    if (SLOTS.includes(row)) {
      const t = trackAt(m, row, f), fu = fuelAt(m, row, f);
      const ns = t && t.notSeen ? notSeenAt(m, row, f) : null;
      s += `<br><b>${esc(teamText(m.meta, row))}</b>: ${ns ? `${notSeenText(ns)} ` : t ? zoneWord(t.zone, m.meta.robots[row].alliance).toLowerCase() : "no track"}`;
      if (shootingAt(m, row, f)) s += `, ${fuelActionAt(m, row, f)}`;
      if (fu) s += `<br>fuel so far ${fu.est} (could be ${fu.low} to ${fu.high})`;
    }
    if (row === "fuel") {
      s += `<br>fuel: red ${fmtN(o.red_fuel)}, blue ${fmtN(o.blue_fuel)}`;
      if (this.selected) { const fu = fuelAt(m, this.selected, f); if (fu) s += `<br>${esc(teamText(m.meta, this.selected))}: ${fu.est}`; }
    }
    return s;
  }

  // ------------------------------------------------------------------ DOM readouts
  // the live score strip under the video and the fuel line (same values, same cadence: render, at most every 120 ms
  // while playing, at once on a seek or when paused)
  renderReadouts() {
    const m = this.m, f = this.frame;
    const L = liveAt(m, f);
    $("liveStrip").innerHTML = liveStripHtml(L);
  }
}

// Before the match the data has no positions: a robot waits where its track begins, at the first frame of the match.
// null: the match is on, or its starting place is not known (no track, the camera first saw it more than a second into
// the match, or the video joined the match late)
export function startPlace(m, s, f) {
  const ms = (m.meta.events || {}).match_start;
  if (f >= m.f0 || (Number.isFinite(ms) && m.f0 - ms > m.notSeenN)) return null;
  const t = trackAt(m, s, m.f0);
  return t && !t.notSeen && Number.isFinite(t.x) ? t : null;
}

// what a robot is doing at a frame, for the detail panel: {now, kind (its class), speed}
export function liveRow(m, s, f) {
  const t = trackAt(m, s, f), act = m.falseSlots.has(s) ? null : fuelActionAt(m, s, f), lost = !!(t && t.notSeen);
  return { now: act === "scoring" ? "Scoring" : act === "passing" ? "Passing" : !t ? "" : lost ? "Out of view" : zoneWord(t.zone, m.meta.robots[s].alliance),
    kind: act || (lost ? "lost" : ""), speed: t && !lost && Number.isFinite(t.sp) ? fmtFtps(t.sp) : "" };
}

// one robot's lane on the timeline (Playback and Auto): a band where a camera saw it, scoring in yellow, passing in light grey
export const SCORING = "#ffd83a", PASSING = "#aebbd0";
export function drawLane(g, m, s, X, y, hh, f0, f1) {
  const bar = (runs, dy, h, least) => { for (const [a, b] of runs) { if (b <= f0 || a >= f1) continue; const x = Math.floor(X(Math.max(a, f0))); g.fillRect(x, y + dy, Math.max(least, Math.ceil(X(Math.min(b, f1))) - x), h); } };
  g.fillStyle = "#343942";
  for (const r of [m.detRuns[s], m.estRuns[s], m.viewRuns[s]]) bar(r || [], 0, hh, 0.5);
  if (m.falseSlots.has(s)) return;   // its shots are false detections
  g.fillStyle = SCORING; bar(m.shootRuns[s].filter((r) => !m.passRuns[s].includes(r)), 2, hh - 4, 2);
  g.fillStyle = PASSING; bar(m.passRuns[s], 2, hh - 4, 2);
}

// a robot not seen (in a gap over a second, data.js notSeenAt): its faint marker and label on the 2D and Auto maps
export const NOT_SEEN_ALPHA = 0.4, NOT_SEEN_LABEL_ALPHA = 0.6;
// seen only in one of the two alliance cameras under the field view (data.js stateAt "v"; matches tracked with them)
export const VIEW_KEY = "Seen in alliance camera: the field camera does not see the robot here, but one of the two alliance cameras under it does, so its position is still measured. Drawn as seen, with a small camera mark.";   // marker and trail; label (kept readable)
export const NOT_SEEN_KEY = `Not seen: the camera lost the robot here for more than ${NOT_SEEN_S} s. The software's guess of where it went is not drawn; a faint hollow marker stays where it was last seen, and its speed and zone show a dash.`;
// The key to the team labels on the field, a closed fold under the robot buttons (only on matches exported with the name
// certainty). Sample labels drawn in CSS to look like the canvas ones (draw.js drawLabel).
export function nameKeyHtml(m) {
  if (!m || !m.hasNames) return "";
  const r = (t, k, extra = "") => `<span class="nk-lab nk-${k}${extra}" style="--c:${slotColor("R1")}">${esc(t)}</span>`, t = teamShort(m.meta, "R1");
  return `<details class="name-key"><summary>What the labels on the field mean</summary>
    <ul>
      <li>${r(t, "C")}<span><b>Sure:</b> the software read the number on the bumper, or is certain from how the robot looks.</span></li>
      <li>${r(t, "P")}<span><b>Probably:</b> the evidence is thinner.</span></li>
      <li>${r("R1", "U")}<span><b>Not known</b> at this moment: the label shows red robot 1, not a team.</span></li>
      <li>${r(t, "C", " dash")}<span><b>Dashed:</b> the camera does not see the robot just now, so its position is estimated.</span></li>
    </ul>
    <p class="dim">Judged by the software, not checked by a person.</p>
  </details>`;
}

// the key to the 2D map (also under the Auto map)
export function mapKeyHtml(m) {
  return `<span class="k"><svg width="18" height="18"><circle cx="9" cy="9" r="4.5" fill="none" stroke="#bbb" stroke-width="2"/><circle cx="9" cy="9" r="8" fill="none" stroke="#bbb" stroke-width="1.3" stroke-dasharray="3 3"/></svg>position estimated</span>
      <span class="k" title="${esc(NOT_SEEN_KEY)}"><svg width="18" height="18" opacity="${NOT_SEEN_ALPHA}"><circle cx="9" cy="9" r="4.5" fill="none" stroke="#bbb" stroke-width="2"/></svg>faint: out of view, shown where last seen</span>${m.hasViews ? `
      <span class="k" title="${esc(VIEW_KEY)}">${VIEW_MARK_SVG}seen by an alliance camera</span>` : ""}
      <span class="k"><svg width="18" height="18">${[...Array(8)].map((_, k) => { const a = Math.PI / 8 + k * Math.PI / 4; return `<line x1="${9 + 4 * Math.cos(a)}" y1="${9 + 4 * Math.sin(a)}" x2="${9 + 8 * Math.cos(a)}" y2="${9 + 8 * Math.sin(a)}" stroke="${STYLE.shoot_color}" stroke-width="1.6"/>`; }).join("")}</svg>scoring or passing</span>`;
}

export function shapeSvg(s, cx, cy, r, filled = true) {
  const c = slotColor(s), shape = slotShape(s);
  const st = filled ? `fill="${c}" stroke="#fff" stroke-width="1.2"` : `fill="none" stroke="${c}" stroke-width="2"`;
  if (shape === "circle") return `<circle cx="${cx}" cy="${cy}" r="${r}" ${st}/>`;
  if (shape === "square") { const a = r * 0.85; return `<rect x="${cx - a}" y="${cy - a}" width="${2 * a}" height="${2 * a}" ${st}/>`; }
  const a = r * 1.15;
  return `<polygon points="${cx},${cy - a} ${cx + a * 0.95},${cy + a * 0.65} ${cx - a * 0.95},${cy + a * 0.65}" ${st}/>`;
}

// ------------------------------------------------------------------ robot picker, live score strip, fuel line (pure: the
// node harness renders them without a page)
// the picker: red 1-3, blue 1-3 (key order 1-6), each team in its alliance's outline, then clear. The small shape is
// the key to the 2D map's markers; CSS hides it while the 3D view is shown (#robotPick.f3d). noTrack: slots with no
// measured position in the match (dimmed, as the 3D view's own buttons; still selectable)
export function pickHtml(meta, noTrack = new Set()) {
  // a team that did not play (no-show): crossed out, "DNP" under the number, still selectable (the detail says why)
  const order = slotOrder(meta), dnp = (s) => isAbsent(meta, s), maybe = (s) => isDoubtful(meta, s);
  const btn = (s) => `<button type="button" class="pick ${s[0] === "R" ? "red" : "blue"}${dnp(s) ? " dnp" : maybe(s) ? " maybe" : noTrack.has(s) ? " notrack" : ""}" data-pick="${s}" aria-pressed="false" title="${dnp(s) ? `${esc(teamText(meta, s))}: not on the field this match` : maybe(s) ? `${esc(teamText(meta, s))}: its track is drawn dashed; numbers left out` : `Select ${esc(teamText(meta, s))}`} (key ${order.indexOf(s) + 1})${!dnp(s) && noTrack.has(s) ? ": no measured position in this match" : ""}"><svg class="pk-shape" width="12" height="12" aria-hidden="true">${shapeSvg(s, 6, 6, 4.6)}</svg><span class="pk-t">${esc(teamShort(meta, s))}</span>${dnp(s) ? `<span class="pk-dnp">DNP</span>` : ""}</button>`;
  const group = (a, slots) => `<span class="pk-al ${a}" role="group" aria-label="${a === "red" ? "Red" : "Blue"} alliance">${slots.map(btn).join("")}</span>`;
  return group("red", order.slice(0, 3)) + group("blue", order.slice(3)) +
    `<button type="button" class="pick clear" data-pick="" title="Clear the selection (Esc)" aria-label="Clear the selection">✕</button>`;
}

// The match's last frame (meta.match_window, match_window.py): the closing step's frame (match_time_v2), else the
// window's last kept frame (match_time_v1, or v2 with no closing step); null with no window (not trimmed, or not
// applied).
export function matchLastFrame(meta) {
  const w = meta && meta.match_window;
  if (!w || w.applied === false) return null;
  const c = w.closing && w.closing.frame;
  return Number.isFinite(c) ? c : Number.isFinite(w.last_frame) ? w.last_frame : null;
}
// a robot's fuel at frame f as the page says it: 0 before the match, its last number after it, null where it is not known
export function fuelSoFar(m, s, f) {
  return f < ((m.meta.events || {}).match_start || 0) ? { est: 0 } : fuelAt(m, s, Math.min(f, matchLastFrame(m.meta) ?? f));
}
const BAR_BLIND_S = 1.5; // match_window.py noteworthy(bar): blind_s over BAR_LIVE_GAP_S - 1, the bar not seen live

// the live values of frame f (the score bar read from the video: ovAt; the fuel split estimate: allianceFuel).
// From the match's last frame on (the last frame and the video after the buzzer) the scores, fuel and targets are
// the match's final (meta.final; a missing value keeps the bar's): the bar can lag, or freeze before the buzzer
// (2026onwat_qm10: 0:53 left), and may count the last balls only after it. When the bar was not seen live up to the
// buzzer (meta.match_window.bar.blind_s), its frozen clock, shift and hub marks are not the buzzer's either: there
// the clock reads 0:00, the last shift has 0:00 left and both hubs count (end game).
export function liveAt(m, f) {
  const o = ovAt(m, f), live = ["auto", "transition", "teleop"].includes(o.phase);
  const end = matchLastFrame(m.meta), w = m.meta && m.meta.match_window;
  const over = end !== null && f >= end;
  const fin = (over && m.meta.final) || {};
  const val = (k) => (Number.isFinite(fin[k]) ? fin[k] : o[k]);
  const blindEnd = over && w.match_end === end + 1 && w.bar && w.bar.blind_s > BAR_BLIND_S;
  // the shift's name and the time left in it are kept apart, so the strip can make the countdown stand out
  const inShift = o.phase === "teleop" && o.shift_num >= 1;
  const shifts = Number.isFinite(o.shift_total) ? o.shift_total : 6;
  const shift = inShift ? shiftName(blindEnd ? shifts : o.shift_num, shifts) : "";
  const shiftLeft = inShift ? (blindEnd ? "0:00" : fmtClock(o.shift_timer_s)) : "";
  const al = (a) => {
    const af = m.allianceFuel && m.allianceFuel[a];
    return {
      score: fmtN(val(`${a}_score`)),
      hub: !live ? "none" : blindEnd || o[`${a}_arrow`] === 1 ? "on" : "off", // "none": no hub state outside the match
      fuel: fmtN(val(`${a}_fuel`)), target: fmtN(val(`${a}_fuel_target`)),
      split: af && af.counter[f] >= 0 ? { robots: af.robots[f], hp: af.hp[f], unattr: af.unattr[f] } : null,
    };
  };
  const clock = blindEnd && Number.isFinite(o.timer_s) ? "0:00" : fmtClock(o.timer_s);
  return { clock, phase: PHASE_NAME[o.phase] || o.phase || "", shift, shiftLeft, red: al("red"), blue: al("blue") };
}

// one line: red score + hub mark | clock, period (and shift) | hub mark + blue score
export function liveStripHtml(L) {
  const name = { red: "Red", blue: "Blue" };
  const hubTxt = (a) => ({ on: `${name[a]} hub counting`, off: `${name[a]} hub not counting`, none: "" })[L[a].hub];
  const al = (a) => `<div class="ss-al ${a}"><span class="sr">${name[a]} </span><span class="ss-score">${L[a].score}</span>` +
    `<span class="ss-hub ${L[a].hub}"${L[a].hub === "none" ? ' aria-hidden="true"' : ` title="${hubTxt(a)}"`}>HUB<span class="sr"> ${L[a].hub === "on" ? "counting" : "not counting"}</span></span></div>`;
  const per = L.shift
    ? `<span class="ss-ph">${esc(L.phase)}</span><span class="ss-sep1"> · </span><span class="ss-sh">${esc(L.shift)}</span>`
    : `<span class="ss-ph">${esc(L.phase)}</span>`;
  const left = L.shift ? `<span class="ss-left" title="Time left in this shift">${esc(L.shiftLeft)}</span>` : "";
  return `${al("red")}<div class="ss-mid"><span class="ss-clock" title="Match clock">${L.clock}</span><span class="ss-per${L.shift ? " has-shift" : ""}">${per}</span>${left}</div>${al("blue")}`;
}

function fmtN(v) { return Number.isFinite(v) && v >= 0 ? String(v) : "–"; }
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, x)))); for (const k of [1, 2, 5, 10]) if (k * p >= x) return k * p; return 10 * p; }
function lastFinite(arr, bad = NaN) { for (let i = arr.length - 1; i >= 0; i--) if (Number.isFinite(arr[i]) && arr[i] !== bad) return arr[i]; return null; }
function stepLine(g, arr, X, Y, color, lw, skipNeg = false) {
  g.save(); g.strokeStyle = color; g.lineWidth = lw; g.lineJoin = "round"; g.beginPath();
  let prev = null, on = false;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (!Number.isFinite(v) || (skipNeg && v < 0)) { on = false; prev = null; continue; }
    if (!on) { g.moveTo(X(i), Y(v)); on = true; prev = v; continue; }
    if (v !== prev) { g.lineTo(X(i), Y(prev)); g.lineTo(X(i), Y(v)); prev = v; }
    else if (i === arr.length - 1 || !Number.isFinite(arr[i + 1]) || (skipNeg && arr[i + 1] < 0)) g.lineTo(X(i), Y(v));
  }
  g.stroke(); g.restore();
}



// ------------------------------------------------------------------ video overlay (shared by Playback and Auto)
// Draws boxes, trails, markers, shooting rays, labels and (optionally) launch flights for frame f on a canvas sized
// to the video box (w x h css px; scale w / 1920). Returns the markers [{s, x, y, coasted, top}] for hit-testing.
export function drawVideoOverlay(ctx, w, h, m, f, { layers, visible = () => true, selected = null }) {
  const S = w / SRC_W, sel = selected;
  const trailN = Math.round((STYLE.trail_s || 2) * m.fps);
  const marks = [], labels = [], vmarks = [];
  if (layers.flights) drawFlights(ctx, S, m, f, visible, sel);
  for (const s of SLOTS) {
    if (!visible(s)) continue;
    const cur = trackAt(m, s, f);
    if (cur && cur.inView) { if (cur.vbox) vmarks.push({ s, b: cur.vbox, maybe: isDoubtful(m.meta, s) }); continue; }   // in an alliance camera: its box there
    if (!cur || cur.notSeen || !Number.isFinite(cur.u)) continue;   // not seen (a gap over a second): nothing on the video
    const maybe = isDoubtful(m.meta, s);   // may not have played: dashed and fainter
    ctx.globalAlpha = (sel && sel !== s ? 0.4 : 1) * (maybe ? 0.6 : 1);
    if (layers.trails) {
      const pts = [];
      for (let k = f - trailN; k <= f; k++) {
        const t = trackAt(m, s, k);
        pts.push(t && !t.notSeen && !t.inView && Number.isFinite(t.u) ? [t.u * S, t.v * S, t.coasted || maybe] : null);
      }
      drawTrail(ctx, pts, slotColor(s), Math.max(2, 3 * S * 1.4), 150 * S);
    }
    const b = cur.box;
    let top = null;
    if (b.every(Number.isFinite)) {
      top = b[1] * S;
      if (layers.boxes) {
        ctx.lineWidth = sel === s ? 3 : 2; ctx.strokeStyle = allianceColor(s[0] === "R" ? "red" : "blue");
        ctx.strokeRect(b[0] * S, b[1] * S, (b[2] - b[0]) * S, (b[3] - b[1]) * S);
      }
    }
    marks.push({ s, x: cur.u * S, y: cur.v * S, coasted: cur.coasted || maybe, top, maybe });
    ctx.globalAlpha = 1;
  }
  const size = Math.max(5, 8 * S * 1.35);
  for (const k of marks) {
    ctx.globalAlpha = (sel && sel !== k.s ? 0.45 : 1) * (k.maybe ? 0.6 : 1);
    if (layers.shooting && shootingAt(m, k.s, f)) {
      drawRays(ctx, k.x, k.y, size * 2.1, size * 3.3, m.falseSlots.has(k.s) ? STYLE.shoot_false_color : STYLE.shoot_color, Math.max(2, size * 0.3));
    }
    if (sel === k.s) {
      ctx.save(); ctx.beginPath(); ctx.arc(k.x, k.y, size * 2.6, 0, Math.PI * 2);
      ctx.lineWidth = 2.5; ctx.strokeStyle = "#fff"; ctx.shadowColor = "#000"; ctx.shadowBlur = 4; ctx.stroke(); ctx.restore();
    }
    drawMarker(ctx, k.x, k.y, k.s, size, { coasted: k.coasted, ring: size * 1.8 });
    ctx.globalAlpha = 1;
  }
  if (layers.labels) {
    const fs = Math.max(10, Math.min(16, 15 * S * 1.2));
    for (const k of marks) {
      const { text: t, name } = moveLabel(m, k.s, f), sz = labelSize(ctx, t, fs);
      const ty = (k.top !== null ? Math.max(k.top, k.y - 60 * S) : k.y - 18 * S) - sz.h - 3;
      labels.push({ s: k.s, text: t, name, coasted: k.coasted, x: k.x - sz.w / 2, y: ty, w: sz.w, h: sz.h, anchor: [k.x, k.y] });
    }
    const obst = marks.map((k) => ({ x: k.x - size * 1.9, y: k.y - size * 1.9, w: size * 3.8, h: size * 3.8 }));
    const placed = placeLabels(labels, obst, [0, 0, w, Math.min(h, (m.meta.field_view?.[3] ?? 540) * S)]); // bottom of the field camera's window
    labels.forEach((L, i) => {
      const p = placed[i];
      ctx.globalAlpha = sel && sel !== L.s ? 0.5 : 1;
      if (Math.abs(p.x - L.x) > 4 || Math.abs(p.y - L.y) > 4) {
        const qx = p.x + p.w / 2, qy = p.y + (p.y + p.h < L.anchor[1] ? p.h : 0);
        ctx.save(); ctx.lineWidth = 3.5; ctx.strokeStyle = "rgba(20,20,20,0.85)"; ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(...L.anchor); ctx.stroke();
        ctx.lineWidth = 1.75; ctx.strokeStyle = slotColor(L.s); ctx.stroke(); ctx.restore();
      }
      drawLabel(ctx, L.text, p.x, p.y, L.s, L.coasted, fs, L.name);
      ctx.globalAlpha = 1;
    });
  }
  if (!vmarks.length) return marks;
  // seen only in an alliance camera: the box in that camera's picture (pos_vbox, full-frame pixels), its label above
  // it and the camera mark at its top right; nothing at the projected spot on the field picture
  const fs = Math.max(10, Math.min(16, 15 * S * 1.2));
  for (const k of vmarks) {
    const [x0, y0, x1, y1] = k.b.map((v) => v * S);
    ctx.globalAlpha = (sel && sel !== k.s ? 0.45 : 1) * (k.maybe ? 0.6 : 1);
    ctx.lineWidth = sel === k.s ? 3 : 2; ctx.strokeStyle = allianceColor(k.s[0] === "R" ? "red" : "blue");
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    if (layers.labels) {
      const { text: t, name } = moveLabel(m, k.s, f), sz = labelSize(ctx, t, fs);
      drawLabel(ctx, t, (x0 + x1) / 2 - sz.w / 2, Math.max(0, y0 - sz.h - 3), k.s, false, fs, name);
    }
    drawViewMark(ctx, x1, y0, size);
    ctx.globalAlpha = 1;
    marks.push({ s: k.s, x: (x0 + x1) / 2, y: (y0 + y1) / 2, coasted: false, top: y0, maybe: k.maybe, view: true });
  }
  return marks;
}

function drawFlights(ctx, S, m, f, visible, selected) {
  const L = m.launches;
  let lo = 0, hi = L.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (L[mid].launch_frame < f - 300) lo = mid + 1; else hi = mid; }
  ctx.save();
  for (let i = lo; i < L.length && L[i].launch_frame <= f; i++) {
    const l = L[i], end = (l.end_frame ?? l.launch_frame) + Math.round(m.fps * 0.3);
    if (f > end || !Number.isFinite(l.u0) || !Number.isFinite(l.u1)) continue;
    const who = l.slot || null;
    if (who && !visible(who)) continue;
    const col = who ? slotColor(who) : (l.best_slot || "").startsWith("HP") ? "#d9d9d9" : STYLE.shoot_color;
    const span = Math.max(1, (l.end_frame ?? l.launch_frame) - l.launch_frame);
    const k = Math.min(1, (f - l.launch_frame) / span);
    const x0 = l.u0 * S, y0 = l.v0 * S, x1 = l.u1 * S, y1 = l.v1 * S;
    ctx.globalAlpha = selected && who !== selected ? 0.3 : 0.9;
    ctx.setLineDash(who ? [] : [4, 4]);
    ctx.lineWidth = 1.5; ctx.strokeStyle = col;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = STYLE.shoot_color; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = "#141414"; ctx.stroke();
  }
  ctx.restore();
}