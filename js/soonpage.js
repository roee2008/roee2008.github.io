// The page of an event that is not processed yet, at its usual address (/event/<event>): where it stands in the queue (queue.js), and its teams, matches and
// scores from the official results file, data/tba/<event>.json, in the form the processed events' files have. The page does not wait for that file and
// says so in a line when there is none. As soon as index.json has the event, app.js shows its real page instead.
import { dataUrl } from "./datahome.js";
import { esc, loadJSON } from "./data.js";
import { eventRows, bonusRp, matchTable, played } from "./pages.js";
import { eventUrl, fmtDates, teamLink } from "./tba.js";
import { placeOf, seasonWeek } from "./eventnames.js";
import { int, plural } from "./home.js";
import { infoOf, isAside, stageSay, STAGE, WEAK } from "./queue.js";
import { cueRows } from "./scrollcue.js";
import * as C from "./eventcharts.js";

// the official matches as the rows of the site's own match tables; soon: nothing in them is "not tracked"
export const soonRows = (app, ek, ev) => eventRows(app, ek, ev).map((r) => ({ ...r, soon: true }));

// the line under the name: week, dates and place, as exactly as is known
function whenWhere(e, info) {
  const week = seasonWeek(e.key, e.start), dates = info.end_date ? fmtDates(info) : e.start ? `from ${new Date(`${e.start}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}` : "";
  const say = [week ? `Week ${week}` : "", dates, placeOf(info)].filter(Boolean).join(", ");
  return esc(say.replace(/^./, (c) => c.toUpperCase()));
}

export function teamsHtml(e, ev) {
  const names = (ev && ev.teams) || {}, rk = (ev && ev.rankings && ev.rankings.teams) || {}, list = Object.keys(names).length ? Object.keys(names) : e.teams;
  if (!list.length) return "";
  const ranked = list.some((t) => rk[t]), rows = [...list].sort((a, b) => ((rk[a] || {}).rank || 999) - ((rk[b] || {}).rank || 999) || a - b);
  if (!ranked && !Object.keys(names).length) return `<h2>Teams <span class="n">${int(list.length)}</span></h2><p class="sn-teams">${rows.map((t) => teamLink(t, e.key)).join(" ")}</p>`;
  return `<h2>Teams <span class="n">${int(list.length)}</span></h2><ol class="sn-list">${rows.map((t) => { const r = rk[t]; return `<li>${ranked ? `<span class="r">${r ? r.rank : ""}</span>` : ""}${teamLink(t, e.key)}<span class="nm">${esc((names[t] || {}).nickname || "")}</span>${r ? `<span class="wl">${r.wins}–${r.losses}${r.ties ? `–${r.ties}` : ""}</span>` : ""}</li>`; }).join("")}</ol>${ranked ? `<p class="note small">Official rank and record, from the qualification matches.</p>` : ""}`;
}

export function resultsHtml(app, e, ev) {
  const rows = ev ? soonRows(app, e.key, ev) : [], tba = `<a class="tba" href="${esc(eventUrl(e.key))}" target="_blank" rel="noopener">The Blue Alliance</a>`;
  if (!rows.length) return { rows, sky: [], html: `${teamsHtml(e, ev)}<p class="note">Its official results are on ${tba}.</p>` };
  const opts = { ek: e.key }, sky = C.skyline(rows), B = C.bracket(rows), q = rows.filter((r) => !r.playoff), p = rows.filter((r) => r.playoff);
  const table = (list) => { const h = Math.ceil(list.length / 2); return `<div class="ec-two">${[list.slice(0, h), list.slice(h)].filter((l) => l.length).map((l) => matchTable(l, opts)).join("")}</div>`; };
  return { rows, sky, html: `${sky.length >= C.SKY_MIN ? `<h2>Every score</h2>${C.skylineHtml(sky)}` : ""}
    ${p.length ? `<h2>Playoffs</h2>${C.championHtml(B)}${C.bracketHtml(B) || table(p)}` : ""}
    ${teamsHtml(e, ev)}
    ${q.length ? `<h2>Qualification matches</h2>${q.some((r) => played(r.o) && bonusRp(r.o, "red") !== null) ? `<p class="ec-dots"><span class="rps"><i class="on"></i></span> A yellow dot is a bonus ranking point. A win is worth 3 more.</p>` : ""}${table(q)}` : ""}
    <p class="note small">Results from ${tba}.</p>` };
}

export function soonHead(e, info) {
  const about = [whenWhere(e, info), e.matches ? plural(e.matches, "match", "matches") : ""].filter(Boolean).join(". ");
  return `<nav class="crumbs" aria-label="Breadcrumb"><a href="/events">Events</a><span aria-hidden="true">›</span><span>${esc(infoOf(e).short_name)}</span></nav>
    <div class="page-head"><h1>${esc(info.name || e.name)}</h1><p class="dim">${about}.</p></div>`;
}
export function statusHtml(e) {
  return `<div class="sn-box"><p><b>${isAside(e) ? STAGE[e.stage].word : "Not processed yet"}</b> ${esc(stageSay(e))}${e.weak ? ` ${WEAK}` : ""}</p>
    ${isAside(e) ? "" : `<p>Where the robots drove and what each one scored will be here when it is done.</p>`}<p><a href="/queue">See the whole queue</a></p></div>`;
}

export function showSoon(app, el, e) {
  const turn = app.turn, own = infoOf(e);
  el.innerHTML = `<div class="sn-top">${soonHead(e, own)}</div>${statusHtml(e)}<div class="sn-body"></div>`;
  return loadJSON(dataUrl(`tba/${e.key}.json`)).then((ev) => (ev && ev.event && Array.isArray(ev.matches) ? ev : null), () => null).then((ev) => {
    if (turn !== app.turn) return;
    const body = el.querySelector(".sn-body"), R = resultsHtml(app, e, ev);
    if (ev) el.querySelector(".sn-top").innerHTML = soonHead(e, { ...own, ...ev.event });
    body.innerHTML = R.html;
    cueRows(body); C.bindSkyline(body, R.sky); C.bindBracket(body);
  });
}
