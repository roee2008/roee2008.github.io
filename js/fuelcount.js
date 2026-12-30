// Each alliance's fuel, the official count beside ours. Official: The Blue Alliance's hub count (meta.tba, or "off" in
// season_matches.json). Ours, read from the video: the result screen after the match (meta.results_screen), or, where the video has none
// that fits, the last number of the score bar (meta.final), which stops at the buzzer and is usually a little lower; "bar" in
// season_matches.json is the same number. Both check an alliance's total; that says nothing of how it is shared between robots.
const fin = Number.isFinite;
const AL = [["red", "Red"], ["blue", "Blue"]];

// A match whose video shows a play that was stopped and played again: ours is of the first play, the official result of the second
// ("video_of_replayed_play", in meta.json and in season_matches.json's entry of the match)
export const REPLAYED = "This match was played twice. The video and the robots' numbers are from the first play, the official score is from the replay.";
export const isReplayed = (x) => !!x && x.video_of_replayed_play === true;

// A recording that skips the end of the match: the bar's clock jumps from, say, 0:13 to 0:00 and the picture to the field after the
// match. meta.match_window.bar.clock_vs_video_s is how many seconds are missing; below 0 it is a bar that stood still, not a skip.
// From 2 seconds, as match_window.py noteworthy(). The fuel of those seconds comes on the bar at once (closing.<alliance>.balls).
// Matches exported since the fuel stage knows such gaps, anywhere in a match, say it themselves: meta.clock_gaps, a finished sentence
// or two in each one's "note" (clock_gap.py). There the fuel of the gap goes to no robot, so the text below would be wrong.
// The same for a stretch in which the broadcast shows no usable picture of the field: meta.broadcast_stalls.stalls, "note" (stalls.py).
// Parts of the match of which more than half was not shown (meta.not_shown, not_shown.py) are named after that, with what it costs: the robots' numbers over the
// whole match are null then.
const SKIP_S = 2, PART = { auto: "auto", shift1: "the transition", shift2: "shift 1", shift3: "shift 2", shift4: "shift 3", shift5: "shift 4", shift6: "the end game" };
export const partsNotShown = (meta) => ((meta && meta.not_shown) || {}).periods || [];
// such a part of which the broadcast did show a second or more (meta.not_shown.shown_s): "most of" it is missing, not all
export const partlyShown = (meta, p) => (((meta && meta.not_shown) || {}).shown_s || {})[p] >= 1;
export function notShownText(meta) {
  const known = partsNotShown(meta).filter((p) => PART[p]), l = [...known.filter((p) => !partlyShown(meta, p)).map((p) => PART[p]), ...known.filter((p) => partlyShown(meta, p)).map((p) => `most of ${PART[p]}`)];
  return l.length ? `The broadcast did not show ${l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}` : l[0]}, so each robot's fuel and distance for the whole match are not known.` : "";
}
const notes = (l) => (Array.isArray(l) ? l : []).map((g) => g && g.note).filter(Boolean), darkNote = (meta) => notes((meta.broadcast_stalls || {}).stalls).join(" ");
// The stalls' own note says already what was not shown. Where nothing else is missing (no skip in the recording, no late start of the video), only the cost follows it
export function skippedNote(meta) {
  const rec = recordingNote(meta), dark = darkNote(meta), all = notShownText(meta), told = dark && rec === dark && !((meta.events || {}).match_start < 0);
  return [rec, all && told ? "Each robot's fuel and distance for the whole match are not known either." : all].filter(Boolean).join(" ");
}
function recordingNote(meta) {
  const told = notes(meta.clock_gaps), dark = darkNote(meta);
  if (told.length) return [dark, ...told].filter(Boolean).join(" ");
  const w = meta.match_window || {}, s = (w.bar || {}).clock_vs_video_s;
  if (w.applied === false || !fin(s) || s < SKIP_S) return dark;
  const fuel = !partsNotShown(meta).length && AL.some(([a]) => ((w.closing || {})[a] || {}).balls > 0);
  return `${dark && `${dark} `}The recording skips about the last ${Math.round(s)} seconds of this match.${fuel ? " The score bar still gives each alliance's total, but the video does not show who scored in those seconds, so most of that fuel is split between the robots by estimate." : ""}`;
}

// {n, screen} of an alliance: our count, and whether it is the result screen's. A screen the pipeline did not use ("why") is not used here
export function ourCount(meta, a) {
  const x = (meta.results_screen || {})[a], bar = (meta.final || {})[`${a}_fuel`];
  if (x && !x.why && fin(x.auto) && fin(x.teleop)) return { n: x.auto + x.teleop, screen: true };
  return { n: fin(bar) ? Math.round(bar) : null, screen: false };
}
// [{a, name, off, ours, screen}] of a match page's meta.json; empty where the official count is missing
export function matchCounts(meta) {
  const t = meta.tba || {};
  const l = AL.map(([a, name]) => { const o = ourCount(meta, a); return { a, name, off: ((t[a] || {}).hub || {}).totalCount, ours: o.n, screen: o.screen }; });
  return l.every((x) => fin(x.off)) ? l : [];
}
export const diffWords = (off, ours) => (!fin(off) || !fin(ours) ? "" : ours === off ? "the same" : `${Math.abs(ours - off)} ${ours < off ? "fewer" : "more"}`);
export function countsHtml(meta) {
  if (isReplayed(meta)) return `<p class="ec-say">${REPLAYED}</p>`;
  const l = matchCounts(meta);
  if (!l.length) return "";
  const read = l.filter((x) => x.ours !== null), from = !read.length ? "The score in this video could not be read to the end."
    : read.every((x) => x.screen) ? "Our count is read from the result screen in the video, which shows the official result."
    : "Our count is read from the score on the broadcast. It stops at the buzzer, so it is usually a little lower.";
  if (l.every((x) => x.ours === x.off)) return `<p class="note small">Both totals are the same as the official count. They are read from the ${read.every((x) => x.screen) ? "result screen in the video" : "score on the broadcast"}. This checks an alliance's total, not how we share it between the robots.</p>`;
  return `<h2 class="rb-h">Fuel, official and our count</h2>
    <table class="fc"><thead><tr><td></td><th scope="col">Official</th><th scope="col">Our count</th><td></td></tr></thead><tbody>${l.map((x) => `<tr class="${x.a}"><th scope="row">${x.name}</th><td>${x.off}</td><td>${x.ours ?? "–"}</td><td class="d">${x.ours === null ? "not read" : diffWords(x.off, x.ours)}</td></tr>`).join("")}</tbody></table>
    <p class="note small">${from}${read.length ? " This checks how well we read an alliance's total, not how we share it between the robots." : ""}</p>`;
}

// ------------------------------------------------------------------ the match lists: score or fuel
// one alliance (0 red, 1 blue) of a season_matches.json match: [official, ours], null where there is none
export const listCounts = (fm, i) => [fm && fm.off, fm && !isReplayed(fm) && fm.bar].map((x) => (x && fin(x[i]) ? x[i] : null));
export const hasCounts = (rows, figs) => rows.some((r) => r.t && figs && figs.matches && listCounts(figs.matches[r.t.id], 0)[0] !== null);
export function countCell(fm, i) {
  const [off, ours] = listCounts(fm, i);
  return off === null ? `<span class="dim">–</span>` : `<span class="fu"><b>${off}</b><small title="${isReplayed(fm) ? "the video shows a play that was later replayed" : ours === null ? "the score could not be read" : "our count"}">${ours ?? "–"}</small></span>`;
}
export const countSeg = (on) => `<div class="ec-seg" data-seg="count" role="group" aria-label="Show the score or the fuel">${[["score", "Score"], ["fuel", "Fuel"]].map(([id, name]) => `<button type="button" data-c="${id}" class="${on === id ? "on" : ""}" aria-pressed="${on === id}">${name}</button>`).join("")}</div>`;
export function countKey(rows, figs) {
  const d = rows.filter((r) => r.t).flatMap((r) => [0, 1].map((i) => listCounts(figs.matches[r.t.id], i))).filter(([o, b]) => o !== null && b !== null).map(([o, b]) => b - o);
  const m = d.length ? Math.round(d.reduce((a, b) => a + b, 0) / d.length) : 0;
  const own = rows.filter((r) => r.t).map((r) => figs.matches[r.t.id]).filter((m) => listCounts(m, 0)[0] !== null);
  const why = [own.some(isReplayed) ? "the video shows a play that was later replayed" : "", own.some((m) => !isReplayed(m) && [0, 1].some((i) => listCounts(m, i)[1] === null)) ? "the score could not be read" : ""].filter(Boolean);
  return `<p class="ec-say"><b>Large:</b> the official fuel count. <b>Small:</b> ours, read from the result screen in the video, or from the score at the buzzer where there is none.${d.length ? ` Ours is ${m ? `${Math.abs(m)} ${m < 0 ? "lower" : "higher"}` : "the same"} on average.` : ""}${why.length ? ` A dash: ${why.join(", or ")}.` : ""}</p>`;
}
