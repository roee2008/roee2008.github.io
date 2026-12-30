// Loading and decoding of the exported match data (data/dashboard/, written by frc_vision_scout.dashboard_export).
import { dataUrl, fetchJson } from "./datahome.js";
export const SLOTS = ["R1", "R2", "R3", "B1", "B2", "B3"];
// the six slots in the order the page names their teams above the match (the official one, meta.tba): red three, then blue three.
// A slot whose team is not in the official list, or a match without one, keeps the places that are left, in slot order
export function slotOrder(meta) {
  return ["red", "blue"].flatMap((a, i) => {
    const official = (((meta.tba || {})[a] || {}).teams || []).map(String), left = SLOTS.slice(3 * i, 3 * i + 3), out = [null, null, null];
    for (const s of [...left]) { const at = official.indexOf(String(((meta.robots || {})[s] || {}).team ?? "")); if (at >= 0 && at < 3 && !out[at]) { out[at] = s; left.splice(left.indexOf(s), 1); } }
    return out.map((s) => s || left.shift());
  });
}
export const PERIODS = ["auto", "shift1", "shift2", "shift3", "shift4", "shift5", "shift6", "post"];
// The periods a match's fuel tables have. Matches limited to the match window (export meta.match_window, records from
// the start of autonomous to the buzzer) have no "post" rows (balls by launch time after the buzzer), so they get no
// Post column or bar; older exports keep it, so their totals still add up on the page. Where the shifts could not be read from
// the video there is one "teleop" row in their place.
export function periodsOf(meta) {
  const rf = (meta && meta.tables && meta.tables.robot_fuel) || [];
  const has = (p) => rf.some((r) => r.period === p);
  if (has("teleop") && !PERIODS.some((p) => p.startsWith("shift") && has(p))) return ["auto", "teleop"];
  return has("post") ? PERIODS : PERIODS.filter((p) => p !== "post");
}

// `version` (an export time from index.json) names one export of a file: the URL gets ?v=<version>, so the hosted
// site's cache and the browser may keep that file for good and a re-export is simply a new URL. Without a version
// the browser re-checks the file on every load (a short answer when it has not changed). dashboard/server.py ignores
// the query and always answers "no-cache".
export async function loadJSON(url, version) {
  return version ? fetchJson(`${url}?v=${encodeURIComponent(version)}`) : fetchJson(url, { cache: "no-cache" });
}

let indexCache = null, fieldCache = null;
const metaCache = new Map(), matchCache = new Map();
// when this match was exported (index.json), or undefined before the index is loaded / for an unknown match
const matchVersion = (id) => ((indexCache && indexCache.byId.get(id)) || {}).exported_at;

// Natural order for the match list: events by start date, then quals before playoffs, by number. The exporter lists
// match folders by name, which puts qm10 before qm2 and mixes nothing else in, so the page sorts once on load.
const LEVEL = { qm: 0, ef: 1, qf: 2, sf: 3, f: 4 };
function matchRank(m, events) {
  const x = /^([a-z]+)(\d+)(?:m(\d+))?$/.exec(String(m.tba_match_key || m.id).split("_").pop()) || [];
  const e = (events || {})[m.event_key] || {};
  return [e.start_date || "9999", m.event_key || "", LEVEL[x[1]] ?? 9, +(x[2] || 0), +(x[3] || 0), m.id];
}
const cmpRank = (a, b) => { for (let i = 0; i < a.length && i < b.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; };
export function sortIndex(index) {
  const rank = new Map(index.matches.map((m) => [m.id, matchRank(m, index.events)]));
  index.matches.sort((a, b) => cmpRank(rank.get(a.id), rank.get(b.id)));
  for (const list of Object.values(index.teams || {})) list.sort((a, b) => cmpRank(rank.get(a.match) || [], rank.get(b.match) || []));
  return index;
}
const listMatches = (index) => { index.byId = index.byId || new Map(); index.byId.clear(); for (const m of index.matches) index.byId.set(m.id, m); return index; };

// The index a page starts with is lists/start.json (dashboard/site_lists.py): the events, the versions of the other files and which teams
// played where, without the matches. `partial`: index.matches and the lists in index.teams hold only the events loadLists() has added.
// Has every team as a key from the start. Without the file (an older site) it is index.json, which has everything
export function openStart(start) {
  const eks = Object.keys(start.events), index = { ...start, partial: true, matches: [], teams: {}, played: {}, figures: { fields: [], slots: [], matches: {} }, lists: new Map() };
  for (const [t, [n, ...at]] of Object.entries(start.teams)) { index.teams[t] = []; index.played[t] = { n, events: at.map((i) => eks[i]) }; }
  return listMatches(index);
}
export async function loadIndex() {
  if (!indexCache) indexCache = await loadJSON(dataUrl("lists/start.json")).then(openStart, async () => listMatches(sortIndex(await loadJSON(dataUrl("index.json")))));
  return indexCache;
}
export function addList(index, list) {
  index.matches.push(...list.matches);
  for (const m of list.matches) for (const [slot, team] of Object.entries(m.teams || {})) if (index.teams[team]) index.teams[team].push({ match: m.id, slot, alliance: slot[0] === "R" ? "red" : "blue" });
  if (list.figures) { const { fields, slots, matches } = list.figures; Object.assign(index.figures, { fields, slots }); Object.assign(index.figures.matches, matches); }
  return listMatches(sortIndex(index));
}
// The matches of these events, or of the whole season (null: index.json, once). Each list is asked for once
export async function loadLists(index, eks = null) {
  if (!index.partial) return index;
  if (eks) {
    const want = [...new Set(eks)].filter((ek) => index.events[ek]);
    try {
      await Promise.all(want.map((ek) => {
        const { file, version } = index.events[ek].list;
        if (!index.lists.has(ek)) index.lists.set(ek, loadJSON(dataUrl(file), version).then((list) => {
          if (list.version !== version) throw new Error("the site's data has been updated"); // the bucket has only the newest
          if (index.partial) addList(index, list);
        }));
        return index.lists.get(ek);
      }));
      return index;
    } catch (e) { console.warn(`the list of an event: ${e.message}; the whole index instead`); }
  }
  if (!index.whole) index.whole = loadJSON(dataUrl("index.json")).then((all) => { Object.assign(index, all, { partial: false }); listMatches(sortIndex(index)); }, (e) => { index.whole = null; throw e; });
  await index.whole;
  return index;
}
// how many matches there are, and how many of one team, whatever has been loaded
export const matchCount = (index) => (index.partial ? Object.values(index.events).reduce((a, e) => a + e.n, 0) : index.matches.length);
export const teamCount = (index, team) => (index.partial ? (index.played[team] || {}).n || 0 : ((index.teams || {})[team] || []).length);
export const teamEventKeys = (index, team) => (index.partial ? (index.played[team] || {}).events || [] : [...new Set(((index.teams || {})[team] || []).map((e) => e.match.split("_")[0]))]);
export async function loadField() {
  if (!fieldCache) fieldCache = await loadJSON(dataUrl("field.json"));
  return fieldCache;
}
const KEEP_METAS = 200;                       // a team page reads those of a whole event or season
export async function loadMeta(id) {
  if (!metaCache.has(id)) {
    if (metaCache.size >= KEEP_METAS) metaCache.delete(metaCache.keys().next().value);
    const p = loadJSON(dataUrl(`${encodeURIComponent(id)}/meta.json`), matchVersion(id));
    metaCache.set(id, p);
    p.catch(() => metaCache.delete(id)); // asked for again on the next visit
  }
  return metaCache.get(id);
}

// change points [[frame, value], ...] -> per-frame array (typed when numeric)
function expand(stepsList, n, Typed = Float32Array, map = (v) => v, empty = NaN) {
  const out = Typed ? new Typed(n) : new Array(n);
  out.fill(empty);
  if (!stepsList) return out;
  for (let k = 0; k < stepsList.length; k++) {
    const [f, v] = stepsList[k];
    const end = k + 1 < stepsList.length ? stepsList[k + 1][0] : n;
    const val = v === null || v === undefined ? empty : map(v) ?? empty;   // [null, ...] is not known too, not 0
    for (let i = f; i < end && i < n; i++) out[i] = val;
  }
  return out;
}

function f32(arr) {
  const a = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) a[i] = arr[i] === null ? NaN : arr[i];
  return a;
}

// runs of frames where pred(i) holds -> [[start, endExclusive], ...]
export function runs(n, pred) {
  const out = [];
  let s = -1;
  for (let i = 0; i < n; i++) {
    const on = pred(i);
    if (on && s < 0) s = i;
    else if (!on && s >= 0) { out.push([s, i]); s = -1; }
  }
  if (s >= 0) out.push([s, n]);
  return out;
}

// runs of a categorical per-frame value -> [{start, end, value}]
function valueRuns(n, get) {
  const out = [];
  let cur = undefined, s = 0;
  for (let i = 0; i <= n; i++) {
    const v = i < n ? get(i) : Symbol.for("end");
    if (i === 0) { cur = v; continue; }
    if (v !== cur) { out.push({ start: s, end: i, value: cur }); s = i; cur = v; }
  }
  return out;
}

// The parsed frames.json of the match loaded last, as read (decode() does not change it), for the 3D field view
// (js/field3d.js), which builds its own data from it. Only one is kept, so memory does not grow with every match
// visited; for any other match framesFor() gives the file's (versioned) URL instead.
let lastFrames = null;
export function framesFor(id) {
  if (lastFrames && lastFrames.id === id) return lastFrames.fr;
  return dataUrl(`${encodeURIComponent(id)}/frames.json`, matchVersion(id));
}

// do a match's two files come from one export? meta.json has the paths and the fuel totals that frames.json has in full (all 3,981 matches
// of 27 Dec 2026 agree)
export function sameExport(meta, fr) {
  const eq = (a, b) => a === undefined || b === undefined || a === b;     // a number that is held back (null) in one file only: not one export
  if (!eq(meta.id, fr.id) || !eq(meta.fps, fr.fps) || !eq(meta.frames, fr.frames)) return false;
  const row = (s) => (((meta.tables || {}).scouting_summary) || []).find((r) => r.slot === s) || {};
  return SLOTS.every((s) => {
    const t = fr.tracks[s], p = ((meta.robots || {})[s] || {}).path, last = ((fr.fuel || {})[s] || []).filter((x) => x[1]).pop();
    const total = row(s).total_fuel_est, cut = total === null && ((meta.not_shown || {}).periods || []).length; // part of the match not shown: no total in meta.json, the count up to there in frames.json
    if (!cut && !eq(total, last ? last[1][0] : fr.fuel ? null : undefined)) return false;
    return !p || !t || ["x", "y"].every((k) => p[k].every((x, i) => { const v = t[k][p.f0 + i * p.step - fr.tracks_f0]; return x === null || v === null ? x === v : Math.abs(x - v) < 0.02; }));
  });
}
// A match's two files. The address with a version is of one export, but the bucket has only the newest: while the site's data is being updated, or
// in a page opened before that, one of them can come from a cache and the other from the new export, with other names or other tracks. Then both are
// asked for again as they are now
export async function matchFiles(id) {
  const url = (f) => dataUrl(`${encodeURIComponent(id)}/${f}`);
  let [meta, fr] = await Promise.all([loadMeta(id), loadJSON(url("frames.json"), matchVersion(id))]);
  if (!sameExport(meta, fr)) {
    [meta, fr] = await Promise.all([loadJSON(url("meta.json")), loadJSON(url("frames.json"))]);
    if (!sameExport(meta, fr)) throw new Error("this match is being updated, try again in a few minutes");
    metaCache.set(id, Promise.resolve(meta));
  }
  return [meta, fr];
}
// a decoded match is several MB: only the last few looked at are kept
export const KEEP_MATCHES = 5;
export async function loadMatch(id) {
  if (matchCache.has(id)) {
    const p = matchCache.get(id);
    matchCache.delete(id); matchCache.set(id, p); // the newest last
    return p;
  }
  const p = (async () => {
    const [meta, fr] = await matchFiles(id);
    lastFrames = { id, fr };
    return decode(meta, fr);
  })();
  matchCache.set(id, p);
  if (matchCache.size > KEEP_MATCHES) matchCache.delete(matchCache.keys().next().value);
  p.catch(() => { if (matchCache.get(id) === p) matchCache.delete(id); });
  return p;
}

export function decode(meta, fr) {
  const n = fr.frames, fps = meta.fps;
  const m = { id: meta.id, meta, n, fps, slots: SLOTS };
  // ---- tracks
  m.f0 = fr.tracks_f0; m.f1 = fr.tracks_f1;
  m.tracks = {};
  // broadcast stalls (stalls.py, export meta.broadcast_stalls / match_window.cuts): video frames [a, b) that are not
  // match time (a frozen picture and a replay of footage already shown). Every per-frame field holds the frame before
  // the cut there; they are left out of the seen share and of the length of a not-seen gap. [] for other matches.
  m.cuts = ((meta.broadcast_stalls || {}).cuts || (meta.match_window || {}).cuts || []).filter((c) => Array.isArray(c) && c[1] > c[0]);
  m.cutMask = m.cuts.length ? cutMask(m.cuts, fr.tracks_f0, (fr.tracks[SLOTS[0]] || {}).status || "") : null;
  const minRun = Math.max(1, Math.round(NAME_SMOOTH_S * (fps || 30)));
  for (const s of SLOTS) {
    const t = fr.tracks[s];
    // name: the name state per frame for display (id_state smoothed, see smoothStates), or null when the export has
    // no certainty fields (every page then draws as before)
    const named = typeof t.id_state === "string" && t.id_state.length === (t.status || "").length;
    m.tracks[s] = { x: f32(t.x), y: f32(t.y), u: f32(t.u), v: f32(t.v), b0: f32(t.b0), b1: f32(t.b1),
      b2: f32(t.b2), b3: f32(t.b3), sp: f32(t.sp), status: t.status, zone: t.zone,
      name: named ? smoothStates(t.id_state, minRun) : null };
    Object.assign(m.tracks[s], posFields(t, m.cutMask));   // seen / estimated / not seen per frame (stateAt)
  }
  m.notSeenN = notSeenFrames(fps);
  m.hasNames = SLOTS.some((s) => m.tracks[s].name !== null);
  m.hasViews = SLOTS.some((s) => m.tracks[s].pos !== null);   // alliance-camera fields present (pos_state)
  // ---- score bar
  const ov = fr.overlay || {};
  m.ov = {};
  for (const k of Object.keys(ov)) {
    if (k === "phase") m.ov.phase = expand(ov.phase, n, null, (v) => v, null);
    else m.ov[k] = expand(ov[k], n);
  }
  // ---- shooting
  m.shooting = shootingKept(fr.shooting, meta);
  m.falseSlots = new Set(meta.launches_false_slots || []);
  // ---- fuel estimates (counter time)
  m.fuel = null;
  if (fr.fuel) {
    m.fuel = {};
    for (const s of SLOTS) {
      const st = fr.fuel[s];
      m.fuel[s] = { est: expand(st, n, Int16Array, (v) => v[0], -1), low: expand(st, n, Int16Array, (v) => v[1], -1),
        high: expand(st, n, Int16Array, (v) => v[2], -1), steps: st };
    }
  }
  m.allianceFuel = null;
  if (fr.alliance_fuel) {
    m.allianceFuel = {};
    for (const a of ["red", "blue"]) {
      const st = fr.alliance_fuel[a];
      m.allianceFuel[a] = { counter: expand(st, n, Int16Array, (v) => v[0], -1),
        robots: expand(st, n, Int16Array, (v) => v[1], -1), hp: expand(st, n, Int16Array, (v) => v[2], -1),
        unattr: expand(st, n, Int16Array, (v) => v[3], -1) };
    }
  }
  // ---- launches
  m.launches = [];
  if (fr.launches) {
    const F = fr.launches.fields;
    for (const r of fr.launches.rows) {
      const o = {};
      F.forEach((k, i) => (o[k] = r[i]));
      m.launches.push(o);
    }
    m.launches.sort((a, b) => a.launch_frame - b.launch_frame);
  }
  // ---- segments for the timeline
  const phase = m.ov.phase || new Array(n).fill(null);
  const shift = m.ov.shift_num || new Float32Array(n).fill(NaN);
  m.phaseRuns = valueRuns(n, (i) => {
    const p = phase[i];
    if (p === "teleop") return shift[i] >= 1 ? `S${shift[i]}` : "teleop";
    return p || "none";
  });
  const live = (i) => phase[i] === "auto" || phase[i] === "transition" || phase[i] === "teleop";
  m.hubRuns = {};
  for (const a of ["red", "blue"]) {
    const arr = m.ov[`${a}_arrow`];
    m.hubRuns[a] = arr ? runs(n, (i) => arr[i] === 1 && live(i)) : [];
  }
  m.shootRuns = {}; m.passRuns = {}; m.coastRuns = {}; m.detRuns = {}; m.unknownRuns = {}; m.notSeenRuns = {}; m.estRuns = {}; m.viewRuns = {};
  for (const s of SLOTS) {
    const sh = m.shooting && m.shooting[s];
    m.shootRuns[s] = sh ? runs(n, (i) => sh.charCodeAt(i) === 49) : [];
    // the export's flag means "sending fuel off"; a stretch with more passes than scores is passing
    const own = m.launches.filter((l) => l.slot === s).map((l) => [l.launch_frame, launchKind(l)]);
    m.passRuns[s] = m.shootRuns[s].filter(([a, b]) => mostlyPasses(own.filter(([f]) => f >= a - 5 && f <= b + 5).map(([, k]) => k)));
    const st = m.tracks[s].status, f0 = m.f0;
    m.coastRuns[s] = runs(st.length, (i) => st[i] === "c").map(([a, b]) => [a + f0, b + f0]);
    m.detRuns[s] = runs(st.length, (i) => st[i] === "d").map(([a, b]) => [a + f0, b + f0]);
    const L = m.tracks[s].cRun, N = m.notSeenN, src = m.tracks[s].seenSrc;
    m.notSeenRuns[s] = runs(st.length, (i) => L[i] > N).map(([a, b]) => [a + f0, b + f0]);
    // estimated and still "seen" (gaps of at most a second): the timeline's dotted line; not seen: no line
    m.estRuns[s] = runs(st.length, (i) => src[i] === "c" && L[i] <= N).map(([a, b]) => [a + f0, b + f0]);
    // seen only in an alliance camera (pos_state "v"; [] without the field): a thin solid line
    m.viewRuns[s] = m.tracks[s].pos ? runs(st.length, (i) => src[i] === "v").map(([a, b]) => [a + f0, b + f0]) : [];
    const nm = m.tracks[s].name; // stretches where the name shown is unknown (the timeline marks them)
    m.unknownRuns[s] = nm ? runs(nm.length, (i) => nm[i] === "U").map(([a, b]) => [a + f0, b + f0]) : [];
  }
  // boundaries for PageUp/PageDown: phase and shift starts
  m.boundaries = m.phaseRuns.map((r) => r.start).filter((f) => f > 0);
  return m;
}

// ---- per-frame accessors
export function trackAt(m, s, f) {
  const i = f - m.f0;
  const t = m.tracks[s];
  if (i < 0 || i >= t.status.length) return null;
  const st = t.status[i];
  if (st === "-") return null;
  const vk = t.vIdx ? t.vIdx[i] : -1;   // seen only in an alliance camera: index into pos_view / pos_vbox
  return { x: t.x[i], y: t.y[i], u: t.u[i], v: t.v[i], box: [t.b0[i], t.b1[i], t.b2[i], t.b3[i]], sp: t.sp[i],
    coasted: st !== "d" && vk < 0, zone: m.meta.zones[+t.zone[i]], notSeen: !!t.cRun && t.cRun[i] > m.notSeenN,
    inView: vk >= 0, view: vk >= 0 && t.view ? t.view[vk] || null : null, vbox: vk >= 0 && t.vbox ? t.vbox[vk] || null : null,
    state: stateAt(m, s, f) };
}

// ---- seen in an alliance camera (export fields frames.json tracks[slot].pos_state / pos_view / pos_vbox, written
// only when the tracker ran with the alliance views; docs/pipeline.md "Alliance views in the site data").
// pos_state: one character per frame like status: "d" field detection, "v" seen only in an alliance camera (the two
// views under the field view), "c" estimated, "-" no row. The k-th "v" maps to pos_view[k] ("r" | "b") and
// pos_vbox[k] ([x0, y0, x1, y1] in 1920x1080 video pixels). Rule: "v" counts as seen. The not-seen rule runs over
// pos_state in place of status, so a "v" frame breaks a run of "c"; "not seen N s" counts from the last "d" or "v"
// frame and the last seen position is the position there. Without pos_state (or with one whose length differs from
// status) everything is worked out from status exactly as before.
// Per track: pos (pos_state or null), seenSrc (the string the rule runs over), cDepth, cRun, vIdx (k per frame, -1
// when not "v"; null without pos_state), view, vbox (null when missing or out of step with pos_state)
// per track frame (index = frame - f0): 1 inside a broadcast stall's cut, else 0
export function cutMask(cuts, f0, status) {
  const k = new Uint8Array((status || "").length);
  for (const [a, b] of cuts) for (let f = Math.max(a, f0); f < b && f - f0 < k.length; f++) k[f - f0] = 1;
  return k;
}
export function posFields(t, skip = null) {
  const st = t.status || "";
  const pos = typeof t.pos_state === "string" && t.pos_state.length === st.length ? t.pos_state : null;
  const src = pos || st;
  let vIdx = null, view = null, vbox = null;
  if (pos) {
    vIdx = new Int32Array(pos.length).fill(-1);
    let k = 0;
    for (let i = 0; i < pos.length; i++) if (pos[i] === "v") vIdx[i] = k++;
    view = typeof t.pos_view === "string" && t.pos_view.length === k ? t.pos_view : null;
    vbox = Array.isArray(t.pos_vbox) && t.pos_vbox.length === k ? t.pos_vbox : null;
  }
  return { pos, seenSrc: src, cDepth: coastDepth(src, skip), cRun: coastRunLength(src, skip), vIdx, view, vbox };
}
// THE one answer to "what state is this robot in at this frame", for the maps, the video overlay, the timeline and the
// robot rows: "d" detected in the field view | "v" seen only in an alliance camera | "c" estimated (a gap of at most
// a second) | "n" not seen (a gap over a second) | null no track
export function stateAt(m, s, f) {
  const t = m.tracks[s], i = f - m.f0;
  if (!t || i < 0 || i >= t.status.length) return null;
  const c = (t.seenSrc || t.status)[i];
  if (c === "d" || c === "v") return c;
  if (c !== "c") return null;
  return t.cRun[i] > m.notSeenN ? "n" : "c";
}
export const VIEW_TEXT = "seen in alliance camera";
export const VIEW_NAME = { r: "red", b: "blue" };
// the robot-row word for a track point (trackAt): "detected" | "seen in alliance camera" | "estimated"; long = the
// detail panel's wording ("estimated (not detected)", the camera's alliance)
export function seenWord(t, long = false) {
  if (!t) return "";
  if (t.inView) return long && t.view ? `${VIEW_TEXT} (${VIEW_NAME[t.view]})` : VIEW_TEXT;
  return t.coasted ? (long ? "estimated (not detected)" : "estimated") : "detected";
}

// ---- not seen (display rule of 19 Dec 2026, the same in the 3D view and the comparison overlay script):
// a robot is NOT SEEN for the WHOLE of any unbroken run of status "c" (position estimated) that is longer than
// round(NOT_SEEN_S * fps) frames (30 at 30 fps). A run of that length or shorter stays "estimated" (hollow marker,
// dashed), exactly as before. Needs only status, so it applies to every match. Display only: the data, exports and
// statistics are unchanged (the statistics still count the estimated positions).
// Page: nothing on the video for that robot from the first frame of the gap; on the 2D and Auto maps a faint hollow
// marker held at the last seen position (the last "d" frame before the gap) whose trail does not grow; speed and
// zone readouts show a dash. Same rule in Python: render.not_seen_mask.
export const NOT_SEEN_S = 1.0;
export const notSeenFrames = (fps) => Math.round(NOT_SEEN_S * (fps || 30));
// per frame: how many frames into its current unbroken run of "c" (1 on the first estimated frame, 0 when not "c").
// skip (cutMask): frames of a broadcast stall's cut add nothing (they are not match time)
export function coastDepth(status, skip = null) {
  const str = status || "", k = new Int32Array(str.length);
  let r = 0;
  for (let i = 0; i < str.length; i++) { r = str[i] === "c" ? r + (skip && skip[i] ? 0 : 1) : 0; k[i] = r; }
  return k;
}
// per frame: the length of the whole unbroken run of "c" the frame is in (0 when not "c"); skip as coastDepth
export function coastRunLength(status, skip = null) {
  const str = status || "", L = new Int32Array(str.length);
  for (let i = 0; i < str.length;) {
    if (str[i] !== "c") { i++; continue; }
    let j = i, len = 0; while (j < str.length && str[j] === "c") { if (!(skip && skip[j])) len++; j++; }
    L.fill(len, i, j); i = j;
  }
  return L;
}
// per frame: 1 where not seen, else 0
export function notSeenMask(status, fps) {
  const L = coastRunLength(status), N = notSeenFrames(fps), out = new Uint8Array(L.length);
  for (let i = 0; i < L.length; i++) out[i] = L[i] > N ? 1 : 0;
  return out;
}
// slot s at frame f: null when seen (detected, in an estimated gap of at most a second, or no track), else
// { secs: seconds since it was last detected, lastFrame, last: { x, y, u, v } at the last "d" frame before the gap,
// or null when the gap starts the track }
export function notSeenAt(m, s, f) {
  const t = m.tracks[s], i = f - m.f0;
  if (!t || !t.cRun || i < 0 || i >= t.cRun.length) return null;
  if (!(t.cRun[i] > m.notSeenN)) return null;
  const k = t.cDepth[i], src = t.seenSrc || t.status;
  let j = i; while (j >= 0 && src[j] === "c") j--;   // the last "d" (or "v") frame before the gap; not i - k: a stall's cut inside the gap is not in k
  const last = j >= 0 && (src[j] === "d" || src[j] === "v") ? { x: t.x[j], y: t.y[j], u: t.u[j], v: t.v[j] } : null;
  return { secs: k / m.fps, lastFrame: j + m.f0, last };
}
// "not seen 4 s" (whole seconds since the last detection; "<1 s" in the first second)
export const notSeenText = (ns) => { const k = Math.floor(ns.secs + 1e-9); return `not seen ${k < 1 ? "<1" : k} s`; };
// share of the match (match_start .. match_end, else the whole track) in which slot s was seen: detected, or in an
// estimated gap of at most a second. No track counts as not seen. null without a track window
export function seenShare(m, s) {
  const t = m.tracks[s], ev = m.meta.events || {};
  if (!t || !t.cRun) return null;
  const a = Number.isFinite(ev.match_start) ? ev.match_start : m.f0, b = Number.isFinite(ev.match_end) ? ev.match_end : m.f0 + t.cDepth.length;
  if (!(b > a)) return null;
  const cache = m.seenCache || (m.seenCache = {});
  if (s in cache) return cache[s];
  let seen = 0, cut = 0;
  const src = t.seenSrc || t.status, K = m.cutMask;
  for (let f = a; f < b; f++) {
    const i = f - m.f0;
    if (K && i >= 0 && i < K.length && K[i]) { cut++; continue; }   // a broadcast stall's cut: not match time
    if (i < 0 || i >= t.cDepth.length) continue;
    const st = src[i]; if (st === "d" || st === "v" || (st === "c" && t.cRun[i] <= m.notSeenN)) seen++;
  }
  return (cache[s] = seen / (b - a - cut));
}
// ---- how sure the name is, frame by frame (experiment 71, identity_certainty.py; export fields frames.json
// tracks[slot].id_state / id_cert / id_ok and meta.identity_certainty). Graded by software from the evidence it has:
// bumper numbers it read and the visual matcher's answers. Nobody checked these grades by hand.
//   C confirmed  two or more bumper reads, a bumper read the visual match agrees with, or a strong visual match, on
//                an unbroken stretch of track
//   P probable   one bumper read, a weak visual match, the last robot left (both partners confirmed), the vote fill,
//                or carried from the start with no evidence
//   U unknown    carried through a risky join (a partner within 6.6 ft, or a gap of 0.5 s or more) with no evidence
//                since, evidence for another team, or a vote fill with no vote
// Rules 2 (experiment 87) also count weaker bumper crops as votes: one read plus votes is C, votes alone P, and a vote
// fill or a carried name with no support on the stretch is U. Such exports name the grade of every class themselves
// (meta.identity_certainty.class_state); the table below is for exports without it.
// The page shows the team number for C and P (P drawn lighter) and the slot label (R1 ... B3) for U. Matches exported
// without these fields have m.tracks[s].name === null and are drawn exactly as before.
export const NAME_CLASS_STATE = { a: "C", b: "C", c: "C", h: "P", d: "P", w: "P", v: "P", e: "P", f: "U", g: "U", z: "U" };
export const NAME_SMOOTH_S = 0.5;   // a state shorter than this between two others is shown as its neighbour's
// Display smoothing only (the data are never changed): a run of one state shorter than minRun frames with another
// state on both sides takes a neighbour's state, so labels do not flicker. Equal neighbours: theirs. Different
// neighbours: the one nearer in certainty (C - P - U), on a tie the less certain one. Shortest runs first, the first
// one on a tie, until none is left. Runs next to "-" (no track or no name) stay. Same rule as render.smooth_states.
const NAME_RANK = { C: 0, P: 1, U: 2 };
export function smoothStates(str, minRun) {
  if (!str || !(minRun > 1)) return str || "";
  let rs = [];
  for (let i = 0; i < str.length;) { let j = i; while (j < str.length && str[j] === str[i]) j++; rs.push([str[i], j - i]); i = j; }
  for (;;) {
    let best = -1;
    for (let k = 1; k < rs.length - 1; k++) {
      const [c, n] = rs[k];
      if (n >= minRun || !(c in NAME_RANK) || !(rs[k - 1][0] in NAME_RANK) || !(rs[k + 1][0] in NAME_RANK)) continue;
      if (best < 0 || n < rs[best][1]) best = k;
    }
    if (best < 0) break;
    const c = rs[best][0], a = rs[best - 1][0], b = rs[best + 1][0];
    const da = Math.abs(NAME_RANK[a] - NAME_RANK[c]), db = Math.abs(NAME_RANK[b] - NAME_RANK[c]);
    rs[best][0] = a === b ? a : da < db ? a : db < da ? b : NAME_RANK[a] > NAME_RANK[b] ? a : b;
    const out = [];
    for (const r of rs) { if (out.length && out[out.length - 1][0] === r[0]) out[out.length - 1][1] += r[1]; else out.push([r[0], r[1]]); }
    rs = out;
  }
  return rs.map(([c, n]) => c.repeat(n)).join("");
}
// the name state shown for slot s at frame f: "C" | "P" | "U", or null (no certainty fields, no track or no name)
export function nameAt(m, s, f) {
  const nm = m.tracks[s] && m.tracks[s].name;
  if (!nm) return null;
  const c = nm[f - m.f0];
  return c === "C" || c === "P" || c === "U" ? c : null;
}
// the moving label of slot s at frame f: { text, name }. name null: as before (team, else the slot). "U": the slot
// label, never the team number
export function moveLabel(m, s, f) {
  const name = nameAt(m, s, f);
  return { text: name === "U" ? s : teamShort(m.meta, s), name };
}
// per robot: seconds of named time confirmed / probable / unknown (meta.identity_certainty.robots[s].by_class_s), or
// null when the export has none
export function nameShares(meta, s) {
  const r = meta && meta.identity_certainty && meta.identity_certainty.robots && meta.identity_certainty.robots[s];
  if (!r || !(r.named_s > 0)) return null;
  const sec = { C: 0, P: 0, U: 0 }, of = meta.identity_certainty.class_state || NAME_CLASS_STATE;
  for (const [k, v] of Object.entries(r.by_class_s || {})) if (sec[of[k]] !== undefined && Number.isFinite(v)) sec[of[k]] += v;
  const tot = sec.C + sec.P + sec.U;
  if (!(tot > 0)) return null;
  return { named: r.named_s, C: sec.C, P: sec.P, U: sec.U, pc: sec.C / tot, pp: sec.P / tot, pu: sec.U / tot };
}
// Scoring and passing by frame, without the robots whose numbers are left out (may not have played, or stood hidden all
// match): what such a track picked up belongs to other robots, so no view shows it.
export const shootingKept = (shooting, meta) => (shooting ? Object.fromEntries(Object.entries(shooting).filter(([s]) => !isDoubtful(meta, s))) : null);
export function shootingAt(m, s, f) {
  return !!(m.shooting && m.shooting[s] && m.shooting[s].charCodeAt(f) === 49);
}
// "score", "pass" or null (cannot be told) for one launch of a robot. The owner's rule: scores come only from the alliance
// zone (up to the neutral-side face of the hub and 0.4 m past it, as in shots.py on_own_side). From further out it is a pass
// when the software saw one, when it flew at the own hub, or when it went at least 10 ft toward the robot's own wall.
const FIELD_M = 16.541, OWN_SIDE_M = 5.63, OWN_ZONE_M = 4.43, PASS_M = 3.048;
export function launchKind(l) {
  const from = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : l.alliance === "red" ? FIELD_M - v : v); // metres from its own wall
  const a = from(l.launch_x), b = from(l.land_x);
  if (a === null) return l.target === "own_hub" ? "score" : l.target === "pass" ? "pass" : null;
  if (a <= OWN_ZONE_M) return "score";
  if (a <= OWN_SIDE_M) return l.target === "own_hub" ? "score" : l.target === "pass" ? "pass" : null;
  return l.target === "pass" || l.target === "own_hub" || (b !== null && a - b >= PASS_M) ? "pass" : null;
}
// THE RULE for a stretch in which a robot sent fuel off: passing when it holds more passes than scores, else scoring (a tie, or nothing that can be told, too)
export const mostlyPasses = (kinds) => kinds.reduce((d, k) => d + (k === "pass" ? 1 : k === "score" ? -1 : 0), 0) > 0;
// what the robot does with its fuel at frame f: "scoring", "passing" or null
export function fuelActionAt(m, s, f) {
  if (!shootingAt(m, s, f)) return null;
  return m.passRuns[s].some(([a, b]) => f >= a && f < b) ? "passing" : "scoring";
}
export function fuelAt(m, s, f) {
  if (!m.fuel || f < 0 || f >= m.n) return null;
  const e = m.fuel[s].est[f];
  return e < 0 ? null : { est: e, low: m.fuel[s].low[f], high: m.fuel[s].high[f] };
}
export function ovAt(m, f) {
  const o = {};
  for (const k of Object.keys(m.ov)) o[k] = m.ov[k][f];
  return o;
}

// ---- display units: the exported data are in metres and m/s; people read feet and ft/s (the only conversion)
export const FT_PER_M = 1 / 0.3048;
export const toFt = (m) => (m === null || m === undefined || !Number.isFinite(+m) ? NaN : +m * FT_PER_M);
// number only (for tiles that print the unit separately) / with the unit
export function ftNum(m, d = 0) { const v = toFt(m); return Number.isFinite(v) ? v.toFixed(d) : "–"; }
export function fmtFt(m, d = 0) { const v = toFt(m); return Number.isFinite(v) ? `${v.toFixed(d)} ft` : "–"; }
export function fmtFtps(mps, d = 1) { const v = toFt(mps); return Number.isFinite(v) ? `${v.toFixed(d)} ft/s` : "–"; }

// ---- formatting
// The broadcast numbers the parts of teleop 1 to 6; the game manual, The Blue Alliance and FIRST call them the transition, shifts
// 1 to 4 and the end game. The page uses those names everywhere, so that "Shift 2" is one thing.
const SHIFT_NAME = ["Transition", "Shift 1", "Shift 2", "Shift 3", "Shift 4", "End game"];
export const shiftName = (n, of = 6) => (of === 6 && SHIFT_NAME[n - 1]) || `Shift ${n}/${of}`;
export function fmtClock(s) {
  if (s === null || s === undefined || !Number.isFinite(s)) return "-:--";
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
export function fmtVideoTime(sec) {
  if (!Number.isFinite(sec)) return "-:--.-";
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}
export function teamLabel(meta, s) {
  const r = meta.robots[s];
  return r && r.team ? r.team : s;
}
// How sure the slot's team is (export fields robots[s].team / identity_method, meta.identity_check):
//   hand        read from the bumper in the video and entered by hand (bumper_read) or set by hand (override)
//   auto        read automatically from the bumper, alliance not flagged for a check
//   unconfirmed named by elimination / vote fill, or its alliance is flagged for a check
//   unknown     no team for this slot (the slot label is shown)
// The page shows the team number alone in every label. "auto" and "unconfirmed" get the same small grey "A" mark
// in headings and tables; its tooltip says how the team was named. No "?" is shown anywhere.
// Matches exported with the per-frame name certainty (nameAt / moveLabel above) add to this, on the moving labels
// only: a probable name is drawn lighter, an unknown one shows the slot label instead of the number.
const METHOD_TEXT = {
  bumper_read: "read from the bumper in the video and entered by hand", override: "set by hand",
  auto_read: "read automatically from the bumper number",
  elimination: "not read: the remaining team after the other two robots of the alliance were identified",
  fill: "not read: guessed from automatic bumper reads along the track (vote fill)",
};
// A slot whose team did not play this match (export robots[s].absent, set by the tracker's no-show rule): the team is
// scheduled but was not on the field. It has no track, launches, fuel share or stats; the page says "did not play".
export function isAbsent(meta, s) {
  const r = meta && meta.robots && meta.robots[s];
  return !!(r && r.absent);
}
export const DNP_TEXT = "did not play this match: scheduled, but not on the field";
// why a team did not play: { note: one short sentence for the page (export absent_note), basis: "rule" | "rule_dq" |
// "checked_list" (absent_basis), detail: the long rule sentence with shares and percentages, for a tooltip or a
// <details> only (absent_reason without its "no_show: " prefix) }
export function absentWhy(meta, s) {
  const r = (meta && meta.robots && meta.robots[s]) || {};
  return {
    note: r.absent_note || `Not on the field: the software saw only two ${r.alliance || ""} robots.`.replace("  ", " "),
    basis: r.absent_basis || "",
    detail: String(r.absent_reason || "").replace(/^no_show:\s*/, ""),
  };
}
// A slot whose team may not have played (export robots[s].doubtful, the tracker's possible_no_show flag): the
// software saw two robots of that colour nearly all match and never read this team's number. Its track is kept and
// drawn dashed, but its numbers are left out of the export (tables, fuel, averages, rankings); the page says
// "may not have played". It is not "did not play": nobody has settled it.
export function isDoubtful(meta, s) {
  const r = meta && meta.robots && meta.robots[s];
  return !!(r && r.doubtful && !r.absent);
}
export const DOUBT_TEXT = "may not have played";
// Left out like these, but known to have been there: a check of the video found it hidden all match. The export says so in a
// field of its own (robots[s].hidden); files from before 24 December 2026 say it only in the note's first words
export const isHidden = (r) => !!r && r.doubtful === true && (r.hidden === true || /^On the field\b/.test(r.doubt_note || ""));
export const HIDDEN_TEXT = "on the field, but out of sight";
// one that fell over in full view (2026txcmp2_qm66, 2714), or that the software mostly did not recognise there (2026paca_qm7, 4027), is
// left out in the same way: its note says so. So are two partners of whom one scored right behind the other (2026nyli2_qm15, 569 and 5736),
// and one whose fuel in autonomous could mostly not be counted for it (2026casnv_qm16, 254)
const hiddenText = (r) => (/\btipped over\b/i.test(r.doubt_note || "") ? "on the field, but tipped over" :
  /\bmostly not recognised\b/i.test(r.doubt_note || "") ? "on the field, but mostly not recognised" :
  /\bcannot be (told apart|shared between)\b/i.test(r.doubt_note || "") ? "on the field, but its fuel cannot be told from a partner's" :
  /\bscoring attempts could not be counted for it\b/i.test(r.doubt_note || "") ? "on the field, but its scoring attempts could not be counted" :
  /\bcould not be counted for it\b/i.test(r.doubt_note || "") ? "on the field, but part of its auto fuel could not be counted" : HIDDEN_TEXT);
// the same as the start of a sentence about the team; the note follows it
export const hiddenSay = (r) => (hiddenText(r) === HIDDEN_TEXT ? "was hidden from the camera." : `was ${hiddenText(r)}.`);
// Where no camera shows an alliance's human player's throws, or only part of them: the sentence for each such alliance, else "". The match's own
// fields come first (human_throws_not_shown, human_throws_partly_shown); older exports have it in index.json, as a list per match and the sentence once in its notes
export function throwsNote(meta, index = indexCache) {
  const own = { ...meta.human_throws_partly_shown, ...meta.human_throws_not_shown }, list = ((index && index.matches || []).find((m) => m.id === meta.id) || {}).human_throws_not_shown || [], say = index && index.notes && index.notes.human_throws_not_shown;
  const [red, blue] = ["red", "blue"].map((a) => own[a] || (list.includes(a) && typeof say === "string" ? say.replaceAll("{alliance}", a) : "")).map((t) => (typeof t === "string" ? t : ""));
  // the same for both alliances is said once, without the colours
  const both = (t, a) => t.replace(`the ${a} human player's`, "either human player's").replace(new RegExp(`\\b${a} `, "g"), "");
  return red && both(red, "red") === both(blue, "blue") ? both(red, "red") : [red, blue].filter(Boolean).join(" ");
}
export const doubtText = (r) => (isHidden(r) ? hiddenText(r) : DOUBT_TEXT);
// The same in a few words, for a table or a card. Where a whole alliance is marked, one robot was missing and the software cannot
// tell which: said once, on the first of the three (alone: a card on its own, said on each)
export function doubtShort(meta, s, alone = false) {
  if (isHidden(meta.robots[s])) return `O${hiddenText(meta.robots[s]).slice(1)}: numbers left out`;
  const three = SLOTS.filter((x) => x[0] === s[0] && isDoubtful(meta, x));
  if (three.length < 3) return "May not have played: numbers left out";
  return alone || s === three[0] ? "One of these three may not have played" : "Numbers left out";
}
export function doubtWhy(meta, s) {
  const r = (meta && meta.robots && meta.robots[s]) || {};
  return {
    note: r.doubt_note || `May not have played: the software rarely saw three ${r.alliance || ""} robots together. Its numbers are left out until the video is checked.`.replace("  ", " "),
    detail: String(r.doubt_reason || "").replace(/^possible_no_show:\s*/, ""),
  };
}
export function identityOf(meta, s) {
  const r = meta.robots[s] || {}, al = r.alliance, method = r.identity_method || (r.team ? "bumper_read" : "unassigned");
  if (r.absent) {
    const w = absentWhy(meta, s);
    return { team: r.team || null, level: "absent", text: `Team ${r.team || s} did not play this match. ${w.note}`,
             detail: w.detail, flagged: false, absent: true };
  }
  if (r.doubtful) {
    const w = doubtWhy(meta, s);
    return { team: r.team || null, level: "doubt", text: `${r.team ? `Team ${r.team}` : s} ${isHidden(r) ? hiddenSay(r) : "may not have played this match."} ${w.note}`,
             detail: w.detail, flagged: true, doubt: doubtText(r) };
  }
  if (!r.team) return { team: null, level: "unknown", text: "team unknown: no bumper read attributable to this robot" };
  const chk = meta.identity_check && al && meta.identity_check[al];
  const flagged = !!(chk && chk.needs_check);
  let level = method === "bumper_read" || method === "override" ? "hand" : method === "auto_read" ? "auto" : "unconfirmed";
  if (flagged && level === "auto") level = "unconfirmed";
  let text = `Team ${r.team}: ${METHOD_TEXT[method] || method}`;
  if (Number.isFinite(r.identity_reads)) text += `; ${r.identity_reads} confident read${r.identity_reads === 1 ? "" : "s"} on this robot`;
  if (flagged) text += `. The ${al} alliance is flagged for a check (${chk.reasons.join("; ")})`;
  return { team: r.team, level, text, flagged };
}
// canvas / plain-text label: the team, else the slot
export function teamShort(meta, s) {
  const i = identityOf(meta, s);
  return i.team ? `${i.team}` : s;
}
// plain text for tooltips and legends: "1114", "R1 (team unknown)"
export function teamText(meta, s) {
  const i = identityOf(meta, s);
  if (i.absent) return `${i.team || s} (did not play)`;
  if (i.doubt) return `${i.team || s} (${i.doubt})`;
  return i.team ? `${i.team}` : `${s} (team unknown)`;
}
// small HTML mark after a team number that was not entered by hand: a grey "A"; its tooltip says how it was named
export function idMark(meta, s) {
  const i = identityOf(meta, s);
  if (i.absent) return ` <span class="dnp" title="${esc(i.text + (i.detail ? `\n\nDetail: ${i.detail}` : ""))}">did not play</span>`;
  if (i.doubt) return ` <span class="maybe" title="${esc(i.text + (i.detail ? `\n\nDetail: ${i.detail}` : ""))}">${i.doubt}</span>`;
  if (i.level === "auto" || i.level === "unconfirmed") return `<span class="idmark auto" title="${esc(i.text)}">A</span>`;
  return "";
}
// HTML for a team heading: link + mark, or the slot styled as "team unknown"; link(team) builds the team link
export function teamHtml(meta, s, link) {
  const i = identityOf(meta, s);
  if (!i.team) return `<span class="team-unknown" title="${esc(i.text)}">${esc(s)} <small>team unknown</small></span>${i.doubt ? idMark(meta, s) : ""}`;
  return `${link(i.team)}${idMark(meta, s)}`;
}
export function scoutRow(meta, s) {
  const rows = (meta.tables && meta.tables.scouting_summary) || [];
  return rows.find((r) => r.slot === s) || null;
}
// How a match's fuel ranges and grades were made (export key meta.fuel_method, present only for matches processed
// since 14 Dec 2026). range: the low and high say how far the split could move given the shots the software saw
// (before: the spread over the pipeline's alternative assumptions). grade: the letter follows the width of that range
// (before: it followed the old spread). Matches without the key keep the old wording everywhere.
export function fuelMethod(meta) {
  const m = (meta && meta.fuel_method) || {};
  return { range: !!m.range, grade: !!m.grade };
}
export function summaryRow(meta, s) {
  const rows = (meta.tables && meta.tables.robot_summary) || [];
  return rows.find((r) => r.slot === s) || null;
}
export function fuelRows(meta, s) {
  const rows = (meta.tables && meta.tables.robot_fuel) || [];
  return rows.filter((r) => r.slot === s);
}
// a robot's scoring attempts in a match (fuel sent at its own hub, in or not): { n, lo, hi, few }, or null where they were not counted
// (matches from before 23 Dec 2026, or a camera view that could not be read). few: far fewer were seen than it scored, so n is a floor
export function attemptsOf(meta, s) {
  const r = ((meta.tables && meta.tables.robot_launches) || []).find((x) => x.slot === s && x.period === "total");
  return !r || r.source === "none" || !Number.isFinite(r.shots) ? null : { n: r.shots, lo: r.shots_low, hi: r.shots_high, few: !!r.attempts_low };
}
// Passes are counted much too low for many robots (22 Dec 2026: 0 on the site against about 146 counted from the video). Until
// the matches are counted again they are never highlighted, sorted or ranked, and this stands where they are shown.
export const PASS_NOTE = "Passes are undercounted for now; a better counter is coming.";
// a zone as the pages name it, seen from the robot's own side: "Own zone", "Middle" (the neutral zone and the hub lines), "Opponents' zone"
export function zoneWord(zone, alliance) {
  if (!zone || zone === "outside") return "";
  const m = /^(red|blue)_alliance_zone$/.exec(zone);
  return !m ? "Middle" : m[1] === alliance ? "Own zone" : "Opponents\u2019 zone";
}
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
