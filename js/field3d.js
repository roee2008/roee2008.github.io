// Match page, Playback: the field view beside the video is the 3D replay (default) or the 2D map (js/playback.js),
// switched by the "Field: 3D | 2D" buttons. The choice is kept in this browser (localStorage "frcdash.fieldView",
// every access guarded; without storage the page starts in 3D each time).
//
// The 3D replay is the component served as js/replay3d/ (its own repository, the git submodule replay3d/ at the top of
// this project). It is imported only when the 3D view is shown, so the 2D view
// never loads it or its three.js file from cdn.jsdelivr.net. It is mounted with the match's frames.json and meta.json
// already loaded by the page (js/data.js framesFor; the replay copies what it needs and changes nothing),
// data/field.json and data/replay3d/team_types.json?v=<version from index.json "team_types">.
//
// The page drives time: the replay is mounted with clock: "host", so it never advances time itself and its handle
// calls fire no callbacks (no echo). Page -> replay, on every render of Playback (Playback.render -> onFrame):
// seek(sec) to the frame shown, in seconds from the match start (meta.json events.match_start, else the first tracked
// frame, as the replay counts), and play() / pause() / setRate(x) whenever the page player's state changes, so the
// replay's own controls (shown only in its full screen: ui scoreBar / timeline / chips "fullscreen"; embedded, the
// page's own score strip, timeline and robot picker are used) show the truth.
// Replay -> page: its controls only ask, through onRequestPlay / onRequestPause / onRequestSeek(sec) /
// onRequestRate(x), and the page's player does it (a rate is mapped to the nearest speed the player offers; the
// rate actually set goes back through setRate). Its keys are off (keyboard: "none"); the page's keys work everywhere,
// also in full screen. Robot selection goes both ways: the page's select -> handle.select(slot) (no callback), a
// selection made in the replay -> onSelect -> the page's select.
//
// Falls back to the 2D map, with a short note saying why, when: WebGL 2 is not available; the replay's code or its
// three.js file cannot be loaded (offline, blocked, or not published); mount() fails; the browser's
// graphics fail while it runs and do not come back (watchGraphics); or the replay reports
// status.level "none" (no robot can be shown, e.g. the Toronto matches with no tracked robot positions, or its data
// failed to load). "partial" keeps the 3D view and puts the reason in the note line. The replay is destroyed when the
// visitor switches to 2D or leaves Playback, and a mount still loading is aborted.
//
// The Auto page's by-match view (js/autoview.js) uses a second FieldView with its own elements (deps.els), its own
// page view as the clock (deps.page: the AutoView, which offers the same m / frame / paused / player / play / pause /
// seekFrame / layout as Playback), its own stored choice (AUTO_STORE_KEY, "frcdash.autoFieldView") and 2D as the
// default (deps.defaultView). Its seekFrame keeps every frame inside the auto period, so the seeks the replay asks
// for (its full-screen timeline spans the whole match) land in auto. It is destroyed when the visitor switches to
// 2D, changes match or leaves the Auto page.
import { dataUrl } from "./datahome.js";
import { SLOTS, framesFor } from "./data.js";

export const STORE_KEY = "frcdash.fieldView"; // same prefix and JSON form as js/player.js loadPref / savePref
export const AUTO_STORE_KEY = "frcdash.autoFieldView"; // the Auto page's own choice (default 2D)
const EPS = 1e-3; // frames: the replay floors its time to a frame index, so aim just past the frame's start

// ------------------------------------------------------------------ pure helpers (tested in node with fakes)
export function loadChoice(storage, key = STORE_KEY, def = "3d") {
  try { const v = JSON.parse(storage().getItem(key)); return v === "2d" || v === "3d" ? v : def; } catch { return def; }
}
export function saveChoice(storage, v, key = STORE_KEY) {
  try { storage().setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

// page frame (video frame index) <-> replay seconds from the match start, as replay.js counts them
export function matchClock(m) {
  const ev = (m.meta && m.meta.events) || {};
  const start = Number.isFinite(ev.match_start) ? ev.match_start : m.f0;
  const fps = m.fps;
  return { start, fps, toSec: (f) => (f - start + EPS) / fps, toFrame: (s) => Math.round(start + s * fps - EPS) };
}

export function teamTypesUrl(index) {
  const e = index && index.team_types;
  return e && e.file ? dataUrl(e.file, e.version) : null;
}

export const TEXT = {
  webgl: "3D view unavailable: this browser cannot show 3D graphics (WebGL 2 is off or not supported). Showing the 2D map.",
  import: "3D view unavailable: its code could not be loaded (the 3D library comes from cdn.jsdelivr.net, which may be " +
    "offline or blocked here). Showing the 2D map.",
  error: (e) => `3D view unavailable: it failed to start (${(e && e.message) || e}). Showing the 2D map.`,
  lost: "3D view stopped: the graphics of this browser failed. Showing the 2D map. Press 3D to try again.",
  status: (st) => `3D view unavailable for this match: ${(st && st.reason) || "the replay could not be built"}. Showing the 2D map.`,
  partial: (st) => `3D view: ${(st && st.reason) || "not every robot or all the fuel could be shown"}.`,
};

// "full" | "partial" | "none" (status.level; worked out from the older fields when a copy predates it)
export function levelOf(st) {
  if (!st) return "none";
  if (st.level === "full" || st.level === "partial" || st.level === "none") return st.level;
  return st.ok ? "full" : st.tracks > 0 ? "partial" : "none";
}

// the page player's speed for a rate the replay asks for: the nearest one offered; a step up from the fastest
// (the replay's speed button cycles 0.5, 1, 2, 4) wraps to the slowest the replay offers (0.5), so the button never
// gets stuck at the page's top speed
export function pickRate(x, rates, current) {
  const list = (rates || []).filter((r) => Number.isFinite(r) && r > 0);
  if (!list.length || !Number.isFinite(x)) return current;
  const near = (v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), list[0]);
  const r = near(x);
  return r === current && x > current ? near(0.5) : r;
}

// play waits until the 3D view has its balls this many seconds of match ahead (times the speed); the simulation runs many
// times faster than the match, so it stays ahead from there
export const BALLS_AHEAD_S = 15;

export const SEEK_SETTLE_MS = 200; // after the last requested seek: one full seek (YouTube downloads at that spot)

let glOk = null;
export function webglAvailable() {
  if (glOk) return glOk;                    // a "no" is asked again: a browser gets its graphics back after a crash
  try {
    const c = document.createElement("canvas"), gl = c.getContext("webgl2");
    glOk = !!gl;
    if (gl) { const x = gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); }
  } catch { glOk = false; }
  return glOk;
}

// the canvas a mounted replay draws on (inside its own shadow tree, which the context events do not leave)
export function replayCanvas(root) {
  for (const el of (root && root.children) || []) { const c = el.shadowRoot && el.shadowRoot.querySelector("canvas.view"); if (c) return c; }
  return null;
}
export const LOST_WAIT_MS = 2500; // the graphics failed: this long for the browser to bring them back, else the 2D map

// ------------------------------------------------------------------ the switch and the replay's life cycle
// deps (all optional; the defaults are the match page's): importReplay, hasWebGL, storage, els, page (() => the page
// view that is the clock, default app.pb), storeKey (default STORE_KEY), defaultView ("3d" | "2d", default "3d")
export class FieldView {
  constructor(app, deps = {}) {
    this.app = app;
    this.importReplay = deps.importReplay || (() => import("./replay3d/replay.js"));
    this.hasWebGL = deps.hasWebGL || webglAvailable;
    this.storage = deps.storage || (() => window.localStorage);
    this.page = deps.page || (() => this.app.pb);
    this.storeKey = deps.storeKey || STORE_KEY;
    this.defaultView = deps.defaultView === "2d" ? "2d" : "3d";
    const $ = (id) => document.getElementById(id);
    this.els = deps.els || { seg: $("fieldSeg"), note: $("fieldNote"), box: $("field3d"), root: $("field3dRoot"),
      loading: $("field3dLoading"), map2d: [$("mapWrap"), $("mapTools")], pick: $("robotPick"),
      cam: $("fieldCam"), labels: $("fieldLabels") };
    this.want = loadChoice(this.storage, this.storeKey, this.defaultView); // the visitor's choice
    this.shown = this.want;                   // what is on screen (2d after a fall back)
    this.note = "";
    this.m = null; this.clock = null;
    this.h = null; this.hMatch = null;        // the mounted replay and its match
    this.pending = null;                      // { token, ac, matchId, phase: "import" | "mount" }
    this.token = 0;
    this.fail = null;                         // { all, matchId, text }: do not retry until the visitor asks
    this.lastSec = NaN; this.fullscreen = false;
    this.mirrored = { playing: null, rate: null }; // the page player's state last given to the replay
    this.seekTimer = null;
    this.els.seg.addEventListener("click", (e) => { const b = e.target.closest("[data-fv]"); if (b) this.choose(b.dataset.fv); });
    // the 3D view's camera menu and team-number switch live in the page's Field row (hidden inside the embedded view)
    if (this.els.cam) this.els.cam.addEventListener("change", () => { if (this.h && this.h.setCamera) { this.h.setCamera(this.els.cam.value); this.syncCamera(); } });
    if (this.els.labels) this.els.labels.addEventListener("click", () => { if (this.h && this.h.setLabels) { this.h.setLabels(!this.h.getLabels()); this.syncLabels(); } });
    this.applyUi();
  }

  get pb() { return this.page(); }           // the page view that drives time (Playback, or the Auto page)

  // Playback shows match m (app.showPlay, after Playback.setMatch; the page's frame is this.pb.frame)
  showMatch(m) {
    this.m = m; this.clock = matchClock(m);
    if (this.want === "2d") return this.show2d("");
    if (this.fail && (this.fail.all || this.fail.matchId === m.id)) return this.show2d(this.fail.text);
    if (this.h && this.hMatch === m.id && !this.h.destroyed) { this.shown = "3d"; this.applyUi(); this.onFrame(this.pb.frame, true); return; }
    if (this.pending && this.pending.matchId === m.id) return;
    this.starting = this.start(m);
  }

  // the visitor left Playback (another tab or page): free the replay, abort a mount in progress
  leave() { this.teardown(); this.m = null; this.applyUi(); }

  choose(v) {
    if (v !== "3d" && v !== "2d") return;
    this.want = v;
    saveChoice(this.storage, v, this.storeKey);
    if (v === "2d") { this.show2d(""); return; }
    this.fail = null; this.lostMatch = null;   // asked again: try again
    if (this.m) this.showMatch(this.m); else { this.shown = "3d"; this.note = ""; this.applyUi(); }
  }

  show2d(note) {
    this.teardown();
    this.shown = "2d"; this.note = note;
    this.applyUi();
    if (this.pb && this.pb.m) this.pb.layout(); // the map was hidden: draw it at its size now
  }

  fallback(scope, text) {
    this.fail = { ...scope, text };
    this.show2d(text);
  }

  async start(m) {
    this.teardown();
    if (!this.hasWebGL()) return this.fallback({ all: true }, TEXT.webgl);
    const token = ++this.token, ac = new AbortController();
    this.pending = { token, ac, matchId: m.id, phase: "import" };
    this.shown = "3d"; this.note = "";
    this.applyUi();
    let mod;
    try { mod = await this.importReplay(); } catch (e) {
      if (token !== this.token) return;
      console.error(e);
      this.pending = null;
      return this.fallback({ all: true }, TEXT.import);
    }
    if (token !== this.token) return;
    this.pending.phase = "mount";
    this.applyUi();                            // the replay shows its own "Loading match…" from here
    let h;
    try { h = await mod.mount(this.els.root, this.options(m, ac.signal)); } catch (e) {
      if (token !== this.token || (e && e.name === "AbortError")) return;
      console.error(e);
      this.pending = null;
      return this.fallback({ matchId: m.id }, TEXT.error(e));
    }
    if (token !== this.token) { h.destroy(); return; }
    this.pending = null;
    const level = levelOf(h.status);
    if (level === "none") { h.destroy(); return this.fallback({ matchId: m.id }, TEXT.status(h.status)); }
    this.h = h; this.hMatch = m.id; this.lastSec = NaN;
    this.watchGraphics(h, m);
    this.mirrored = { playing: null, rate: null };
    this.note = level === "partial" ? TEXT.partial(h.status) : "";
    this.applyUi();
    this.onPageSelect(this.app.selected);      // the selection may have changed while it loaded
    this.onFrame(this.pb.frame, true);
    this.syncCamera(); this.syncLabels();
  }

  // the browser's graphics failed under the 3D view: a black box, for good if they stay away, and with its painted parts gone if
  // they return. So the replay is built again once they are back; the second time for the same match, or without them, the 2D map
  watchGraphics(h, m) {
    const c = replayCanvas(this.els.root);
    if (!c) return;
    const mine = () => this.h === h && this.m === m, stop = () => this.fallback({ all: true }, TEXT.lost);
    let timer = null;
    c.addEventListener("webglcontextlost", () => {
      if (!mine()) return;                     // freed by destroy(), not failed
      if (this.lostMatch === m.id) return stop();
      this.lostMatch = m.id;
      timer = setTimeout(() => { if (mine()) stop(); }, LOST_WAIT_MS);
    });
    c.addEventListener("webglcontextrestored", () => { clearTimeout(timer); if (mine()) this.starting = this.start(m); });
  }

  // the Field row's camera menu mirrors the replay: its presets, plus "Free" only while the view has been dragged
  syncCamera() {
    const sel = this.els.cam, h = this.h;
    if (!sel || !h || !Array.isArray(h.cameras) || !h.getCamera) return;
    const cur = h.getCamera();
    const list = h.cameras.map((c) => ({ id: c.id, label: c.label, disabled: !!c.disabled }));
    if (cur === "free") list.push({ id: "free", label: "Free", disabled: false });
    const key = JSON.stringify(list);
    if (sel.dataset.key !== key) {
      sel.dataset.key = key;
      sel.textContent = "";
      for (const c of list) {
        const o = document.createElement("option");
        o.value = c.id; o.textContent = c.label; o.disabled = c.disabled;
        sel.appendChild(o);
      }
    }
    if (cur) sel.value = cur;
  }
  syncLabels() {
    const b = this.els.labels, h = this.h;
    if (b && h && h.getLabels) b.setAttribute("aria-pressed", String(!!h.getLabels()));
  }

  options(m, signal) {
    const app = this.app;
    return {
      matchId: m.id,
      siteData: { frames: framesFor(m.id), meta: m.meta },
      field: app.field,
      teamTypes: teamTypesUrl(app.index),
      time: this.clock.toSec(this.pb.frame),
      autoplay: false,
      clock: "host",
      // the page has its own score strip, timeline, team picker, camera menu and team-number switch
      ui: { scoreBar: "fullscreen", timeline: "fullscreen", chips: "fullscreen", camera: "fullscreen", labels: "fullscreen" },
      keyboard: "none",
      select: SLOTS.includes(app.selected) ? app.selected : undefined,
      onRequestPlay: () => this.live() && this.pb.play(),
      onRequestPause: () => this.live() && this.pb.pause(),
      onRequestSeek: (sec) => this.onRequestSeek(sec),
      onRequestRate: (x) => this.onRequestRate(x),
      onSelect: (slot) => { if (this.live()) this.app.select(SLOTS.includes(slot) ? slot : null); },
      onState: (st) => this.onReplayState(st),
      onCamera: () => this.syncCamera(),         // changed inside the replay: Follow on the robot card, a drag, full screen
      onLabels: () => this.syncLabels(),
      signal,
    };
  }
  // the player asks before it starts to play (Player.startWait): null, or a promise while the 3D view is still loading or
  // has no balls yet for the coming seconds
  waitForBalls() {
    if (this.shown !== "3d" || !this.m) return null;
    if (this.pending) return this.starting;
    if (!this.h || !this.h.whenBalls) return null;
    const pl = this.pb.player;
    return this.h.whenBalls(this.clock.toSec(this.pb.frame) + BALLS_AHEAD_S * Math.max(1, (pl && pl.rate) || 1));
  }
  live() { return !!(this.h && this.pb && this.pb.m); }

  teardown() {
    this.token++;
    if (this.pending) { this.pending.ac.abort(); this.pending = null; }
    if (this.h) { const h = this.h; this.h = null; this.hMatch = null; h.destroy(); }
    clearTimeout(this.seekTimer); this.seekTimer = null;
    this.lastSec = NaN; this.fullscreen = false;
    this.mirrored = { playing: null, rate: null };
    this.els.box.classList.remove("fs");
  }

  // page -> replay: called by Playback.render (every frame change and every player state change, which re-renders)
  onFrame(f, force = false) {
    if (!this.h || this.shown !== "3d" || !this.clock) return;
    const h = this.h, pl = this.pb.player, playing = !this.pb.paused, rate = pl ? pl.rate : 1;
    if (playing !== this.mirrored.playing) { this.mirrored.playing = playing; playing ? h.play() : h.pause(); }
    if (rate !== this.mirrored.rate && Number.isFinite(rate)) { this.mirrored.rate = rate; h.setRate(rate); }
    const sec = this.clock.toSec(f);
    if (!force && sec === this.lastSec) return;
    this.lastSec = sec;
    h.seek(sec);                               // host clock: sets the time of its next drawn frame, no callback
  }
  // the page's robot selection (app.select) -> the replay (handle.select fires no onSelect, so no loop)
  onPageSelect(s) {
    if (!this.h) return;
    s = SLOTS.includes(s) ? s : null;
    if (this.h.getSelected() !== s) this.h.select(s);
    this.syncCamera();                         // "Follow robot" is offered only while a robot can be followed
  }

  // replay -> page: its own controls (scrub bar, speed button: visible in its full screen) ask, the page decides
  onRequestSeek(sec) {
    if (!this.live() || !this.clock || !Number.isFinite(sec)) return;
    const f = this.clock.toFrame(sec);
    // the replay ignores seek() while its scrub bar is dragged, so the page's frame must be sent again afterwards
    this.lastSec = NaN;
    this.pb.seekFrame(f, { scrub: true });     // while dragging: light seeks, as the page's own timeline does
    clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(() => {
      this.seekTimer = null;
      if (!this.live()) return;
      this.pb.seekFrame(f);
      this.onFrame(this.pb.frame, true);       // also when the frame did not change
    }, SEEK_SETTLE_MS);
  }
  onRequestRate(x) {
    if (!this.live()) return;
    const pl = this.pb.player, r = pickRate(+x, pl.rates(), pl.rate);
    if (r !== pl.rate) pl.setRate(r);          // -> Player.onState -> Playback.render -> onFrame mirrors it
    this.mirrored.rate = pl.rate;
    this.h.setRate(pl.rate);                    // what was actually set
  }
  onReplayState(st) {                           // host clock: only full-screen changes arrive here
    const fs = !!(st && st.fullscreen);
    if (fs !== this.fullscreen) { this.fullscreen = fs; this.els.box.classList.toggle("fs", fs); }
  }

  applyUi() {
    const is3d = this.shown === "3d", E = this.els;
    for (const b of E.seg.querySelectorAll("[data-fv]")) {
      const on = b.dataset.fv === this.shown;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
    }
    E.box.classList.toggle("hidden", !is3d);
    for (const el of E.map2d) if (el) el.classList.toggle("hidden", is3d);
    if (E.pick) E.pick.classList.toggle("f3d", is3d);   // the picker's shape icons (the 2D map's key) only with the 2D map
    const tools = is3d && !!this.h && Array.isArray(this.h.cameras);
    if (E.cam) E.cam.classList.toggle("hidden", !tools);
    if (E.labels) E.labels.classList.toggle("hidden", !(tools && !!this.h.setLabels));
    E.loading.classList.toggle("hidden", !(this.pending && this.pending.phase === "import"));
    E.note.textContent = this.note;
  }
}
