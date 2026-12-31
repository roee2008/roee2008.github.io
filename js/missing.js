// The page for an address with nothing behind it: an event, team or match we do not have, or an address that is no page. A picture of the field from
// above, drawn here: the tracking box looks everywhere, and the robot is always just behind it. With reduced motion it stands still.
import { esc } from "./data.js";
import { eventLine } from "./eventnames.js";
import { eventUrl, teamUrl, yearOf } from "./tba.js";
import { eventInfo } from "./pages.js";
import { soonLinks } from "./queue.js";

// the places the box looks at, in turn (the picture is 360 x 190), and what it says there
const STOPS = [[54, 54, "nope"], [180, 48, "nobody here"], [306, 58, "not here either"], [298, 140, "only fuel"], [180, 146, "hm"], [58, 140, "still nothing"]];
const LOOP = 17000, SLOT = 1 / STOPS.length, STILL = 1; // STILL: where the box is when nothing moves
// the fuel: from, to, and when it rolls, as shares of the loop; the first five pass while the box is at "only fuel"
const FUEL = [[346, 128, 262, 146, 0.44, 0.62], [346, 150, 278, 156, 0.46, 0.64], [346, 140, 286, 134, 0.45, 0.6], [340, 172, 306, 151, 0.47, 0.61], [346, 116, 318, 130, 0.48, 0.66],
  [14, 100, 140, 168, 0.05, 0.3], [14, 112, 158, 160, 0.07, 0.33], [14, 84, 150, 30, 0.7, 0.93], [14, 72, 134, 66, 0.72, 0.94], [205, 16, 214, 112, 0.78, 0.96], [230, 172, 200, 90, 0.2, 0.42], [140, 16, 160, 104, 0.24, 0.48]];

const at = (i) => STOPS[(i + STOPS.length) % STOPS.length];
// the robot's place while the box is at stop i: where the box has just been, turned to the box
export const robotAt = (i) => { const [x, y] = at(i - 1), [a, b] = at(i); return { x, y, turn: (Math.atan2(b - y, a - x) * 180) / Math.PI }; };

// what the page says: [title, text (HTML)]
// soon: the events of a missing team that are not processed yet (queue.js)
export function missingWords(kind, id, event = null, soon = []) {
  const q = `<b class="ms-id">${esc(id || "")}</b>`, out = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
  if (kind === "event") return ["We're still working on this one", `We have no matches from ${q} yet. Events are added one by one.${yearOf(id) ? ` Until then, ${out(eventUrl(id), "The Blue Alliance")} may have its results.` : ""}`];
  if (kind === "team" && soon.length) return ["We haven't seen this team yet", `Team ${q} played at ${soonLinks(soon)}. ${soon.length > 1 ? "Those events are" : "That event is"} not processed yet, so there are no numbers.`];
  if (kind === "team") return ["We haven't seen this team yet", /^\d{1,5}$/.test(id) ? `No match of team ${q} is on this site so far. ${out(teamUrl(id), "The Blue Alliance")} may know where it plays.` : `${q} is not a team number we know.`];
  if (kind === "match") return ["We can't find this match", `${id ? `${q} is not among the matches we have tracked.` : "This address names no match."}${event ? ` <a href="/event/${encodeURIComponent(event.key)}/matches">See the matches of ${esc(event.name)}</a>` : ""}`];
  return ["Nothing here but fuel", "We looked all over the field, and there is no page at this address."];
}

function picture() {
  const [bx, by, say] = STOPS[STILL], r = robotAt(STILL);
  const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => `M${x * 23} ${y * 11}V${y * 20}H${x * 14}`).join("");
  return `<svg class="ms-field" viewBox="0 0 360 190" aria-hidden="true" focusable="false">
    <rect class="carpet" x="10" y="12" width="340" height="166"/><rect class="zr" x="10" y="12" width="83" height="166"/><rect class="zb" x="267" y="12" width="83" height="166"/>
    <path class="mid" d="M180 12V178"/>
    <path class="trench" d="M93 12h24v32.5h-24zM93 145.5h24v32.5h-24zM243 12h24v32.5h-24zM243 145.5h24v32.5h-24z"/>
    <path class="br" d="M93 44.5h24v101h-24z"/><path class="bb" d="M243 44.5h24v101h-24z"/><path class="hr" d="M93 83h24v24h-24z"/><path class="hb" d="M243 83h24v24h-24z"/>
    <rect class="edge" x="10" y="12" width="340" height="166"/><path class="wr" d="M10 12V178"/><path class="wb" d="M350 12V178"/>
    ${FUEL.map(([, , x, y]) => `<circle class="fuel" r="4" style="transform:translate(${x}px,${y}px)"/>`).join("")}
    <g class="bot" style="transform:translate(${r.x}px,${r.y}px)"><g class="turn" style="transform:rotate(${r.turn.toFixed(0)}deg)"><rect x="-11" y="-11" width="22" height="22" rx="2.5"/><path d="M12.5-5 19 0 12.5 5z"/></g><text y="5">?</text></g>
    <g class="hunt" style="transform:translate(${bx}px,${by}px)"><g class="grip"><rect x="-23" y="-20" width="46" height="40"/><path d="${corner}"/></g>${STOPS.map((s) => `<text y="-26" opacity="${s[2] === say ? 1 : 0}">${s[2]}</text>`).join("")}</g>
  </svg>`;
}

// everything moves on one clock, a loop of LOOP ms; the browser does the work
function play(svg) {
  const run = (el, frames) => el.animate(frames, { duration: LOOP, iterations: Infinity }), move = (x, y) => `translate(${x}px,${y}px)`, n = STOPS.length;
  const box = [], grip = [], bot = [], turn = [];
  let angle = robotAt(-1).turn;
  const toward = (to) => (angle += ((((to - angle) % 360) + 540) % 360) - 180); // the short way round
  for (let i = 0; i < n; i++) {
    const t = i * SLOT, [px, py] = at(i - 1), [x, y] = at(i), a = robotAt(i - 1), b = robotAt(i);
    // off to the next stop, a look to both sides, then it closes in
    box.push({ offset: t, transform: move(px, py), easing: "ease-in-out" }, { offset: t + SLOT * 0.32, transform: move(x + 5, y) }, { offset: t + SLOT * 0.42, transform: move(x - 4, y + 2) }, { offset: t + SLOT * 0.5, transform: move(x, y) });
    grip.push({ offset: t, transform: "scale(1)" }, { offset: t + SLOT * 0.12, transform: "scale(1.25)" }, { offset: t + SLOT * 0.44, transform: "scale(1.25)" }, { offset: t + SLOT * 0.54, transform: "scale(0.94)" }, { offset: t + SLOT * 0.6, transform: "scale(1)" });
    // the robot waits until the box has gone, slips into its place, and turns to look after it
    if (!i) turn.push({ offset: 0, transform: `rotate(${angle}deg)` });
    bot.push({ offset: t, transform: move(a.x, a.y) }, { offset: t + SLOT * 0.4, transform: move(a.x, a.y), easing: "ease-in-out" }, { offset: t + SLOT * 0.78, transform: move(b.x, b.y) });
    turn.push({ offset: t + SLOT * 0.7, transform: `rotate(${angle}deg)` }, { offset: t + SLOT * 0.95, transform: `rotate(${toward(b.turn)}deg)` });
  }
  box.push({ offset: 1, transform: move(...at(-1)) }); grip.push({ offset: 1, transform: "scale(1)" });
  bot.push({ offset: 1, transform: move(robotAt(-1).x, robotAt(-1).y) }); turn.push({ offset: 1, transform: `rotate(${angle}deg)` });
  const q = (s) => svg.querySelector(s);
  run(q(".hunt"), box); run(q(".grip"), grip); run(q(".bot"), bot); run(q(".turn"), turn);
  svg.querySelectorAll(".hunt text").forEach((el, i) => {
    const a = (i + 0.52) * SLOT, b = (i + 1) * SLOT;
    run(el, [{ offset: 0, opacity: 0 }, { offset: a, opacity: 0 }, { offset: a + 0.008, opacity: 1 }, { offset: Math.min(b, 0.99), opacity: 1 }, { offset: Math.min(b + 0.008, 1), opacity: 0 }, { offset: 1, opacity: 0 }]);
  });
  svg.querySelectorAll(".fuel").forEach((el, i) => {
    const [x, y, x1, y1, a, b] = FUEL[i], end = Math.min(b + 0.05, 0.99);
    run(el, [{ offset: 0, opacity: 0, transform: move(x, y) }, { offset: a, opacity: 0, transform: move(x, y) }, { offset: a + 0.01, opacity: 1, transform: move(x, y), easing: "ease-out" },
      { offset: b, opacity: 1, transform: move(x1, y1) }, { offset: end, opacity: 1, transform: move(x1, y1) }, { offset: Math.min(end + 0.01, 1), opacity: 0, transform: move(x1, y1) }, { offset: 1, opacity: 0, transform: move(x1, y1) }]);
  });
}

// kind: event, team, match or page. app: for the event a missing match belongs to. Returns the title
export function showMissing(app, el, kind, id, soon = []) {
  const ek = kind === "match" ? String(id || "").split("_")[0] : null, event = ek && app.index.events && app.index.events[ek] ? eventLine(ek, eventInfo(ek)) : null;
  const [title, text] = missingWords(kind, id, event, soon);
  el.innerHTML = `<div class="ms">${picture()}<h1>${title}</h1><p>${text}</p>
    <div class="ms-do"><button type="button" class="dt-get main">Find a team</button><a class="dt-get" href="/events">Browse all events</a></div></div>`;
  el.querySelector("button").onclick = () => document.getElementById("q").focus();
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) play(el.querySelector("svg"));
  return title;
}
