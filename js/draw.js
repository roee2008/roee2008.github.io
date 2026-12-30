// Shared drawing: top-down field (geometry and colours from field.json, i.e. field_geometry.py / render.py),
// robot markers (shape per robot number, shade per robot), dashed rings for coasted positions, shooting rays.

export let STYLE = null;
export function setStyle(field) { STYLE = field.style; }
export const slotColor = (s) => (STYLE ? STYLE.slot_color[s] : "#888");
export const slotShape = (s) => (STYLE ? STYLE.shapes[s[1]] : "circle");
export const lightText = (s) => !!(STYLE && STYLE.slot_light_text.includes(s));
export const allianceColor = (a) => (STYLE ? STYLE.alliance_color[a] : a);

// every 2D canvas of the site is drawn in ordinary memory, not on the graphics card. When the card's process fails (seen in Firefox
// on Windows), the browser empties every canvas that lives there and tells nobody to draw it again: maps became grey boxes.
export const context2d = (canvas) => canvas.getContext("2d", { willReadFrequently: true });

// canvas sized to its CSS box at device-pixel resolution; returns css size and the 2d context (css-px units)
export function fitCanvas(canvas) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = context2d(canvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height, dpr };
}

// field metres -> canvas px; red end (x = length) on the left, far guardrail (y = 0) on top, as the camera
export function fieldTransform(field, w, h, margin = 0.45, pad = 2) {
  const L = field.length, W = field.width;
  const fw = L + 2 * margin, fh = W + 2 * margin;
  const s = Math.min((w - 2 * pad) / fw, (h - 2 * pad) / fh);
  const ox = (w - fw * s) / 2, oy = (h - fh * s) / 2;
  return {
    s, ox, oy, w, h,
    px: (x, y) => [ox + (L + margin - x) * s, oy + (y + margin) * s],
    inv: (cx, cy) => [L + margin - (cx - ox) / s, (cy - oy) / s - margin],
  };
}

function hatch(ctx, color, kind) {
  const c = document.createElement("canvas");
  c.width = c.height = 8;
  const g = context2d(c);
  g.strokeStyle = color; g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 8); g.lineTo(8, 0);
  if (kind === "xx") { g.moveTo(0, 0); g.lineTo(8, 8); }
  g.stroke();
  return ctx.createPattern(c, "repeat");
}

function poly(ctx, T, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => { const [a, b] = T.px(x, y); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
  ctx.closePath();
}

// own: draw the red half as "own alliance" and the blue half as "opponent" in neutral colours (for paths rotated into
// the own-alliance frame, see autoview.ownXY); geometry is unchanged because the field is point-symmetric.
export const OWN_COLORS = { own: "#3f4a5c", ownL: "#c5ccd8", opp: "#8f8f8f", oppL: "#e2e2e2" };
export function drawField(ctx, field, T, { labels = true, dim = false, own = false } = {}) {
  const st = field.style, L = field.length, W = field.width, zb = field.zone_bounds;
  const RED = own ? OWN_COLORS.own : st.field_red, BLUE = own ? OWN_COLORS.opp : st.field_blue;
  const RED_L = own ? OWN_COLORS.ownL : st.field_red_light, BLUE_L = own ? OWN_COLORS.oppL : st.field_blue_light;
  const rect = (x0, y0, x1, y1) => {
    const [a, b] = T.px(x0, y0), [c, d] = T.px(x1, y1);
    return [Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)];
  };
  ctx.save();
  ctx.fillStyle = "#d8d8d8";
  ctx.fillRect(0, 0, T.w, T.h);
  ctx.fillStyle = "#e9e9e6";
  ctx.fillRect(...rect(0, 0, L, W));
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = BLUE_L; ctx.fillRect(...rect(0, 0, zb.blue_alliance_zone[1], W));
  ctx.fillStyle = RED_L; ctx.fillRect(...rect(zb.red_alliance_zone[0], 0, L, W));
  ctx.globalAlpha = 1;
  const lw = Math.max(0.75, T.s * 0.03);
  // zone boundaries (dashed, alliance colour) and centre line
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = lw;
  for (const [lo, hi] of Object.values(zb)) {
    for (const x of [lo, hi]) {
      if (x <= 0 || x >= L || Math.abs(x - field.center_x) < 1e-6) continue;
      ctx.strokeStyle = x < field.center_x ? BLUE : RED;
      const [a, b] = T.px(x, 0), [, d] = T.px(x, W);
      ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(a, d); ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = "#595959";
  { const [a, b] = T.px(field.center_x, 0), [, d] = T.px(field.center_x, W);
    ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(a, d); ctx.stroke(); }
  // elements
  for (const e of field.elements) {
    const c = e.alliance === "blue" ? BLUE : RED, cl = e.alliance === "blue" ? BLUE_L : RED_L;
    poly(ctx, T, e.poly);
    ctx.lineWidth = lw;
    if (e.kind === "hub") { ctx.globalAlpha = 0.9; ctx.fillStyle = c; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = "#000"; ctx.stroke(); }
    else if (e.kind === "bump") { ctx.fillStyle = cl; ctx.fill(); ctx.fillStyle = hatch(ctx, c, "//"); ctx.fill(); ctx.strokeStyle = c; ctx.stroke(); }
    else if (e.kind === "trench") { ctx.fillStyle = hatch(ctx, "#4d4d4d", "xx"); ctx.fill(); ctx.strokeStyle = "#4d4d4d"; ctx.stroke(); }
    else if (e.kind === "tower") { ctx.fillStyle = cl; ctx.fill(); ctx.strokeStyle = c; ctx.stroke(); }
    else { ctx.fillStyle = "#fff2a8"; ctx.fill(); ctx.strokeStyle = c; ctx.stroke(); }
  }
  // border, alliance walls, outposts
  ctx.strokeStyle = "#000"; ctx.lineWidth = lw * 1.5;
  ctx.strokeRect(...rect(0, 0, L, W));
  ctx.lineWidth = Math.max(2, T.s * 0.12);
  for (const [x, c] of [[0, BLUE], [L, RED]]) {
    const [a, b] = T.px(x, 0), [, d] = T.px(x, W);
    ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(a, d); ctx.stroke();
  }
  ctx.strokeStyle = "#ffbf00";
  for (const al of ["red", "blue"]) {
    const o = field.outpost[al], hw = field.outpost.width / 2;
    const [a, b] = T.px(o.x, o.y - hw), [, d] = T.px(o.x, o.y + hw);
    ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(a, d); ctx.stroke();
  }
  if (labels && T.s > 22) {
    const fs = Math.max(8, Math.min(11, T.s * 0.28));
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const al of ["red", "blue"]) {
      const [a, b] = T.px(...field.hub[al]);
      ctx.fillStyle = "#fff"; ctx.fillText("HUB", a, b);
    }
    ctx.font = `600 ${fs * 0.9}px system-ui, sans-serif`;
    const near = W - 0.22;
    ctx.fillStyle = RED; ctx.fillText(own ? "OWN ALLIANCE ZONE" : "RED ALLIANCE ZONE", ...T.px(L - 2.0, near));
    ctx.fillStyle = BLUE; ctx.fillText(own ? "OPPONENT ALLIANCE ZONE" : "BLUE ALLIANCE ZONE", ...T.px(2.0, near));
    ctx.fillStyle = "#404040"; ctx.fillText("NEUTRAL ZONE", ...T.px(field.center_x, near));
    if (own) {
      ctx.textAlign = "left"; ctx.fillStyle = RED;
      const [ox, oy] = T.px(L, field.outpost.red.y), [dx, dy] = T.px(L, field.depot_y.red);
      ctx.fillText("OUTPOST", ox + 6, oy - 10);
      ctx.fillText("DEPOT", dx + T.s * 0.75, dy);
    }
  }
  if (dim) { ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.fillRect(0, 0, T.w, T.h); }
  ctx.restore();
}

export function markerPath(ctx, x, y, shape, size) {
  ctx.beginPath();
  if (shape === "circle") ctx.arc(x, y, size, 0, Math.PI * 2);
  else if (shape === "square") { const s = size * 0.85; ctx.rect(x - s, y - s, 2 * s, 2 * s); }
  else { const s = size * 1.2; ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.95, y + s * 0.65); ctx.lineTo(x - s * 0.95, y + s * 0.65); ctx.closePath(); }
}

// detected: filled shade with an outline; coasted (estimated): hollow shade + dashed ring
export function drawMarker(ctx, x, y, slot, size, { coasted = false, outline = "#fff", ring = size * 1.75 } = {}) {
  const c = slotColor(slot), shape = slotShape(slot);
  ctx.save();
  if (!coasted) {
    markerPath(ctx, x, y, shape, size);
    ctx.fillStyle = c; ctx.fill();
    ctx.lineWidth = Math.max(1.5, size * 0.22); ctx.strokeStyle = outline; ctx.stroke();
  } else {
    markerPath(ctx, x, y, shape, size);
    ctx.lineWidth = Math.max(3, size * 0.5); ctx.strokeStyle = "rgba(20,20,20,0.75)"; ctx.stroke();
    ctx.lineWidth = Math.max(2, size * 0.32); ctx.strokeStyle = c; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, ring, 0, Math.PI * 2);
    ctx.setLineDash([Math.max(3, ring * 0.35), Math.max(3, ring * 0.3)]);
    ctx.lineWidth = Math.max(1.5, size * 0.22); ctx.strokeStyle = c; ctx.stroke();
  }
  ctx.restore();
}

// "seen in alliance camera" (data.js stateAt "v"): a small camera pictogram (body + lens) centred at x, y, about
// 1.3 * size wide; light grey with a dark outline, so it reads on the light map and on video without shouting.
// The same shape as VIEW_MARK_SVG (the keys).
export function drawViewMark(ctx, x, y, size) {
  const w = Math.max(9, size * 1.3), h = w * 0.62, bw = w * 0.68, r = Math.min(2, h * 0.25);
  const x0 = x - w / 2, y0 = y - h / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x0, y0, bw, h, r) : ctx.rect(x0, y0, bw, h);
  ctx.moveTo(x0 + bw + w * 0.02, y - h * 0.12); ctx.lineTo(x0 + w, y0); ctx.lineTo(x0 + w, y0 + h); ctx.lineTo(x0 + bw + w * 0.02, y + h * 0.12); ctx.closePath();
  ctx.lineJoin = "round"; ctx.lineWidth = 2.2; ctx.strokeStyle = "rgba(20,20,20,0.85)"; ctx.stroke();
  ctx.fillStyle = "#e4e6ea"; ctx.fill();
  ctx.restore();
}
export const VIEW_MARK_SVG = `<svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M2.5 2.5h7.5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1zM11.5 5.2L14.5 3v6l-3-2.2z" fill="#e4e6ea" stroke="#141414" stroke-width="1.1" stroke-linejoin="round"/></svg>`;

export function drawRays(ctx, x, y, r0, r1, color, lw = 3) {
  ctx.save();
  ctx.lineCap = "round";
  for (const [w, c] of [[lw + 2, "rgba(20,20,20,0.9)"], [lw, color]]) {
    ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      ctx.moveTo(x + r0 * Math.cos(a), y + r0 * Math.sin(a));
      ctx.lineTo(x + r1 * Math.cos(a), y + r1 * Math.sin(a));
    }
    ctx.stroke();
  }
  ctx.restore();
}

// trail: points [[x, y, coasted], ...] oldest..newest (null = gap); fades with age; coasted segments dashed
export function drawTrail(ctx, pts, color, lw, maxJump = Infinity) {
  const n = pts.length;
  if (n < 2) return;
  ctx.save();
  const base = ctx.globalAlpha;
  ctx.strokeStyle = color; ctx.lineCap = "round";
  for (let k = 1; k < n; k++) {
    const p = pts[k - 1], q = pts[k];
    if (!p || !q) continue;
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > maxJump) continue;
    ctx.globalAlpha = base * (0.15 + 0.85 * (k / (n - 1)));
    const dashed = p[2] || q[2];
    ctx.setLineDash(dashed ? [4, 4] : []);
    ctx.lineWidth = dashed ? Math.max(1, lw - 1) : lw;
    ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
  }
  ctx.restore();
}

// team label box: detected = shade fill; coasted = dark fill, dashed shade border, lightened text (review video).
// With a name state (name "C" | "P" | "U", data.js nameAt; matches exported with the name certainty) the fill says
// how sure the name is and the border's dashes say whether the position is estimated:
//   C  shade fill, white border, team number          P  dark fill, shade border, team number in a light shade
//   U  dark fill, grey border, the slot label in grey  (border dashed while the position is estimated)
// name null: exactly as before.
export function labelSize(ctx, text, fs) {
  ctx.font = `700 ${fs}px system-ui, sans-serif`;
  return { w: ctx.measureText(text).width + 8, h: fs + 6 };
}
export function drawLabel(ctx, text, x, y, slot, coasted, fs, name = null) {
  const { w, h } = labelSize(ctx, text, fs);
  const c = slotColor(slot);
  ctx.save();
  if (name === "C" || name === "P" || name === "U") {
    const dash = coasted ? [4, 3] : [];
    if (name === "C") {
      ctx.fillStyle = c; ctx.fillRect(x, y, w, h);
      ctx.setLineDash(dash); ctx.strokeStyle = "rgba(255,255,255,0.95)"; ctx.lineWidth = coasted ? 1.5 : 1;
      ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
      ctx.fillStyle = lightText(slot) ? "#141414" : "#fff";
    } else if (name === "P") {
      ctx.fillStyle = "rgba(28,29,32,0.9)"; ctx.fillRect(x, y, w, h);
      ctx.setLineDash(dash); ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.fillStyle = lighten(c, 0.5);
    } else {
      ctx.fillStyle = "rgba(28,29,32,0.82)"; ctx.fillRect(x, y, w, h);
      ctx.setLineDash(dash); ctx.strokeStyle = "rgba(160,164,172,0.8)"; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = "#a9adb5";
    }
    ctx.setLineDash([]);
  } else if (coasted) {
    ctx.fillStyle = "rgba(40,40,40,0.92)"; ctx.fillRect(x, y, w, h);
    ctx.setLineDash([4, 3]); ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
    ctx.fillStyle = lighten(c, 0.45);
  } else {
    ctx.fillStyle = c; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.fillStyle = lightText(slot) ? "#141414" : "#fff";
  }
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.fillText(text, x + 4, y + h / 2 + 0.5);
  ctx.restore();
  return { w, h };
}

export function lighten(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.round(v + k * (255 - v));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
export function withAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// greedy label placement (as render.place_labels): rects {x,y,w,h} preferred spots; obstacles rects; bounds
export function placeLabels(items, obstacles, bounds) {
  const placed = [];
  const free = (r, list) => list.every((p) => r.x + r.w <= p.x || p.x + p.w <= r.x || r.y + r.h <= p.y || p.y + p.h <= r.y);
  const clamp = (r) => ({ ...r, x: Math.min(Math.max(r.x, bounds[0]), bounds[2] - r.w), y: Math.min(Math.max(r.y, bounds[1]), bounds[3] - r.h) });
  return items.map((it) => {
    const st = it.h + 2, offs = [];
    for (let k = -3; k <= 5; k++) for (const dx of [0, -0.6 * it.w - 6, 0.6 * it.w + 6]) if (!(k > 0 && dx === 0 && k < 2)) offs.push([dx, k * st]);
    if (it.anchor) offs.push([0, it.anchor[1] + 16 - it.y]);
    offs.sort((a, b) => Math.hypot(a[0], a[1] * (a[1] > 0 ? 1.5 : 1)) - Math.hypot(b[0], b[1] * (b[1] > 0 ? 1.5 : 1)));
    let best = null;
    for (const pass of [0, 1]) {
      for (const [dx, dy] of offs) {
        const r = clamp({ x: it.x + dx, y: it.y + dy, w: it.w, h: it.h });
        if (free(r, placed) && (pass === 1 || free(r, obstacles))) { best = r; break; }
      }
      if (best) break;
    }
    best = best || clamp({ x: it.x, y: it.y, w: it.w, h: it.h });
    placed.push(best);
    return best;
  });
}
