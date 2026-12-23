/* Trainingslogik ohne DOM und Netz: Vorgaben, Steigerung, Anpassung im Training, Datei der Einheit.
   Dateiformat und Übungs-IDs sind fest (siehe Trainingsdaten im Vault), sonst bricht der Verlauf. */
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmtKg = (kg) => (kg == null || kg === '' ? '–' : String(+kg).replace('.', ','));
export const round = (kg) => +(+kg).toFixed(2);
export const stepFor = (ex, kg) => (kg >= 100 ? Math.max(5, ex.step || 5) : ex.step || 2.5);

export function lastEntry(sessions, id) {
  for (let i = sessions.length - 1; i >= 0; i--) {
    const e = sessions[i].entries.find((x) => x.id === id);
    if (e && e.sets.length) return { date: sessions[i].date, sets: e.sets };
  }
  return null;
}

/** Ein Satz der letzten Einheit → Ziel für denselben Satz (Double Progression pro Satz). */
export function progressSet(ex, s) {
  const kg = +s.kg || 0, reps = +s.reps || 0;
  if (!kg) return { kg: null, reps: Math.min(ex.repsMax, Math.max(ex.repsMin, reps + 1)) };
  const step = stepFor(ex, kg);
  if (reps >= ex.repsMax) return { kg: round(kg + step), reps: ex.repsMin, up: true };
  if (reps < ex.repsMin - 2 && kg > step) return { kg: round(kg - step), reps: ex.repsMin, down: true };
  return { kg, reps: Math.min(ex.repsMax, Math.max(ex.repsMin, reps + 1)) };
}

/** Auf genau ex.sets Sätze bringen (bei mehr Sätzen zählen die letzten). */
export function fitSets(ex, sets) {
  const n = ex.sets || sets.length || 3, out = sets.slice(-n);
  while (out.length < n) out.push({ ...(out[out.length - 1] || { kg: ex.startKg ?? null, reps: ex.repsMin }) });
  return out.map((s) => ({ kg: s.kg ?? null, reps: s.reps ?? ex.repsMin }));
}

/** Vorgabe: Coach (falls neuer als die letzte Einheit der Übung), sonst Steigerung, sonst Startgewicht. */
export function targetFor(ex, sessions, coach) {
  const last = lastEntry(sessions, ex.id), ct = coach?.targets?.[ex.id];
  if (ct && (!last || Date.parse(coach.setAt) > Date.parse(last.date))) {
    const sets = Array.isArray(ct.sets) ? ct.sets : [{ kg: ct.kg ?? null, reps: ct.reps ?? ex.repsMin }];
    return { sets: fitSets(ex, sets), note: ct.note || '', src: 'Coach' };
  }
  if (last) {
    const prog = fitSets(ex, last.sets).map((s) => progressSet(ex, s));
    const ups = prog.filter((s) => s.up).length, downs = prog.filter((s) => s.down).length, n = (k) => (k === 1 ? '1 Satz' : `${k} Sätzen`);
    return { sets: prog.map(({ kg, reps }) => ({ kg, reps })), note: ups ? `Mehr Gewicht in ${n(ups)}` : downs ? `Leichter in ${n(downs)}` : '', src: 'Auto' };
  }
  return { sets: fitSets(ex, []), note: ex.startKg == null ? 'Gewicht selbst finden' : '', src: 'Start' };
}

export const READINESS = { normal: { label: '🙂 Normal', note: '' }, muede: { label: '😴 Müde / Muskelkater', note: 'Tagesform: eine Stufe leichter' } };
export function applyReadiness(ex, t, r) {
  if (r !== 'muede') return t;
  return { ...t, note: [t.note, READINESS.muede.note].filter(Boolean).join(' · '), sets: t.sets.map((s) => (s.kg ? { ...s, kg: Math.max(0, round(s.kg - stepFor(ex, s.kg))) } : s)) };
}

/** Nach einem abgehakten Satz die restlichen neu setzen: ≥ 2 Wdh. über Ziel schwerer, ≥ 2 darunter oder unter repsMin leichter,
    eigenes Gewicht zieht mit. Selbst geänderte oder abgehakte Sätze bleiben. Gibt einen Hinweistext oder null zurück. */
export function adaptAfterSet(en, j, ex) {
  const plan = en.target?.sets || [], P = (k) => plan[Math.min(k, plan.length - 1)] || { kg: null, reps: ex.repsMin };
  const s = en.sets[j], p = P(j), kg = +s.kg || 0, reps = +s.reps || 0, goal = p.reps ?? ex.repsMin, step = stepFor(ex, kg);
  let perf = 0, changed = 0;
  if (kg && reps >= goal + 2) perf = 1; else if (kg && (reps <= goal - 2 || reps < ex.repsMin)) perf = -1;
  const shift = (p.kg != null && kg ? kg - p.kg : 0) + perf * step;
  for (let k = j + 1; k < en.sets.length; k++) {
    const t = en.sets[k]; if (t.ok || t.edited) continue;
    const pk = P(k), nk = pk.kg != null ? Math.max(0, round(pk.kg + shift)) : kg ? Math.max(0, round(kg + perf * step)) : t.kg;
    if (nk !== t.kg) changed++;
    t.kg = nk; t.reps = pk.reps ?? t.reps; t.adj = pk.kg != null ? Math.sign(nk - pk.kg) : perf;
  }
  if (!changed) return null;
  if (perf > 0) return `Satz ${j + 1} lief leicht: ${fmtKg(step)} kg mehr für die restlichen Sätze`;
  if (perf < 0) return `Satz ${j + 1} war schwer: ${fmtKg(step)} kg weniger für die restlichen Sätze`;
  return 'Die restlichen Sätze an dein Gewicht angepasst';
}

/** „3× 60 kg × 12“ oder „173/181/189 kg × 12“ */
export function fmtTarget(t) {
  const sets = t.sets || [{ kg: t.kg, reps: t.reps }], kgs = sets.map((s) => fmtKg(s.kg)), reps = sets.map((s) => s.reps ?? '–'), same = (a) => a.every((x) => x === a[0]);
  if (same(kgs) && same(reps)) return `${sets.length}× ${kgs[0]} kg × ${reps[0]}`;
  return `${same(kgs) ? kgs[0] : kgs.join('/')} kg × ${same(reps) ? reps[0] : reps.join('/')}`;
}

export function suggestedDay(plan, sessions) {
  const days = Object.keys(plan?.days || {});
  if (!sessions.length || !days.length) return days[0];
  return days[(days.indexOf(sessions[sessions.length - 1].day) + 1) % days.length];
}

export function newDraft(plan, day, readiness, sessions, coach, now = new Date()) {
  return { day, startedAt: now.toISOString(), note: '', readiness, entries: plan.days[day].exercises.map((ex) => {
    const t = applyReadiness(ex, targetFor(ex, sessions, coach), readiness);
    return { id: ex.id, name: ex.name, ex, target: t, sets: t.sets.map((s) => ({ kg: s.kg, reps: s.reps, ok: false })) };
  }) };
}

/** Fertige Einheit im festen Dateiformat, oder null, wenn kein Satz abgehakt ist. */
export function toSession(draft, now = new Date()) {
  const entries = draft.entries.map((en) => ({ id: en.id, name: en.name, sets: en.sets.filter((s) => s.ok && s.reps > 0).map((s) => ({ kg: s.kg ?? 0, reps: s.reps })) })).filter((en) => en.sets.length);
  if (!entries.length) return null;
  return { file: `${dayKey(now)}_${pad(now.getHours())}${pad(now.getMinutes())}_${draft.day}.json`, date: now.toISOString(), day: draft.day, startedAt: draft.startedAt,
    durationMin: Math.round((now - new Date(draft.startedAt)) / 60000), entries, note: draft.note.trim(), readiness: draft.readiness || 'normal' };
}

export function readSessions(get, dir) {
  const out = [];
  for (const p of get.paths) if (p.startsWith(`${dir}/Einheiten/`) && p.endsWith('.json')) { try { const s = JSON.parse(get(p)); if (Array.isArray(s.entries) && s.date) out.push(s); } catch { /* unlesbare Datei überspringen */ } }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function mondayOf(offset, now = new Date()) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7); return d; }
export function isoWeek(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); }
