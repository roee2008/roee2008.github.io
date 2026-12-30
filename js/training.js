// "Training data: robot photos" (/training[/<event>]): the robot photo library, shown so people can check it.
// Reached only from the small link in the footer; not in the top bar.
// Data (written by src/frc_vision_scout/dashboard_library.py, never by hand): data/library/index.json (asked for with
// ?v=<version> from index.json "library"), one data/library/<event>.json per event (?v= from library/index.json) and
// the JPEGs data/library/<event>/<team>/<match>_f<frame>.jpg (?v=<hash of the file>). Metres in the data, feet here.
// Review marks (looks right / wrong robot / unclear) stay in this browser (localStorage, every access guarded); the
// page never sends them anywhere. "Copy" / "Download" produce a small CSV: file,event,team,mark,marked_at.
// "All look right" beside a team marks that team's photos shown here that have no mark yet; marks already set stay.
import { loadJSON, esc, fmtFt, fmtFtps, fmtVideoTime } from "./data.js";
import { teamLink, nickname, TBA } from "./tba.js";
import { go } from "./route.js";

const $ = (id) => document.getElementById(id);
const STORE_KEY = "frc.training.review.v1";
const MARKS = { ok: "Looks right", wrong: "Wrong robot", unclear: "Unclear" };
const MARK_CSV = { ok: "looks_right", wrong: "wrong_robot", unclear: "unclear" };
const SOURCE_TEXT = { reader: "Chosen by the software's bumper reads", vision_check: "Read by a vision model" };
// photo status -> [label, class]; "approved" by a Claude agent (never by a person), with the rule it used
function statusOf(p) {
  if (p.status === "approved") {
    if (p.rule === "number_visible") return ["Approved by a Claude agent: number visible", "ap"];
    if (p.rule === "matches_photo") return ["Approved by a Claude agent: matches an approved photo", "ap"];
    return ["Approved by a Claude agent", "ap"];
  }
  if (p.status === "rejected") return ["Rejected", "rj"];
  return ["Not checked yet", "un"];
}
// the check's note as shown: a plain sentence per approval rule; any other note without internal names (experiment
// and step names in brackets). The data keep the full note (library <event>.json "note").
function noteText(p) {
  if (p.status === "approved" && p.rule === "number_visible") return "Bumper number read as this team by a Claude agent.";
  if (p.status === "approved" && p.rule === "matches_photo") return "Number not clearly legible; matched by a Claude agent to an approved photo of this team.";
  const n = String(p.note || "").replace(/\s*\((?:[^()]*\b)?experiment\b[^()]*\)/gi, "").replace(/\s+in experiment\b[^;.,]*/gi, "")
    .replace(/;\s*the same frame is in library v\d+ twice[^;.]*/gi, "").replace(/\s*\([^()]*\bnotsure\b[^()]*\)/gi, "").trim();
  return n ? n[0].toUpperCase() + n.slice(1) + (/[.!?]$/.test(n) ? "" : ".") : "";
}
const STATUS_FILTERS = [
  ["all", "All photos"], ["approved", "Approved by a Claude agent (any rule)"], ["number_visible", "Approved: number visible"],
  ["matches_photo", "Approved: matches an approved photo"], ["unchecked", "Not checked yet"], ["rejected", "Rejected"],
];
const MARK_FILTERS = [["all", "Any"], ["none", "Not marked by me"], ["ok", MARKS.ok], ["wrong", MARKS.wrong], ["unclear", MARKS.unclear], ["any", "Marked by me"]];

// ------------------------------------------------------------------ marks kept in this browser only
class Marks {
  constructor() {
    this.ok = true; this.m = {};
    try {
      const s = window.localStorage.getItem(STORE_KEY);
      const o = s ? JSON.parse(s) : {};
      if (o && typeof o === "object" && !Array.isArray(o)) this.m = o;
    } catch { this.ok = false; }
  }
  get(file) { const r = this.m[file]; return r && MARKS[r.mark] ? r : null; }
  set(file, mark, team, event) {
    if (mark) this.m[file] = { mark, team, event, at: new Date().toISOString() }; else delete this.m[file];
    this.save();
  }
  clear() { this.m = {}; this.save(); }
  save() { try { window.localStorage.setItem(STORE_KEY, JSON.stringify(this.m)); this.ok = true; } catch { this.ok = false; } }
  list() { return Object.entries(this.m).filter(([, r]) => r && MARKS[r.mark]).sort((a, b) => a[0].localeCompare(b[0])); }
  counts() { const c = { ok: 0, wrong: 0, unclear: 0 }; for (const [, r] of this.list()) c[r.mark]++; return c; }
  csv() {
    const q = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
    return ["file,event,team,mark,marked_at", ...this.list().map(([f, r]) => [f, r.event, r.team, MARK_CSV[r.mark], r.at].map(q).join(","))].join("\n") + "\n";
  }
}

export class TrainingView {
  constructor(app) {
    this.app = app; this.lib = null; this.libErr = null; this.events = new Map();
    this.ek = null; this.q = ""; this.status = "all"; this.mine = "all"; this.source = "all";
    this.marks = new Marks();
  }

  async loadLibrary() {
    if (this.lib || this.libErr) return;
    const ent = this.app.index.library;
    try { this.lib = await loadJSON(`/data/${ent && ent.file ? ent.file : "library/index.json"}`, ent && ent.version); }
    catch (e) { this.libErr = e; }
  }
  async loadEvent(ek) {
    const e = this.lib.events[ek];
    if (!this.events.has(ek)) {
      const p = loadJSON(`/data/library/${encodeURIComponent(e.file)}`, e.version);
      this.events.set(ek, p);
      p.catch(() => this.events.delete(ek));
    }
    return this.events.get(ek);
  }

  evName(ek) {
    const e = (this.app.index.events || {})[ek] || {};
    const t = TBA.events[ek] && TBA.events[ek].event;
    return e.short_name || (t && t.short_name) || ek;
  }

  async show(ek) {
    const el = $("view-training"), turn = this.app.turn;
    await this.loadLibrary();
    if (this.app.turn !== turn) return; // the visitor moved on while it loaded
    if (!this.lib) {
      el.innerHTML = `${this.head()}<p class="note">The photo library has not been published on this copy of the site yet.</p>`;
      return;
    }
    const keys = Object.keys(this.lib.events).sort((a, b) => this.evName(a).localeCompare(this.evName(b)));
    if (!ek || !this.lib.events[ek]) {
      const first = keys.find((k) => this.lib.events[k].photos > 0) || keys[0];
      if (!first) { el.innerHTML = `${this.head()}<p class="note">The library is empty.</p>`; return; }
      go(`/training/${encodeURIComponent(first)}`, { replace: true });
      return;
    }
    this.ek = ek; this.doc = null; // until this event's photos are here, no filter may draw the last one's
    const L = this.lib, c = L.counts || {};
    const sources = Object.keys(L.source || {});
    el.innerHTML = `${this.head()}
      ${this.intro(c)}
      <h2>Per event</h2>
      <div class="table-wrap">${this.eventTable(keys)}</div>
      <div class="lib-ctl" role="search">
        <label class="sel">Event <select id="libEvent">${keys.map((k) => `<option value="${esc(k)}"${k === ek ? " selected" : ""}>${esc(this.evName(k))} (${L.events[k].photos})</option>`).join("")}</select></label>
        <label class="filter lib-q"><span class="sr">Find a team</span><input type="search" id="libQ" placeholder="Team number or name" autocomplete="off" value="${esc(this.q)}"></label>
        <label class="sel">Status <select id="libStatus">${STATUS_FILTERS.map(([v, t]) => `<option value="${v}"${v === this.status ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
        <label class="sel">My marks <select id="libMine">${MARK_FILTERS.map(([v, t]) => `<option value="${v}"${v === this.mine ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
        ${sources.length > 1 ? `<label class="sel">Source <select id="libSource"><option value="all">Any</option>${sources.map((s) => `<option value="${esc(s)}"${s === this.source ? " selected" : ""}>${esc(SOURCE_TEXT[s] || s)}</option>`).join("")}</select></label>` : ""}
      </div>
      <div class="lib-review" id="libReview" aria-live="polite"></div>
      <p class="lib-sum" id="libSum"></p>
      <div id="libTeams"><p class="dim">Loading photos…</p></div>`;
    $("libEvent").onchange = (e) => { go(`/training/${encodeURIComponent(e.target.value)}`); };
    let t = 0;
    $("libQ").oninput = (e) => { clearTimeout(t); t = setTimeout(() => { this.q = e.target.value.trim(); this.draw(); }, 120); };
    $("libStatus").onchange = (e) => { this.status = e.target.value; this.draw(); };
    $("libMine").onchange = (e) => { this.mine = e.target.value; this.draw(); };
    if ($("libSource")) $("libSource").onchange = (e) => { this.source = e.target.value; this.draw(); };
    this.drawReviewBar();
    const box = $("libTeams");
    box.onclick = (e) => this.onClick(e);
    // a photo that is not on this copy of the site (the hosted copy may publish the JSON only): say so in its place
    box.addEventListener("error", (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.failed) return;
      img.dataset.failed = "1";
      const d = document.createElement("div");
      d.className = "lib-noimg"; d.textContent = "Photo file not available here";
      img.replaceWith(d);
    }, true);
    let doc;
    try {
      doc = await this.loadEvent(ek);
    } catch (e) {
      if (this.app.turn === turn) box.innerHTML = `<p class="error">Could not load this event's photos (${esc(e.message)}).</p>`;
      return;
    }
    if (this.app.turn !== turn) return; // a slow file of an event already left must not replace the one now shown
    this.doc = doc;
    this.byFile = new Map();
    for (const t of this.doc.teams) for (const p of t.photos) this.byFile.set(p.file, { p, team: t.team });
    this.draw();
  }

  head() {
    return `<div class="page-head"><h1>Training data: robot photos</h1>
      <p class="dim">Reference photos of each team's robot, used to check which robot is which. Shown here so anyone can review them.</p></div>`;
  }

  intro(c) {
    const ex = c.excluded || 0;
    return `<div class="note lib-intro">
      <p><b>What it is for.</b> When the tracker may have swapped two robots in a match, a vision model compares the
        robots it sees with these photos to tell which team is which. So every photo has to show the team it is filed under.</p>
      <p><b>How the photos were chosen.</b> By the software's bumper reads, with nobody picking them by hand: a photo was
        taken only where the software read the team's bumper number with a wide margin, the robot was detected and moving
        slower than 3.3 ft/s (1 m/s), and no other robot was within 6.6 ft (2 m). Up to 12 per team at each event, spread
        over its matches and both bumper colours, sharpest first.${ex ? ` ${ex} photo${ex === 1 ? "" : "s"} that showed no clear robot (most had a person standing in front of it; a few were blurred or behind the hub) ${ex === 1 ? "was" : "were"} left out after a look by a Claude agent.` : ""}</p>
      <p><b>Checks.</b> A Claude agent may approve a photo when the bumper number is clearly visible, or when it very
        clearly matches another approved photo of the same robot. <b>No photo has been approved by a person.</b>
        You can review them below: your marks stay in this browser until you copy or download them.</p></div>`;
  }

  eventTable(keys) {
    const L = this.lib;
    const ap = (s) => Object.entries(s || {}).filter(([k]) => k.startsWith("approved")).reduce((a, [, v]) => a + v, 0);
    const rows = keys.map((k) => {
      const e = L.events[k], s = e.status || {};
      return `<tr${k === this.ek ? ' class="on"' : ""}><td class="ev"><a href="/training/${encodeURIComponent(k)}">${esc(this.evName(k))}</a></td>
        <td>${e.photos}</td><td>${e.teams_4plus}</td><td>${e.teams_1_3}</td><td>${e.teams_0}</td>
        <td>${ap(s)}</td><td>${s.unchecked || 0}</td><td>${s.rejected || 0}</td></tr>`;
    }).join("");
    const c = L.counts || {};
    return `<table class="lib-evt"><thead><tr><th>Event</th><th>Photos</th><th title="teams with 4 or more photos">Teams 4+</th>
      <th title="teams with 1 to 3 photos">1 to 3</th><th title="teams with no photo">None</th><th title="approved by a Claude agent">Approved</th>
      <th>Not checked</th><th>Rejected</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td>All</td><td>${c.photos ?? "–"}</td><td colspan="2"></td><td>${c.teams_0 ?? "–"}</td><td>${ap(L.status)}</td>
      <td>${(L.status || {}).unchecked || 0}</td><td>${(L.status || {}).rejected || 0}</td></tr></tfoot></table>`;
  }

  // ---------------------------------------------------------------- filters and the photo grid
  teamMatch() {
    const q = this.q.toLowerCase();
    if (!q) return () => true;
    return (t) => (/^\d+$/.test(q) ? t.startsWith(q) : nickname(t, this.ek).toLowerCase().includes(q) || t.startsWith(q));
  }
  photoMatch() {
    const st = this.status, mine = this.mine, src = this.source;
    return (p) => {
      if (st === "approved" && p.status !== "approved") return false;
      if ((st === "number_visible" || st === "matches_photo") && !(p.status === "approved" && p.rule === st)) return false;
      if ((st === "unchecked" || st === "rejected") && p.status !== st) return false;
      if (src !== "all" && p.source !== src) return false;
      const m = this.marks.get(p.file);
      if (mine === "none" && m) return false;
      if (mine === "any" && !m) return false;
      if (MARKS[mine] && (!m || m.mark !== mine)) return false;
      return true;
    };
  }

  draw() {
    if (!this.doc) return;
    const e = this.lib.events[this.ek], tm = this.teamMatch(), pm = this.photoMatch();
    const filtering = this.status !== "all" || this.mine !== "all" || this.source !== "all";
    const parts = [];
    let shownPh = 0, shownT = 0;
    for (const t of this.doc.teams) {
      if (!tm(t.team)) continue;
      const ph = t.photos.filter(pm);
      if (filtering && !ph.length) continue;
      shownT++; shownPh += ph.length;
      parts.push(this.teamBlock(t, ph));
    }
    $("libSum").innerHTML = `<b>${esc(this.evName(this.ek))}</b>: ${e.teams} teams, ${e.photos} photos. Teams with 4 or more photos: <b>${e.teams_4plus}</b> · 1 to 3: <b>${e.teams_1_3}</b> · none: <b>${e.teams_0}</b>.`
      + (this.q || filtering ? ` <span class="dim">Showing ${shownPh} photo${shownPh === 1 ? "" : "s"} of ${shownT} team${shownT === 1 ? "" : "s"}.</span>` : "");
    $("libTeams").innerHTML = parts.length ? parts.join("") : `<p class="dim">No photo matches these filters.</p>`;
  }

  teamBlock(t, ph) {
    const nk = nickname(t.team, this.ek), n = t.photos.length;
    const head = `<h3>${teamLink(t.team, this.ek)}${nk ? ` <span class="nk">${esc(nk)}</span>` : ""}
      <span class="dim small">${n ? `${n} photo${n === 1 ? "" : "s"}` : "no photo"}${n && ph.length !== n ? `, ${ph.length} shown` : ""}</span>${ph.length ? this.allOkBtn(t.team, ph) : ""}</h3>`;
    if (!n) return `<section class="lib-team empty">${head}<p class="dim small">No photo of this team at this event in the library yet.</p></section>`;
    return `<section class="lib-team">${head}<div class="lib-grid">${ph.map((p) => this.card(p, t.team)).join("")}</div></section>`;
  }

  // one press marks every photo of this team shown here that has no mark yet as "looks right"
  allOkBtn(team, ph) {
    const left = ph.filter((p) => !this.marks.get(p.file)).length;
    const tip = `Mark the photos of team ${team} shown here that you have not marked yet as looks right`;
    return `<button type="button" class="tbtn text lib-allok" data-allok="${esc(team)}" title="${esc(tip)}" aria-label="${esc(tip)}"${left ? "" : " disabled"}>All look right</button>`;
  }

  img(p, cls = "") {
    const w = p.w || 160, h = p.h || 160;
    const alt = `Team ${p.file.split("/")[1]}, ${p.bumper || "unknown"} bumper, ${this.matchName(p.match)} at ${fmtVideoTime(p.t)}`;
    return `<img class="${cls}" src="/data/library/${p.img.split("/").map(encodeURIComponent).join("/")}${p.v ? `?v=${encodeURIComponent(p.v)}` : ""}" width="${w}" height="${h}" loading="lazy" decoding="async" alt="${esc(alt)}">`;
  }

  matchName(id) {
    const m = this.app.matchById && this.app.matchById.get(id);
    return (m && m.tba_label) || String(id || "").split("_").pop();
  }
  matchHtml(p) {
    const name = esc(this.matchName(p.match));
    return this.app.matchById && this.app.matchById.has(p.match) && Number.isFinite(p.frame)
      ? `<a href="/match/${encodeURIComponent(p.match)}/play/${p.frame}" title="Replay this match at this moment">${name}</a>` : name;
  }

  card(p, team) {
    const [label, cls] = statusOf(p);
    const who = [p.by, p.on].filter(Boolean).join(", ");
    const note = noteText(p);
    const tip = [label, who && `checked by ${who}`, note.replace(/\.$/, "")].filter(Boolean).join(". ");
    const m = this.marks.get(p.file);
    let ref = "";
    if (p.status === "approved" && p.rule === "matches_photo" && p.ref) {
      const r = this.byFile && this.byFile.get(p.ref);
      ref = `<details class="lib-ref"><summary>See the photo it matches</summary>${r
        ? `${this.img(r.p, "ref")}<span class="small">Team ${esc(r.team)} · ${this.matchHtml(r.p)} · ${esc(statusOf(r.p)[0])}</span>`
        : `<span class="small dim">${esc(p.ref)} (not among this event's photos)</span>`}</details>`;
    }
    const facts = [Number.isFinite(p.speed_mps) ? fmtFtps(p.speed_mps, 1) : null,
      Number.isFinite(p.other_m) ? `nearest other robot ${fmtFt(p.other_m, 1)} (${p.other_m.toFixed(1)} m)` : null].filter(Boolean).join(" · ");
    const btn = (k) => `<button type="button" data-mark="${k}" class="rv rv-${k}${m && m.mark === k ? " on" : ""}" aria-pressed="${m && m.mark === k ? "true" : "false"}">${MARKS[k]}</button>`;
    return `<figure class="lib-ph b-${p.bumper === "red" ? "red" : p.bumper === "blue" ? "blue" : "x"}${m ? ` mk-${m.mark}` : ""}" data-file="${esc(p.file)}" data-team="${esc(team)}">
      <div class="lib-img">${this.img(p)}</div>
      <figcaption>
        <span class="lib-st st-${cls}" title="${esc(tip)}">${esc(label)}</span>
        ${who ? `<span class="dim small lib-who">${esc(who)}${note ? `: ${esc(note)}` : ""}</span>` : ""}
        ${ref}
        <span class="small">${p.bumper ? `${p.bumper === "red" ? "Red" : "Blue"} bumper · ` : ""}${this.matchHtml(p)} · ${esc(fmtVideoTime(p.t))} into the match</span>
        ${facts ? `<span class="dim small">${esc(facts)}</span>` : ""}
        <span class="dim small">${esc(SOURCE_TEXT[p.source] || p.source || "")}</span>
        <span class="lib-rvs" role="group" aria-label="My review of this photo">${btn("ok")}${btn("wrong")}${btn("unclear")}</span>
      </figcaption></figure>`;
  }

  onClick(e) {
    const all = e.target.closest("button[data-allok]");
    if (all) {
      const sec = all.closest("section.lib-team");
      for (const fig of sec.querySelectorAll("figure[data-file]")) {
        if (!this.marks.get(fig.dataset.file)) this.setMark(fig, "ok");
      }
      all.disabled = true;
      this.drawReviewBar();
      return;
    }
    const b = e.target.closest("button[data-mark]");
    if (!b) return;
    const fig = b.closest("figure[data-file]"), k = b.dataset.mark;
    const cur = this.marks.get(fig.dataset.file);
    this.setMark(fig, cur && cur.mark === k ? null : k);   // pressing the lit button again clears the mark
    const sec = fig.closest("section.lib-team"), allBtn = sec && sec.querySelector("button[data-allok]");
    if (allBtn) allBtn.disabled = ![...sec.querySelectorAll("figure[data-file]")].some((f) => !this.marks.get(f.dataset.file));
    this.drawReviewBar();
  }

  // set or clear (next = null) one photo's mark and bring its card up to date
  setMark(fig, next) {
    this.marks.set(fig.dataset.file, next, fig.dataset.team, this.ek);
    for (const x of fig.querySelectorAll("button[data-mark]")) {
      const on = x.dataset.mark === next;
      x.classList.toggle("on", on); x.setAttribute("aria-pressed", on ? "true" : "false");
    }
    fig.classList.remove("mk-ok", "mk-wrong", "mk-unclear");
    if (next) fig.classList.add(`mk-${next}`);
  }

  // ---------------------------------------------------------------- my review: count, copy, download, clear
  drawReviewBar() {
    const el = $("libReview");
    if (!el) return;
    const c = this.marks.counts(), n = c.ok + c.wrong + c.unclear;
    el.innerHTML = `<span><b>My review:</b> ${n ? `${n} photo${n === 1 ? "" : "s"} marked (${c.ok} looks right, ${c.wrong} wrong robot, ${c.unclear} unclear)` : "no photo marked yet"}.</span>
      <span class="dim small">${this.marks.ok ? "Marks stay in this browser only until you copy or download them; nothing is sent anywhere."
        : "This browser is not keeping marks (storage is blocked): they last only until you leave the page, so copy or download them first. Nothing is sent anywhere."}</span>
      <span class="lib-rv-btns"><button type="button" class="tbtn text" id="libCopy"${n ? "" : " disabled"}>Copy my review</button>
      <button type="button" class="tbtn text" id="libDl"${n ? "" : " disabled"}>Download my review</button>
      <button type="button" class="tbtn text" id="libClear"${n ? "" : " disabled"}>Clear my marks</button></span>
      <span class="small" id="libMsg" role="status"></span>
      <textarea id="libOut" class="lib-out hidden" readonly rows="6" aria-label="My review as CSV"></textarea>`;
    $("libCopy").onclick = () => this.copy();
    $("libDl").onclick = () => this.download();
    $("libClear").onclick = () => {
      if (!window.confirm(`Clear all ${n} marks kept in this browser? This cannot be undone.`)) return;
      this.marks.clear(); this.drawReviewBar(); this.draw();
    };
  }

  async copy() {
    const text = this.marks.csv(), msg = $("libMsg");
    try {
      await navigator.clipboard.writeText(text);
      msg.textContent = "Copied as CSV (file, event, team, mark, marked_at).";
    } catch {
      const ta = $("libOut");
      ta.value = text; ta.classList.remove("hidden"); ta.focus(); ta.select();
      msg.textContent = "Copying is not allowed here: the CSV is selected below, copy it from there.";
    }
  }

  download() {
    const msg = $("libMsg");
    try {
      const url = URL.createObjectURL(new Blob([this.marks.csv()], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url; a.download = `robot-photo-review-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      msg.textContent = "Downloaded as CSV (file, event, team, mark, marked_at).";
    } catch {
      this.copy();
    }
  }
}
