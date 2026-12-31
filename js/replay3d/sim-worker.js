// Runs the ball simulation of one match away from the page (a module worker, started by replay.js), so that the page can
// show the field and the robots at once and stays smooth. Everything it does is in sim.js, which touches neither the page
// nor three.js; without this worker the replay runs the same code on the page.
//
// In:   { m: the match (the compact file, or sitedata.js's result), field, start: the video frame the view starts at }
// Out:  { part } a few times (sim.js, simulateInParts; part.last is set in the last one), or { error: text }
import { makeGeo, decode, simulateInParts } from "./sim.js";

self.onmessage = ({ data: { m, field, start } }) => {
  try {
    simulateInParts(decode(m, makeGeo(field)), start, (part) => self.postMessage({ part }, [part.kf.buffer]));
  } catch (e) {
    self.postMessage({ error: String((e && e.stack) || e) });
  }
};
