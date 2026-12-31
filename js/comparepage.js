// The Compare page: /compare/610/1114, the red side / the blue side, up to three teams each split by commas; the second part may be
// left out, and "-" is an empty red side. Every number is the team page's own (season.json, teampage.js, eventcharts.js, teamsummary.js):
// nothing is worked out a second time here, only drawn side by side on one scale.
import { esc, toFt, loadLists, teamEventKeys } from "./data.js";
import { nickname } from "./tba.js";
import { loadSeason, loadFigures, fin, plural } from "./home.js";
import { niceMax } from "./eventcharts.js";
import { teamEvents, defenceCount, defendedCount, firstEvent, autosOf, metasOf, byStart, num } from "./teampage.js";
import { startUnknown } from "./autoview.js";
import { eventWords } from "./teamsummary.js";
import { loadIcons, iconHtml } from "./teamicons.js";
import { go } from "./route.js";
import { ESTIMATES } from "./pages.js";

const $ = (id) => document.getElementById(id);
export const SIDE_MAX = 3, FEW = 8; // teams on a side; fewer tracked matches than this are pointed out
const SIDES = [["red", "Red alliance"], ["blue", "Blue alliance"]];
const listOf = (l) => l.join(", ").replace(/, ([^,]*)$/, " and $1");

// ------------------------------------------------------------------ the address
// the two parts of the address -> { red, blue: teams on this site, unknown, twice, more: what was left out, once each }
export function sidesOf(red, blue, known) {
  const out = { red: [], blue: [], unknown: [], twice: [], more: [] }, seen = new Set(), add = (k, t) => { if (!out[k].includes(t)) out[k].push(t); };
  for (const [side, text] of [["red", red], ["blue", blue]]) {
    for (const raw of String(text || "").split(",")) {
      const t = raw.trim().toUpperCase().replace(/^0+(?=\d)/, "");
      if (!t || t === "-") continue;
      if (!known(t)) add("unknown", t);
      else if (seen.has(t)) add("twice", t);
      else if (out[side].length >= SIDE_MAX) add("more", t);
      else { seen.add(t); out[side].push(t); }
    }
  }
  return out;
}
export function compareHref(red, blue = []) {
  const part = (l) => l.map(encodeURIComponent).join(",");
  return `/compare${red.length || blue.length ? `/${part(red) || "-"}` : ""}${blue.length ? `/${part(blue)}` : ""}`;
}
// what was left out of the address, in words
export function leftOut({ unknown, twice, more }) {
  const cut = (l) => listOf(l.slice(0, 6).map((t) => (t.length > 12 ? `${t.slice(0, 12)}…` : t)));
  return [unknown.length ? `${unknown.every((t) => /^\d+[A-Z]?$/.test(t)) ? `${unknown.length > 1 ? "Teams" : "Team"} ${cut(unknown)} ${unknown.length > 1 ? "have" : "has"} no tracked matches on this site.` : `No team found for ${cut(unknown)}.`}` : "",
    twice.length ? `${cut(twice)} ${twice.length > 1 ? "were" : "was"} there twice and ${twice.length > 1 ? "are" : "is"} shown once.` : "",
    more.length ? `A side has up to ${SIDE_MAX} teams, so ${cut(more)} ${more.length > 1 ? "are" : "is"} left out.` : ""].filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ the numbers
// what the team page knows about a team: its season's averages, and in how many matches it played defence and was defended
export function teamFacts(app, team, season, figs) {
  const evs = teamEvents(app, team, figs), t = season && season.teams[team];
  return { team, evs, s: t ? t.season : null, def: defenceCount(evs), got: defendedCount(evs) };
}
const share = (c) => (c.n ? c.d / c.n : null), avg = (k) => (f) => (f.s && fin(f.s[k]) ? +f.s[k] : null), pct = (v) => `${Math.round(v * 100)}%`;
// v: a team's number, or null when it is not known; say: how it is written; under: a smaller line below it. The three zones share one scale. best: false = no "most" in yellow
const ROWS = [
  { id: "fuel", name: "Fuel a match", v: avg("fuel"), say: (v) => num(v), range: (f) => (fin(f.s.fuel_lo) && fin(f.s.fuel_hi) ? [+f.s.fuel_lo, +f.s.fuel_hi] : null) },
  { id: "auto", name: "Fuel in auto", v: avg("auto"), say: (v) => num(v) },
  { id: "speed", name: "Top speed, ft/s", v: (f) => { const v = avg("spd_p95")(f); return v === null ? null : toFt(v); }, say: (v) => v.toFixed(1) },
  { id: "def", name: "Matches it played defence in", v: (f) => share(f.def), say: (v, f) => String(f.def.d), under: (f) => `of ${f.def.n}` },
  { id: "got", name: "Matches it was defended in", v: (f) => share(f.got), say: (v, f) => String(f.got.d), under: (f) => `of ${f.got.n}` },
  { id: "n", name: "Matches we tracked", v: (f) => (f.s ? f.s.n : null), say: (v) => String(v), best: false },
  { id: "own", name: "Time in its own zone", scale: "zone", v: avg("z_own"), say: pct },
  { id: "mid", name: "Time in the middle", scale: "zone", v: (f) => (avg("z_own")(f) === null ? null : (f.s.z_mid || 0) + (f.s.z_bump || 0)), say: pct }, // the bumps are the middle, as on the team page
  { id: "opp", name: "Time in the opponents' zone", scale: "zone", v: (f) => (avg("z_own")(f) === null ? null : f.s.z_opp || 0), say: pct },
];
// facts of the shown teams -> [{ id, name, top (the end of its scale), cells: [{ team, v, say, range, best }] }]. The highest is marked by what
// is written, so two teams that read the same are both marked; not where all read the same
export function compareRows(facts) {
  const rows = ROWS.map((r) => ({ ...r, cells: facts.map((f) => { const v = r.v(f); return { team: f.team, v, say: v === null ? "–" : r.say(v, f), range: v !== null && r.range ? r.range(f) : null, under: v !== null && r.under ? r.under(f) : "" }; }) }));
  const most = (l) => Math.max(0, ...l.flatMap((r) => r.cells.flatMap((c) => [c.v || 0, ...(c.range || [])])));
  return rows.map((r) => {
    const same = (a, b) => a.v === b.v || (!r.under && a.say === b.say), known = r.cells.filter((c) => c.v !== null), hi = known.reduce((a, c) => (!a || c.v > a.v ? c : a), null), mark = r.best !== false && hi && hi.v > 0 && known.some((c) => !same(c, hi));
    return { id: r.id, name: r.name, top: niceMax(most(r.scale ? rows.filter((x) => x.scale === r.scale) : [r])), cells: r.cells.map((c) => ({ ...c, best: !!mark && c.v !== null && same(c, hi) })) };
  });
}
// a full side's fuel added up, or null: fewer than three teams, or one of them without a number
export function sideFuel(facts) {
  const v = facts.map(avg("fuel"));
  return v.length === SIDE_MAX && v.every((x) => x !== null) ? v.reduce((a, b) => a + b, 0) : null;
}
export function fewWords(facts) {
  const few = facts.filter((f) => f.s && f.s.n < FEW), none = facts.filter((f) => !f.s);
  return [few.length ? `Only ${few.map((f, i) => `${i ? "" : `${plural(f.s.n, "match", "matches")} `}${i ? `${f.s.n} ` : ""}for ${f.team}`).join(", ").replace(/, ([^,]*)$/, " and $1")}, so ${few.length > 1 ? "their" : "its"} numbers can still move a lot.` : "",
    none.length ? `No numbers from video yet for ${listOf(none.map((f) => f.team))}.` : ""].filter(Boolean).join(" ");
}

// ------------------------------------------------------------------ the pictures
export function rowHtml(r, sideOf) {
  const h = (v) => `${Math.min(100, (v / r.top) * 100).toFixed(1)}%`, lined = r.cells.some((c) => c.range || c.under);
  const cell = (c) => `<li class="${sideOf(c.team)}${c.best ? " best" : ""}"><b class="tm">${esc(c.team)}</b><span class="v">${c.v === null ? `<span aria-hidden="true">–</span><span class="sr">not known</span>` : esc(c.say)}</span>${lined ? `<span class="rg">${c.range ? `<span class="sr">could be </span>${num(c.range[0])}<span aria-hidden="true">–</span><span class="sr"> to </span>${num(c.range[1])}` : c.under}</span>` : ""}${c.best ? `<span class="sr">, the highest</span>` : ""}
      <span class="pl" aria-hidden="true">${c.v === null ? "" : `<i style="height:${h(c.v)}"></i>`}${c.range ? `<u style="bottom:${h(c.range[0])};height:calc(${h(c.range[1])} - ${h(c.range[0])})"></u>` : ""}</span></li>`;
  return `<section class="cp-row"><h2 id="cpR-${r.id}">${r.name}</h2><ul class="cp-cols" aria-labelledby="cpR-${r.id}">${r.cells.map(cell).join("")}</ul></section>`;
}

// ------------------------------------------------------------------ the page
export class CompareView {
  constructor(app) { this.app = app; this.focus = null; }

  async show(red, blue) {
    const app = this.app, turn = app.turn, el = $("view-compare");
    const known = sidesOf(red, blue, (t) => Object.hasOwn(app.index.teams, t));
    const [season, icons] = await Promise.all([loadSeason(app.index).catch(() => null), loadIcons(), loadLists(app.index, [...known.red, ...known.blue].flatMap((t) => teamEventKeys(app.index, t)))]);
    const figs = await loadFigures(app.index);
    if (app.view !== "compare" || app.turn !== turn) return; // the visitor moved on while loading
    if (this.eye) this.eye.disconnect();
    const S = this.sides = sidesOf(red, blue, (t) => Object.hasOwn(app.index.teams, t)), teams = [...S.red, ...S.blue], sideOf = (t) => (!S.blue.length || !S.red.length ? "" : S.red.includes(t) ? "red" : "blue");
    this.icons = icons;
    const facts = teams.map((t) => teamFacts(app, t, season, figs)), sums = Object.fromEntries(SIDES.map(([a]) => [a, sideFuel(facts.filter((f) => S[a].includes(f.team)))]));
    const left = leftOut(S), few = teams.length > 1 ? fewWords(facts) : "", n = teams.length;
    document.title = `${n > 1 ? `Compare ${S.red.length && S.blue.length ? `${listOf(S.red)} against ${listOf(S.blue)}` : listOf(teams)}` : "Compare teams"} · FRC Vision Scout`;
    el.innerHTML = `<div class="page-head"><h1>Compare teams</h1></div>
      <p class="ec-src"><span>From our video tracking. ${ESTIMATES}</span></p>
      <div class="cp-sides">${SIDES.map(([a, name]) => this.sideHtml(a, name, sums[a])).join("")}</div>
      <p class="sr" role="status" id="cpSaid"></p>
      ${left ? `<p class="cp-say">${esc(left)}</p>` : ""}
      ${n > 1 ? `${few ? `<p class="cp-say"><b>${esc(few)}</b></p>` : ""}
      <p class="note small">Averages over each team's season. Yellow is the highest of a row. The thin line on a fuel bar shows how far off the estimate could be.${sums.red !== null || sums.blue !== null ? " An alliance's fuel adds up what its robots scored in their own matches, with other partners. It does not say how a match will end." : ""}</p>
      <div class="cp-rows" style="--n:${n}">${compareRows(facts).map((r) => rowHtml(r, sideOf)).join("")}</div>
      <p class="note small">Defence: at least 10 seconds within 5 ft of an opponent, in the opponents' zone. Defended: the same in its own zone, with the opponent close to it. Top speed is what it stays under for 95% of a match.</p>
      <section class="cp-starts" id="cpStarts"><h2>Where it usually starts</h2><ul>${facts.map((f) => `<li class="${sideOf(f.team)}"><b>${esc(f.team)}</b><span data-start="${esc(f.team)}">Loading.</span></li>`).join("")}</ul></section>`
      : `<p class="cp-say">${n ? "Add a second team to see them side by side." : "Add up to three teams on each side, by number or name."}</p>`}`;
    for (const [a] of SIDES) this.bindSide(a);
    this.refocus();
    // the starts need every match file of an event (about 40 KB each), so they load when the reader is about a screen away
    if (n > 1) {
      this.eye = new IntersectionObserver((x) => { if (x.some((e) => e.isIntersecting)) { this.eye.disconnect(); this.starts(facts); } }, { rootMargin: "700px" });
      this.eye.observe($("cpStarts"));
    }
  }

  sideHtml(a, name, sum) {
    const l = this.sides[a];
    return `<section class="cp-side ${a}" aria-labelledby="cpH-${a}"><h2 id="cpH-${a}" tabindex="-1">${name}</h2>
      ${l.length ? `<ul class="cp-teams">${l.map((t) => `<li>${iconHtml(this.icons, t)}<a href="/team/${encodeURIComponent(t)}"><b>${esc(t)}</b><span>${esc(nickname(t))}</span></a><button type="button" data-out="${esc(t)}" aria-label="Remove ${esc(t)}">×</button></li>`).join("")}</ul>` : ""}
      ${l.length < SIDE_MAX ? `<div class="cp-add"><input type="search" id="cpQ-${a}" placeholder="Add a team" aria-label="Add a team to the ${a} alliance, by number or name" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="cpL-${a}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"><ul class="q-list hidden" id="cpL-${a}" role="listbox" aria-label="Teams"></ul></div>` : ""}
      ${sum === null ? "" : `<p class="cp-sum">Together about <b>${num(sum)}</b> fuel a match</p>`}</section>`;
  }

  with(a, team) { const S = this.sides, l = [...S[a], team]; return a === "red" ? compareHref(l, S.blue) : compareHref(S.red, l); }
  without(team) { const cut = (l) => l.filter((t) => t !== team); return compareHref(cut(this.sides.red), cut(this.sides.blue)); }

  // one side's field with the site's team search under it: arrows move, Enter takes the marked team, Escape closes
  bindSide(a) {
    const box = $("view-compare").querySelector(`.cp-side.${a}`), input = $(`cpQ-${a}`), list = $(`cpL-${a}`);
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-out]");
      if (b) { this.focus = { side: a, said: `${b.dataset.out} removed.` }; go(this.without(b.dataset.out)); }
    });
    if (!input) return;
    let links = [], at = -1;
    const mark = (i) => {
      at = i;
      links.forEach((x, k) => { x.classList.toggle("on", k === at); x.setAttribute("aria-selected", String(k === at)); });
      if (links[at]) { input.setAttribute("aria-activedescendant", links[at].id); links[at].scrollIntoView({ block: "nearest" }); } else input.removeAttribute("aria-activedescendant");
    };
    const open = (on) => { list.classList.toggle("hidden", !on); input.setAttribute("aria-expanded", String(on)); if (!on) mark(-1); };
    const fill = () => {
      const q = input.value.trim(), here = [...this.sides.red, ...this.sides.blue], found = this.app.search.results(q).filter((x) => x.kind === "team"), rows = found.filter((x) => !here.includes(x.num));
      list.innerHTML = rows.map((x, i) => `<li role="presentation"><a role="option" id="cpO-${a}-${i}" aria-selected="false" tabindex="-1" data-in="${esc(x.num)}" href="${this.with(a, x.num)}">${iconHtml(this.icons, x.num)} <b>${esc(x.num)}</b> <span class="dim">${esc(x.sub || "")}</span></a></li>`).join("")
        || `<li class="q-none dim" role="presentation">${found.length ? "Already on this page" : "No team found"}</li>`;
      links = [...list.querySelectorAll("a")];
      open(!!q); if (q && links.length) mark(0);
      $("cpSaid").textContent = q && !links.length ? list.textContent : "";
    };
    input.addEventListener("input", fill);
    input.addEventListener("focus", () => { if (input.value.trim()) fill(); });
    input.addEventListener("blur", () => open(false));
    list.addEventListener("mousedown", (e) => e.preventDefault()); // the field keeps the focus while the list is used
    list.addEventListener("click", (e) => { const x = e.target.closest("[data-in]"); if (x && !(e.metaKey || e.ctrlKey || e.shiftKey)) this.focus = { side: a, next: true, said: `${x.dataset.in} added.` }; }); // js/route.js follows the link
    input.addEventListener("keydown", (e) => {
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && links.length) { e.preventDefault(); if (list.classList.contains("hidden")) open(true); mark((at + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length); }
      else if (e.key === "Enter") { e.preventDefault(); if (links[at]) links[at].click(); }
      else if (e.key === "Escape" && !list.classList.contains("hidden")) { e.preventDefault(); open(false); }
    });
  }

  // the page is drawn anew after each change: the focus goes on to where the next team is typed, or to the side's name
  refocus() {
    const f = this.focus;
    this.focus = null;
    if (!f) return;
    $("cpSaid").textContent = f.said;
    ((f.next && ($(`cpQ-${f.side}`) || $(`cpQ-${f.side === "red" ? "blue" : "red"}`))) || $(`cpH-${f.side}`)).focus({ preventScroll: true });
  }

  // the team page's own sentence about the start, for the event it opens on
  async starts(facts) {
    for (const f of facts) {
      const el = [...document.querySelectorAll("#cpStarts [data-start]")].find((x) => x.dataset.start === f.team), has = f.evs.filter((e) => e.games.length);
      if (!el) return;
      if (!has.length) { el.textContent = "Not known: no tracked autos."; continue; }
      const ek = firstEvent(has), ev = has.find((e) => e.ek === ek), metas = await metasOf(ev.games, f.team);
      if (!el.isConnected) return; // another page, or other teams
      const autos = autosOf(ev.games, metas);
      el.innerHTML = eventWords(f.team, `At ${esc(ev.name)}`, this.app.field, { starts: byStart(autos), autos: autos.filter((a) => !startUnknown(a.r)).length, heat: { matches: 0 } }) || `Not known: too few autos seen at ${esc(ev.name)}.`;
    }
  }
}
