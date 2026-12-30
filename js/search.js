// The search box in the top bar, on every page of the app but /teams (which has its own): teams by number or name, events by the short name the
// site shows, the official name or the key (eventnames.js searchEvent, findEvents). Enter opens the first result, arrow keys move through the list.
import { esc } from "./data.js";
import { TBA, loadTba, nickname } from "./tba.js";
import { go } from "./route.js";
import { eventInfo } from "./pages.js";
import { searchEvent, findEvents, eventFit } from "./eventnames.js";
import { loadIcons, iconHtml } from "./teamicons.js";
import { infoOf, lineOf, stageWords } from "./queue.js";

const $ = (id) => document.getElementById(id);
const MOST = 8;

// teams: [{num, name}], events: from searchEvent. An event that is not processed yet has `soon`, its stage in words; a team that is only at such events
// has `soon`, those events (queue.js): both come after what is on the site and fits as well, but for a team number typed in full.
// A number finds teams. Words find events and teams: a team of exactly that name, the events known
// by those words, teams with a word that begins so, then the rest; the list is only longer than MOST for the first two kinds
export function searchResults(text, teams, events) {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const team = (t) => t.soon ? { kind: "team", href: t.soon.length === 1 ? `/event/${encodeURIComponent(t.soon[0].key)}` : `/queue?q=${t.num}`, num: t.num, name: t.num, sub: `not processed yet: ${t.soon.map((e) => lineOf(e).name).join(", ")}` } : ({ kind: "team", href: `/team/${encodeURIComponent(t.num)}`, num: t.num, name: t.num, sub: t.name });
  const event = (e) => ({ kind: "event", href: `/event/${encodeURIComponent(e.key)}`, name: e.name, sub: e.full, dates: e.soon ? e.soon : e.dates });
  if (/^\d+$/.test(q)) return teams.filter((t) => t.num.startsWith(q)).sort((a, b) => (b.num === q) - (a.num === q) || !!a.soon - !!b.soon || a.num - b.num).slice(0, MOST).map(team);
  const words = q.split(/\s+/), ranks = [[], [], []];
  for (const t of teams.filter((x) => x.name)) {
    const name = t.name.toLowerCase(), parts = name.split(/[^\p{L}\p{N}]+/u);
    if (words.every((w) => name.includes(w))) ranks[name === q ? 0 : words.every((w) => parts.some((p) => p.startsWith(w))) ? 1 : 2].push(team(t));
  }
  const fit = findEvents(events, q), found = [...fit.filter((e) => !e.soon), ...fit.filter((e) => e.soon)], sure = found.filter((e) => eventFit(e, q) === 2), first = [...ranks[0], ...sure.map(event)];
  return [...first, ...ranks[1], ...found.filter((e) => !sure.includes(e)).map(event), ...ranks[2]].slice(0, Math.max(MOST, first.length));
}

export class Search {
  constructor(app) {
    this.app = app; this.input = $("q"); this.list = $("qList"); this.items = [];
    this.input.addEventListener("input", () => this.update());
    this.input.addEventListener("focus", () => this.update());
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    this.list.addEventListener("click", (e) => { if (e.target.closest("a")) this.input.value = ""; this.close(); });
    this.list.addEventListener("keydown", (e) => this.onListKey(e));
    document.addEventListener("click", (e) => { if (!e.target.closest(".search")) this.close(); });
  }

  results(text) {
    if (!this.all) {
      const idx = this.app.index, soon = this.soon || [], here = [...new Set([...Object.keys(idx.events || {}), ...Object.keys(TBA.events)])], eks = [...here, ...soon.map((e) => e.key)], later = new Map();
      for (const e of soon) for (const t of e.teams) if (!idx.teams[t]) later.set(t, [...(later.get(t) || []), e]);
      this.all = [Object.keys(idx.teams).map((num) => ({ num, name: nickname(num) })).concat([...later].map(([num, soon]) => ({ num, name: "", soon }))),
        here.map((ek) => searchEvent(ek, eventInfo(ek), eks)).concat(soon.map((e) => ({ ...searchEvent(e.key, infoOf(e), eks), soon: stageWords(e) })))];
    }
    return searchResults(text, ...this.all);
  }

  update() {
    const again = () => { if (document.activeElement === this.input) this.update(); };
    if (!this.asked) { this.asked = true; loadIcons().then((I) => { this.icons = I; again(); }); }
    if (!this.full) this.full = loadTba(this.app.index).then(() => { this.all = null; again(); });
    if (!this.queued) this.queued = this.app.waiting().then((soon) => { this.soon = soon; this.all = null; again(); if (!soon.length) this.queued = null; });
    const text = this.input.value.trim(), r = this.items = this.results(text);
    this.list.innerHTML = r.map((x) => `<li><a class="${x.kind}" href="${x.href}" aria-label="${esc([`${x.kind} ${x.name}`, x.sub, x.dates].filter(Boolean).join(", "))}">${x.kind === "team"
      ? `${iconHtml(this.icons, x.num)} <b>${esc(x.name)}</b> <span class="dim">${esc(x.sub)}</span>`
      : `<b>${esc(x.name)}</b><span class="q-sub"><span>${esc(x.sub)}</span><span>${esc(x.dates)}</span></span>`}</a></li>`).join("")
      + (text && !r.length ? `<li class="q-none dim">Nothing found</li>` : "");
    this.list.scrollTop = 0;
    this.list.classList.toggle("hidden", !text);
    this.input.setAttribute("aria-expanded", String(!!text));
  }

  close() { this.list.classList.add("hidden"); this.input.setAttribute("aria-expanded", "false"); }

  onKey(e) {
    const first = this.list.querySelector("a");
    if (e.key === "Enter") { e.preventDefault(); if (this.items[0]) { go(this.items[0].href); this.input.value = ""; this.close(); this.input.blur(); } }
    else if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
    else if (e.key === "Escape") { this.close(); this.input.blur(); }
  }

  onListKey(e) {
    const links = [...this.list.querySelectorAll("a")], i = links.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); (links[i + 1] || links[i]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); i > 0 ? links[i - 1].focus() : this.input.focus(); }
    else if (e.key === "Escape") { this.close(); this.input.focus(); }
  }
}
