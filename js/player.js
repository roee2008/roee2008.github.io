// The match video behind Playback and Auto, as one clock with three sources:
//   youtube  YouTube's embedded player, the default: the published site cannot serve video files. The normal host, not
//            youtube-nocookie.com: that one cannot tell that a viewer is signed in, so YouTube refuses it ("confirm
//            you're not a bot", reported as error 150) on networks it distrusts (owner's choice, 22 Dec 2026).
//            Nothing is drawn over it and it is never cropped (YouTube's embed rules).
//   local    the analysed file, served by dashboard/server.py only (/video/...); optional canvas overlay on top.
//   virtual  no video: a clock that runs at the chosen speed, so the map, timeline and cards still play.
// The owner (Playback / AutoView) gets the displayed data frame through onFrame(f) and keeps the rest in sync with it.
//
// Time: data frame k is the analysed file's frame at k / fps. YouTube time = file time + offset_s (meta.youtube; 0
// measured on qm27/qm31). Seeks go to the middle of a frame, (k + 0.5) / fps.
// YouTube reports its time coarsely (the API's getCurrentTime only changes when the player posts an update), so while
// playing the clock is extrapolated from the last report with the playback rate and performance.now(), corrected by
// each new report (small errors blended in, jumps > 0.4 s taken as seeks), and re-anchored on play, pause, seek, rate
// change and buffering.
const YT_API = "https://www.youtube.com/iframe_api";
const YT_HOST = "https://www.youtube.com"; // must be the frame-src host in dashboard/server.py
const HAS_RVFC = typeof HTMLVideoElement !== "undefined" && "requestVideoFrameCallback" in HTMLVideoElement.prototype;
export const LOCAL_RATES = [0.25, 0.5, 1, 1.5, 2, 4];
const START_WAIT_MS = 10000; // the longest the start is held back for startWait
const CC_TRIES = 8;           // how often captions are switched off per start of a video: each try can make YouTube reload them
const FLAP_N = 12, FLAP_MS = 8000; // this many changes of state in this time, with nobody touching the controls: the player is restarting itself
const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };
const YT_ERRORS = { 2: "invalid video id", 5: "the browser cannot play it", 100: "video not found or private",
  153: "player configuration error" };
// 101 and 150 mean "not here", for either of two reasons YouTube does not tell apart: the owner forbids embedding, or
// YouTube wants the viewer to sign in first. The second is the common one for these videos.
const YT_REFUSED = new Set([101, 150]);
export function youTubeProblem(code) {
  if (YT_REFUSED.has(code)) return "YouTube would not play this video here. It may want you to sign in to YouTube first";
  return `YouTube could not play the video (error ${code}: ${YT_ERRORS[code] || "unknown"})`;
}

export function loadPref(k, d) { try { const v = localStorage.getItem("frcdash." + k); return v === null ? d : JSON.parse(v); } catch { return d; } }
export function savePref(k, v) { try { localStorage.setItem("frcdash." + k, JSON.stringify(v)); } catch { /* storage unavailable */ } }

// ------------------------------------------------------------------ YouTube IFrame API (loaded once, on first use)
let ytApi = null;
function loadYouTubeApi(timeoutMs = 12000) {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("YouTube's player did not load (offline or blocked?)")), timeoutMs);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT); };
    const s = document.createElement("script");
    s.src = YT_API; s.async = true;
    s.onerror = () => { clearTimeout(timer); reject(new Error("YouTube's player could not be loaded (offline or blocked?)")); };
    document.head.appendChild(s);
  });
  ytApi.catch(() => { ytApi = null; }); // try again next time
  return ytApi;
}

// is the local file reachable? (only dashboard/server.py serves /video/; a static host answers 404)
const localChecks = new Map();
function localAvailable(url) {
  if (!url) return Promise.resolve(false);
  if (!localChecks.has(url)) {
    localChecks.set(url, fetch(url, { method: "HEAD", cache: "no-store" }).then((r) => r.ok).catch(() => false));
  }
  return localChecks.get(url);
}

// "video/x.mp4" in the data, from the root of the site whatever the page's own address is
const localUrl = (m) => { const u = m.meta.video && m.meta.video.url; return u ? new URL(u, location.origin + "/").pathname : null; };
export class Player {
  // wrap: .video-wrap; video: its <video>; ytBox: element the YouTube iframe goes into; msg: message element (outside
  // the player); onFrame(f); onState() after any change of mode, play/pause, rate, mute or availability
  // startWait (optional): () => null, or a promise to wait for before the match starts to play (the 3D view while it is
  // still working out the balls). While waiting the player counts as playing: pause() gives up the start.
  constructor({ wrap, video, ytBox, msg, onFrame, onState, startWait }) {
    Object.assign(this, { wrap, video, ytBox, msgEl: msg, onFrame, onState: onState || (() => {}), startWait: startWait || (() => null) });
    this.waiting = null;                                                       // the start being held back
    this.m = null; this.mode = "virtual"; this.rate = 1; this.muted = true; this.frame = 0;
    this.avail = { youtube: false, local: false }; this.problem = { youtube: "", local: "" };
    this.vPlaying = false; this.vFrame = 0; this.vLast = 0;                    // virtual clock
    this.pending = false; this.target = 0;                                     // local file
    this.yt = null; this.ytReady = false; this.ytVideo = null; this.ytState = YT_STATE.UNSTARTED; // YouTube
    this.ytPlayIntent = false; this.pauseOnPlay = false; this.hold = null;
    this.anchor = { t: 0, at: 0 }; this.lastRaw = NaN; this.lastOut = 0; this.lastSeekSent = 0;
    this.gen = 0;
    this.bindLocal();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.startFallbackTimer();
  }

  get fps() { return this.m ? this.m.fps : 30; }
  get offset() { return (this.m && this.m.meta.youtube && this.m.meta.youtube.offset_s) || 0; }
  rates() { return this.mode === "youtube" && this.yt && this.ytReady && this.yt.getAvailablePlaybackRates ? this.ytRates() : LOCAL_RATES; }
  ytRates() { try { const r = this.yt.getAvailablePlaybackRates(); return r && r.length ? r : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]; } catch { return [0.25, 0.5, 1, 1.5, 2]; } }

  // ------------------------------------------------------------------ match and source
  // Shows the match at startFrame on the virtual clock at once, then switches to the preferred available source.
  async setMatch(m, startFrame) {
    const gen = ++this.gen;
    this.stopAll();
    this.m = m; this.frame = startFrame; this.vFrame = startFrame; this.flaps = [];
    const yid = m.meta.youtube && m.meta.youtube.id, url = localUrl(m);
    this.avail = { youtube: !!yid, local: false };
    this.problem = { youtube: yid ? "" : "no YouTube video known for this match", local: url ? "checking…" : "no local video file" };
    this.setModeNow("virtual", { quiet: true });
    const okLocal = await localAvailable(url);
    if (gen !== this.gen) return;
    this.avail.local = okLocal;
    this.problem.local = okLocal ? "" : url ? "the local file is not available here (it is served only by dashboard/server.py)" : "no local video file";
    // automatic choice, no user switch: YouTube when the match has a video there, else the local file when this server
    // has it, else the virtual clock (any source remembered by an older version of the page is ignored)
    const mode = yid ? "youtube" : okLocal ? "local" : "virtual";
    await this.setMode(mode, { auto: true });
  }

  // user switch (or automatic choice / fallback)
  async setMode(mode, { auto = false } = {}) {
    if (!this.m) return;
    if (mode !== "virtual" && !this.avail[mode]) mode = this.avail.youtube ? "youtube" : this.avail.local ? "local" : "virtual";
    if (!auto && mode !== "virtual") savePref("videoSource", mode);
    const f = this.frame, wasPlaying = !this.paused;
    this.stopAll();
    this.setModeNow(mode);
    if (mode === "youtube") {
      if (wasPlaying) this.playQueued = true;
      const gen = this.gen;
      try { await this.ensureYouTube(); } catch (e) { if (gen === this.gen) this.youTubeFailed(`YouTube could not play the video (${e.message})`); return; }
      if (gen !== this.gen || this.mode !== "youtube") return;
      this.cueYouTube(f);
      if (this.playQueued && !this.cuePending) this.play();
    } else if (mode === "local") {
      const v = this.video, url = localUrl(this.m);
      if (v.getAttribute("src") !== url) { v.setAttribute("src", url); v.load(); }
      v.muted = this.muted; v.playbackRate = this.localRate();
      this.seekFrame(f);
    } else {
      this.vFrame = f;
    }
    if (wasPlaying && mode !== "youtube") this.play();
    this.onState();
  }
  setModeNow(mode, { quiet = false } = {}) {
    this.mode = mode;
    this.wrap.classList.toggle("yt", mode === "youtube");
    this.wrap.classList.toggle("local", mode === "local");
    this.wrap.classList.toggle("novideo", mode === "virtual");
    this.wrap.classList.toggle("none", mode === "virtual" && !quiet); // while sources are being checked: a black box
    this.video.classList.toggle("hidden", mode !== "local");
    this.ytBox.classList.toggle("hidden", mode !== "youtube");
    if (mode !== "local" && this.video.getAttribute("src")) { this.video.pause(); this.video.removeAttribute("src"); this.video.load(); }
    if (mode === "virtual") {
      const why = [this.problem.youtube, this.problem.local && this.problem.local !== "checking…" && `local file: ${this.problem.local}`].filter(Boolean);
      this.message(quiet ? "" : `No video for this match (${why.join("; ") || "none available"}). The field and timeline play on a virtual clock.`);
    } else this.message("");
    if (!quiet) this.onState();
  }
  // link: { href, text }, put after the text (a new tab)
  message(t, link) {
    if (!this.msgEl) return;
    this.msgEl.textContent = t; this.msgEl.classList.toggle("hidden", !t);
    if (t && link) {
      const a = document.createElement("a");
      a.href = link.href; a.textContent = link.text; a.target = "_blank"; a.rel = "noopener";
      this.msgEl.append(" ", a);
    }
  }
  stopAll() {
    this.vPlaying = false; this.waiting = null;
    if (this.video && !this.video.paused) this.video.pause();
    if (this.yt && this.ytReady) { try { this.yt.pauseVideo(); } catch { /* not ready */ } }
    this.ytPlayIntent = false; this.pauseOnPlay = false; this.playQueued = false;
  }

  // ------------------------------------------------------------------ transport
  get paused() {
    if (this.waiting) return false;
    if (this.mode === "youtube") return !(this.playQueued || this.ytState === YT_STATE.PLAYING || (this.ytPlayIntent && (this.ytState === YT_STATE.BUFFERING || this.ytState === YT_STATE.CUED || this.ytState === YT_STATE.UNSTARTED)));
    if (this.mode === "local") return this.video.paused;
    return !this.vPlaying;
  }
  play() {
    if (!this.m || this.waiting) return;
    this.flaps = [];
    if (this.holdStart()) this.onState(); else this.startNow();
  }
  // true: the start is held back until startWait's promise resolves (asked again then: the visitor may have moved on to
  // another moment), at most START_WAIT_MS in all
  holdStart(until = performance.now() + START_WAIT_MS) {
    const left = until - performance.now(), ready = left > 0 ? this.startWait() : null;
    this.waiting = null;
    if (!ready) return false;
    const w = this.waiting = {}, go = () => { if (this.waiting === w && !this.holdStart(until)) this.startNow(); };
    Promise.race([ready, new Promise((r) => setTimeout(r, left))]).then(go, go);
    return true;
  }
  startNow() {
    if (this.mode === "youtube") {
      // pressed before YouTube's player is ready or the video is cued: start as soon as it is
      if (!this.ytReady || this.cuePending) { this.playQueued = true; this.onState(); return; }
      this.playQueued = false;
      this.ytPlayIntent = true; this.pauseOnPlay = false;
      if (this.hold) this.hold.at = performance.now();
      try { this.yt.playVideo(); } catch { /* not ready */ }
    } else if (this.mode === "local") this.video.play().catch(() => {});
    else { this.vPlaying = true; this.vLast = performance.now(); this.vFrame = this.frame; }
    this.onState();
  }
  pause() {
    this.waiting = null; this.flaps = [];
    if (this.mode === "youtube") {
      this.ytPlayIntent = false; this.playQueued = false;
      if (this.ytReady) {
        // freeze on the frame shown now: pause, then seek to its middle so the picture and the data agree exactly
        const f = this.frame;
        try { this.yt.pauseVideo(); } catch { /* not ready */ }
        if (this.ytState === YT_STATE.PLAYING || this.ytState === YT_STATE.BUFFERING) this.seekFrame(f);
      }
    } else if (this.mode === "local") this.video.pause();
    else this.vPlaying = false;
    this.onState();
  }
  togglePlay() { this.paused ? this.play() : this.pause(); }

  // scrub: true while a timeline drag is in progress (YouTube: no new download for intermediate positions)
  seekFrame(f, { scrub = false } = {}) {
    if (!this.m) return;
    f = Math.max(0, Math.min(this.m.n - 1, Math.round(f)));
    this.frame = f; this.flaps = [];
    if (this.mode === "youtube") return this.seekYouTube(f, scrub);
    if (this.mode === "virtual") { this.vFrame = f; this.vLast = performance.now(); return; }
    this.target = f;
    const v = this.video;
    if (v.readyState === 0) { v.addEventListener("loadedmetadata", () => { v.currentTime = (this.target + 0.5) / this.fps; }, { once: true }); return; }
    if (v.seeking) { this.pending = true; return; }
    v.currentTime = (f + 0.5) / this.fps;
  }

  setRate(r) {
    this.rate = r;
    if (this.mode === "youtube" && this.ytReady) { try { this.yt.setPlaybackRate(r); } catch { /* ignore */ } this.reanchor(); }
    else if (this.mode === "local") this.video.playbackRate = this.localRate();
    else { this.vFrame = this.frame; this.vLast = performance.now(); }
    this.onState();
  }
  localRate() { return LOCAL_RATES.includes(this.rate) ? this.rate : 1; }
  toggleMute() {
    this.muted = !this.muted;
    if (this.mode === "youtube" && this.ytReady) { try { this.muted ? this.yt.mute() : this.yt.unMute(); } catch { /* ignore */ } }
    this.video.muted = this.muted;
    if (this.muted && this.mode === "youtube") this.ytCaptionsSweep();
    this.onState();
  }

  // ------------------------------------------------------------------ local file (exact: requestVideoFrameCallback)
  bindLocal() {
    const v = this.video;
    v.addEventListener("seeked", () => {
      if (this.mode !== "local" || !this.m) return;
      if (this.pending) { this.pending = false; v.currentTime = (this.target + 0.5) / this.fps; return; }
      if (!HAS_RVFC || v.paused) this.emit(this.frameFromTime(v.currentTime));
    });
    v.addEventListener("play", () => this.onState());
    // with requestVideoFrameCallback the last presented frame is already exact; currentTime may run ahead of it
    v.addEventListener("pause", () => { this.onState(); if (this.mode === "local" && !HAS_RVFC && !this.pending) this.emit(this.frameFromTime(v.currentTime)); });
    v.addEventListener("ended", () => this.onState());
    v.addEventListener("error", () => {
      if (this.mode !== "local" || !this.m || !v.getAttribute("src")) return;
      const err = v.error;
      this.avail.local = false;
      this.problem.local = `this browser could not play it (${err ? "media error " + err.code : "error"}; AV1 WebM needs Chrome, Edge or Firefox)`;
      this.setMode(this.avail.youtube ? "youtube" : "virtual", { auto: true });
    });
    if (HAS_RVFC) {
      const cb = (now, md) => {
        if (this.m && !this.pending && this.mode === "local") this.emit(Math.round(md.mediaTime * this.fps));
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
    }
  }
  frameFromTime(t) { return Math.floor(t * this.fps + 1e-3); }
  emit(f) {
    if (!this.m) return;
    f = Math.max(0, Math.min(this.m.n - 1, f));
    this.frame = f;
    this.onFrame(f);
  }

  // ------------------------------------------------------------------ YouTube
  async ensureYouTube() {
    const id = this.m.meta.youtube.id;
    if (this.yt && this.ytReady) return;
    if (this.ytCreating) return this.ytCreating;
    const YT = await loadYouTubeApi();
    this.ytCreating = new Promise((resolve, reject) => {
      this.ytBox.innerHTML = "";
      const host = document.createElement("div");
      this.ytBox.appendChild(host);
      const fail = setTimeout(() => reject(new Error("YouTube's player did not start")), 15000);
      this.yt = new YT.Player(host, {
        host: YT_HOST, videoId: id, width: "100%", height: "100%",
        playerVars: { playsinline: 1, rel: 0, iv_load_policy: 3, fs: 1, controls: 1, origin: location.origin,
          start: Math.floor(this.timeOf(this.frame)) },
        events: {
          onReady: () => {
            clearTimeout(fail);
            this.ytReady = true; this.ytVideo = id;
            try { this.muted ? this.yt.mute() : this.yt.unMute(); } catch { /* ignore */ }
            this.ccUntil = 0; this.ytCaptionsSweep();
            resolve();
          },
          onApiChange: () => this.ytCaptionsOff(), // fires when YouTube loads its captions module
          onStateChange: (e) => this.onYtState(e.data),
          onPlaybackRateChange: (e) => { this.rate = e.data; this.reanchor(); this.onState(); },
          onError: (e) => this.youTubeFailed(youTubeProblem(e.data)),
        },
      });
    });
    try { await this.ytCreating; } finally { this.ytCreating = null; }
  }
  // YouTube switches captions on by itself (for example when a video starts muted). Start every video with them off:
  // switch them off whenever YouTube loads them, until a few seconds into the first real playback. After that the
  // viewer's own CC button is left alone. unloadModule is YouTube's long-standing but undocumented call for this.
  // YouTube loads captions a moment after a video is cued or first shown paused, with no event the page can rely on:
  // try now and a few more times
  // While the page's sound is off YouTube keeps switching captions back on (its captions-when-muted behaviour, seen
  // on phones), so with the sound off they are switched off again on every play; with the sound on, the viewer's CC
  // button is left alone after the start of the video.
  // Each try can make YouTube load them again and report that (onApiChange, a change of state), so the tries are counted:
  // unlimited, the page and the player could keep each other busy for ever. A sweep replaces the one before it.
  ytCaptionsSweep() {
    const now = performance.now();
    if (!this.ccSwept || now - this.ccSwept > 5000) { this.ccSwept = now; this.ccLeft = CC_TRIES; }
    (this.ccTimers || []).forEach(clearTimeout);
    this.ccTimers = [0, 300, 800, 1500, 3000, 5000].map((ms) => setTimeout(() => this.ytCaptionsOff(), ms));
  }
  ytCaptionsOff() {
    if (this.ccBusy || !this.yt || !this.ytReady || this.mode !== "youtube" || !(this.ccLeft > 0)) return;
    if (!this.muted && this.ccUntil && performance.now() > this.ccUntil) return;
    this.ccBusy = true; this.ccLeft--;
    try { this.yt.setOption("captions", "track", {}); } catch { /* ignore */ }
    try { this.yt.unloadModule("captions"); } catch { /* ignore */ }
    this.ccBusy = false;
  }
  timeOf(f) { return (f + 0.5) / this.fps + this.offset; }
  // load (cue) this match's video at frame f; the first seek shows that frame paused
  cueYouTube(f) {
    const id = this.m.meta.youtube.id, t = this.timeOf(f);
    this.ytPlayIntent = false;
    if (this.ytVideo !== id) {
      this.ytVideo = id; this.ccUntil = 0;
      try { this.yt.cueVideoById({ videoId: id, startSeconds: t }); } catch { /* ignore */ }
      this.ytState = YT_STATE.CUED;
      // a seek sent before the new video is cued is lost: seek when YouTube reports "cued" (or after 2 s)
      this.hold = { t, at: performance.now() };
      this.cuePending = true;
      clearTimeout(this.cueTimer);
      this.cueTimer = setTimeout(() => { if (this.cuePending) { this.cuePending = false; this.seekYouTube(this.frame, false); } }, 2000);
      return;
    }
    try { this.yt.setPlaybackRate(this.rate); } catch { /* ignore */ }
    this.seekYouTube(f, false);
  }
  seekYouTube(f, scrub) {
    const t = this.timeOf(f), now = performance.now();
    this.hold = { t, at: now };
    this.lastOut = t - this.offset;
    if (!this.ytReady || this.cuePending) return; // sent once the video is cued
    // throttle intermediate positions while dragging; the final seek (scrub = false) always goes out
    if (scrub && now - this.lastSeekSent < 80) { this.scrubTimer = this.scrubTimer || setTimeout(() => { this.scrubTimer = null; if (this.hold) this.seekYouTube(this.frame, true); }, 90); return; }
    this.lastSeekSent = now;
    const st = this.ytState;
    // from the cued / unstarted / ended state YouTube starts playing on seekTo: pause again as soon as it does
    if (!this.ytPlayIntent && (st === YT_STATE.CUED || st === YT_STATE.UNSTARTED || st === YT_STATE.ENDED)) this.pauseOnPlay = true;
    try { this.yt.seekTo(t, !scrub); } catch { /* ignore */ }
  }
  // true: the player changes state again and again without the visitor doing anything (seen on a phone, 24 Dec 2026: the
  // black picture and the spinner flash for ever and YouTube reports no error)
  flapping(now = performance.now()) {
    if (this.mode !== "youtube") return false;
    this.flaps = (this.flaps || []).filter((t) => now - t < FLAP_MS); this.flaps.push(now);
    return this.flaps.length >= FLAP_N;
  }
  onYtState(s) {
    const prev = this.ytState;
    this.ytState = s;
    if (prev !== s && this.flapping()) { this.youTubeFailed("YouTube's player kept restarting here, so it was stopped"); return; }
    // when a video is cued, and on every play while the sound is off
    if (prev !== s && (s === YT_STATE.CUED || (this.muted && s === YT_STATE.PLAYING))) this.ytCaptionsSweep();
    if (s === YT_STATE.CUED && this.cuePending) {
      this.cuePending = false; clearTimeout(this.cueTimer);
      try { this.yt.setPlaybackRate(this.rate); } catch { /* ignore */ }
      this.seekYouTube(this.frame, false);
      if (this.playQueued) this.play();
    }
    if (s === YT_STATE.PLAYING) {
      if (this.pauseOnPlay) { this.pauseOnPlay = false; try { this.yt.pauseVideo(); } catch { /* ignore */ } if (this.hold) { try { this.yt.seekTo(this.hold.t, true); } catch { /* ignore */ } } }
      // YouTube's own play button, pressed too early: held back like ours. Pressed again while waiting, it plays
      else if (!this.ytPlayIntent && (this.waiting ? !this.waiting.ytPaused : this.holdStart())) { try { this.yt.pauseVideo(); } catch { /* ignore */ } }
      else {
        this.ytPlayIntent = true; this.waiting = null;
        if (!this.ccUntil) { // first real playback of this video: keep captions off through its first seconds
          this.ccUntil = performance.now() + 8000; this.ccSwept = 0;
          this.ytCaptionsSweep();
        }
      }
    } else if (s === YT_STATE.PAUSED || s === YT_STATE.ENDED) {
      if (!this.pauseOnPlay) this.ytPlayIntent = false;
      if (this.waiting) this.waiting.ytPaused = true;
    }
    if (prev !== s) this.reanchor();
    this.onState();
  }
  reanchor() {
    if (!this.yt || !this.ytReady) return;
    let raw = NaN;
    try { raw = this.yt.getCurrentTime(); } catch { /* ignore */ }
    const now = performance.now();
    if (this.hold) { this.hold.at = now; return; }
    if (Number.isFinite(raw)) { this.anchor = { t: raw, at: now }; this.lastRaw = raw; this.lastOut = raw - this.offset; }
  }
  // current YouTube time (s, YouTube's clock), interpolated while playing
  ytTime(now) {
    let raw = NaN;
    try { raw = this.yt.getCurrentTime(); } catch { /* ignore */ }
    const playing = this.ytState === YT_STATE.PLAYING;
    if (this.hold) {
      const h = this.hold, tgt = h.t + (playing ? ((now - h.at) / 1000) * this.rate : 0);
      // the player has caught up with the seek (reports within 0.25 s of it), or gave up: back to its own reports
      if (!this.cuePending && ((Number.isFinite(raw) && Math.abs(raw - tgt) < 0.25 && !this.scrubTimer && !this.pauseOnPlay) || now - h.at > 4000)) {
        this.hold = null;
        this.anchor = { t: playing ? tgt : raw, at: now }; this.lastRaw = raw;
        return playing ? tgt : raw;
      }
      return tgt;
    }
    if (!Number.isFinite(raw)) return this.anchor.t;
    if (!playing) { this.anchor = { t: raw, at: now }; this.lastRaw = raw; return raw; }
    let pred = this.anchor.t + ((now - this.anchor.at) / 1000) * this.rate;
    if (raw !== this.lastRaw) {        // a new report from the player
      this.lastRaw = raw;
      const err = raw - pred;
      if (Math.abs(err) > 0.4) pred = raw;   // a jump: seek in YouTube's own controls, stall, ...
      else pred += err * 0.35;
      this.anchor = { t: pred, at: now };
    }
    return pred;
  }
  youTubeFailed(why) {
    this.avail.youtube = false;
    this.problem.youtube = why;
    if (this.mode === "youtube") {
      this.setMode(this.avail.local ? "local" : "virtual", { auto: true }).then(() => {
        this.message(`${this.problem.youtube}. ${this.mode === "local" ? "Playing the local file instead." : "The field and timeline still play, without the video."}`,
          { href: `https://www.youtube.com/watch?v=${encodeURIComponent(this.m.meta.youtube.id)}`, text: "Watch it on YouTube" });
      });
    } else this.onState();
  }

  // ------------------------------------------------------------------ per animation frame (YouTube and virtual clock)
  loop(now) {
    requestAnimationFrame(this.loop);
    this.lastRaf = performance.now();
    this.tick(now);
  }
  // Some browsers throttle a page's animation frames while a video plays in a cross-origin iframe (seen in the Claude
  // desktop app's browser: one per second). A timer keeps the clock (and the readouts) going when that happens.
  startFallbackTimer() {
    setInterval(() => { const now = performance.now(); if (now - (this.lastRaf || 0) > 100 && !document.hidden) this.tick(now); }, 20);
  }
  tick(now) {
    // view hidden (the wrap's parent: the wrap itself is display:none on the virtual clock)
    if (!this.m || !this.wrap.parentElement || this.wrap.parentElement.offsetParent === null) return;
    if (this.mode === "youtube") {
      if (!this.ytReady) return;
      const t = this.ytTime(now) - this.offset;
      let f = this.frameFromTime(t);
      // while playing never step back by a frame or two (report jitter); a real seek moves further
      if (!this.paused && f < this.frame && this.frame - f <= 2 && !this.hold) f = this.frame;
      if (f !== this.frame) this.emit(f);
    } else if (this.mode === "virtual") {
      if (!this.vPlaying) return;
      this.vFrame += ((now - (this.vLast || now)) / 1000) * this.fps * this.rate;
      this.vLast = now;
      if (this.vFrame >= this.m.n - 1) { this.vFrame = this.m.n - 1; this.vPlaying = false; this.onState(); }
      const f = Math.floor(this.vFrame);
      if (f !== this.frame) this.emit(f);
    } else if (!HAS_RVFC && !this.video.paused && !this.pending) {
      const f = this.frameFromTime(this.video.currentTime);
      if (f !== this.frame) this.emit(f);
    }
  }
}
