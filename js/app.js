// Entry point: routing, robot selection, keyboard shortcuts and the selected-robot detail panel.
// Pages (laid out like The Blue Alliance: an event lists its matches, a match opens its replay, a team lists its
// matches across the season):
//   /events                         every event (js/events.js EventsView)
//   /event/<event>[/<tab>]          event page: scouting (default), matches, rankings (js/pages.js EventView)
//   /match/<match>[/<tab>][/<frame>]  match page: play (default), robots, auto; a frame opens Playback or Auto there;
//                                   /match/<match>/auto?team=610 opens with that team's robot picked
//   /teams                          all teams and the season rankings (js/teamlist.js TeamListView)
//   /team/<team>[/<tab>]            team page: scouting (default), auto, matches (js/teampage.js)
//   /compare[/<red>[/<blue>]]        up to three teams a side, split by commas (js/comparepage.js)
//   /queue[?q=177]                  what is processed next, and when an event's turn comes (js/queuepage.js)
//   anything else, and an event, team or match that is not here: js/missing.js
//   /training[/<event>]             "Training data: robot photos" (js/training.js; linked from the footer only)
// Old "#/..." links are turned into these by js/route.js.
import { countsHtml, isReplayed, REPLAYED, skippedNote } from "./fuelcount.js";
import { SLOTS, slotOrder, loadIndex, loadLists, matchCount, teamEventKeys, loadField, loadMeta, loadMatch, trackAt, teamLabel, isAbsent, absentWhy, isDoubtful, doubtWhy, esc, notSeenAt } from "./data.js";
import { setStyle } from "./draw.js";
import { Playback, shapeSvg, liveRow, fuelSoFar } from "./playback.js";
import { AutoView, slotOfTeam } from "./autoview.js";
import { mapsHtml, compareHtml, compareNote, cameraNote, robotDetail, drawRobotMap, topRobot, sureText, shortNote, teamOf, scoutingTable, allianceTable } from "./stats.js";
import { loadFigures } from "./home.js";
import { installTapTips } from "./touch.js";
import { EventsView } from "./events.js";
import { go, startRouting, fromHash, partsOf, PAGES, EXACT_PAGES } from "./route.js";
import { cueRows } from "./scrollcue.js";
import { EventView, matchHeader, matchHeaderBonus } from "./pages.js";
import { Search } from "./search.js";
import { showMissing } from "./missing.js";
import { TeamListView } from "./teamlist.js";
import { DataView } from "./datapage.js";
import { QueueView } from "./queuepage.js";
import { loadQueue, waiting } from "./queue.js";
import { showSoon } from "./soonpage.js";
import { TeamView, teamHeader, tabOf } from "./teampage.js";
import { CompareView } from "./comparepage.js";
import { loadTba, nickSpan, officialResult, teamInfo, periodComparison } from "./tba.js";
import { TrainingView } from "./training.js";
import { FieldView } from "./field3d.js";

const $ = (id) => document.getElementById(id);
// view -> the section that shows it; the header shown above it; the top-bar tab that is lit
// (training = "Training data: robot photos", /training[/<event>], linked only from the footer; no top-bar tab)
const SECTION = { events: "events", event: "event", teamlist: "teamlist", team: "team", play: "play", robots: "robots", auto: "auto", compare: "compare", training: "training", data: "data", queue: "queue", missing: "missing" };
const HEAD = { play: "matchHead", robots: "matchHead", auto: "matchHead", team: "teamHead" };
const APP_PAGES = [...PAGES, ...EXACT_PAGES];
const NAV = { events: "events", event: "events", play: "events", robots: "events", auto: "events", queue: "events", teamlist: "teams", team: "teams", compare: "teams" };

class App {
  constructor() {
    this.view = null; this.matchId = null; this.team = null; this.selected = null;
    this.match = null; this.index = null; this.field = null; this.mapMode = "heat"; this.pageKey = null;
  }

  async init() {
    if (/^\/teams\/?$/.test(location.pathname)) document.body.dataset.view = "teamlist"; // that page has no search in the top bar: not even while it loads
    try {
      [this.index, this.field] = await Promise.all([loadIndex(), loadField()]);
    } catch (e) {
      return this.fail(`Could not load data/index.json or data/field.json (${e.message}). Run the exporter first:\n` +
        "uv run python -m frc_vision_scout.dashboard_export");
    }
    setStyle(this.field);
    if (!matchCount(this.index)) return this.fail("No exported matches. Run: uv run python -m frc_vision_scout.dashboard_export");
    this.matchById = this.index.byId; // of the events loaded so far (data.js loadLists)
    await loadTba(this.index, []); // TBA data written by the exporter (our own server): none yet, route() loads what each page needs

    $("view-robots").addEventListener("click", (e) => {
      const m = e.target.closest("[data-mode]"), r = e.target.closest(".rb-cmp [data-slot], .rb-maps [data-slot]");
      if (m) { this.mapMode = m.dataset.mode; this.drawRobots(); }
      if (r) { this.selected = r.dataset.slot; this.drawRobots(); }
    });
    document.addEventListener("click", (e) => { const b = e.target.closest("[data-play]"); if (b) { this.selected = b.dataset.slot; this.go("play", b.dataset.play); } });
    this.pb = new Playback(this);
    this.field3d = new FieldView(this); // Playback's field: 3D replay (default) or the 2D map (js/field3d.js)
    this.av = new AutoView(this);
    this.eventsView = new EventsView(this);
    this.eventView = new EventView(this);
    this.teamView = new TeamView(this);
    this.teamList = new TeamListView(this);
    this.search = new Search(this);
    this.compare = new CompareView(this);
    this.training = new TrainingView(this);
    this.dataView = new DataView(this);
    this.queueView = new QueueView(this);
    installTapTips();
    document.addEventListener("keydown", (e) => this.onKey(e));
    startRouting(() => this.route());
    let rt = 0;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (this.view === "robots") { this.drawRobotMaps(); this.drawRobotMap(); } }, 150); });
    await this.route();
  }

  fail(msg) { $("loading").classList.add("hidden"); const el = $("error"); el.textContent = msg; el.classList.remove("hidden"); }

  // used by the views: go("play" | "robots" | "auto", matchId), go("teams", team), go("home", event or "")
  go(view, arg) {
    const e = encodeURIComponent(arg ?? "");
    go(view === "play" ? `/match/${e}` : view === "robots" || view === "auto" ? `/match/${e}/${view}`
      : view === "teams" ? `/team/${e}` : view === "home" ? (arg ? `/event/${e}` : "/events") : `/${view}/${e}`);
  }

  // Every address change is a new turn: files that arrive for a page the visitor has already left must not bring it back.
  async route() {
    const turn = (this.turn = (this.turn || 0) + 1);
    const old = fromHash(location.hash);
    if (old !== null) { go(old, { replace: true }); return; }
    let [page, arg, tab, at] = partsOf(location.pathname);
    $("error").classList.add("hidden");
    try {
      // a match or event page needs one event's TBA file; every other page reads across events (missing files are tolerated)
      const mEv = page === "match" ? String(arg || "").split("_")[0] : null;
      // and its matches: only the Data page needs all of them at once; Compare asks for its teams' events itself
      const lists = page === "match" ? [mEv] : page === "event" ? [arg] : page === "team" ? teamEventKeys(this.index, arg) : page === "data" ? null : [];
      await Promise.all([loadLists(this.index, lists), loadTba(this.index, page === "match" ? [mEv] : page === "event" ? [arg] : page === "queue" ? [] : APP_PAGES.includes(page) ? null : [])]);
      if (turn !== this.turn) return;
      if (page === "events") await this.page("events", "", () => this.showEventsHome());
      else if ((page === "event" || page === "match") && !arg) this.showMissing("page", "");
      else if (page === "event") await this.page("event", arg, () => this.showEvent(arg, tab));
      else if (page === "teams" && /^\d{1,5}$/.test(arg || "")) { go(`/team/${arg}${tab ? `/${tab}` : ""}`, { replace: true }); return; } // easily typed instead of /team/610
      else if (page === "teams") await this.page("teamlist", "", () => this.showTeamList());
      else if (page === "team") {
        await this.page(`team-${tabOf(tab)}`, arg, () => this.showTeamPage(arg, tabOf(tab)));
      } else if (page === "match") {
        // /match/<id>, /match/<id>/<tab>, /match/<id>/<tab>/<frame>, /match/<id>/<frame> (= Playback at that frame)
        if (/^\d{1,6}$/.test(tab || "")) { at = tab; tab = "play"; }
        tab = ["play", "robots", "auto"].includes(tab) ? tab : "play";
        const frame = /^\d{1,6}$/.test(at || "") ? +at : null;
        const team = new URLSearchParams(location.search).get("team"); // /match/<id>/auto?team=610
        await this.page(tab, arg, () => this.showMatchPage(arg, tab, frame, team));
      } else if (page === "compare") await this.page("compare", "", () => this.showCompare(arg, tab));
      else if (page === "training") await this.page("training", arg || "", () => this.showTraining(arg));
      else if (page === "queue") await this.page("queue", "", () => this.showQueue());
      else if (page === "data") await this.page("data", "", () => this.showData());
      else if (!page || page === "app" || page === "app.html") { go("/events", { replace: true }); return; } // app.html by its own name
      else this.showMissing("page", ""); // no page of ours: the host sends app.html for these too
    } catch (e) {
      if (turn !== this.turn) return;
      console.error(e);
      this.fail(`Could not load the data: ${e.message}. If the exporter is running, wait for it to finish and reload.`);
    }
    if (turn === this.turn) $("loading").classList.add("hidden");
  }

  // a new page (not just another frame of the same one) starts at the top, as following a link does
  async page(view, arg, show) {
    const key = `${view}/${arg}`;
    if (key !== this.pageKey) { this.pageKey = key; window.scrollTo(0, 0); }
    await show();
  }

  setView(v) {
    this.view = v;
    document.body.dataset.view = v;
    const section = SECTION[v];
    for (const s of new Set(Object.values(SECTION))) $(`view-${s}`).classList.toggle("hidden", s !== section);
    for (const h of ["matchHead", "teamHead"]) $(h).classList.toggle("hidden", HEAD[v] !== h);
    for (const a of document.querySelectorAll(".tabs a[data-nav]")) { const on = a.dataset.nav === NAV[v]; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    if (v !== "play") { this.pb.pause(); this.field3d.leave(); }
    if (v !== "auto") { this.av.pause(); this.av.fv.leave(); } // the Auto page's 3D view too
  }

  // ---------------------------------------------------------------- list pages (light files only)
  async showEventsHome() { this.setView("events"); document.title = "Events · FRC Vision Scout"; await this.eventsView.show(); }
  async showEvent(ek, tab) {
    const known = (this.index.events || {})[ek] || this.index.matches.some((m) => m.event_key === ek);
    if (!known) { // index.json wins: only an event it does not have is looked for in the queue
      const turn = this.turn, soon = (await this.waiting()).find((e) => e.key === ek);
      if (turn !== this.turn) return;
      if (!soon) { this.showMissing("event", ek); return; }
      this.setView("event"); document.title = `${soon.name} · FRC Vision Scout`; showSoon(this, $("view-event"), soon);
      return;
    }
    this.setView("event"); await this.eventView.show(ek, tab); document.title = `${$("view-event").querySelector("h1")?.textContent || ek} · FRC Vision Scout`;
  }
  // the events that are not on the site yet, with their places in line (js/queue.js); none when there is no queue.json
  async waiting() { return waiting(await loadQueue(), this.index); }
  // an address with nothing behind it; kind: event, team, match or page
  showMissing(kind, id, soon = []) {
    if (this.pageKey !== location.pathname) { this.pageKey = location.pathname; window.scrollTo(0, 0); }
    this.setView("missing");
    document.title = `${showMissing(this, $("view-missing"), kind, id, soon)} · FRC Vision Scout`;
  }
  async showTeamList() { this.setView("teamlist"); document.title = "Teams · FRC Vision Scout"; await this.teamList.show(); }
  async showData() { this.setView("data"); document.title = "Data · FRC Vision Scout"; await this.dataView.show(); }
  async showQueue() { this.setView("queue"); document.title = "Processing queue · FRC Vision Scout"; await this.queueView.show(); }
  async showCompare(red, blue) { this.setView("compare"); document.title = "Compare teams · FRC Vision Scout"; await this.compare.show(red, blue); }
  async showTraining(ek) { this.setView("training"); document.title = "Training data: robot photos · FRC Vision Scout"; await this.training.show(ek); }

  async showTeamPage(team, tab) {
    const has = !!(team && this.index.teams[team]);
    if (!team) { go("/teams", { replace: true }); return; }
    if (!has && !teamInfo(team)) {
      const turn = this.turn, soon = (await this.waiting()).filter((e) => e.teams.includes(team));
      if (turn === this.turn) this.showMissing("team", team, soon);
      return;
    }
    this.team = team;
    document.title = `Team ${team} · FRC Vision Scout`;
    if (tab !== "matches" && !has) tab = "matches";
    this.setView("team");
    teamHeader(this, team, tab);
    await this.teamView.show(team, tab);
  }

  async showMatchPage(id, tab, frame, team = null) {
    if (!this.matchById.has(id)) {
      this.showMissing("match", id);
      return;
    }
    const m = this.matchById.get(id);
    document.title = `${m.tba_label || id} · FRC Vision Scout`;
    matchHeader(this, id, tab); // light (index + TBA file); shown by setView once the match's files have loaded
    if (tab === "robots") await this.showRobots(id);
    else if (tab === "auto") await this.showAuto(id, frame, team);
    else await this.showPlay(id, frame);
    if (this.matchById.has(id)) loadMeta(id).then((meta) => { if (this.matchId === id) matchHeaderBonus(meta); }).catch(() => {});
  }

  // ---------------------------------------------------------------- playback
  async showPlay(id, frame = null) {
    $("loading").classList.remove("hidden");
    const turn = this.turn;
    const m = await loadMatch(id);
    if (turn !== this.turn) return;
    this.setView("play");
    if (this.matchId !== id || this.pb.m !== m) {
      this.matchId = id; this.match = m;
      if (this.selected && !SLOTS.includes(this.selected)) this.selected = null;
      this.pb.setMatch(m, frame);
    } else {
      this.pb.layout();
      if (frame !== null) this.pb.seekFrame(frame);
    }
    $("playOfficial").innerHTML = `${officialResult(m.meta)}${isReplayed(m.meta) ? `<p class="note small">${REPLAYED}</p>` : ""}${skippedNote(m.meta) ? `<p class="note small">${esc(skippedNote(m.meta))}</p>` : ""}<p class="play-data"><a href="/data?match=${encodeURIComponent(m.id)}">Download this match's data</a></p>`;
    this.renderDetail();
    this.field3d.showMatch(m); // mounts the 3D view (or keeps it) unless the visitor chose 2D
  }

  select(s) {
    this.selected = s;
    if (this.pb.m) { this.pb.tlStatic = null; this.pb.render(true); this.pb.renderPickState(); }
    if (this.view === "auto") this.av.render(true);
    this.renderDetail();
    this.field3d.onPageSelect(s); // the 3D field view shows the same robot (no-op when it is not mounted)
    this.av.fv.onPageSelect(s);   // and the Auto page's
  }

  renderDetail() {
    const el = $("robotDetail"), m = this.match;
    if (!m || this.view !== "play") return;
    const s = this.selected;
    if (!s) {
      el.innerHTML = "";
      el.classList.add("hidden");   // nothing selected: no box at all
      el.dataset.slot = "";
      return;
    }
    el.classList.remove("hidden");
    if (isAbsent(m.meta, s)) {   // no-show: a short note, no live values
      if (el.dataset.slot !== s || el.dataset.match !== m.id) {
        el.dataset.slot = s; el.dataset.match = m.id;
        el.innerHTML = `<div class="d-head"><svg width="20" height="20">${shapeSvg(s, 10, 10, 8)}</svg><h2>${teamOf(m.meta, s)}</h2><span class="dim">${m.meta.robots[s].alliance}</span></div>
          <p class="dnp-note" title="${esc(absentWhy(m.meta, s).detail)}">Did not play this match. ${esc(shortNote(absentWhy(m.meta, s).note))}</p>`;
      }
      return;
    }
    if (isDoubtful(m.meta, s)) {   // possible no-show: the track is drawn (dashed), but no live numbers
      if (el.dataset.slot !== s || el.dataset.match !== m.id) {
        el.dataset.slot = s; el.dataset.match = m.id;
        el.innerHTML = `<div class="d-head"><svg width="20" height="20">${shapeSvg(s, 10, 10, 8)}</svg><h2>${teamOf(m.meta, s)}</h2><span class="dim">${m.meta.robots[s].alliance}</span></div>
          <p class="dnp-note" title="${esc(doubtWhy(m.meta, s).detail)}">${esc(doubtWhy(m.meta, s).note)}${m.tracks[s] && [...m.tracks[s].status].some((c) => c !== "-") ? " Its track is drawn dashed." : ""}</p>`;
      }
      return;
    }
    const f = this.pb.frame, t = trackAt(m, s, f), L = liveRow(m, s, f), fu = fuelSoFar(m, s, f), lost = t && t.notSeen ? notSeenAt(m, s, f) : null;
    if (el.dataset.slot !== s || el.dataset.match !== m.id) {
      el.dataset.slot = s; el.dataset.match = m.id;
      el.innerHTML = `<div class="d-head"><svg width="20" height="20">${shapeSvg(s, 10, 10, 8)}</svg><h2>${teamOf(m.meta, s)}</h2>${m.meta.robots[s].team ? nickSpan(teamLabel(m.meta, s), m.meta.event_key) : ""}</div>
        <div class="d-live"></div>
        <p class="note small">${esc(sureText(m.meta, s))}</p>
        <p class="d-do"><button type="button" class="ec-more" id="dStats">All its numbers</button><button type="button" class="ec-more" id="dHide"></button></p>`;
      $("dStats").onclick = () => this.go("robots", m.id);
      $("dHide").onclick = () => this.pb.toggleSlot(s);
    }
    $("dHide").textContent = this.pb.visible(s) ? "Hide on the field" : "Show on the field";
    const kv = (k, v) => `<div class="kv"><span class="k">${k}</span><span class="v">${v}</span></div>`;
    el.querySelector(".d-live").innerHTML = kv("Now", L.kind && L.kind !== "lost" ? `<span class="shoot">${L.now}</span>` : lost ? "–" : esc(L.now || "–")) +
      kv("Speed", L.speed || "–") + kv("Fuel so far", !fu ? "–" : fu.low === undefined ? "0" : `${fu.est} <small>could be ${fu.low} to ${fu.high}</small>`) +
      kv("Position", lost ? `out of view, ${Math.floor(lost.secs)} s` : t ? (t.inView || !t.coasted ? "seen" : "estimated") : "–");
  }

  // ---------------------------------------------------------------- robots (one match)
  async showRobots(id) {
    const turn = this.turn, [meta, figs] = await Promise.all([loadMeta(id), loadFigures(this.index)]);
    if (turn !== this.turn) return;
    if (this.selected && !SLOTS.includes(this.selected)) this.selected = null;
    this.setView("robots");
    this.matchId = id; this.robotsMeta = meta; this.robotsFigs = figs;
    $("robotsTables").innerHTML = `<h3>Each robot</h3><div class="table-wrap">${scoutingTable(meta, figs)}</div><h3>Who scored the fuel, shift by shift</h3><div class="table-wrap">${allianceTable(meta)}</div>${meta.tba && meta.tba.periods && !isReplayed(meta) ? `<h3>Shift by shift, official and the score bar</h3><div class="table-wrap">${periodComparison(meta)}</div>` : ""}`;
    $("robotsMaps").innerHTML = mapsHtml(meta);
    $("robotsCount").innerHTML = countsHtml(meta);
    const missing = [skippedNote(meta), cameraNote(meta)].filter(Boolean).join(" ");
    $("robotsCamera").textContent = missing; $("robotsCamera").hidden = !missing;
    this.drawRobots(); this.drawRobotMaps();
  }
  drawRobots() {
    const meta = this.robotsMeta, s = this.selected || topRobot(meta);
    $("robotsCompare").innerHTML = compareHtml(meta, this.robotsFigs, s);
    $("robotsNote").textContent = compareNote(meta, this.robotsFigs);
    $("robotOne").innerHTML = robotDetail(meta, s, this.mapMode);
    cueRows($("robotOne"));
    this.robotShown = s;
    for (const b of $("robotsMaps").querySelectorAll("[data-slot]")) { b.classList.toggle("on", b.dataset.slot === s); b.setAttribute("aria-pressed", String(b.dataset.slot === s)); }
    this.drawRobotMap();
  }
  drawRobotMaps() { for (const c of $("robotsMaps").querySelectorAll("canvas")) drawRobotMap(c, this.field, this.robotsMeta, c.dataset.heat, "heat"); }
  drawRobotMap() { const c = $("rbMap"); if (c) drawRobotMap(c, this.field, this.robotsMeta, this.robotShown, this.mapMode); }

  // ---------------------------------------------------------------- auto (one match)
  async showAuto(id, frame = null, team = null) {
    $("loading").classList.remove("hidden");
    const turn = this.turn;
    const m = await loadMatch(id);
    if (turn !== this.turn) return;
    this.setView("auto");
    this.matchId = id;
    if (this.selected && !SLOTS.includes(this.selected)) this.selected = null;
    const slot = slotOfTeam(m.meta, team);
    if (slot) this.selected = slot; // a link from a team's page opens with that robot picked
    await this.av.showMatch(id, frame);
    if (slot && turn === this.turn) this.av.fv.onPageSelect(slot);
  }

  // ---------------------------------------------------------------- keyboard
  onKey(e) {
    // the element that has the key: inside the 3D view's shadow root, e.target is only the view's host element
    const tgt = (e.composedPath && e.composedPath()[0]) || e.target;
    if (tgt.closest && tgt.closest("input, select, textarea")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key, pb = this.pb;
    if (this.view === "auto") { if (!this.av.onKey(e, k) && k === "Escape") this.select(null); return; }
    if (this.view !== "play" || !pb.m) { if (k === "Escape") this.select(null); return; }
    const slotKeys = Object.fromEntries(slotOrder(pb.m.meta).map((s, i) => [i + 1, s])); // 1-6: the robots in the order of their buttons
    const handled = () => e.preventDefault();
    if (k === " " || k === "k" || k === "K") { handled(); pb.togglePlay(); }
    else if (k === "ArrowLeft") { handled(); e.shiftKey ? pb.seekSeconds(-1) : pb.step(-1); }
    else if (k === "ArrowRight") { handled(); e.shiftKey ? pb.seekSeconds(1) : pb.step(1); }
    else if (k === ",") { handled(); pb.step(-1); }
    else if (k === ".") { handled(); pb.step(1); }
    else if (k === "j" || k === "J") { handled(); pb.seekSeconds(-5); }
    else if (k === "l" || k === "L") { handled(); pb.seekSeconds(5); }
    else if (k === "PageUp") { handled(); pb.jumpBoundary(-1); }
    else if (k === "PageDown") { handled(); pb.jumpBoundary(1); }
    else if (k === "Home") { handled(); pb.seekFrame(pb.m.meta.events.match_start ?? pb.m.f0); }
    else if (k === "End") { handled(); pb.seekFrame(pb.m.meta.events.match_end ?? pb.m.f1); }
    else if (k === "[") { handled(); pb.bumpRate(-1); }
    else if (k === "]") { handled(); pb.bumpRate(1); }
    else if (slotKeys[k]) { handled(); this.select(this.selected === slotKeys[k] ? null : slotKeys[k]); }
    else if (k === "Escape" || k === "0") { handled(); this.select(null); }
    else if ("bBtTnNsSfF".includes(k) && k.length === 1) {
      handled();
      pb.toggleLayer({ b: "boxes", t: "trails", n: "labels", s: "shooting", f: "flights" }[k.toLowerCase()]);
    }
    else if (k === "v" || k === "V") { handled(); pb.toggleCrop(); }
    else if (k === "o" || k === "O") { handled(); pb.toggleOverlay(); }
    else if (k === "m" || k === "M") { handled(); pb.toggleMute(); }
  }
}

function fmt(v, d = 0) { return v === null || v === undefined || !Number.isFinite(+v) ? "–" : (+v).toFixed(d); }
function pct(v) { return v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`; }

const app = new App();
window.__frcDashboard = app; // for debugging from the console
app.init();
