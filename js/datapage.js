// The Data page (/data[?match=<id>]): the site's files, for anyone to use. Spreadsheets of the season or one event (made here, in the
// browser, from season.json and season_matches.json, so they are never older than the site), a whole event or one match in full
// (the two JSON files behind each match's pages, and a match's positions as a spreadsheet), and a short script. The files are in metres; the
// spreadsheets are in feet, like the pages. A whole event is one ZIP, made with every export (dashboard/event_zips.py). Passes are not in the spreadsheets on purpose (data.js PASS_NOTE).
import { dataUrl, PUBLIC_DATA } from "./datahome.js";
import { esc, loadJSON, matchFiles, toFt, SLOTS } from "./data.js";
import { TBA, nickname } from "./tba.js";
import { loadSeason, loadFigures, fin, int, plural } from "./home.js";
import { eventLine, groupLines } from "./eventnames.js";
import { eventInfo, eventRows } from "./pages.js";
import { isReplayed } from "./fuelcount.js";

const $ = (id) => document.getElementById(id);
export const REPO = "https://github.com/jonathannorris/frc-vision-scout";
// the pages about the project, [address, name, what]: public artifacts and one page of the repository, kept up to date (the README lists them too)
export const PAGES_ABOUT = [
  ["https://claude.ai/artifact/UjrL9TJNk6RH7gGhd6r3hW", "How it works", "every step from video to numbers"],
  ["https://claude.ai/artifact/Fa1xqieDjpE6CW8d6sepD9", "Tracking on real video", "the data on match video"],
  ["https://claude.ai/artifact/AghFgbcMYTcJBcuiqyyt3w", "The 3D replay", "what in it is simulated"],
  ["https://claude.ai/artifact/74RF6hZog1WG9kdNo87tiM", "Simulated matches", "made to test the software"],
  [`${REPO}/blob/main/hosting/README.md`, "Hosting", "how the site runs on Cloudflare"],
];
// the big simulated downloads are listed on the simulated matches' own page (and in experiments/synthetic/DATA.md)
const SIM_MORE = "https://claude.ai/artifact/74RF6hZog1WG9kdNo87tiM";
// the pictures our models learned from, for people who want to train their own (docs/training-data.md): on the public clip bucket, not on the site. TRAINING is the
// bumper-number reader's set; MORE_TRAINING the robot finder's, the matcher's and the angle model's
export const TRAINING = { base: "https://pub-5a2d113b61cf4af8a34edaa1f81f73a3.r2.dev/training/bumper-numbers-2026", mb: 2882, real: 454744, rendered: 29945, tars: ["real_strips_00.tar", "real_strips_01.tar", "real_strips_02.tar", "real_strips_03.tar", "real_strips_04.tar", "real_strips_05.tar", "real_strips_06.tar", "real_strips_07.tar", "real_strips_08.tar", "real_strips_09.tar", "real_strips_10.tar", "rendered_strips_00.tar", "rendered_pictures_00.tar", "rendered_pictures_01.tar"], tables: ["real_strips.csv.gz", "rendered_strips.csv.gz", "rendered_pictures.jsonl.gz"] };
const parts = (name, n) => Array.from({ length: n }, (_, i) => `${name}_${String(i).padStart(2, "0")}.tar`), TRAINING_AT = TRAINING.base.replace(/\/[^/]+$/, "");
export const MORE_TRAINING = [
  { name: "robot-finder-2026", base: `${TRAINING_AT}/robot-finder-2026`, mb: 1721, pictures: 19227, tars: [...parts("field_real", 3), ...parts("hard_real", 1), ...parts("simulated", 3), ...parts("houston_real", 2)], tables: ["tiles.csv.gz"] },
  { name: "robot-matcher-2026", base: `${TRAINING_AT}/robot-matcher-2026`, mb: 2001, pictures: 83031, tars: [...parts("plain", 5), ...parts("masked", 4)], tables: ["pictures.csv.gz"] },
  { name: "robot-angle-2026", base: `${TRAINING_AT}/robot-angle-2026`, mb: 1052, pictures: 186569, tars: parts("pictures", 5), tables: ["pictures.csv.gz"] },
];
// no "#" comments in it: the Mac's terminal (zsh) takes them for a command when they are pasted, and then SET stays empty
export const trainingScript = `SET=bumper-numbers-2026
BASE=${TRAINING_AT}/$SET
mkdir -p $SET && cd $SET
curl -O $BASE/SHA256SUMS
awk '{print $2}' SHA256SUMS | while read f; do curl -C - -O "$BASE/$f"; done
`;
// Seconds a match, [step, where, RX 9070 XT (home PC), Mac mini M4], 27 Dec 2026, rounded means of the pipeline's own timing files. PC: 85 matches of 2026vtbur worked through as
// a whole event (43.4 minutes, so 31 s a match) while other steps ran beside them. Mac mini: 2026vtbur_qm1 to qm6, one match at a time (340 s a match). Which way
// the robots face comes out of the first step's pass on the PC and is a pass of its own on the Mac (18 s): counted in the first step for both.
export const STEPS = [
  ["Find the robots and fuel in the video", "Graphics card", 27, 235],
  ["Read the clock, score and fuel off the score bar", "Processor", 16, 33],
  ["Read the bumper numbers", "Graphics card", 3, 3],
  ["Compare each robot with photos of its team's robot", "Graphics card", 8, 75],
  ["Follow each robot across the field", "Processor", 10, 9],
  ["Work out fuel and totals, and write the files", "Processor", 14, 10],
];
// Whole events on the home PC: [event, what its broadcast shows, matches, minutes, seconds a match]
export const EVENT_TIMES = [
  ["NE District UVM Event", "Field camera only", 85, 43, 31],
  ["ONT District University of Waterloo Event", "Field camera and two alliance cameras", 78, 70, 54],
];
// The same five Waterloo matches one after the other on the home PC: 178 s a match with the pipeline of the morning of 23 Dec 2026, 54 s now.
// [step, then, now], seconds of work a match; steps overlap, so they add up to more than the time a match.
// "How accurate is it?": 21 simulated matches against their exact data, 28 Dec 2026, code c91d1441. Typed in, not generated: a new
// measurement replaces the numbers here, in ACCURACY_SAYS and in docs/status.md. The nine were new to the software when they were measured.
// What was measured: the nine, all 21
export const ACCURACY = [
  ["Typical error in a robot's position", "0.5 ft", "0.5 ft"],
  ["Position within 1 foot", "91%", "91%"],
  ["Time robots were detected", "97%", "97%"],
  ["Right team number shown", "98%", "98%"],
  ["No team number shown", "2%", "2%"],
  ["Average error in a robot's fuel", "4 of 93", "5 of 113"],
  ["True fuel inside the range we show", "52 of 54", "123 of 126"],
  ["Scoring attempts found, with the right robot", "94%", "91%"],
  ["Distance driven, measured too short by", "7%", "7%"],
];
export const ACCURACY_SAYS = {
  how: "We drew matches on a computer, so we know exactly where every robot was and what it scored. Then we ran our software on the video. This is how it did on nine simulated matches it had never seen:",
  found: [
    ["Position", "Typically off by about 6 inches, and within 1 foot 91% of the time. Robots were detected 97% of the time."],
    ["Team numbers", "The right number was shown 98% of the time, and no number 2% of the time. In these nine matches it never showed a wrong one."],
    ["Fuel per robot", "Off by 4 on average, with about 93 scored per robot. The true number was inside the range we show for 52 of 54 robots."],
    ["Scoring attempts", "It found 94 of 100 and gave them to the right robot. About 1 in 20 of the attempts it listed had not happened."],
  ],
  real: ["Expect real matches to be less accurate.", "More robots are hidden: in our data for the same nine matches as really played, robots were detected 92% of the time. In an earlier check on real video, with older software, the typical position error was 0.9 ft. Real bumper numbers are harder to read, so the software relies much more on how a robot looks, and this test hardly checks that."],
  notes: ["The other 12 matches were partly used while building the software.", "Scoring attempts are from 8 of the 9 unseen matches and 20 of all 21. One unseen match has a single camera, so its attempts are not counted.", "In two of the nine the camera position had to be set by hand.", "Measured on December 28, 2026."],
};
export const THEN_NOW = [
  ["Read the bumper numbers", 81, 1.2],
  ["Find the robots and fuel", 48, 31],
  ["Check the video and read the score bar", 22, 9],
  ["Work out the fuel", 17, 6.5],
  ["Follow each robot", 14, 9],
  ["Find scoring attempts", 8.4, 2.3],
  ["Compare robots with team photos", 7, 6],
  ["Make the pictures and files", 4, 4.5],
];
const allianceOf = (slot) => (slot[0] === "R" ? "red" : "blue");
const n = (v, dp = 0) => (fin(v) ? +(+v).toFixed(dp) : "");
const ft = (v, dp = 1) => n(toFt(v), dp);

// ------------------------------------------------------------------ the spreadsheets: [column, what it is, value of a row]
export const ROBOT_COLUMNS = [
  ["event", "Event, by its Blue Alliance key", (r) => r.ek],
  ["match", "Match", (r) => r.label],
  ["team", "Team number", (r) => r.team],
  ["alliance", "red or blue", (r) => allianceOf(r.slot)],
  ["fuel", "Fuel it scored, estimated", (r) => n(r.f.fuel)],
  ["fuel_low", "Low end of that estimate", (r) => n(r.f.fuel_lo)],
  ["fuel_high", "High end of that estimate", (r) => n(r.f.fuel_hi)],
  ["fuel_auto", "Of the fuel, how much in autonomous", (r) => n(r.f.auto)],
  ["fuel_grade", "How narrow the range is: A is the narrowest, D the widest", (r) => r.f.grade || ""],
  ["attempts", "Scoring attempts, in or not. Empty where they are not counted yet, or where too few were seen", (r) => (r.f.att_few ? "" : n(r.f.att))],
  ["attempts_low", "Low end of the attempts", (r) => (r.f.att_few ? "" : n(r.f.att_lo))],
  ["attempts_high", "High end of the attempts", (r) => (r.f.att_few ? "" : n(r.f.att_hi))],
  ["distance_ft", "Distance driven, in feet", (r) => ft(r.f.dist_m, 0)],
  ["defence_s", "Seconds of close defence", (r) => n(r.f.def_s, 1)],
  ["defended_s", "Seconds it was defended itself", (r) => n(r.f.defd_s, 1)],
  ["alliance_fuel", "Its alliance's fuel, read from the video", (r) => n(r.bar)],
  ["alliance_score", "Its alliance's official score. Empty where the match was played twice: the video is of the first play, the score of the second", (r) => n(r.score)],
  ["opponent_score", "The other alliance's official score, or empty in the same way", (r) => n(r.against)],
  ["match_key", "Match, by its Blue Alliance key; this site's files have the same name", (r) => r.id],
  ["slot", "The robot's place in the match files: R1 to R3, B1 to B3 (not the driver station)", (r) => r.slot],
];
const share = (...v) => (v.every(fin) ? n(v.reduce((a, b) => a + +b, 0), 3) : "");
export const TEAM_COLUMNS = [
  ["team", "Team number", (r) => r.team],
  ["name", "Team name", (r) => r.name],
  ["matches", "Matches tracked. Everything after this is an average per match", (r) => r.s.n],
  ["fuel", "Fuel it scored, estimated", (r) => n(r.s.fuel, 1)],
  ["fuel_low", "Low end of that estimate", (r) => n(r.s.fuel_lo, 1)],
  ["fuel_high", "High end of that estimate", (r) => n(r.s.fuel_hi, 1)],
  ["fuel_auto", "Of the fuel, how much in autonomous", (r) => n(r.s.auto, 1)],
  ["attempts", "Scoring attempts, in or not", (r) => n(r.s.att, 1)],
  ["attempts_matches", "How many matches the attempts were counted in", (r) => n(r.s.att_n)],
  ["distance_ft", "Distance driven, in feet", (r) => ft(r.s.dist_m, 0)],
  ["top_speed_ft_s", "Speed it stayed under for 95% of a typical match, in feet per second", (r) => ft(r.s.spd_p95)],
  ["defence_s", "Seconds of close defence", (r) => n(r.s.def_s, 1)],
  ["defended_s", "Seconds it was defended itself", (r) => n(r.s.defd_s, 1)],
  ["own_zone", "Share of the match in its own zone, 0 to 1", (r) => share(r.s.z_own)],
  ["middle", "Share in the middle, bumps and trenches included", (r) => share(r.s.z_mid, r.s.z_bump)],
  ["opponents_zone", "Share in the opponents' zone", (r) => share(r.s.z_opp)],
  ["seen", "Share of the match a camera saw it; the rest is estimated", (r) => share(r.s.det)],
];
export const POSITION_COLUMNS = [
  ["frame", "Video frame"],
  ["time_s", "Seconds since the match started"],
  ["period", "auto, transition or teleop"],
  ["team", "Team number"],
  ["alliance", "red or blue"],
  ["slot", "The robot's place in the match files"],
  ["x_ft", "Feet from the blue wall, toward the red wall (0 to 54.3)"],
  ["y_ft", "Feet across the field, from right to left as the blue drivers see it (0 to 26.5)"],
  ["speed_ft_s", "Speed, in feet per second"],
  ["heading_deg", "Where its front points: 0 is toward the red wall, 90 to the blue drivers' left. Empty where unknown, and in older matches. Read it with heading_sure"],
  ["seen", "yes: a camera saw it in this frame; no: the position is estimated"],
  ["heading_sure", "yes: the heading is sure; angle: only the angle is, the front may be a quarter, half or three-quarter turn away (most of them); guess: both are guesses"],
];
const SURE = { f: "yes", a: "angle", u: "guess" }; // docs/headings.md
export const sizeOf = (bytes) => (bytes >= 1e6 - 5e4 ? `${+(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`);
// a name that begins like a formula is text, also for a spreadsheet program (names come from The Blue Alliance; numbers are not strings here)
const plainText = (v) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const cell = (v) => (/[",\r\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : String(v ?? ""));
export const toCsv = (names, rows) => `${[names, ...rows].map((r) => r.map((v) => cell(plainText(v))).join(",")).join("\r\n")}\r\n`;
const table = (cols, rows) => [cols.map((c) => c[0]), rows.map((r) => cols.map((c) => c[2](r)))];

// a row per robot per match, in the order of the match list; robots that did not play or may not have (no numbers) are left out, as in the team averages. ek: one event, or "" for all
export function robotRows(index, figs, ek = "", events = TBA.events) {
  const official = new Map(Object.values(events).flatMap((e) => ((e && e.matches) || []).map((o) => [o.key, o]))), out = [];
  for (const m of index.matches) {
    if (ek && m.event_key !== ek) continue;
    const x = figs.matches[m.id];
    if (!x) continue;
    const o = isReplayed(x) ? null : official.get(m.tba_match_key);
    for (const slot of SLOTS) {
      const f = figs.get(m.id, slot), a = allianceOf(slot), b = a === "red" ? "blue" : "red";
      if (!f || (x.dnp || []).includes(slot) || (x.doubt || []).includes(slot)) continue;
      out.push({ ek: m.event_key || "", label: m.tba_label || m.id, id: m.id, slot, team: (m.teams || {})[slot] || "", f, bar: (x.bar || [])[a === "red" ? 0 : 1], score: o ? o[a].score : null, against: o ? o[b].score : null });
    }
  }
  return out;
}
export function teamRows(season, ek = "", name = nickname) {
  return Object.entries(season.teams).map(([team, t]) => ({ team, name: name(team) || "", s: ek ? (t.events || {})[ek] : t.season })).filter((r) => r.s && r.s.n).sort((a, b) => a.team - b.team);
}
// the team averages as a file, for this page and the Teams page
export const teamsFile = (ek = "") => `frc-vision-scout-teams-${ek || "2026-season"}.csv`;
export const teamsCsv = (teams) => toCsv(...table(TEAM_COLUMNS, teams));
// a row per robot per video frame of one match, from its two files
export function positionRows(meta, fr) {
  const start = (meta.events || {}).match_start ?? fr.tracks_f0, fps = meta.fps, h = fr.headings, out = [], phase = (fr.overlay || {}).phase || [];
  const team = (s) => ((meta.robots || {})[s] || {}).team || "";
  let p = -1;
  for (let f = fr.tracks_f0; f <= fr.tracks_f1; f++) { // tracks_f1 is the last frame with a position
    while (p + 1 < phase.length && phase[p + 1][0] <= f) p++;
    const i = f - fr.tracks_f0;
    for (const s of SLOTS) {
      const t = fr.tracks[s], st = t && ((t.pos_state || t.status || "")[i]);
      if (!t || !fin(t.x[i]) || !fin(t.y[i])) continue;
      const H = h && h.robots && f >= h.f0 ? h.robots[s] : null, k = H ? Math.floor((f - h.f0) / h.step) : 0, deg = H ? H.deg[k] : null;
      out.push([f, n((f - start) / fps, 3), (p >= 0 && phase[p][1]) || "", team(s), allianceOf(s), s, ft(t.x[i], 2), ft(t.y[i], 2), ft(t.sp[i], 1), deg ?? "", st === "d" || st === "v" ? "yes" : "no", fin(deg) ? SURE[(H.sure || "")[k]] || "" : ""]);
    }
  }
  return out;
}

// the files other apps may load, on the public address (datahome.js): [path, what it is, one that can be opened, kept by a browser, kept by the CDN].
// The times are those of the bucket's files (hosting/README.md, "Caching"): change both together
export const FILES = [
  ["index.json", "Every match and event on the site, with the version of each match (<code>exported_at</code>). Start here.", "index.json", "60 seconds", "1 hour"],
  ["season.json", "Averages of every team, by event and over the season.", "season.json", "5 minutes", "1 day"],
  ["season_matches.json", "Every robot in every match: fuel, attempts, distance and more.", "season_matches.json", "5 minutes", "1 day"],
  ["{match}/meta.json", "One match: teams, times, official result and totals.", "2026onnob_sf7m1/meta.json", "5 minutes", "1 day"],
  ["{match}/frames.json", "One match: every robot's position in every video frame. About 2 MB.", "2026onnob_sf7m1/frames.json", "5 minutes", "1 day"],
  ["tba/{event}.json", "One event: teams, schedule, scores and rankings from The Blue Alliance, as we last read them.", "tba/2026onnob.json", "5 minutes", "1 day"],
  ["downloads/index.json", "The list of ZIPs, one per event, with their versions.", "downloads/index.json", "5 minutes", "1 day"],
  ["downloads/{event}.zip", "Every match of one event. About 35 MB.", "downloads/2026onnob.zip", "5 minutes", "1 day"],
  ["field.json", "The field's size, zones and structures.", "field.json", "1 day", "30 days"],
  ["replay3d/team_types.json", "How tall each team's robot is, for the 3D view.", "replay3d/team_types.json", "1 day", "30 days"],
  ["queue.json", "The events that are not processed yet, new every hour.", "queue.json", "5 minutes", "1 hour"],
];
export const FILES_SAY = [
  "Any website, app or script can load them with a plain GET. You need no key.",
  "The files may still get other names or fields, for the 2027 season at the latest.",
  "For live official results, please use <a href=\"https://www.thebluealliance.com/apidocs\" target=\"_blank\" rel=\"noopener\">The Blue Alliance's own API</a>.",
];
// how events and matches are named in the addresses: [key, what it is]
export const KEYS = [
  ["2026onnob", "Event: the year, then the event's code (ONT District North Bay Event)"],
  ["2026oncmp1", "Event: one division of a championship (Ontario provincials, Science Division)"],
  ["2026onnob_qm12", "Match: qualification match 12"],
  ["2026onnob_sf7m1", "Match: playoff match 7. The number after sf counts, and it ends in m1"],
  ["2026onnob_f1m1", "Match: the first match of the final. The second is f1m2"],
];
export const CACHE_SAY = [
  "We clear Cloudflare's copy when a file changes, so what counts for you is the browser time.",
  "Add <code>?v=</code> and a version to an address and it is kept for a year, in both places. For a match the version is its <code>exported_at</code> in <code>index.json</code>, for a ZIP its <code>version</code> in <code>downloads/index.json</code>. A new version is a new address, so you never get an old file.",
  "Every answer has an <code>ETag</code>. Send it back as <code>If-None-Match</code> and you get a short 304 when nothing has changed.",
  "A file that does not exist is a 404, kept for 60 seconds.",
];
export const example = `const DATA = "${PUBLIC_DATA}";
const get = (path) => fetch(DATA + path).then((r) => r.json());

const { matches } = await get("index.json");
const m = matches.find((x) => x.id === "2026onnob_sf7m1");
const version = encodeURIComponent(m.exported_at);
const match = await get(\`\${m.id}/meta.json?v=\${version}\`);`;

// ------------------------------------------------------------------ the page
// frcscout.app turns away Python's own name for itself; data.frcscout.app does not (its browser check is off)
export const script = (ek, home = PUBLIC_DATA) => `import io, json, urllib.request, zipfile

EVENTS = ["${ek}"]

def get(path):
    url = "${home}downloads/" + path
    return urllib.request.urlopen(url).read()

zips = json.loads(get("index.json"))["events"]
for event in EVENTS:  # or "in zips" for every event
    data = get(f"{zips[event]['file']}?v={zips[event]['version']}")
    zipfile.ZipFile(io.BytesIO(data)).extractall()
    print(event, zips[event]["matches"], "matches")
`;
// what the list says of an event's ZIP (data/downloads/index.json, dashboard/event_zips.py), beside the site's own matches of it
export function zipState(zip, matches) {
  if (!zip) return null;
  const newest = matches.reduce((a, m) => (m.exported_at > a ? m.exported_at : a), "");
  return { url: dataUrl(`downloads/${encodeURIComponent(zip.file)}`, zip.version), mb: Math.max(1, Math.round(zip.bytes / 1e6)), matches: zip.matches, old: zip.matches !== matches.length || zip.newest !== newest };
}
export function save(name, text, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement("a");
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const columns = (title, cols) => `<details class="dt-cols"><summary>${title}</summary><dl>${cols.map(([k, what]) => `<div><dt>${k}</dt><dd>${esc(what)}</dd></div>`).join("")}</dl></details>`;
const get = (kind) => `<span>Download </span>${kind}`;
// every simulated match below, the finals of 2025 and 2024 included, on YouTube; a new one has to be added to the playlist by hand
export const SIM_PLAYLIST = "https://www.youtube.com/playlist?list=PLYYrXBvykxxo";
// the simulated matches (img/landing/sim.json, dashboard/sim_matches.py): the video, its exact data, and the real match it follows
// a match of an earlier season (sim_past.json) has no score and no page here: its real match is on The Blue Alliance
export function simItem(r, event, label) {
  const name = `${event}, ${label}`, side = (a, b) => r.teams.slice(a, b).join(", "), score = (i) => (r.score ? ` <b>${r.score[i]}</b>` : "");
  const real = r.score ? `href="/match/${encodeURIComponent(r.match)}"` : `href="https://www.thebluealliance.com/match/${encodeURIComponent(r.match)}" target="_blank" rel="noopener"`;
  return `<li class="dt-sim"><img src="/img/landing/sim_${esc(r.match)}.jpg" alt="" width="320" height="180" loading="lazy">
    <div><h3>${esc(event)} <span>${esc(label)}</span></h3><p><span class="red">${esc(side(0, 3))}</span>${score(0)}<br><span class="blue">${esc(side(3, 6))}</span>${score(1)}</p></div>
    <p class="dt-simget"><a class="dt-get" href="${esc(r.video)}" target="_blank" rel="noopener" aria-label="Watch the simulated ${esc(name)}">Video</a><a class="dt-get" href="${esc(r.data)}" aria-label="Download the data of the simulated ${esc(name)}, ZIP">Data</a><a class="dt-simreal" ${real} aria-label="See the real ${esc(name)}">Real match</a></p></li>`;
}
// the matches of this season in three groups that fold, the first one open: [name, its items]; a group keeps the order of sim.json
export function simGroups(rows) {
  const kind = (k) => (/^\d{4}oncmp/.test(k) ? "Ontario provincials" : /^\d{4}on/.test(k) ? "Ontario district events" : "Championship in Houston");
  return ["Ontario provincials", "Championship in Houston", "Ontario district events"].map((name) => [name, rows.filter((r) => kind(r.match) === name)]).filter(([, of]) => of.length);
}
// a title that is a link to itself, so that a part of the page can be shared: /data#spreadsheets. The homepage links to how-long-a-match-takes
export const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
const title = (text, tag = "h2", cls = "") => `<${tag} class="dt-title${cls && ` ${cls}`}" id="${slug(text)}"><a href="/data#${slug(text)}">${text}</a></${tag}>`;
const item = (title, text, btn) => `<li><div><h3>${title}</h3><p>${text}</p></div>${btn}</li>`;

export class DataView {
  constructor(app) { this.app = app; }

  async show() {
    const el = $("view-data"), index = this.app.index, [season, figs, zips, sims, simPast] = await Promise.all([loadSeason(index), loadFigures(index), loadJSON(dataUrl("downloads/index.json")).catch(() => null), loadJSON("/img/landing/sim.json").catch(() => []), loadJSON("/img/landing/sim_past.json").catch(() => [])]);
    if (!figs) throw new Error("season_matches.json did not load");
    Object.assign(this, { season, figs, zips: (zips && zips.events) || {} });
    const has = new Set(index.matches.map((m) => m.event_key).filter(Boolean)), groups = groupLines([...has].map((ek) => eventLine(ek, eventInfo(ek))), "district");
    const asked = index.matches.find((m) => m.id === new URLSearchParams(location.search).get("match"));
    const options = groups.map(([name, lines]) => `<optgroup label="${esc(name)}">${lines.map((l) => `<option value="${esc(l.key)}">${esc(l.name)}</option>`).join("")}</optgroup>`).join("");
    const simList = sims.filter((r) => this.app.matchById.has(r.match)), simCard = (r) => { const m = this.app.matchById.get(r.match); return simItem(r, eventLine(m.event_key, eventInfo(m.event_key)).name, m.tba_label || r.match); };
    el.innerHTML = `<div class="dt">
      <h1>Data</h1>
      <p class="dt-lead">Everything this site has measured, free to use however you like. ${int(index.matches.length)} matches, ${plural(Object.keys(season.teams).length, "team")} and ${plural(has.size, "event")} so far. <a href="/queue">Which events come next?</a></p>
      <a class="dt-gh" href="${REPO}" target="_blank" rel="noopener"><img src="/img/landing/github.svg" alt="" width="26" height="26"><span><b>Code on GitHub</b> <small>Open source: the software that makes this data, and this site</small></span></a>
      <ul class="dt-about">${PAGES_ABOUT.map(([url, name, what]) => `<li><a href="${url}" target="_blank" rel="noopener">${name}</a> <span>${what}</span></li>`).join("")}</ul>

      ${simList.length ? `${title("Simulated matches")}
      <p>${simList.length} matches drawn in Blender to test our software. The robots follow a real match, but the scoring is made up, so don't scout from these. The data is exact, because the video was drawn from it.</p>
      <p><a class="dt-get" href="${SIM_PLAYLIST}" target="_blank" rel="noopener">Watch the playlist on YouTube</a></p>
      ${simGroups(simList).map(([name, rows], i) => `<details class="dt-cols dt-simgroup"${i ? "" : " open"}><summary>${name} <span>${plural(rows.length, "match", "matches")}</span></summary><ul class="dt-list dt-sims">${rows.map(simCard).join("")}</ul></details>`).join("\n      ")}
      <details class="dt-cols"><summary>What is in a simulated match's data</summary><dl>
        <div><dt>positions.csv</dt><dd>Every robot in every video frame: where it is, its speed and heading, how much of it the camera shows, and its box in the video. The oldest two matches have no boxes.</dd></div>
        <div><dt>fuel.csv</dt><dd>Every piece of fuel sent: when, from where, by which robot, and whether it went in.</dd></div>
        <div><dt>totals.csv</dt><dd>Scoring attempts, fuel scored and passes per robot.</dd></div>
        <div><dt>match.json</dt><dd>Teams, when each part starts, and the score bar over time.</dd></div>
      </dl></details>
` : ""}${simPast.length ? `${title("Finals of 2025 and 2024", "h3", "dt-sub")}
      <p>Also drawn in Blender, on the fields of those seasons. Part of what the robots do was filled in by hand.</p>
      <ul class="dt-list dt-sims">${simPast.map((r) => simItem(r, r.event, r.label)).join("")}</ul>
      <details class="dt-cols"><summary>What is in the data of these finals</summary><dl>
        <div><dt>positions.csv</dt><dd>Every robot in every video frame: where it is, its speed and heading, its lift and arm, what it holds, and its box in the video.</dd></div>
        <div><dt>pieces.csv</dt><dd>Where every coral, algae or note is.</dd></div>
        <div><dt>piece_list.csv</dt><dd>2025 only: one row per piece, with what was planned for it.</dd></div>
        <div><dt>match.json</dt><dd>The teams. There is no score and no list of scoring attempts.</dd></div>
      </dl></details>
      <p class="dt-more">To train your own software there are <a href="${SIM_MORE}" target="_blank" rel="noopener">bigger downloads</a>: 37 matches with a mask of every robot in every frame, and 25,811 pictures of bumpers with random numbers.</p>
` : ""}
      ${title("How accurate is it?")}
      <p>${ACCURACY_SAYS.how}</p>
      <ul class="dt-notes dt-found">${ACCURACY_SAYS.found.map(([what, t]) => `<li><b>${what}.</b> ${t}</li>`).join("")}</ul>
      <p><b>${ACCURACY_SAYS.real[0]}</b> ${ACCURACY_SAYS.real[1]} <a href="#before-you-use-it">What to know before you use it</a></p>
      <table class="dt-time" id="dtAccuracy"><thead><tr><th scope="col">Simulated matches</th><th scope="col">9 unseen</th><th scope="col">All 21</th></tr></thead><tbody>${ACCURACY.map(([what, a, b]) => `<tr><th scope="row">${what}</th><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table>
      <ul class="dt-notes">${ACCURACY_SAYS.notes.map((t) => `<li>${t}</li>`).join("")}</ul>

      ${title("Spreadsheets")}
      <label class="dt-pick"><span>Event</span><select id="dtEvent"><option value="">All events</option>${options}</select></label>
      <ul class="dt-list" id="dtSheets"></ul>
      <div class="dt-peek" id="dtPeek" tabindex="0" role="region" aria-label="First rows of the robots spreadsheet"></div>
      ${columns("What the columns are: every robot in every match", ROBOT_COLUMNS)}
      ${columns("What the columns are: team averages", TEAM_COLUMNS)}

      ${title("Raw match data")}
      <label class="dt-pick"><span>Event</span><select id="dtEvent2">${options}</select></label>
      <ul class="dt-list" id="dtZip"></ul>
      <label class="dt-pick"><span>Or one match</span><select id="dtMatch"></select></label>
      <ul class="dt-list" id="dtFiles"></ul>
      <p class="dt-err" id="dtErr" role="status"></p>
      ${columns("What the columns are: positions", POSITION_COLUMNS)}
      <details class="dt-cols"><summary>What is in the JSON files</summary><dl>
        <div><dt>meta.json</dt><dd>The match on one page: teams (<code>robots</code>), when each part starts (<code>events</code>), the official result (<code>tba</code>) and the totals per robot and per period (<code>tables</code>).</dd></div>
        <div><dt>frames.json</dt><dd>What changes during the match. <code>tracks</code>: each robot's position on the field (<code>x</code>, <code>y</code>), its box in the video (<code>b0</code> to <code>b3</code>) and its speed (<code>sp</code>), one value per video frame from <code>tracks_f0</code> on. <code>overlay</code>: the score bar. <code>fuel</code>: each robot's fuel so far.</dd></div>
        <div><dt>Units</dt><dd>Metres and metres per second. The spreadsheets are in feet.</dd></div>
        <div><dt>field.json</dt><dd>The field's size, zones and structures, in the same metres. <a href="${dataUrl("field.json")}" download="field.json">Download</a></dd></div>
      </dl></details>

      <div id="dtPy">${title("With a script")}
      <p>This Python script downloads and unpacks the ZIP of <b id="dtEvName"></b>, chosen above. It needs nothing installed but Python.</p>
      <div class="dt-code"><button type="button" class="tbtn" id="dtCopy">Copy</button><pre tabindex="0"><code id="dtScript"></code></pre></div></div>

      ${title("Use the data")}
      <p>You are welcome to use the data directly in your own app, API or anything else. These are the files behind this site, as JSON and ZIP, hosted by Cloudflare's CDN at <code>${PUBLIC_DATA}</code>.</p>
      <dl class="dt-files">${FILES.map(([path, what, open, browser, cdn]) => `<div><dt><a href="${PUBLIC_DATA}${open}" target="_blank" rel="noopener">${path}</a></dt><dd>${what}<small>Cached: ${browser} in the browser, ${cdn} at Cloudflare</small></dd></div>`).join("")}</dl>
      <ul class="dt-notes">${FILES_SAY.map((t) => `<li>${t}</li>`).join("")}</ul>
      <h3>Event and match names</h3>
      <p>They are The Blue Alliance's keys. <code>index.json</code> lists all the ones we have.</p>
      <dl class="dt-files">${KEYS.map(([k, what]) => `<div><dt>${k}</dt><dd>${what}</dd></div>`).join("")}</dl>
      <p>So the positions of that qualification match are at <code class="dt-long">${PUBLIC_DATA}2026onnob_qm12/frames.json</code>.</p>
      <h3>Caching</h3>
      <ul class="dt-notes">${CACHE_SAY.map((t) => `<li>${t}</li>`).join("")}</ul>
      <h3>Example</h3>
      <div class="dt-code dt-plain"><pre tabindex="0"><code>${esc(example)}</code></pre></div>

      ${title("Train your own model")}
      <p>These are the pictures our models learned from, free to use for your own training. Most are cut from match videos of 2026, the rest are drawn in Blender.</p>
      <img class="dt-strips" src="/img/landing/training_strips.jpg" alt="Twelve pictures of robot bumpers with team numbers, some sharp, some blurred or half hidden" width="960" height="357" loading="lazy">
      <ul class="dt-list">${[[TRAINING, "Read bumper numbers", `${int(TRAINING.real)} real pictures of bumpers and ${int(TRAINING.rendered)} drawn ones, with team numbers.`], [MORE_TRAINING[0], "Find robots", `${int(MORE_TRAINING[0].pictures)} pictures of the field with a box around every robot, 8,023 of them drawn. For YOLO.`], [MORE_TRAINING[1], "Tell robots apart", `${int(MORE_TRAINING[1].pictures)} pictures of 497 teams' robots, each also with its number painted over.`], [MORE_TRAINING[2], "Tell which way a robot faces", `${int(MORE_TRAINING[2].pictures)} pictures of 102 teams' robots, each with an angle.`]].map(([x, name, what]) => item(name, `${what} ${(x.mb / 1000).toFixed(1)} GB.`, `<a class="dt-get main" href="${x.base}/README.md" target="_blank" rel="noopener" aria-label="Read me: ${name}">Read me</a>`)).join("")}</ul>
      <p>To download a set, run this in a terminal on a Mac or Linux. For another set, change the name in the first line: ${MORE_TRAINING.map((x) => `<code>${x.name}</code>`).join(", ").replace(/, (?=[^,]*$)/, " or ")}.</p>
      <div class="dt-code dt-plain"><pre tabindex="0"><code>${esc(trainingScript)}</code></pre></div>
      <details class="dt-cols"><summary>All files, one by one</summary>${[[TRAINING, "Read bumper numbers"], [MORE_TRAINING[0], "Find robots"], [MORE_TRAINING[1], "Tell robots apart"], [MORE_TRAINING[2], "Tell which way a robot faces"]].map(([x, name]) => `<p>${name}</p><ul class="dt-notes">${[...x.tables, ...x.tars, "SHA256SUMS"].map((f) => `<li><a href="${x.base}/${f}">${f}</a></li>`).join("")}</ul>`).join("")}</details>
      <ul class="dt-notes"><li>Software made the labels of the real pictures, not people, so some are wrong.</li><li>The real pictures are cut-outs of event broadcasts. The rights to that footage stay with its owners.</li><li>People at the events can be seen in some pictures. Please do not use them to identify anybody.</li><li>If a picture should be taken out, please open an issue in our GitHub repo.</li></ul>

      ${title("How long a match takes")}
      <p>31 to 54 seconds per match on our PC with an RX 9070 XT, when it works through a whole event. Most events also show two alliance cameras, and we use those too. The cameras are only part of the difference below: the steps also overlap less when such an event runs by itself.</p>
      <table class="dt-time" id="dtEvents"><thead><tr><th scope="col">Whole event</th><th scope="col">Per match</th></tr></thead><tbody>${EVENT_TIMES.map(([name, cams, m, min, s]) => `<tr><th scope="row">${name}<small>${cams}. ${m} matches in ${min} minutes</small></th><td>${s} s</td></tr>`).join("")}</tbody></table>
      <p><b>3.3 times faster than before.</b> On the same five Waterloo matches, the software now takes 54 seconds per match. On December 23, before our own number reader and the faster code, it took 178 seconds.</p>
      <details class="dt-cols"><summary>Then and now, step by step</summary><table class="dt-time" id="dtThenNow"><thead><tr><th scope="col">Step</th><th scope="col">Dec 23</th><th scope="col">Now</th></tr></thead><tbody>${THEN_NOW.map(([what, a, b]) => `<tr><th scope="row">${what}</th><td>${a} s</td><td>${b} s</td></tr>`).join("")}</tbody><tfoot><tr><th scope="row">Time per match<small>Less than the sum: steps overlap</small></th><td>178 s</td><td>54 s</td></tr></tfoot></table></details>
      <p>A Mac mini takes about 5.7 minutes per match, one at a time. These are the steps on both computers, for the NE District UVM Event:</p>
      <table class="dt-time"><thead><tr><th scope="col">Step</th><th scope="col">RX 9070 XT</th><th scope="col">Mac mini M4</th></tr></thead><tbody>${STEPS.map(([what, where, pc, mac]) => `<tr><th scope="row">${what}<small>${where}</small></th><td>${pc} s</td><td>${mac} s</td></tr>`).join("")}</tbody><tfoot><tr><th scope="row">Time per match<small>Less than the sum: steps overlap</small></th><td>31 s</td><td>340 s</td></tr></tfoot></table>
      <ul class="dt-notes">
        <li>The PC: AMD Radeon RX 9070 XT graphics card, AMD Ryzen 7 9800X3D processor, 16 GB of memory. Average of 85 matches.</li>
        <li>The Mac mini: the base model with the M4 chip and 16 GB of memory. Average of 6 matches. Our software is tuned for the PC, not for the Mac.</li>
        <li>Both ran matches of that event on December 27, 2026.</li>
        <li>Not included: downloading the videos, setting up the cameras once per event, going over the names a second time, and checking the results.</li>
      </ul>

      ${title("Before you use it")}
      <ul class="dt-notes">
        <li>Software makes these numbers from the match broadcasts. Fuel per robot is an estimate, so use the low and high with it.</li>
        <li>In real matches some team numbers are wrong. Most were read by software, not by a person. <a href="#how-accurate-is-it">What we measured on simulated matches</a></li>
        <li>The numbers change: matches are being processed again with better software, event by event.</li>
        <li>Passes are not counted for each robot at present, so the spreadsheets have none.</li>
        <li>Official scores and team names come from <a href="https://www.thebluealliance.com/" target="_blank" rel="noopener">The Blue Alliance</a>.</li>
      </ul>
    </div>`;
    $("dtEvent").onchange = () => { if ($("dtEvent").value) { $("dtEvent2").value = $("dtEvent").value; this.matches(); } this.sheets(); };
    $("dtEvent2").onchange = () => this.matches();
    $("dtMatch").onchange = () => this.files();
    $("dtCopy").onclick = async () => { let ok = true; try { await navigator.clipboard.writeText($("dtScript").textContent); } catch { ok = false; } $("dtCopy").textContent = ok ? "Copied" : "Select it by hand"; setTimeout(() => { if ($("dtCopy")) $("dtCopy").textContent = "Copy"; }, 2000); };
    // a browser opens a JSON file of another address instead of saving it, whatever the link says: so the page fetches it and saves it
    el.onclick = async (e) => {
      const a = e.target.closest("a[download]");
      if (!a || !/\.json$/.test(a.download) || new URL(a.href).origin === location.origin || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault(); $("dtErr").textContent = "";
      try { const r = await fetch(a.href); if (!r.ok) throw new Error(String(r.status)); save(a.download, await r.blob(), "application/json"); }
      catch (x) { console.error(x); if ($("dtErr")) $("dtErr").textContent = "The file did not load. Check your connection and try again."; }
    };
    if (asked) $("dtEvent2").value = asked.event_key;
    this.sheets(); this.matches(asked && asked.id);
    const part = $(location.hash.slice(1) || (asked ? "raw-match-data" : ""));   // the browser looked for it before the page was built
    if (part) part.scrollIntoView();
  }

  sheets() {
    const ek = $("dtEvent").value, tag = ek || "2026-season", robots = robotRows(this.app.index, this.figs, ek), teams = teamRows(this.season, ek);
    const csv = [toCsv(...table(ROBOT_COLUMNS, robots)), teamsCsv(teams)], [a, b] = csv.map((t) => sizeOf(t.length));
    $("dtSheets").innerHTML = item("Every robot in every match", `${int(robots.length)} rows, ${a}: fuel with its range, scoring attempts, distance, defence and the score.`, `<button type="button" class="dt-get main" id="dtRobots" aria-label="Download every robot in every match, CSV">${get("CSV")}</button>`)
      + item("Team averages", `${plural(teams.length, "team")}, ${b}: the same numbers per match, and where on the field each team spends its time.`, `<button type="button" class="dt-get" id="dtTeams" aria-label="Download team averages, CSV">${get("CSV")}</button>`);
    $("dtRobots").onclick = () => save(`frc-vision-scout-robots-${tag}.csv`, csv[0]);
    $("dtTeams").onclick = () => save(teamsFile(ek), csv[1]);
    const [head, rows] = table(ROBOT_COLUMNS, robots.slice(0, 6));
    $("dtPeek").innerHTML = `<table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td${typeof v === "number" ? ` class="n"` : ""}>${esc(String(v))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }

  matches(id) {
    const ek = $("dtEvent2").value, rows = eventRows(this.app, ek).filter((r) => r.t);
    $("dtMatch").innerHTML = rows.map((r) => `<option value="${esc(r.t.id)}">${esc(r.label)}</option>`).join("");
    if (id) $("dtMatch").value = id;
    $("dtEvName").textContent = $("dtEvent2").selectedOptions[0].textContent;
    $("dtScript").textContent = script(ek);
    const z = zipState(this.zips[ek], rows.map((x) => x.t));
    $("dtZip").innerHTML = z ? item("The whole event", `${plural(z.matches, "match", "matches")}, two files each: ${z.mb} MB.${z.old ? " Some matches on the site are newer than this ZIP." : ""}`, `<a class="dt-get main" href="${esc(z.url)}" download="${esc(ek)}.zip" aria-label="Download the whole event, ZIP">${get("ZIP")}</a>`) : "";
    $("dtPy").hidden = !z;   // the script takes the same ZIP
    this.files();
  }

  files() {
    const id = $("dtMatch").value, m = this.app.matchById.get(id), url = (f) => dataUrl(`${encodeURIComponent(id)}/${f}`, m.exported_at);
    const json = (f) => `<a class="dt-get" href="${esc(url(f))}" download="${esc(id)}-${f}" aria-label="Download ${f}">${get("JSON")}</a>`;
    $("dtErr").textContent = "";
    $("dtFiles").innerHTML = item("Positions", "Where each robot was in every video frame, with its speed: about 30,000 rows.", `<button type="button" class="dt-get" id="dtPos" aria-label="Download positions, CSV">${get("CSV")}</button>`)
      + item("Match file", "Teams, times, official result, and totals per robot and period: about 0.2 MB.", json("meta.json"))
      + item("Frame file", "Everything that changes during the match: about 2 MB.", json("frames.json"))
      + `<li class="dt-see"><a href="/match/${encodeURIComponent(id)}">See this match on the site</a></li>`;
    const b = $("dtPos");
    b.onclick = async () => {
      b.disabled = true; b.textContent = "Loading…"; $("dtErr").textContent = "";
      try { const [meta, fr] = await matchFiles(id); save(`${id}-positions.csv`, toCsv(POSITION_COLUMNS.map((c) => c[0]), positionRows(meta, fr))); }
      catch (e) { console.error(e); if ($("dtErr")) $("dtErr").textContent = "The match did not load. Check your connection and try again."; }
      b.disabled = false; b.innerHTML = get("CSV");
    };
  }
}
