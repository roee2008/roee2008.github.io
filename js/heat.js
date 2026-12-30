// Heat maps of where a robot spent its time: one match (the grid in meta.json, js/stats.js) or a team's teleop over many
// matches (added up here from the paths in meta.json, js/teampage.js).
import { context2d, fitCanvas, fieldTransform } from "./draw.js";
import { darkField, ownXY } from "./autoview.js";

const CELL = 0.25; // metres, as in meta.json
export const GAP_S = 2; // out of the camera's sight up to this long, the estimated way between is good enough to count
// Where a robot was in teleop, added up over matches [{meta, slot}], in seconds per cell; its own wall is always at the red end.
// A longer gap is left out: an estimate that long can stand still where the robot was not. So is footage that is not match time (a frozen
// picture or a replay in the broadcast, meta.broadcast_stalls.cuts), through which every track stands still.
export function teleopHeat(field, list) {
  const nx = Math.ceil(field.length / CELL), ny = Math.ceil(field.width / CELL), frames = new Float32Array(nx * ny);
  let n = 0;
  for (const { meta, slot } of list) {
    const r = meta.robots[slot], p = r && r.path, e = meta.events || {};
    if (!p || !Number.isFinite(e.teleop_start) || !Number.isFinite(e.match_end)) continue;
    const dt = p.step / meta.fps, most = GAP_S / dt, i0 = Math.max(0, Math.ceil((e.teleop_start - p.f0) / p.step)), i1 = Math.min(p.x.length - 1, Math.floor((e.match_end - p.f0) / p.step));
    const cuts = ((meta.broadcast_stalls || {}).cuts || (meta.match_window || {}).cuts || []).filter((c) => Array.isArray(c));
    const live = (i) => { const f = p.f0 + i * p.step; return Math.max(0, 1 - cuts.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, f + p.step) - Math.max(a, f)), 0) / p.step); }; // the share of position i's time that is match time
    let any = false;
    for (let i = i0; i <= i1; i++) {
      if (p.status[i] !== "d") { // the whole gap at once, also where it began before teleop
        let a = i, b = i;
        while (a > 0 && p.status[a - 1] !== "d") a--;
        while (b < p.x.length - 1 && p.status[b + 1] !== "d") b++;
        let gap = b - a + 1;
        if (cuts.length) { gap = 0; for (let k = a; k <= b; k++) gap += live(k); }
        if (gap > most) { i = b; continue; }
      }
      if (p.x[i] === null || p.y[i] === null) continue;
      const s = cuts.length ? live(i) : 1;
      if (!s) continue;
      const [x, y] = ownXY(field, p.x[i], p.y[i], r.alliance), cx = Math.min(nx - 1, Math.max(0, Math.floor(x / CELL))), cy = Math.min(ny - 1, Math.max(0, Math.floor(y / CELL)));
      frames[cy * nx + cx] += dt * s; any = true;
    }
    if (any) n++;
  }
  return { nx, ny, cell_m: CELL, frames, matches: n };
}
export function drawTeamHeat(canvas, field, heat) {
  const { ctx: g, w, h } = fitCanvas(canvas);
  if (!(w > 0 && h > 0)) return;
  const T = fieldTransform(field, w, h, 0.1, 0);
  darkField(g, field, T, "own");
  drawHeat(g, T, heat, 0.997); // many matches fill the field evenly: only its favourite spots in yellow
}
// time spent: fades in from nothing, light grey where the robot passed, yellow where it stayed
export function drawHeat(g, T, heat, most = 0.985) {
  const { nx, ny, frames, cell_m } = heat, K = 4, W = nx * K, H = ny * K;
  let a = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = frames[Math.floor(y / K) * nx + Math.floor(x / K)];
  for (let pass = 0; pass < 14; pass++) a = blur(a, W, H);
  const seen = [...a].filter((v) => v > 0.01).sort((p, q) => p - q), top = seen[Math.floor(seen.length * most)]; // one long stop must not hide the rest
  if (!top) return;
  const img = document.createElement("canvas");
  img.width = W; img.height = H;
  const ic = context2d(img), id = ic.createImageData(W, H), lo = [150, 166, 194], hi = [255, 216, 58];
  for (let i = 0; i < a.length; i++) {
    const t = Math.min(1, Math.sqrt(a[i] / top)), k = Math.min(1, Math.max(0, (t - 0.45) / 0.35));
    for (let c = 0; c < 3; c++) id.data[4 * i + c] = lo[c] + (hi[c] - lo[c]) * k;
    id.data[4 * i + 3] = 255 * Math.min(0.92, t * t * (3 - 2 * t) * 1.05);
  }
  ic.putImageData(id, 0, 0);
  g.save();
  const [x0, y0] = T.px(0, 0);
  g.translate(x0, y0); g.scale(-T.s * cell_m / K, T.s * cell_m / K); // x mirrored: red end on the left
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0);
  g.restore();
}
function blur(a, nx, ny) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { let s = 0, k = 0; for (let d = -1; d <= 1; d++) { const xx = x + d; if (xx >= 0 && xx < nx) { s += a[y * nx + xx]; k++; } } t[y * nx + x] = s / k; }
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { let s = 0, k = 0; for (let d = -1; d <= 1; d++) { const yy = y + d; if (yy >= 0 && yy < ny) { s += t[yy * nx + x]; k++; } } o[y * nx + x] = s / k; }
  return o;
}
