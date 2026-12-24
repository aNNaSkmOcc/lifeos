import test from 'node:test'; import assert from 'node:assert/strict'; import * as G from '../js/game.js'; import { applyOp, opPaths, missionsFor, parsePlan, sidePlan } from '../js/vault.js'; import { figure, frame, SCENES, FRAMES } from '../js/figure.js'; import { FIGURES } from '../js/figures.js';
const cfg = { todo: 'todo', brainDump: 'b', diaryDir: 'tb', diaryIndex: 'idx', diaryTemplate: 'tpl', game: 'spiel' }, D = '2026-12-31', P = `tb/2026/12-Dezember/${D}.md`;
const base = () => new Map([['todo', '## Liste\n\n### [[Haus]]\n- [ ] Dach\n- [ ] Keller\n'], ['idx', '## 2026\n\n'], ['tpl', '# {{date}}\n\n### ✅ Erledigt\n- [ ] -\n\n### 🔄 In Progress\n- [ ] -\n']]), run = (f, op) => applyOp(f, { date: D, ...op }, cfg), M = (f) => G.sideOf(G.parseGame(f.get('spiel')), D);
const tasks = (f) => f.get(P)?.match(/^- \[x\] .*$/gm) || [], put = (f, text, ref) => run(f, { type: 'side.add', text, ...(ref ? { ref } : {}) }), tick = (f, text, ref) => run(f, { type: 'side.done', text, ...(ref ? { ref } : {}) });
test('Nebenmission: annehmen und entfernen nur in spiel.json, nicht im Tagebuch', () => {
  const f = base(); put(f, '  Oma\n anrufen '); assert.deepEqual(M(f), [{ text: 'Oma anrufen' }]); assert.ok(put(f, 'Oma anrufen')); assert.equal(M(f).length, 1); assert.equal(f.has(P), false);
  put(f, 'Lesen'); run(f, { type: 'side.drop', text: 'Oma anrufen' }); run(f, { type: 'side.drop', text: 'gibt es nicht' }); assert.deepEqual(M(f), [{ text: 'Lesen' }]); assert.deepEqual(opPaths({ type: 'side.add', date: D }, cfg), ['spiel']);
});
test('Nebenmission erfüllt: einmal unter Erledigt, auch bei zweitem Gerät', () => { const f = base(); put(f, 'Lesen'); put(f, 'Kochen'); assert.equal(tick(f, 'Lesen'), null); assert.ok(tick(f, 'Lesen')); assert.match(f.get(P), /### ✅ Erledigt\n- \[x\] 🎯 Lesen\n\n### 🔄 In Progress\n- \[ \] -\n/); assert.equal(tasks(f).length, 1); assert.deepEqual(M(f), [{ text: 'Lesen', done: true }, { text: 'Kochen' }]); put(f, 'Lesen'); tick(f, 'Lesen'); assert.equal(tasks(f).length, 2, 'bewusst noch einmal'); });
test('Nebenmission aus To-Do hakt es mit ab, und umgekehrt', () => {
  const f = base(); put(f, 'Dach', 'Dach'); tick(f, 'Dach', 'Dach'); assert.doesNotMatch(f.get('todo'), /Dach/); assert.match(f.get(P), /- \[x\] 🎯 Dach \(\[\[Haus\]\]\)/);
  const g = base(); put(g, 'Dach', 'Dach'); run(g, { type: 'todo.done', item: 'Dach' }); assert.equal(M(g)[0].done, true); tick(g, 'Dach', 'Dach'); assert.equal(tasks(g).length, 1);
});
test('nächster Tag: weg ohne Spur, verspätete Eingaben überschreiben ihn nicht', () => {
  const f = base(), old = '2026-12-30'; run(f, { type: 'side.add', text: 'alt', date: old }); assert.deepEqual(M(f), []); put(f, 'neu');
  run(f, { type: 'side.add', text: 'spät', date: old }); run(f, { type: 'mission.set', text: 'spät', date: old }); run(f, { type: 'side.done', text: 'alt', date: old }); assert.deepEqual(M(f), [{ text: 'neu' }]); assert.match(f.get(`tb/2026/12-Dezember/${old}.md`), /🎯 alt/); assert.equal(f.has(P), false);
});
test('Hauptmission erfüllt: steht genau einmal im Tagebuch', () => { const f = base(); assert.equal(run(f, { type: 'main.done', text: '⚖️ Recht: Folien 03' }), null); assert.ok(run(f, { type: 'main.done', text: '⚖️ Recht: Folien 03' })); assert.equal(run(f, { type: 'main.done', text: '⚖️ Recht' }), null, 'Teil eines Eintrags zählt nicht'); assert.equal(tasks(f).length, 2); assert.equal(f.has('spiel'), false); });
test('Tagesmission früherer Versionen: Stand und wartende Eingaben gelten weiter', () => {
  const f = base(); f.set('spiel', `{"figur":{"hose":"beige"},"mission":{"date":"${D}","text":"Alt"}}`); assert.deepEqual(M(f), [{ text: 'Alt' }]); run(f, { type: 'mission.done', text: 'Alt' }); assert.deepEqual(M(f), [{ text: 'Alt', done: true }]); assert.equal(tasks(f).length, 1);
  run(f, { type: 'mission.set', text: 'Neu' }); run(f, { type: 'mission.done', text: 'Neu' }); assert.equal(tasks(f).length, 2); const g = G.parseGame(f.get('spiel')); assert.equal(g.mission, undefined); assert.equal(g.figur.hose, 'beige');
  const h = base(); h.set('spiel', `{"mission":{"date":"${D}","text":"Alt"}}`); assert.equal(run(h, { type: 'mission.set', text: '' }), null); assert.deepEqual(M(h), []);
});
test('kaputte Datei wird nicht überschrieben, Fremdes bleibt', () => { const f = base(); f.set('spiel', '{kaputt'); assert.throws(() => put(f, 'x')); assert.equal(f.get('spiel'), '{kaputt'); f.set('spiel', '{"figur":{"hose":"beige"},"extra":1,"neben":{"date":"2026-12-31","items":[null,5,{"text":7}]}}'); put(f, 'x'); assert.deepEqual(M(f), [{ text: 'x' }]); run(f, { type: 'figure.set', key: 'haut', value: 'oliv' }); const g = G.parseGame(f.get('spiel')); assert.deepEqual([g.extra, g.figur], [1, { hose: 'beige', haut: 'oliv' }]); for (const [key, value] of [['haut', 'x'], ['haut', 'constructor'], ['toString', 'x']]) assert.throws(() => run(f, { type: 'figure.set', key, value })); });
const PLAN = `## Wochenrhythmus

| Tag | Fester Termin | Lernslot | Fach |
|---|---|---|---|
| Fr | Büro | 1 h | 🧠 **Kapitel-Slot** (zuerst) · 🧱 Bauko 2 |
| Sa | – | 3 h | Fach der Woche · 🖥️ **CAD 45 min** (zum Schluss) |

> [!warning] Neustart
>
> | Tag | Plan | ✅ |
> |---|---|---|
> | Mo 28.12. | (Ferien) 2 Blöcke à 45 min: 🧱 Bauko 2: **Übung 05** (danach Video, 18 min) · ⚖️ Recht: Folien 03 (falls offen: S. 21–38) · Abend frei | 🔄 Recht offen |
> | Di 29.12. | Block 3 h: 🧠 Kapitel-Slot **VL 4** · 🖥️ CAD 1 h: Video 04 | |
> | Mi 30.12. | 💧 Paket 2 | ✅ |
> | Do 31.12. | frei · Silvester bei der Familie | |

### 🧠 Kapitel-Slots: Plan und Haken

| Slot | Was du lernst | ✅ |
|---|---|---|
| Di 29.12. | 🌱 Umwelttechnik ⇒ **VL 4** Nachhaltigkeit | |
| Do 31.12. | 🌱 Umwelttechnik ⇒ **VL 9** | |
| Fr 08.01. | 🌱 Umwelttechnik ⇒ **VL 7** | |

### CAD-Fahrplan

| Termin | Einheit | ✅ |
|---|---|---|
| Di 29.12. | 🎬 CAD 04 Layout | |
| Sa 09.01. | 🎬 CAD 06 Beschriftung (ca. 30 min) · danach Grundriss | |
`;
const day = (iso, done) => missionsFor(parsePlan(PLAN, '2026-12-28'), iso, done), names = (iso, done) => day(iso, done).items.map((x) => `${x.done ? '✓ ' : ''}${x.text}`);
test('Hauptmissionen: aus dem Tagesplan, Erledigtes aus Tagebuch oder Haken', () => {
  assert.deepEqual(day('2026-12-28').items, [{ text: '🧱 Bauko 2: Übung 05', note: 'danach Video, 18 min', done: false }, { text: '⚖️ Recht: Folien 03', note: 'falls offen: S. 21–38', done: false }]);
  assert.deepEqual(names('2026-12-28', ['🎯 2 Blöcke à 45 min: 🧱 Bauko 2: Übung 05 (danach Video, 18 min)', '🎯 ⚖️ Recht']), ['✓ 🧱 Bauko 2: Übung 05', '⚖️ Recht: Folien 03']); assert.deepEqual(names('2026-12-30'), ['✓ 💧 Paket 2']);
});
test('Hauptmissionen: Fahrpläne ohne Doppeltes, freie Tage bleiben frei', () => {
  assert.deepEqual(names('2026-12-29'), ['🌱 Umwelttechnik ⇒ VL 4 Nachhaltigkeit', '🖥️ CAD 1 h: Video 04']); assert.deepEqual(day('2026-12-31'), { free: true, items: [] });
  assert.deepEqual(names('2027-01-08'), ['🌱 Umwelttechnik ⇒ VL 7', '🧱 Bauko 2']); assert.deepEqual(names('2027-01-15'), ['🧠 Kapitel-Slot', '🧱 Bauko 2']); assert.deepEqual(day('2027-01-09').items.at(-1), { text: '🎬 CAD 06 Beschriftung', note: 'ca. 30 min · danach Grundriss', done: false }); assert.deepEqual(day('2027-01-11'), { free: false, items: [] });
});
test('Geplante Nebenmissionen: je Tag eine Zeile, erfüllt und entfernt ohne eigenen Eintrag', () => {
  const t = '# Plan\n\n- 2026-12-30 (Mi): Spaziergang · Oma anrufen (nach dem Essen · kurz)\r\n- 2026-12-31: frei\n- 2027-01-01 (Fr): -\n'; assert.deepEqual(sidePlan(t, '2026-12-30'), ['Spaziergang', 'Oma anrufen (nach dem Essen · kurz)']); assert.deepEqual(sidePlan(t, '2026-12-31'), []); assert.deepEqual(sidePlan(t, '2027-01-01'), []); assert.equal(sidePlan(t, '2027-01-02'), null); assert.equal(sidePlan(undefined, D), null);
  const f = base(); tick(f, 'Spaziergang'); tick(f, 'Spaziergang'); tick(f, 'Dach', 'Dach'); assert.equal(tasks(f).length, 2); assert.doesNotMatch(f.get('todo'), /Dach/); assert.equal(f.has('spiel'), false);
  const drop = () => run(f, { type: 'side.drop', text: 'Oma', planned: true }), g = () => G.parseGame(f.get('spiel')); drop(); drop(); put(f, 'Lesen'); tick(f, 'Lesen'); assert.deepEqual(G.droppedOf(g(), D), ['Oma']); assert.deepEqual(G.droppedOf(g(), '2027-01-01'), []); assert.deepEqual(M(f), [{ text: 'Lesen', done: true }]);
  for (let n = 1; n < 32; n++) assert.equal(new Set(G.dailyIdeas(n).filter(Boolean)).size, 2);
});
test('Klammer am Ende wird Notiz', () => { for (const [a, b] of [['A (b)', ['A', 'b']], ['A (b (c) d)', ['A', 'b (c) d']], ['(nur)', ['(nur)', '']], ['A (b) c', ['A (b) c', '']], ['A) (', ['A) (', '']]]) assert.deepEqual(G.splitNote(a), b); });
test('Szenen', () => { const s = G.sceneFor; assert.equal(s({ fresh: true, hour: 23 }), 'jubel'); assert.equal(s({ done: true }), 'jubel'); assert.equal(s({ done: true, hour: 23 }), 'pause'); assert.equal(s({ mission: 'Recht', hour: 3 }), 'pause'); assert.equal(s({ training: true, hour: 23 }), 'training'); assert.equal(s({ exam: true, mission: 'x' }), 'klausur'); assert.equal(s({ mission: 'Recht: Folien 03' }), 'lernen'); assert.equal(s({ mission: 'Spaziergang' }), 'training'); assert.equal(s({ mission: 'Überweisung holen' }), 'alltag'); assert.equal(s({ free: true }), 'pause'); assert.equal(s({}), 'alltag'); });
test('Vorschläge: nichts Gewähltes, höchstens drei, jeden Tag andere Ideen', () => { const t = 'abcde'.split('').map((x) => ({ item: x, text: x })), a = G.suggestions(t, 1, (x) => x === 'a'), b = G.suggestions(t, 2, (x) => x === a.ideas[0]); assert.deepEqual(a.todos.map((x) => x.ref), ['b', 'c', 'd']); assert.equal(a.ideas.length, 3); assert.notDeepEqual(a.ideas, b.ideas); assert.ok(!b.ideas.includes(a.ideas[0])); });
test('Figur: jede Kombination ergibt sauberes Pixel-SVG', () => {
  for (const [k, [, opts]] of Object.entries(G.LOOK)) for (const val of Object.keys(opts)) for (const scene of SCENES) { const s = figure(G.lookOf({ figur: { [k]: val } }), scene); assert.doesNotMatch(s, /undefined|NaN|style=|<script/); assert.equal(s.split('class="fr ').length - 1, FRAMES[scene]); assert.doesNotMatch(s, /d="[^"]*\d\.\d/); }
  assert.deepEqual(G.lookOf({ figur: { figur: '"><script>', haut: 'constructor', hose: 5 } }), G.lookOf({}));
});
test('Bilder einer Szene unterscheiden sich, Umriss ist geschlossen', () => { for (const s of SCENES) { const all = Array.from({ length: FRAMES[s] }, (_, n) => frame(FIGURES.locken, s, n)), txt = all.map((g) => g.map((r) => r.join('')).join('\n')); assert.ok(new Set(txt).size >= 2, s); if (s !== 'jubel') for (const g of all) g.forEach((row, y) => row.forEach((k, x) => { if (!'.oc'.includes(k)) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.notEqual(g[y + b]?.[x + a] ?? '.', '.', `${s} ${x}/${y}`); })); } });
test('zweite Figur nur als Daten: wählbar, mit eigenen Farben', () => { const neu = { name: 'Neu', look: { haut: 'oliv', haarfarbe: 'schwarz', oberteil: 'blau', hose: 'schwarz' }, back: [], front: [[16, 8, 4]], face: FIGURES.locken.face }; FIGURES.neu = neu; try { const look = G.lookOf({ figur: { figur: 'locken' } }); assert.equal(look.haut, 'braun'); assert.match(figure({ figur: 'neu', ...neu.look }, 'alltag'), /<svg/); assert.notEqual(figure({ figur: 'neu', ...neu.look }), figure(look)); } finally { delete FIGURES.neu; } });
