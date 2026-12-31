// "The season in numbers": on the landing page a pile of all the fuel scored (poke it), how far the robots drove set against
// a real distance, and match time in days; on the Events page the figures that need explaining, as plain text. Everything
// comes from season.json, and the comparisons follow the numbers as events are added. Imports only draw.js: the landing
// page loads it on its own.
import { context2d } from "./draw.js";
const int = (v) => (Number.isFinite(+v) && v !== null ? Math.round(+v).toLocaleString("en-US") : "–");
const MILE_M = 1609.344;

const TORONTO = [43.65, -79.38];
const CITIES = [["Houston", 29.76, -95.37], ["Vancouver", 49.28, -123.12], ["London", 51.51, -0.13], ["Tokyo", 35.68, 139.69], ["Sydney", -33.87, 151.21]];
const MATCH_S = 166; // a tracked match from start to end, the usual length in the data (2 min 46 s)

// miles in a straight line over the ground
export function miles([a, b], [c, d]) {
  const r = Math.PI / 180, h = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}
// the next place on the list that is still further than the robots have driven; round the world after the last
export function journey(driven) {
  const stops = CITIES.map(([name, lat, lon]) => ({ name, miles: miles(TORONTO, [lat, lon]) }));
  const next = stops.find((s) => s.miles >= driven);
  return next ? { ...next, share: driven / next.miles, passed: stops.filter((s) => s.miles < driven) } : { name: null, miles: 24901, share: driven / 24901, passed: [] };
}
// one ball in the picture for so many fuel: a round number that gives a pile of 700 to 1,800 balls or so
export function ballUnit(fuel) { return [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find((u) => fuel / u <= 1800) || 100000; }
export function daysHours(seconds) {
  const h = Math.round(seconds / 3600), d = Math.floor(h / 24), one = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return [d ? one(d, "day") : "", h % 24 || !d ? one(h % 24, "hour") : ""].filter(Boolean).join(" ");
}

// where the balls of a heap lie: the length of each row from the ground up, round at the top; the biggest balls that fit
export function heap(n, width, height) {
  for (let d = 18; d > 2; d -= 0.2) {
    const base = Math.floor(width / d), most = Math.floor((height / d - 1) / 0.86) + 1;
    for (let R = Math.ceil(n / base); R <= most; R++) {
      const rows = Array.from({ length: R }, (_, r) => Math.max(1, Math.round(base * (1 - (r / R) ** 1.45) ** 1.15)));
      let extra = rows.reduce((a, b) => a + b, 0) - n;
      if (extra < 0) continue;
      while (extra > 0 && rows[rows.length - 1] <= extra) extra -= rows.pop(); // what is too much comes off the top, then evenly
      for (let r = rows.length - 1; extra > 0; r = r ? r - 1 : rows.length - 1) if (rows[r] > 1) { rows[r]--; extra--; }
      return { d, rows };
    }
  }
  return { d: 2, rows: [n] };
}

function pile(canvas, count, still) {
  const ctx = context2d(canvas);
  let W = 0, H = 0, d = 8, balls = [], sprites = [], raf = 0, last = 0, dropped = still;
  const noise = (i) => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };
  function layout() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const wide = W > 700, span = wide ? W * 0.74 : W - 4, mid = wide ? W * 0.61 : W / 2, h = heap(count, span, H - 26);
    d = h.d; balls = []; let i = 0;
    h.rows.forEach((k, r) => { for (let c = 0; c < k; c++, i++) {
      const x = mid + (c - (k - 1) / 2) * d + (noise(i) - 0.5) * d * 0.25, y = H - d / 2 - 1 - r * d * 0.86 + (noise(i + 9999) - 0.5) * d * 0.16;
      balls.push({ hx: x, hy: y, x: dropped ? x : mid + (noise(i + 77) - 0.5) * span * 0.35, y: dropped ? y : -d - noise(i + 5) * 60, vx: 0, vy: 0, wait: dropped ? 0 : r * 0.05 + noise(i + 3) * 0.35, rest: dropped, shade: i % 3 });
    } });
    sprites = ["#ffe100", "#f7d400", "#ffe93f"].map((color) => {
      const s = document.createElement("canvas"), q = Math.ceil(d * dpr) + 2, g = context2d(s); s.width = s.height = q;
      g.fillStyle = color; g.beginPath(); g.arc(q / 2, q / 2, q / 2 - 1, 0, 7); g.fill();
      g.strokeStyle = "rgba(90,70,0,0.55)"; g.lineWidth = Math.max(1, dpr * 0.7); g.stroke();
      return s;
    });
    draw();
  }
  function draw() { ctx.clearRect(0, 0, W, H); for (const b of balls) ctx.drawImage(sprites[b.shade], b.x - d / 2, b.y - d / 2, d, d); }
  function step(now) {
    const dt = Math.min(0.033, (now - last) / 1000 || 0.016); last = now; let moving = false;
    for (const b of balls) {
      if (b.rest) continue;
      moving = true;
      if (b.wait > 0) { b.wait -= dt; continue; }
      b.vy += 1500 * dt; b.y += b.vy * dt; b.x += b.vx * dt + (b.hx - b.x) * Math.min(1, dt * 5); b.vx *= 0.96;
      if (b.y >= b.hy && b.vy > 0) {
        b.y = b.hy;
        if (b.vy > 160) b.vy *= -0.25; else if (Math.abs(b.x - b.hx) < 0.4) { b.x = b.hx; b.vy = b.vx = 0; b.rest = true; } else b.vy = 0;
      }
    }
    draw();
    raf = moving ? requestAnimationFrame(step) : 0;
  }
  const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
  function poke(e, reach) {
    if (still || !dropped) return;
    const r = canvas.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    let hit = false;
    for (const b of balls) {
      const dx = b.x - px, dy = b.y - py, q = Math.hypot(dx, dy);
      if (q > reach || !b.rest) continue;
      const f = 1 - q / reach; b.vx = dx * 7 * f + (Math.random() - 0.5) * 90; b.vy = -(160 + 330 * f * Math.random()); b.rest = false; hit = true;
    }
    if (hit) run();
  }
  canvas.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") poke(e, 34); });
  canvas.addEventListener("pointerdown", (e) => poke(e, 70));
  layout();
  let w = W;
  if ("ResizeObserver" in window) new ResizeObserver(() => { if (canvas.clientWidth && canvas.clientWidth !== w) { w = canvas.clientWidth; layout(); if (!dropped) return; } }).observe(canvas);
  // the balls fall in once, the first time most of the pile is on screen
  if (!still) {
    const seen = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { seen.disconnect(); run(); dropped = true; } }, { threshold: 0.6 });
    seen.observe(canvas);
  }
}

export function seasonPictures(el, s) {
  const t = s.totals || {};
  const official = t.official_fuel_matches === s.matches, fuel = Math.round(official ? t.official_fuel : t.score_bar_fuel), unit = ballUnit(fuel), balls = Math.round(fuel / unit);
  const driven = t.distance_m / MILE_M, trip = journey(driven), pct = Math.min(100, trip.share * 100);
  const play = s.matches * MATCH_S, shoot = t.shooting_s, blocks = Math.max(1, Math.ceil(Math.max(play, shoot) / 86400));
  const strip = (seconds, cls) => `<div class="sn-days ${cls}" aria-hidden="true">${Array.from({ length: blocks }, (_, i) => `<i><b style="width:${(Math.max(0, Math.min(1, seconds / 86400 - i)) * 100).toFixed(1)}%"></b></i>`).join("")}</div>`;
  el.innerHTML = `<div class="sn-fuel"><p><b>${int(fuel)}</b> fuel scored<span>One dot here is ${int(unit)}</span></p>
      <canvas role="img" aria-label="A pile of ${int(balls)} yellow dots, one for every ${int(unit)} fuel scored"></canvas></div>
    <div class="sn-two">
      <div class="sn-trip"><p><b>${int(driven)}</b> miles driven, all robots together</p>
        <div class="sn-road" aria-hidden="true"><span class="sn-done" style="--to:${pct.toFixed(1)}%"></span>${trip.passed.map((c) => `<i style="left:${((c.miles / trip.miles) * 100).toFixed(1)}%"></i>`).join("")}<span class="sn-bot" style="--to:${pct.toFixed(1)}%"></span></div>
        <p class="sn-ends"><span>Toronto</span><span>${trip.name ? `${trip.name}, ${int(trip.miles)} miles` : `Round the world, ${int(trip.miles)} miles`}</span></p></div>
      <div class="sn-time"><p><b>${daysHours(play)}</b> of matches, back to back</p>${strip(play, "")}
        <p><b>${daysHours(shoot)}</b> of scoring and passing, all robots</p>${strip(shoot, "shoot")}</div>
    </div>`;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  pile(el.querySelector("canvas"), balls, still);
  const trips = el.querySelector(".sn-two");
  if (still) trips.classList.add("go");
  else { const seen = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seen.disconnect(); trips.classList.add("go"); } }, { threshold: 0.5 }); seen.observe(trips); }
}

// what was counted at an event or in the season: { matches, robots, n or s }, or null; from season files of any age
export function countedIn(s, what) {
  if (s[what]) return s[what];
  const x = s.extras || {};
  return s.passes || s.dead || !x.matches || what === "attempts" ? null : { matches: x.matches, robots: x.robot_slots, ...(what === "passes" ? { n: x.passes_own } : { s: x.dead_s }) };
}
export function seasonFigures(s) {
  const t = s.totals || {}, a = countedIn(s, "attempts"), p = countedIn(s, "passes"), d = countedIn(s, "dead"), id = s.identity || {}, some = (q) => (q.matches && q.matches < s.matches ? `, in the ${int(q.matches)} matches checked for it` : "");
  return `<ul class="sn-small">
      <li>${int((s.levels || {}).qm || 0)} qualification and ${int((s.levels || {}).playoff || 0)} playoff matches.</li>
      <li>About ${int(t.robot_fuel_est)} of the fuel was scored by robots, an estimate. The alliances' counts, as read from the video, add up to ${int(t.score_bar_fuel)}.</li>
      ${a && a.robots ? `<li>About ${int(a.n / a.robots)} scoring attempts per robot per match, in or not, where they were counted${a.few ? `; for ${int(a.few)} of ${int(a.robots)} robots too little was seen, so it is more` : ""}.</li>` : t.hub_launches ? `<li>${int(t.hub_launches)} scoring attempts were seen. Many more were not.</li>` : ""}
      ${p ? `<li>${int(p.n)} passes to a robot's own zone, undercounted for now${some(p)}.</li>` : ""}
      ${d ? `<li>Dead time of about ${int(d.s / Math.max(1, d.robots))}\u00a0s per robot per match${some(d)}.</li>` : ""}
      <li>${int(id.software)} of ${int((id.software || 0) + (id.hand || 0))} team names were worked out by software; ${int(id.flagged)} of them are on alliances flagged for a check.</li>
    </ul>`;
}
