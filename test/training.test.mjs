import test from 'node:test'; import assert from 'node:assert/strict'; import * as T from '../js/training.js'; import { applyOp, opPaths } from '../js/vault.js';
const ex = { id: 'x', name: 'X', sets: 3, repsMin: 8, repsMax: 12, rest: 60, step: 2.5, startKg: 50 }, plan = { days: { A: { exercises: [ex] }, B: { exercises: [{ ...ex, id: 'y', startKg: null }] } } };
const ses = (sets, date = '2026-01-05T18:00:00.000Z', day = 'A') => ({ date, day, startedAt: date, entries: [{ id: 'x', sets }] });
test('Vorgabe: Start, Steigerung je Satz, neuerer Coach gewinnt', () => {
  assert.deepEqual(T.targetFor(ex, [], null).sets.map((s) => s.kg), [50, 50, 50]);
  const last = [ses([{ kg: 50, reps: 12 }, { kg: 50, reps: 9 }, { kg: 100, reps: 4 }])]; assert.deepEqual(T.targetFor(ex, last, null).sets, [{ kg: 52.5, reps: 8 }, { kg: 50, reps: 10 }, { kg: 95, reps: 8 }]);
  const coach = (setAt) => ({ setAt, targets: { x: { sets: [{ kg: 70, reps: 8 }] } } }); assert.equal(T.targetFor(ex, last, coach('2026-01-06T00:30:00+01:00')).src, 'Coach'); assert.equal(T.targetFor(ex, last, coach('2026-01-05T18:30:00+01:00')).src, 'Auto');
});
test('Folgesätze: schwerer, leichter, eigenes Gewicht, selbst geänderte bleiben', () => {
  const mk = () => T.newDraft(plan, 'A', 'normal', [], null).entries[0], run = (kg, reps, prep) => { const e = mk(); prep?.(e); Object.assign(e.sets[0], { kg, reps, ok: true }); T.adaptAfterSet(e, 0, ex); return e.sets.map((s) => s.kg); };
  assert.deepEqual(run(50, 10), [50, 52.5, 52.5]); assert.deepEqual(run(50, 6), [50, 47.5, 47.5]); assert.deepEqual(run(60, 8), [60, 60, 60]); assert.deepEqual(run(50, 10, (e) => { e.sets[1].edited = true; }), [50, 50, 52.5]);
});
test('Müde: eine Stufe leichter', () => assert.equal(T.newDraft(plan, 'A', 'muede', [], null).entries[0].sets[0].kg, 47.5));
test('Dateiformat der Einheit', () => {
  const d = T.newDraft(plan, 'A', 'normal', [], null, new Date(2026, 0, 5, 18, 0)); assert.equal(T.toSession(d), null); d.entries[0].sets[0].ok = true;
  const s = T.toSession(d, new Date(2026, 0, 5, 19, 7)); assert.equal(s.file, '2026-01-05_1907_A.json'); assert.deepEqual(Object.keys(s), ['file', 'date', 'day', 'startedAt', 'durationMin', 'entries', 'note', 'readiness']); assert.equal(s.durationMin, 67); assert.deepEqual(s.entries, [{ id: 'x', name: 'X', sets: [{ kg: 50, reps: 8 }] }]);
});
test('Speichern: nie doppelt, nie überschreiben', () => {
  const cfg = { training: 'tr' }, f = new Map(), s = { ...ses([{ kg: 1, reps: 1 }]), file: 'a_A.json' }, op = { type: 'training.save', session: s }; assert.equal(opPaths(op, cfg)[0], 'tr/Einheiten/a_A.json');
  assert.equal(applyOp(f, op, cfg), null); assert.ok(applyOp(f, op, cfg)); assert.equal(f.size, 1);
  applyOp(f, { type: 'training.save', session: { ...s, startedAt: 'anders' } }, cfg); assert.deepEqual([...f.keys()], ['tr/Einheiten/a_A.json', 'tr/Einheiten/a_A-2.json']); assert.equal(JSON.parse(f.get('tr/Einheiten/a_A-2.json')).file, 'a_A-2.json');
});
