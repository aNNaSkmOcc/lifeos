import test from 'node:test'; import assert from 'node:assert/strict'; import * as v from '../js/vault.js';
const cfg = { todo: 'todo', brainDump: 'brain', diaryDir: 'tb', diaryIndex: 'idx', diaryTemplate: 'tpl' };
const tpl = '---\ndate: {{date}}\n---\n# {{date}}\n\n### Ernährung\n**Gesamtkalorien:** -\n\n**Mahlzeiten:**\n- -\n\n**Notizen:** -\n\n| K | Wert | Notiz |\n|--|--|--|\n| **Kalorienziel** | 2.000 kcal | x |\n| **Konsumiert** | - | - |\n| **Übrig** | - | |\n\n### Supplements\n- [ ] [[Stoff A]]\n- [ ] [[Stoff B]]\n\n---\n\n### ✅ Erledigt\n- [ ] -\n\n### 🔄 In Progress\n- [ ] -\n';
const base = () => new Map([['todo', '# L\n\n## Projekte\n\n### [[Haus]]\n- [ ] Dach\n  - Detail\n- [ ] Dach neu\n\n### Garten\n*Aktuell keine offenen Punkte.*\n\n## Ohne Zuordnung\n\n- [ ] Rest\n'], ['brain', '# B\n\nText.\n\n---\n\n\n'], ['idx', '# T\n\n## 2026\n\n### [[2026/12-Dezember|Dezember 2026]]\n- **[[2026/12-Dezember/2026-12-30|2026-12-30]]** - Mittwoch ← Aktuell\n'], ['tpl', tpl]]);
const D = '2026-12-31', P = `tb/2026/12-Dezember/${D}.md`;

test('To-Do abhaken: raus aus der Liste, rein ins Tagebuch, Unterpunkte wandern mit', () => {
  const f = base(); v.applyOp(f, { type: 'todo.done', item: 'Dach', date: D }, cfg);
  assert.match(f.get(P), /### ✅ Erledigt\n- \[x\] Dach \(\[\[Haus\]\]\)\n  - Detail\n\n### 🔄/);
  assert.match(f.get('todo'), /### \[\[Haus\]\]\n- \[ \] Dach neu\n\n### Garten/);
  assert.match(f.get('idx'), /2026-12-31\|2026-12-31\]\]\*\* - Donnerstag ← Aktuell\n.*Mittwoch\n/);
});
test('schon weg: ändert nichts', () => { const f = base(), n = v.applyOp(f, { type: 'todo.done', item: 'Gibt es nicht', date: D }, cfg); assert.ok(n); assert.equal(f.has(P), false); assert.equal(f.get('todo'), base().get('todo')); });
test('To-Do anlegen ersetzt den Leer-Hinweis, Löschen setzt ihn wieder', () => {
  const f = base(); v.applyOp(f, { type: 'todo.add', group: '### Garten', text: ' Baum\n pflanzen ' }, cfg);
  assert.match(f.get('todo'), /### Garten\n- \[ \] Baum pflanzen\n\n## Ohne/);
  v.applyOp(f, { type: 'todo.done', item: 'Baum pflanzen', date: D }, cfg); assert.equal(f.get('todo'), base().get('todo'));
});
test('unbekannte Gruppe bricht ab', () => assert.throws(() => v.applyOp(base(), { type: 'todo.add', group: '### Weg', text: 'x' }, cfg), v.VaultError));
test('Brain Dump hängt an', () => { const f = base(); v.applyOp(f, { type: 'brain.add', text: 'a\nb' }, cfg); v.applyOp(f, { type: 'brain.add', text: 'c' }, cfg); assert.equal(f.get('brain'), '# B\n\nText.\n\n---\n\n- a\n  b\n- c\n'); });
test('Mahlzeiten summieren', () => {
  const f = base(); for (const [text, kcal] of [['A', 1500], ['B', 0], ['C', 700]]) v.applyOp(f, { type: 'meal.add', date: D, text, kcal }, cfg);
  const d = v.parseDiary(f.get(P)); assert.equal(d.eaten, 2200); assert.equal(d.meals.length, 3); assert.match(f.get(P), /\*\*Übrig\*\* \| ~-200 kcal/);
});
test('Supplement an und aus ist verlustfrei', () => { const f = base(); const o = (on) => v.applyOp(f, { type: 'supp.set', date: D, raw: '[[Stoff B]]', on }, cfg); o(true); assert.match(f.get(P), /- \[x\] \[\[Stoff B\]\]/); o(false); assert.equal(f.get(P), tpl.replaceAll('{{date}}', D)); });
test('Windows-Zeilenenden bleiben erhalten', () => { const f = base(); f.set('brain', f.get('brain').replace(/\n/g, '\r\n')); v.applyOp(f, { type: 'brain.add', text: 'x' }, cfg); assert.equal(/[^\r]\n/.test(f.get('brain')), false); });
test('Jahreswechsel', () => { const f = base(); v.applyOp(f, { type: 'supp.set', date: '2027-01-01', raw: '[[Stoff A]]', on: true }, cfg); assert.ok(f.has('tb/2027/01-Januar/2027-01-01.md')); assert.match(f.get('idx'), /## 2027\n\n### \[\[2027\/01-Januar\|Januar 2027\]\]\n.*Freitag ← Aktuell\n\n## 2026/); });
test('Lernplan: Tage, Bereiche, Jahreswechsel', () => {
  const p = v.parsePlan('| Datum | Klausur |\n|--|--|\n| Mo 01.02. | [[Klausur X]] (8–9:30 Uhr) |\n\n> [!info] Neu\n> | Tag | Plan | ✅ |\n> |--|--|--|\n> | Do 31.12. – Fr 01.01. | frei · Ruhe (a · b) | ✅ gut |\n\n| Woche | A |\n|--|--|\n| 28.12.–03.01. | w |\n', '2026-12-31');
  assert.equal(p.exams[0].date, '2027-02-01'); const r = v.planFor(p, '2027-01-01'); assert.equal(r.main[0].done, true); assert.equal(r.weeks.length, 1); assert.deepEqual(v.splitSteps(r.main[0].parts[0].text), ['frei', 'Ruhe (a · b)']);
});
