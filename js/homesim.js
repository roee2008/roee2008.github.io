// The homepage's clip as the live 3D replay (js/replay3d/): the same ten seconds from the spot of the real camera, nothing to touch.
// js/landing.js lets the video and this take turns. Loaded only once the clip plays; if anything is missing (no WebGL 2, no network,
// an older replay) landing.js simply repeats the video.
import { dataUrl, fetchJson } from "./datahome.js";

// The broadcast's field camera at North Bay, solved from 5,464 places where the match's data has a robot both on the field (metres) and
// in the picture (pixels): half of them fit to 0.4 px. Here as a plain lens looking at the middle of the clip (878, 320 in the
// 1920 x 1080 frame), which is within 1.3 px of it for half of the picture. eye in field metres, angles in radians, f in pixels.
const REAL = { eye: [20.548, 16.509, 4.873], yaw: -2.217, pitch: 0.286, roll: 0.03, f: 1935, at: [878, 320] };
// the real camera as the replay's look, for the window { x, y, w, h } of the broadcast frame that the page shows
export function realLook(win) {
  const yaw = REAL.yaw - (win.x + win.w / 2 - REAL.at[0]) / REAL.f, pitch = REAL.pitch + (win.y + win.h / 2 - REAL.at[1]) / REAL.f, r = REAL.eye[2] / Math.sin(pitch);
  const d = [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw)];
  return { target: [REAL.eye[0] + r * d[0], REAL.eye[1] + r * d[1], 0], radius: r, az: yaw + Math.PI, pol: Math.PI / 2 - pitch, fov: (360 / Math.PI) * Math.atan(win.h / 2 / REAL.f), roll: REAL.roll };
}
// { at(frame, win) draws a frame of the clip as the real camera shows it in that window; ready: resolves when the balls of the last frame are there }
export async function openSim(root, { match, version, teamTypes, first, last, follow }) {
  if (!document.createElement("canvas").getContext("webgl2")) throw new Error("no WebGL 2");
  const get = (u) => fetchJson(u, { credentials: "same-origin" });
  const file = (f) => dataUrl(`${encodeURIComponent(match)}/${f}`, version), [frames, meta, field, replay] = await Promise.all([get(file("frames.json")), get(file("meta.json")), get(dataUrl("field.json")), import("./replay3d/replay.js")]);
  const start = meta.events.match_start, sec = (f) => (f - start + 1e-3) / meta.fps;
  const h = await replay.mount(root, { matchId: match, siteData: { frames, meta }, field, teamTypes, time: sec(first), autoplay: false, clock: "host", ui: "none", keyboard: "none", select: follow });
  // the browser's graphics failed: the page goes back to the video alone
  let lost = false;
  for (const el of root.children) { const c = el.shadowRoot && el.shadowRoot.querySelector("canvas.view"); if (c) c.addEventListener("webglcontextlost", () => { lost = true; }); }
  if (!h.setLook || (h.status && h.status.level === "none")) { h.destroy(); throw new Error("this replay cannot be shown here"); }
  // the balls of the whole clip, then two pictures drawn: only then may the page fade to it
  const ready = Promise.resolve(h.whenBalls ? h.whenBalls(sec(last)) : null).then(() => { if (h.status && h.status.balls === "failed") throw new Error("the balls could not be worked out"); })
    .then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return {
    ready, lost: () => lost,
    at(f, win) { h.seek(sec(first + f)); h.setLook(realLook(win), 0); },
    close() { h.destroy(); },
  };
}
