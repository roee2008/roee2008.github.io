// The landing page (index.html, "/"). The page is complete as written in index.html: a still of the clip's first frame with the robots boxed and
// numbered, the five lines recorded for robot 610, its whole-match record, the links. This file
//   1. plays the ten-second clip and, in step with the frame actually on screen, moves the boxes and team numbers and the
//      dots on the field plan, and writes the five lines one by one (img/landing/clip.json; nothing is drawn from a guess),
//      The video takes turns with the live 3D replay of the same ten seconds, seen from the same spot (js/homesim.js). Without WebGL, with reduced motion or data saving, or if it does not load: the video alone,
//   2. fills the counts from data/index.json and runs the two search fields, teams and events.
// If a file does not load, the part of the page that needed it stays as written and every link still works.

import { dataUrl, fetchJson } from "./datahome.js";
import { eventLine, findEvents, groupLines, searchEvent } from "./eventnames.js";
import { seasonPictures } from "./seasonnumbers.js";
import { loadIcons, iconHtml } from "./teamicons.js";
import { film } from "./film.js";

film(document);

const $ = (id) => document.getElementById(id);
const FPS = 30, STEP = 60, FOLLOW = "R3", STILL = 105; // STILL: a frame in which 610 is shooting

const getJson = (url) => fetchJson(url, { credentials: "same-origin" });

/* ------------------------------------------------------------------ 1. the clip */

const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (t) => t * t * (3 - 2 * t);
const overlap = (a, b, gap) => a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;

// Team numbers beside the things they name, in the picture and on the plan alike. A number has a few places it may take,
// all touching its own box or dot. It keeps the one it has while that is free; otherwise it fades out there and in again
// at the next free one, or stays out while there is none, so it never crosses or seems to name another robot. `items` come
// in order of importance: { tag, spots: [[x, y]...], outside, alpha }, where spots from number `outside` on lie on the
// robot itself; `blocked(tag, rect)` says whether something else is in the way.
function placeTags(items, frame, blocked) {
  const taken = [];
  for (const { tag: t, spots, outside = 99, alpha } of items) {
    if (!alpha) { t.node.style.opacity = "0"; t.frame = -99; continue; }
    const rect = (i) => [spots[i][0], spots[i][1], spots[i][0] + t.w, spots[i][1] + t.h];
    const free = (i) => !taken.some((q) => overlap(rect(i), q, 2)) && !blocked(t, rect(i));
    let want = t.at;
    if (t.at >= outside || !free(t.at)) want = spots.findIndex((_, i) => free(i)); // on the robot only until a place outside is free
    const near = Math.abs(frame - t.frame) <= 6; // playing on, not a jump back to the start of the clip
    if (want === t.at) t.show = near ? Math.min(1, t.show + 0.15) : 1;
    else {
      t.show = near ? Math.max(0, t.show - 0.25) : 0;
      if (want >= 0 && t.show === 0) { t.at = want; if (!near) t.show = 1; }
    }
    t.frame = frame;
    if (want >= 0) taken.push(rect(want));
    t.node.style.transform = `translate(${spots[t.at][0].toFixed(1)}px,${spots[t.at][1].toFixed(1)}px)`;
    t.node.style.opacity = (alpha * t.show).toFixed(2);
  }
}

async function startClip() {
  const watch = $("watch"), stage = $("stage"), plan = $("plan"), video = $("clip"), btn = $("toggle"), btnText = $("toggleText");
  if (!watch || !video) return;
  let clip;
  try { clip = await getJson("img/landing/clip.json"); } catch { return; } // the still and its five lines stay
  const N = clip.frames;
  const [closeX, closeY, closeW, closeH] = clip.close_crop; // where the close-up sits in the broadcast frame the boxes are in
  const tagOf = (id) => ({ node: $(id), w: 0, h: 0, at: 0, show: 1, frame: -99 });

  const robots = [FOLLOW, ...Object.keys(clip.robots).filter((s) => s !== FOLLOW)].map((s) => {
    const r = clip.robots[s], me = s === FOLLOW;
    // where the robot is on the field: the mean of a third of a second, in centimetres (x from the left, red, wall;
    // y from the far side: clip.json is already turned to the picture)
    const mean = (list, f) => { let sum = 0, n = 0; for (let j = Math.max(0, f - 5); j <= Math.min(N - 1, f + 5); j++) if (list[j] != null) { sum += list[j]; n++; } return n ? (sum / n) * 100 : null; };
    const at = Array.from({ length: N }, (_, f) => (r.x[f] == null ? null : [mean(r.x, f), mean(r.y, f)]));
    return { s, me, seen: r.seen, at, boxes: r.box_smooth || r.box, shown: [], tag: tagOf(`tag${s}`), planTag: tagOf(`plan${s}`),
      marks: me ? [$("box"), $("boxUnder")] : [$(`box${s}`)], dot: me ? $("dot") : $(`dot${s}`) };
  });
  const me = robots[0], thread = [$("thread"), $("threadUnder")], ring = $("dotRing"), trail = $("trail");
  for (const r of robots) for (const m of r.marks) m.removeAttribute("visibility");
  const rows = [...document.querySelectorAll("#log tbody tr")].map((tr, k) => ({
    tr, n: tr.querySelector(".n"), shown: -1, from: k * STEP, to: Math.min((k + 1) * STEP, N - 1),
  }));
  let lastFrame = -1, isLive = false, view = null;

  // the window the stage shows (the four numbers of landing.css), the size of a picture pixel on screen, and for every
  // frame the part of each robot's box inside that window, with a quarter of a second to fade in and out
  function measure() {
    const cs = getComputedStyle(stage), num = (name) => parseFloat(cs.getPropertyValue(name));
    const x = num("--cx"), y = num("--cy"), w = num("--cw"), h = num("--ch"), planW = plan.clientWidth;
    view = { x, y, w, h, k: stage.clientWidth / w, planW, planH: plan.clientHeight, pk: planW / 1734 };
    for (const r of robots) {
      let alpha = 0, last = null;
      r.shown = Array.from({ length: N }, (_, f) => {
        const b = r.boxes[f], c = b && [Math.max(b[0], x + 1), Math.max(b[1], y + 1), Math.min(b[2], x + w - 1), Math.min(b[3], y + h - 1)];
        const inSight = c && c[2] - c[0] > 24 && c[3] - c[1] > 24;
        alpha = f === 0 ? (inSight ? 1 : 0) : between(alpha + (inSight ? 1 : -1) / 8, 0, 1);
        if (inSight) last = c;
        return alpha > 0 ? { box: last, alpha: ease(alpha) } : null;
      });
      for (const t of [r.tag, r.planTag]) { t.node.classList.add("placed"); t.node.style.visibility = ""; t.w = t.node.offsetWidth; t.h = t.node.offsetHeight; t.frame = -99; }
    }
  }

  function drawPicture(f) {
    const { k } = view, items = [], seen = [];
    const edge = [(view.x - closeX) * k, (view.y - closeY) * k, (view.x - closeX + view.w) * k, (view.y - closeY + view.h) * k];
    for (const r of robots) {
      const v = r.shown[f];
      for (const m of r.marks) m.style.opacity = v ? v.alpha.toFixed(2) : "0";
      if (r.me) for (const t of thread) t.style.opacity = v ? v.alpha.toFixed(2) : "0";
      if (!v) { items.push({ tag: r.tag, alpha: 0 }); continue; }
      const [x0, y0, x1, y1] = v.box;
      for (const m of r.marks) {
        m.setAttribute("x", x0.toFixed(1)); m.setAttribute("y", y0.toFixed(1));
        m.setAttribute("width", (x1 - x0).toFixed(1)); m.setAttribute("height", (y1 - y0).toFixed(1));
      }
      if (r.me) for (const t of thread) t.setAttribute("d", `M${((x0 + x1) / 2).toFixed(1)} ${y1.toFixed(1)}V${closeY + closeH}`);
      const { w, h } = r.tag, [a, b, c, d] = [(x0 - closeX) * k, (y0 - closeY) * k, (x1 - closeX) * k, (y1 - closeY) * k];
      const own = [a, b, c, d];
      seen.push({ tag: r.tag, own });
      const L = Math.max(edge[0], a - 1), R = Math.min(edge[2], c + 1) - w;
      // over or under its own box, at a corner; then against its left or right side; then in its upper corners
      items.push({ tag: r.tag, alpha: v.alpha, outside: 8,
        spots: [[L, b - h - 2], [R, b - h - 2], [L, d + 2], [R, d + 2], [a - w - 2, b], [c + 2, b], [a - w - 2, d - h], [c + 2, d - h], [a + 2, b + 2], [c - w - 2, b + 2]] });
    }
    placeTags(items, f, (t, q) => q[0] < edge[0] - 0.5 || q[1] < edge[1] - 0.5 || q[2] > edge[2] + 0.5 || q[3] > edge[3] + 0.5
      || (t !== me.tag && seen.some((o) => o.tag !== t && overlap(q, o.own, 0))));
  }

  function drawPlan(f) {
    const { pk } = view, items = [], dots = [];
    for (const r of robots) {
      const p = r.at[f];
      if (!p) { items.push({ tag: r.planTag, alpha: 0 }); continue; }
      const d = `M${p[0].toFixed(0)} ${p[1].toFixed(0)}h.01`;
      r.dot.setAttribute("d", d);
      r.dot.classList.toggle("est", r.seen[f] === "0"); // out of sight: the position is an estimate
      if (r.me) ring.setAttribute("d", d);
      const x = (p[0] + 40) * pk, y = (p[1] + 40) * pk, { w, h } = r.planTag, gap = r.me ? 9 : 5, mid = between(x - w / 2, 3, view.planW - 3 - w);
      dots.push({ tag: r.planTag, own: [x - gap + 1, y - gap + 1, x + gap - 1, y + gap - 1] });
      items.push({ tag: r.planTag, alpha: 1,
        spots: [[x + gap, y - h / 2], [mid, y + gap], [mid, y - gap - h], [x - gap - w, y - h / 2]] });
    }
    placeTags(items, f, (t, q) => q[0] < 2 || q[1] < 2 || q[2] > view.planW - 2 || q[3] > view.planH - 2
      || dots.some((o) => o.tag !== t && overlap(q, o.own, 1)));
    let pts = ""; // where 610 has been since the clip began
    for (let i = 0; i <= f; i += 3) if (me.at[i]) pts += `${me.at[i][0].toFixed(0)},${me.at[i][1].toFixed(0)} `;
    trail.setAttribute("points", pts);
  }

  // the table: the line of this moment is marked; while the clip plays, a line appears when its moment arrives and
  // counts what the red alliance adds on the score bar until the next line. When nothing plays, all five lines stay as written.
  function drawTable(f) {
    const k = Math.min(rows.length - 1, Math.floor(f / STEP));
    rows.forEach((r, i) => {
      r.tr.classList.toggle("later", i > k); r.tr.classList.toggle("now", i === k);
      const n = clip.red_fuel[!isLive ? r.to : between(f, r.from, r.to)] - clip.red_fuel[r.from];
      if (n === r.shown) return;
      r.shown = n;
      r.n.textContent = `+${n}`;
    });
  }

  function draw(f) {
    if (f === lastFrame) return;
    lastFrame = f;
    drawPicture(f); drawPlan(f); drawTable(f);
  }
  function setLive(on) { if (isLive !== on) { isLive = on; lastFrame = -1; watch.classList.toggle("live", on); } }
  // not playing (reduced motion, data saver, autoplay refused): the frame in which 610 is shooting, with everything drawn
  let started = false; // a frame of the clip has been on screen
  function still() { if (started) return; setLive(false); video.poster = "img/landing/clip-still.jpg"; draw(STILL); }

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches || (navigator.connection && navigator.connection.saveData);
  let wanted = !calm, inView = false;
  measure();
  if (calm) still(); else draw(0); // as written, with all five lines, until the first frame plays (show() makes it live)
  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(() => { measure(); const f = Math.max(0, lastFrame); lastFrame = -1; draw(f); });
    ro.observe(stage); ro.observe(plan);
  }

  // the other half: the same ten seconds in 3D, as long as the video. `sim` is there once it is loaded and its balls are worked out; until then the video repeats
  let phase = "clip", sim = null, asked3d = false;
  const running = () => wanted && inView && !document.hidden;
  const say = (what) => { for (const e of document.querySelectorAll("#what [data-what]")) { const on = e.dataset.what === what; e.classList.toggle("on", on); e.setAttribute("aria-hidden", String(!on)); } };
  say("clip");
  async function load3d() {
    if (asked3d || calm || !$("sim")) return;
    asked3d = true;
    try {
      const [{ openSim }, index] = await Promise.all([import("./homesim.js"), indexed]), l = index.events[clip.match.split("_")[0]].list, m = (await getJson(dataUrl(l.file, l.version))).matches.find((q) => q.id === clip.match), t = index.team_types;
      const s = await openSim($("sim"), { match: clip.match, version: m && m.exported_at, teamTypes: t && t.file ? dataUrl(t.file, t.version) : null,
        first: clip.start_frame, last: clip.start_frame + N - 1, follow: FOLLOW });
      s.at(0, view);
      await s.ready;
      sim = s; video.loop = false;
    } catch (e) { console.info("homepage: the video alone:", e.message); }
  }
  function play3d() {
    phase = "sim"; say("sim"); stage.classList.add("in3d");
    let t = 0, last = performance.now();
    const step = (now) => {
      if (phase !== "sim") return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (running()) t += dt;
      const f = Math.min(N - 1, t * FPS);
      sim.at(f, view);
      draw(Math.floor(f));
      const failed = sim.lost();
      if (t < N / FPS && !failed) { requestAnimationFrame(step); return; }
      if (failed) { sim.close(); sim = null; video.loop = true; }
      phase = "clip"; video.currentTime = 0; say("clip"); stage.classList.remove("in3d"); apply();
    };
    requestAnimationFrame(step); sync();
  }
  video.addEventListener("ended", () => { if (sim && !sim.lost()) play3d(); else { video.currentTime = 0; apply(); } });
  video.addEventListener("playing", () => setTimeout(load3d, 600), { once: true });

  // the frame on screen, straight from the player where it says so
  const show = (f) => { if (phase === "sim") return; started = true; setLive(true); draw(between(f % N, 0, N - 1) | 0); };
  if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
    const onFrame = (now, meta) => { show(Math.round(meta.mediaTime * FPS)); video.requestVideoFrameCallback(onFrame); };
    video.requestVideoFrameCallback(onFrame);
  } else {
    const tick = () => { if (!video.paused && video.readyState >= 2) show(Math.floor(video.currentTime * FPS)); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  const sync = () => {
    const paused = phase === "sim" ? !running() : video.paused;
    btn.classList.toggle("paused", paused);
    btn.setAttribute("aria-label", paused ? "Play the ten seconds" : "Pause");
    btnText.textContent = paused && !started ? "Play" : "";
  };
  const apply = () => {
    if (phase === "sim") { sync(); return; } // its own clock looks at `wanted` and `inView`
    if (wanted && inView) {
      load();
      if (!video.src) return; // still on its way: load() comes back here
      const p = video.play();
      if (p) p.catch((e) => { if (e && e.name === "NotAllowedError") { wanted = false; still(); sync(); } }); // refused: a still, with a play button
    } else if (!video.paused) video.pause();
  };
  video.addEventListener("play", sync); video.addEventListener("pause", sync);
  // The clip is fetched whole and played from memory: the site's host answers a request for part of a file with all of
  // it, which some versions of Safari refuse to play a video from. If that fails, the plain address; if that fails too, the still
  // and its five lines are the whole picture.
  const CLIP = "img/landing/clip.mp4";
  let plain = false;
  const usePlain = () => { plain = true; video.src = CLIP; apply(); };
  video.addEventListener("error", () => {
    if (started) return;
    if (!plain) usePlain(); else { still(); btn.hidden = true; }
  });
  let asked = false; // not downloaded before it is wanted: not for reduced motion or data saving until Play is pressed
  function load() {
    if (asked) return;
    asked = true;
    fetch(CLIP).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then((b) => { video.src = URL.createObjectURL(b.type === "video/mp4" ? b : new Blob([b], { type: "video/mp4" })); apply(); })
      .catch(usePlain);
  }
  btn.hidden = false; btn.classList.toggle("paused", !wanted);
  if (calm) sync();
  btn.addEventListener("click", () => { wanted = phase === "sim" ? !running() : video.paused; inView = true; apply(); });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; apply(); }, { threshold: 0.2 }).observe(stage);
  } else { inView = true; apply(); }
}

/* ------------------------------------------------------------------ 2. teams and events */

let teamRows = null; // [{ num, name, n }] once data/index.json is here
let teamNames = {};
let icons; // the teams' own icons, asked for when the team field is first used; undefined until they are here
let eventGroups = null; // [[district, events as the search shows them (eventnames.js searchEvent)]], once data/index.json is here
// the events that are not processed yet and the teams that are only there (queue.js), asked for when a field is first used
let soonEvents = [], soonTeams = [];
const wantSoon = () => Promise.all([import("./queue.js"), indexed]).then(async ([Q, index]) => {
  const all = Q.waiting(await Q.loadQueue(), index), keys = all.map((e) => e.key), teams = new Map();
  soonEvents = all.map((e) => ({ ...searchEvent(e.key, Q.infoOf(e), [...Object.keys(index.events || {}), ...keys]), soon: Q.stageWords(e) }));
  for (const e of all) for (const t of e.teams) if (!(index.teams || {})[t]) teams.set(t, [...(teams.get(t) || []), e]);
  soonTeams = [...teams].map(([num, at]) => ({ num, name: `Not processed yet: ${at.map((e) => Q.lineOf(e).name).join(", ")}`, href: at.length === 1 ? `/event/${encodeURIComponent(at[0].key)}` : `/queue?q=${num}` }));
  fields.refresh();
}).catch(() => {});
const matchCount = (n) => `${n} ${n === 1 ? "match" : "matches"}`;

function fillSite(index) {
  const perEvent = new Map();
  for (const [ek, e] of Object.entries(index.events)) if (e.n) perEvent.set(ek, e.n);
  teamRows = Object.entries(index.teams || {}).map(([num, [n]]) => ({ num, n })).sort((a, b) => a.num - b.num);
  const put = (id, n) => { if (n > 0 && $(id)) $(id).textContent = n.toLocaleString("en-US"); };
  put("nMatches", [...perEvent.values()].reduce((a, n) => a + n, 0)); put("nTeams", teamRows.length);
  const eks = [...perEvent.keys()].filter((k) => index.events && index.events[k]);
  eventGroups = groupLines(eks.map((k) => eventLine(k, index.events[k])), "district").map(([head, lines]) => [head, lines.map((l) => searchEvent(l.key, index.events[l.key], eks))]);
  for (const a of document.querySelectorAll("[data-all]")) a.textContent = `See all ${perEvent.size} events`;
  // the events written in the page: today's number of matches, and none that has left the dataset
  for (const a of document.querySelectorAll("a[data-event]")) {
    const n = perEvent.get(a.dataset.event);
    if (n) a.querySelector(".count").textContent = matchCount(n); else a.parentElement.hidden = true;
  }
}

// A text field with our own list under it (the ARIA combobox pattern): arrows move, Enter opens the marked line, Escape
// closes. `find(text)` gives the lines, [{ head }] or [{ href, main, name, side }], with `two` the name and side on a second line; `none(text)` what to say when there are none.
function combo({ door, input, list, msg, find, none, openEmpty, button }) {
  let links = [], at = -1;
  const mark = (i) => {
    if (links[at]) { links[at].classList.remove("on"); links[at].setAttribute("aria-selected", "false"); }
    at = i;
    if (!links[at]) { input.removeAttribute("aria-activedescendant"); return; }
    links[at].classList.add("on"); links[at].setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", links[at].id);
    const a = links[at], top = a.offsetTop - 34, bottom = a.offsetTop + a.offsetHeight; // 34: the heading that stays at the top
    if (top < list.scrollTop) list.scrollTop = top; else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  };
  const show = (on) => { list.hidden = !on; door.classList.toggle("open", on); input.setAttribute("aria-expanded", String(on)); if (!on) mark(-1); };
  const fill = () => {
    const text = input.value.trim(), rows = text || openEmpty ? find(text) : [];
    const span = (cls, t) => { const e = document.createElement("span"); e.className = cls; e.textContent = t; return e; };
    links = []; at = -1; input.removeAttribute("aria-activedescendant");
    list.replaceChildren(...rows.map((r) => {
      if (r.head) { const e = span("head", r.head); e.setAttribute("role", "presentation"); return e; }
      const a = document.createElement("a");
      a.href = r.href; a.tabIndex = -1; a.id = `${list.id}-${links.length}`; a.setAttribute("role", "option"); a.setAttribute("aria-selected", "false");
      if (r.icon) a.insertAdjacentHTML("beforeend", iconHtml(icons, r.icon));
      if (r.two) a.className = "two";
      a.append(span("main", r.main)); if (r.name) a.append(span("name", r.name)); a.append(span("side", r.side));
      links.push(a);
      return a;
    }));
    list.scrollTop = 0;
    msg.textContent = text && !links.length ? none(text) : "";
    show(links.length > 0);
    if (text && links.length) mark(0);
  };
  input.addEventListener("input", fill);
  input.addEventListener("click", () => { if (list.hidden) fill(); else if (input.readOnly) show(false); });
  input.addEventListener("blur", () => show(false));
  list.addEventListener("mousedown", (e) => e.preventDefault()); // the field keeps the focus while the list is used
  list.addEventListener("mousemove", (e) => { const i = links.indexOf(e.target.closest("a")); if (i >= 0 && i !== at) mark(i); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) fill();
      if (links.length) mark(at < 0 ? (e.key === "ArrowDown" ? 0 : links.length - 1) : (at + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (links[at]) links[at].click(); else fill();
    } else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); show(false); }
  });
  // the button beside the field: opens the first match, as Enter does; with nothing typed or found it goes to the field
  if (button) {
    button.addEventListener("mousedown", (e) => e.preventDefault()); // the field keeps the focus, so its list stays
    button.addEventListener("click", () => { if (!links[at]) fill(); if (input.value.trim() && links[at]) links[at].click(); else input.focus(); });
  }
  return { refresh: () => { if (document.activeElement === input && (input.value.trim() || !list.hidden)) fill(); } };
}

function finder() {
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const input = $("teamNo"), eventInput = $("eventName");
  // digits match the start of a number, words any part of a name. On a phone the events are chosen from the list, without a keyboard over it
  if (touch) eventInput.readOnly = true;
  const teams = combo({
    door: $("teamDoor"), button: $("teamGo"), input, list: $("teamList"), msg: $("teamMsg"),
    find(text) {
      const q = text.toLowerCase(), line = (num, side) => ({ href: `/team/${num}`, icon: num, main: num, name: teamNames[num] || "", side });
      if (!teamRows) return /^\d{1,5}$/.test(q) ? [line(String(Number(q)), "")] : []; // the list is not here yet: the number as typed
      const digits = /^\d+$/.test(q), starts = (t) => (teamNames[t.num] || "").toLowerCase().startsWith(q);
      const hits = teamRows.filter((t) => (digits && t.num.startsWith(q)) || (q.length > 1 && (teamNames[t.num] || "").toLowerCase().includes(q)));
      hits.sort((a, b) => (digits ? b.num.startsWith(q) - a.num.startsWith(q) : starts(b) - starts(a)) || a.num - b.num);
      const most = touch ? 5 : 8, exact = soonTeams.filter((t) => t.num === q), later = !digits ? [] : soonTeams.filter((t) => t.num !== q && t.num.startsWith(q)), soon = (t) => ({ href: t.href, main: t.num, name: t.name, side: "" });
      return [...exact.map(soon), ...hits.map((t) => line(t.num, matchCount(t.n))), ...later.map(soon)].slice(0, most);
    },
    none: (text) => (!teamRows || (text.length < 2 && !/\d/.test(text)) ? "" : `No matches for \u201c${text}\u201d yet.`),
  });
  const wantIcons = () => loadIcons().then((I) => { if (icons === undefined) { icons = I; teams.refresh(); } });
  for (const on of ["focus", "input"]) input.addEventListener(on, wantIcons, { once: true });
  for (const field of [input, eventInput]) field.addEventListener("focus", () => { if (!soonEvents.length) wantSoon(); });
  // every event, by district as on the Events page
  const events = combo({
    door: $("eventDoor"), input: eventInput, list: $("eventList"), msg: $("eventMsg"), openEmpty: true,
    find(text) {
      if (!eventGroups) return [{ href: "/events", main: "All events", side: "" }]; // the list is not here yet
      const rows = [];
      for (const [head, list] of eventGroups) {
        const hits = (text ? findEvents(list, text) : list).map((e) => ({ href: `/event/${encodeURIComponent(e.key)}`, main: e.name, name: e.full, side: e.dates, two: true }));
        if (hits.length) rows.push({ head }, ...hits);
      }
      const line = (e) => ({ href: `/event/${encodeURIComponent(e.key)}`, main: e.name, name: e.full, side: e.soon, two: true }), later = text ? findEvents(soonEvents, text) : [];
      if (later.length) rows.push({ head: "Not processed yet" }, ...later.map(line));
      else if (!text && soonEvents.length) rows.push({ head: "Not processed yet" }, { href: "/queue", main: `${soonEvents.length} more events`, side: "See the queue" });
      return rows;
    },
    none: (text) => `No event matches \u201c${text}\u201d.`,
  });
  return { refresh() { teams.refresh(); events.refresh(); } };
}

const fields = finder();
startClip();
// the lists are asked for once the page has loaded, so the picture comes first
const afterLoad = new Promise((r) => { if (document.readyState === "complete") r(); else window.addEventListener("load", r, { once: true }); });
const indexed = afterLoad.then(() => getJson(dataUrl("lists/start.json")));
indexed.then((index) => { fillSite(index); fields.refresh(); }).catch(() => {}); // the page stays as written
afterLoad.then(() => getJson("img/landing/teams.json")).then((names) => { teamNames = names; fields.refresh(); }).catch(() => {}); // numbers only

/* ------------------------------------------------------------------ 3. the season in numbers */

// season.json is about 100 kB on the wire: asked for when the section is a screen or so away
const seasonWrap = $("seasonWrap");
function season() {
  indexed.then((index) => { const f = index.season; return getJson(dataUrl(f.file, f.version)); })
    .then((d) => seasonPictures($("season"), d.season)).catch(() => { seasonWrap.hidden = true; });
}
if ("IntersectionObserver" in window) {
  const near = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { near.disconnect(); season(); } }, { rootMargin: "900px 0px" });
  near.observe(seasonWrap);
} else season();
