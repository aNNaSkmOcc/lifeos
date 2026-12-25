import test from 'node:test'; import assert from 'node:assert/strict'; import * as Q from '../js/quest.js'; import { parsePlan, parseTodos } from '../js/vault.js';
const cfg = { examIcons: { 'Klausur Töpfern': '🏺', 'Klausur Zeichnen und Malen': '🖥️' }, examShort: { 'Klausur Zeichnen und Malen': 'Malen' } };
const PLAN = `| Datum | Klausur | Typ |
|---|---|---|
| Mo 18.01. | [[Klausur Töpfern]] (9–10 Uhr) | x |
| Mi 20.01. | [[Klausur Zeichnen und Malen]] | x |

## Wochenrhythmus

| Tag | Fester Termin | Fach |
|---|---|---|
| Mo | – | 🏺 Töpfern |

> [!info] Plan
>
> | Tag | Plan | ✅ |
> |---|---|---|
> | Di 05.01. | Block 3 h: 🏺 Töpfern: **Vase** (klein) + Glasur 03 + 04 | ✅ |
> | Mi 06.01. | 🖥️ Paket 2 (Blatt 1, Blatt 2) · 🏺 Töpfern ⇒ **Schale** + Henkel (nur Rest) | |
> | Mo 18.01. | 🏺 Klausur Töpfern | |
`;
const plan = parsePlan(PLAN, '2027-01-04'), [pot, art] = plan.exams;
test('Klausurnotiz: Kasten und Tabelle, Fehlendes bleibt leer', () => {
  const t = '# K\r\n\r\n> [!summary] Kurz\r\n> **Ziel:** Bestehen.\r\n> **Klausurtyp:** Nur **Praxis**.\r\n\r\n| Info | Wert |\r\n|---|---|\r\n| Datum & Uhrzeit | Mo 18.01.2027, 09:00–10:30 Uhr |\r\n| Ort | Raum **7** |\r\n\r\n> [!info] Später\r\n> **Worum es geht:** nicht das\r\n';
  assert.deepEqual(Q.examInfo(t), { about: 'Nur **Praxis**.', goal: 'Bestehen.', time: '09:00–10:30', place: 'Raum 7' });
  assert.deepEqual(Q.examInfo('| Info | Wert |\n|---|---|\n| Ort | noch offen |\n| Format | – |\n'), { about: '', goal: '', time: '', place: '' }); assert.deepEqual(Q.examInfo(undefined), Q.examInfo('# leer'));
});
test('Mission gehört zur Klausur: Symbol, Kurzname, ganzer Name', () => {
  for (const [t, e] of [['🏺 Vase', pot], ['🖥 Blatt', art], ['Malen: Blatt', art], ['Töpfern', pot], ['Untermalen', null], ['Ausmalen Töpfernkurs', null], ['🧠 Kapitel-Slot', null]]) assert.equal(Q.examOf(t, plan.exams, cfg), e, t);
});
test('Mission zerlegen: Titel, Ziele, Hinweis', () => {
  const g = (text, note = '') => ({ text, note });
  assert.deepEqual(Q.missionParts('A: B (b) + C', 'c'), { title: 'A', goals: [g('B', 'b'), g('C', 'c')], hint: '' }); assert.deepEqual(Q.missionParts('A ⇒ B + C', 'nur Rest'), { title: 'A', goals: [g('B'), g('C')], hint: 'nur Rest' });
  assert.deepEqual(Q.missionParts('Paket 1', 'Blatt 1 + 2'), { title: 'Paket 1', goals: [g('Blatt 1 + 2')], hint: '' }); assert.deepEqual(Q.missionParts('A: Folien 03 + 04').goals, [g('Folien 03 + 04')]); assert.deepEqual(Q.missionParts('Lesen'), { title: 'Lesen', goals: [g('Lesen')], hint: '' });
});
test('Nächster Schritt: erster offener Eintrag, kein allgemeiner Wochenrhythmus', () => {
  assert.deepEqual(Q.nextStep(plan, pot, '2027-01-04', cfg), { date: '2027-01-06', text: 'Schale + Henkel (nur Rest)' }); assert.deepEqual(Q.nextStep(plan, art, '2027-01-04', cfg), { date: '2027-01-06', text: 'Paket 2: Blatt 1, Blatt 2' });
  assert.equal(Q.nextStep(plan, art, '2027-01-06', cfg, ['🎯 🖥️ Paket 2']), null); assert.equal(Q.nextStep(plan, pot, '2027-01-07', cfg), null, 'Klausurtag zählt nicht');
});
test('To-Dos: zur Klausur und hinter einer Nebenmission', () => {
  const t = parseTodos('## X\n\n### [[Kurs]]\n- [ ] Ton kaufen ([[Klausur Töpfern]])\n- [ ] Oma anrufen (abends)\n');
  assert.deepEqual(Q.examTodos(t, 'Klausur Töpfern'), ['Ton kaufen']); assert.deepEqual(Q.examTodos(t, null), []); assert.equal(Q.todoOf(t, { text: 'x', ref: 'Oma anrufen (abends)' }).group.link, 'Kurs'); assert.equal(Q.todoOf(t, { text: 'Lesen' }), null);
});
