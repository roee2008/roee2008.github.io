// The Queue page (/queue, /queue?q=177): how much of the season is processed, what is being worked on, and when an event's turn comes. Everything on it
// is from /data/queue.json (queue.js), made anew every hour; index.json only says which events are on the site by now.
import { esc, teamCount } from "./data.js";
import { int, plural } from "./home.js";
import { setAddress } from "./route.js";
import { eventInfo } from "./pages.js";
import { searchEvent, findEvents } from "./eventnames.js";
import { about, findQueued, isAside, isInLine, isWorking, loadQueue, STAGE, STEPS, stageSay, stepsDone, teamIn, waiting, WEAK, whereWhen } from "./queue.js";

const $ = (id) => document.getElementById(id);
const NO_DATES = "The order can change, and we promise no dates.";
const FIRST = 20, OLD = 3 * 3600000;
const href = (key) => `/event/${encodeURIComponent(key)}`;

// "2 hours ago"; from a day on the date itself
export function ago(at, now = Date.now()) {
  const min = Math.max(0, Math.round((now - at) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${plural(min, "minute")} ago`;
  if (min < 24 * 60) return `${plural(Math.round(min / 60), "hour")} ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const clock = (at) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const hourOf = (at) => new Date(at).toLocaleString(undefined, { weekday: "short", hour: "numeric" });
// when the file was made, in the visitor's own time, and a word of warning when that is long ago
export function updatedSay(at, now = Date.now()) {
  if (!at) return "";
  const day = new Date(at).toDateString() === new Date(now).toDateString() ? "" : `${new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, `;
  return now - at > OLD ? `Last updated ${day}${clock(at)}. That is a while ago, so things may have moved on since.` : `Updated ${day}${clock(at)}. A new version comes every hour.`;
}

// matches processed in each hour: a bar an hour, hours without any included. The last hour is not over yet, so it is fainter
export function hoursHtml(hours) {
  if (hours.length < 3) return "";
  const H = 3600000, a = hours[0].at, n = Math.min(72, Math.round((hours[hours.length - 1].at - a) / H) + 1), by = new Map(hours.map((h) => [Math.round((h.at - a) / H), h.n]));
  const all = Array.from({ length: n }, (_, i) => by.get(i) || 0), top = Math.max(1, ...all), sum = all.reduce((x, y) => x + y, 0);
  return `<figure class="qp-hours"><figcaption>Matches processed each hour</figcaption>
    <div class="plot"><span class="top">${int(top)}</span><svg viewBox="0 0 ${n * 10} 100" preserveAspectRatio="none" role="img" aria-label="${int(sum)} matches in ${plural(n, "hour")}, at most ${int(top)} in one hour">${all.map((v, i) => (v ? `<rect x="${i * 10 + 1}" y="${(100 - (v / top) * 100).toFixed(1)}" width="8" height="${((v / top) * 100).toFixed(1)}"${i === n - 1 ? ` class="now"` : ""}/>` : "")).join("")}</svg></div>
    <div class="axis"><span>${hourOf(a)}</span><span>${hourOf(a + (n - 1) * H)}</span></div></figure>`;
}

const sub = (e) => [whereWhen(e), e.matches ? plural(e.matches, "match", "matches") : ""].filter(Boolean).join(", ");
const weak = (e) => (e.weak && !isAside(e) ? `<small class="weak">${WEAK}</small>` : "");
function workRow(e) {
  const at = STEPS.indexOf(e.stage), n = e.stage === "finding" ? e.found : e.stage === "naming" ? e.named : null, count = n !== null && e.total ? `, ${int(n)} of ${plural(e.total, "match", "matches")}` : "";
  return `<li><a href="${href(e.key)}"><b>${esc(e.name)}</b><span class="sub">${STAGE[e.stage].word}${count}</span>
    <span class="steps" role="img" aria-label="Step ${at + 1} of ${STEPS.length}">${stepsDone(e).map((v) => `<i${v === null ? ` class="on"` : ""}><i style="width:${v === null ? 100 : Math.round(v * 100)}%"></i></i>`).join("")}</span>${weak(e)}</a></li>`;
}
const lineRow = (e) => `<li><a href="${href(e.key)}"><span class="n">${e.at}</span><span class="what"><b>${esc(e.name)}</b><span class="sub">${esc(sub(e))}</span>${weak(e)}</span></a></li>`;
const asideRow = (e) => `<li><a href="${href(e.key)}"><b>${esc(e.name)}</b><span class="sub">${esc(STAGE[e.stage].say)}.</span></a></li>`;
const foundRow = (e) => `<li><a href="${href(e.key)}"><b>${esc(e.name)}</b><span class="sub">${esc(sub(e))}</span><span class="say">${esc(stageSay(e))}</span>${weak(e)}</a></li>`;

export class QueueView {
  constructor(app) { this.app = app; }

  async show() {
    const el = $("view-queue"), turn = this.app.turn, q = await loadQueue();
    if (turn !== this.app.turn) return;
    const head = `<div class="page-head"><h1>Processing queue</h1></div>`;
    if (!q) { el.innerHTML = `<div class="qp">${head}<p>The queue is not available at the moment. <a href="/events">The events that are ready</a> are all here.</p></div>`; return; }
    const index = this.app.index, all = (this.all = waiting(q, index)), now = all.filter(isWorking), line = all.filter(isInLine), aside = all.filter(isAside), share = q.expected ? Math.min(1, q.processed / q.expected) : 0;
    const added = q.added.filter((e) => (index.events || {})[e.key]);
    el.innerHTML = `<div class="qp">${head}
      ${share ? `<p class="qp-lead"><b>${Math.round(share * 100)}%</b> of the 2026 season is processed: ${int(q.processed)} of about ${about(q.expected)} matches.</p>
      <div class="qp-bar" aria-hidden="true"><i style="width:${(share * 100).toFixed(1)}%"></i></div>` : ""}
      <p class="qp-pace">${q.perDay ? `About ${about(q.perDay)} matches a day at the present pace. ` : ""}${updatedSay(q.updated)}</p>
      ${hoursHtml(q.hours)}
      <form class="qp-find" role="search"><label for="queueQ">When does an event come?</label><input type="search" id="queueQ" placeholder="Team number or event" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></form>
      <div id="queueFound" aria-live="polite"></div>
      <div id="queueAll">
        ${now.length ? `<h2>Being worked on now</h2><ul class="qp-list qp-work">${now.map(workRow).join("")}</ul>` : ""}
        ${line.length ? `<h2>In line <span>${plural(line.length, "event")}</span></h2><p class="note">${NO_DATES}</p><ol class="qp-list qp-line">${line.slice(0, FIRST).map(lineRow).join("")}</ol>
        ${line.length > FIRST ? `<button type="button" class="ec-more" id="queueMore">Show all ${int(line.length)}</button>` : ""}` : ""}
        ${aside.length ? `<h2>Not in line</h2><ul class="qp-list">${aside.map(asideRow).join("")}</ul>` : ""}
        ${added.length ? `<h2>Added lately</h2><ul class="qp-list">${added.map((e) => `<li><a href="${href(e.key)}"><b>${esc(e.name)}</b><span class="sub">${plural(e.matches, "match", "matches")}${e.at ? `, ${ago(e.at)}` : ""}</span></a></li>`).join("")}</ul><p><a href="/events">All events on the site</a></p>` : ""}
      </div></div>`;
    const more = $("queueMore"), box = $("queueQ");
    if (more) more.onclick = () => { el.querySelector(".qp-line").insertAdjacentHTML("beforeend", line.slice(FIRST).map(lineRow).join("")); more.remove(); el.querySelectorAll(".qp-line a")[FIRST].focus({ preventScroll: true }); };
    el.querySelector("form").onsubmit = (e) => { e.preventDefault(); box.blur(); };
    box.value = new URLSearchParams(location.search).get("q") || "";
    box.oninput = () => { const v = box.value.trim(); setAddress(v ? `/queue?q=${encodeURIComponent(v)}` : "/queue"); this.find(v); };
    this.find(box.value.trim());
  }

  // what was typed, answered in place of the lists
  find(typed) {
    $("queueAll").classList.toggle("hidden", !!typed);
    $("queueFound").innerHTML = typed ? foundHtml(typed, this.all, this.app.index) : "";
  }
}

// the answer to a search: the waiting events first, then what is on the site already
export function foundHtml(typed, all, index) {
  const found = findQueued(all, typed), team = teamIn(typed), lists = found.length ? `<ul class="qp-list">${found.map(foundRow).join("")}</ul>` : "";
  if (team) {
    const n = teamCount(index, team), page = n ? `<p><a href="/team/${team}">Team ${team}'s page</a> has ${plural(n, "match", "matches")} already.</p>` : "";
    if (found.length) return `<h2>Team ${team}: ${plural(found.length, "event")} to come</h2>${page}${lists}<p class="note">${NO_DATES}</p>`;
    return n ? `<h2>Team ${team}</h2>${page}<p>We know of no other event of team ${team} that is still to come.</p>` : `<h2>Team ${team}</h2><p>We know of no 2026 event of team ${team}, on the site or in the queue.</p>`;
  }
  const eks = Object.keys(index.events || {}), here = findEvents(eks.map((k) => searchEvent(k, { ...index.events[k], ...eventInfo(k) }, eks)), typed);
  const ready = here.length ? `<h2>On the site already</h2><ul class="qp-list">${here.slice(0, 10).map((e) => `<li><a href="${href(e.key)}"><b>${esc(e.full)}</b><span class="sub">${esc(e.dates)}</span></a></li>`).join("")}</ul>` : "";
  return `${found.length ? `<h2>${plural(found.length, "event")} to come</h2>${lists}<p class="note">${NO_DATES}</p>` : ""}${ready}` || `<p>No 2026 event fits “${esc(typed)}”. Try a team number, a place or a part of the event's name.</p>`;
}

