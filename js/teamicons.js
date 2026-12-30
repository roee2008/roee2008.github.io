// A team's icon: its own FIRST avatar out of the one picture for all teams (img/teams/, made by dashboard/team_avatars.py), else a robot
// drawn from its number. For the Teams page, the team page, the search in the top bar and the homepage's; nothing else is imported here,
// so the homepage stays light. The styles (.ico) are in style.css and, for the homepage, landing.css.
let icons = null;
export function loadIcons() {
  if (!icons) icons = fetch("/img/teams/avatars.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((d) => ({ cols: d.cols, rows: Math.ceil(d.teams.length / d.cols), at: new Map(d.teams.map((t, i) => [String(t), i])), light: new Set((d.light || []).map(String)) })).catch(() => null);
  return icons;
}
// I: what loadIcons gave (null: they did not load, so all are drawn), or undefined while it is on its way: a plain square
export function iconHtml(I, team) {
  if (I === undefined) return `<i class="ico wait" aria-hidden="true"></i>`;
  const i = I && I.at.get(String(team));
  return i === undefined || i === null ? robotIcon(team) : `<i aria-hidden="true" class="ico${I.light && I.light.has(String(team)) ? " lt" : ""}" style="--x:${i % I.cols};--y:${Math.floor(i / I.cols)};--n:${I.cols}"></i>`;
}
// a team without an avatar gets a pixel robot drawn from its number: always the same one, in the size and manner of the real ones
const GROUND = ["#2f6f6a", "#5a4a86", "#3f7044", "#8a5230", "#7d3f63", "#3d5f87", "#6b6a35", "#5b616d"];
export function robotIcon(team) {
  let h = 2166136261;
  for (const c of `frc${team}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  const pick = (n) => { const v = (h >>> 0) % n; h = Math.imul(h ^ (h >>> 9), 1597334677) >>> 0; return v; };
  const ground = GROUND[pick(8)], out = [], r = (x, y, w, t, c) => { out.push(`<path fill="${c}" d="M${x} ${y}h${w}v${t}h-${w}z"/>`); if (x + w !== 12 - x) out.push(`<path fill="${c}" d="M${12 - x - w} ${y}h${w}v${t}h-${w}z"/>`); };
  const skin = ["#e8eaee", "#c3cad6", "#f0dfc0"][pick(3)], dark = "#1b1d21";
  [() => { r(5, 1, 2, 2, skin); }, () => { r(3, 1, 1, 2, skin); }, () => { r(4, 2, 4, 1, skin); r(5, 1, 2, 1, "#ffd83a"); }, () => { r(2, 1, 1, 1, skin); r(3, 2, 1, 1, skin); }][pick(4)](); // on its head
  r(2, 3, 8, 6, skin);                                                                                                                                                                     // the head
  [() => r(1, 5, 1, 2, skin), () => r(1, 4, 1, 1, skin), () => {}][pick(3)]();                                                                                                              // ears
  [() => r(3, 4, 2, 2, dark), () => r(4, 4, 1, 2, dark), () => r(3, 4, 6, 2, dark), () => { r(3, 4, 2, 2, dark); r(4, 4, 1, 1, "#fff"); }][pick(4)]();                                         // eyes
  [() => r(4, 7, 4, 1, dark), () => r(3, 7, 1, 1, dark), () => r(5, 7, 2, 1, dark), () => { r(3, 7, 6, 1, dark); r(4, 7, 1, 1, skin); }][pick(4)]();                                           // mouth
  [() => r(3, 9, 6, 2, "#8d95a3"), () => r(3, 9, 2, 2, "#8d95a3"), () => { r(4, 9, 4, 1, "#8d95a3"); r(2, 10, 8, 1, "#8d95a3"); }][pick(3)]();                                                // what it stands on
  return `<svg class="ico gen" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true" style="background:${ground}">${out.join("")}</svg>`;
}
