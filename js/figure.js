/* Pixelfigur: setzt Ebenen aus figures.js auf ein Raster, zieht automatisch einen Umriss und liefert scharfes SVG.
   Jede Szene hat 2 bis 4 Bilder, die style.css nacheinander zeigt. */
import { FIGURES, COLORS, BODY, PROPS, FIXED } from './figures.js';
export const W = 32, H = 40, PAD = 2; // rundum Platz für Umriss und Kontur: Bildgröße 36 × 44
export const SCENES = ['lernen', 'training', 'klausur', 'alltag', 'pause', 'jubel'];
const mirror = (rows, x) => { const w = Math.max(...rows.map((r) => r.length)); return [rows.map((r) => [...r.padEnd(w, '.')].reverse().join('')), W - x - w]; };

function canvas() {
  const g = Array.from({ length: H }, () => Array(W).fill('.'));
  const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < W && y < H && c !== '.' && c !== ' ') g[y][x] = c; };
  return { g, put,
    stamp: (rows, x, y, map) => rows.forEach((r, j) => [...r].forEach((c, i) => put(x + i, y + j, c === '.' ? c : map?.[c] || c))),
    // Locken: Kreise mit hellen und dunklen Kringeln
    hair: (blobs, dy = 0, keep = () => true) => blobs.forEach(([bx, by, r]) => { for (let y = Math.floor(by + dy - r); y <= by + dy + r; y++) for (let x = Math.floor(bx - r); x <= bx + r; x++) { const dx = x + 0.5 - bx, ddy = y + 0.5 - by - dy, d = Math.hypot(dx, ddy); if (d <= r && keep(x, y)) put(x, y, d > r - 1 && dx + ddy > 0 ? 'k' : d > r - 2 && d < r - 0.7 && dx + ddy < -r * 0.55 ? 'H' : 'h'); } })
  };
}
/** Eine Pixelreihe um alles Gezeichnete legen: dunkler Umriss (o), dann helle Kontur (c), die nur im dunklen Design sichtbar ist. */
function ring(g, mark) { return g.map((row, y) => row.map((k, x) => (k === '.' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => (g[y + b]?.[x + a] ?? '.') !== '.') ? mark : k))); }
const padded = (g) => { const w = W + 2 * PAD, side = Array(PAD).fill('.'); return [...Array.from({ length: PAD }, () => Array(w).fill('.')), ...g.map((r) => [...side, ...r, ...side]), ...Array.from({ length: PAD }, () => Array(w).fill('.'))]; };

/** Ein Bild einer Szene als Raster aus Zeichen. */
export function frame(fig, scene, n) {
  const c = canvas(), dip = n === 1 && scene !== 'training' ? 1 : 0, blink = n === 2 && scene !== 'training', sport = scene === 'training', cozy = scene === 'pause', joy = scene === 'jubel', helm = scene === 'lernen';
  const hy = dip, arm = (name, right) => { const [rows, x, y] = BODY.arm[name], [r, rx] = right ? mirror(rows, x) : [rows, x]; c.stamp(r, rx, y + dip, null); };
  c.hair(fig.back, hy, (x, y) => !helm || y > 7 + hy);
  c.stamp(BODY.legs, 10, 29, cozy ? { p: 't', P: 'T' } : null); c.stamp(BODY.shoes, 9, 36, cozy ? { f: 'r', F: 'r' } : null);
  if (joy) { arm('up'); arm('up', true); }
  c.stamp(sport ? BODY.shirt : BODY.hoodie, 10, 19 + dip);
  if (helm) { arm('front'); arm('front', true); } else if (sport) { arm(`curl${n === 3 ? 1 : n}`); arm('down', true); } else if (scene === 'klausur') { arm('down'); arm('up', true); } else if (!joy) { arm(cozy ? 'front' : 'down'); arm(cozy ? 'front' : 'out', true); }
  c.stamp(BODY.head, 11, 9 + hy); c.stamp(fig.face, 11, 10 + hy);
  if (blink || (joy && n < 2)) for (const x of [13, 17]) { c.stamp(['ss', 'ss', 'ss'], x, 14 + hy); c.stamp(['ee'], x, joy ? 15 + hy : 16 + hy); if (joy) { c.put(x - 1, 16 + hy, 'e'); c.put(x + 2, 16 + hy, 'e'); } }
  if (joy) c.stamp(['mwwm', 'mmmm', '.mm.'], 14, 18 + hy);
  c.hair(fig.front, hy, (x, y) => !helm || y > 8 + hy);
  const prop = ([rows, x, y], dx = 0, dy = 0) => c.stamp(rows, x + dx, y + dy);
  if (helm) { prop(PROPS.helmet, 0, hy); prop(PROPS.book, 0, dip); }
  if (sport) { prop(PROPS.band, 0, hy); const [x, y] = [[4, 27], [2, 22], [3, 18]][n === 3 ? 1 : n]; prop(PROPS.dumbbell, x, y); }
  if (scene === 'klausur') prop(PROPS.pen, 0, dip); if (scene === 'alltag') prop(PROPS.board, 0, dip);
  if (cozy) { prop(PROPS.mug, 0, dip); prop(n === 1 ? PROPS.steam2 : PROPS.steam); }
  const g = ring(ring(padded(c.g), 'o'), 'c');
  if (joy) [[4, 7, 'a'], [31, 6, 'v'], [0, 17, 'r'], [34, 16, 'a'], [8, 1, 'v'], [27, 1, 'r']].forEach(([x, y, k], i) => { const yy = y + (n === 1 ? (i % 2 ? 2 : 1) : 0); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (g[yy + b]?.[x + a] === '.') g[yy + b][x + a] = k; });
  return g;
}
/** Farbige Flächen je Farbe zu einem Pfad zusammenfassen. */
function paths(g, colors) {
  const by = {}; g.forEach((row, y) => { for (let x = 0; x < row.length;) { const k = row[x]; let e = x + 1; while (e < row.length && row[e] === k) e++; if (k !== '.') (by[k] ??= []).push(`M${x} ${y}h${e - x}v1H${x}z`); x = e; } });
  return Object.entries(by).map(([k, d]) => `<path ${k === 'c' ? 'class="fx-edge"' : `fill="${colors[k]}"`} d="${d.join('')}"/>`).join('');
}
export const FRAMES = { lernen: 3, training: 4, klausur: 3, alltag: 3, pause: 3, jubel: 2 };
export function figure(look, scene = 'alltag') {
  const s = SCENES.includes(scene) ? scene : 'alltag', fig = FIGURES[look.figur], [sk, sd, bl] = COLORS.haut[look.haut], [h, hl, hd] = COLORS.haarfarbe[look.haarfarbe];
  const [t, td, tl] = s === 'training' ? COLORS.oberteil.gruen : s === 'pause' ? COLORS.oberteil.lila : COLORS.oberteil[look.oberteil], [p, pd] = s === 'training' ? COLORS.hose.schwarz : COLORS.hose[look.hose];
  const colors = { ...FIXED, s: sk, S: sd, b: bl, h, H: hl, k: hd, t, T: td, l: s === 'training' ? '#f1ece0' : tl, p, P: pd };
  return `<svg class="figure fx-${s}" viewBox="0 0 ${W + 2 * PAD} ${H + 2 * PAD}" shape-rendering="crispEdges" role="img" aria-label="Figur"><path class="fx-ground" d="M9 42h18v1H9zM12 43h12v1H12z"/><g class="fx">${Array.from({ length: FRAMES[s] }, (_, n) => `<g class="fr fr${n}">${paths(frame(fig, s, n), colors)}</g>`).join('')}</g></svg>`;
}
