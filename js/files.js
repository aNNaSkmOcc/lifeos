/* Reine Funktionen rund um Dateien im Vault: Sichtbarkeit, Ordnerbaum, sichere Namen, Änderungsliste. Kein DOM, kein Netz. */
export const LIMIT = { file: 25e6, total: 100e6, count: 20, auto: 10e6, text: 1e6 }; // GitHub: 25 MiB im Browser, 100 MiB hart
export const fold = (s) => s.normalize('NFC').toLowerCase(); // Windows unterscheidet keine Groß- und Kleinschreibung
export const visible = (p) => !p.split('/').some((x) => x.startsWith('.'));
export const baseName = (p) => p.split('/').pop();
export const dirOf = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
export const extOf = (p) => (/[^./]\.([a-z0-9]{1,8})$/i.exec(p)?.[1] || '').toLowerCase();
export const fmtSize = (n) => (n < 1e3 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1e3)} KB` : `${(n / 1e6).toFixed(1).replace('.', ',')} MB`);
const de = (a, b) => a.localeCompare(b, 'de', { numeric: true });

const KINDS = { md: 'note', pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', heic: 'image', avif: 'image' };
const TEXT = new Set(['txt', 'json', 'csv', 'js', 'mjs', 'css', 'html', 'xml', 'yml', 'yaml', 'sh', 'ps1', 'vbs', 'py', 'ini', 'log', 'canvas', 'base']);
export const kindOf = (p) => KINDS[extOf(p)] || (TEXT.has(extOf(p)) ? 'text' : 'other');
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', heic: 'image/heic', avif: 'image/avif' };
/** Nur PDF und Bilder bekommen ihren Typ. Alles andere (auch HTML) ist ein reiner Datenblock und kann nie als Seite laufen. */
export const safeType = (p) => MIME[extOf(p)] || 'application/octet-stream';

/** Alle Ordner, auch solche, in denen nur eine .gitkeep liegt. Technische Ordner bleiben weg. */
export function dirsOf(paths) {
  const out = new Set();
  for (const p of paths) { let d = dirOf(p); if (d && !visible(d)) continue; while (d && !out.has(d)) { out.add(d); d = dirOf(d); } }
  return out;
}
/** Kinder je Ordner: { dirs, files }, natürlich sortiert. */
export function buildTree(files, dirs) {
  const t = new Map([['', { dirs: [], files: [], count: 0 }]]);
  for (const d of dirs) t.set(d, { dirs: [], files: [], count: 0 });
  for (const d of dirs) t.get(dirOf(d))?.dirs.push(d);
  for (const f of files) { let d = dirOf(f.path); t.get(d)?.files.push(f); for (;;) { const n = t.get(d); if (n) n.count++; if (!d) break; d = dirOf(d); } }
  for (const n of t.values()) { n.dirs.sort((a, b) => de(baseName(a), baseName(b))); n.files.sort((a, b) => de(baseName(a.path), baseName(b.path))); }
  return t;
}

/** Name, den Windows, Git und Obsidian vertragen. Umlaute werden vereinheitlicht (iPhones liefern sie zerlegt). */
export function cleanName(name, original = name) {
  let s = String(name).normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '');
  const ext = extOf(original); if (s && ext && !extOf(s)) s += `.${ext}`;
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = `_${s}`;
  if (s.length > 120) { const e = extOf(s) ? `.${s.split('.').pop()}` : ''; s = s.slice(0, 120 - e.length).trim() + e; }
  return s;
}
export function checkUpload(name, size, dir) {
  if (!name) return 'Der Name fehlt.';
  if (fold(name) === 'lifeos.json') return 'Dieser Name ist für die App-Einstellungen reserviert.';
  if (size > LIMIT.file) return `Zu groß (${fmtSize(size)}). Möglich sind ${fmtSize(LIMIT.file)} pro Datei, größere bitte am PC in den Vault-Ordner legen.`;
  if (`${dir}/${name}`.length > 200) return 'Der Pfad wird für Windows zu lang, bitte kürzer benennen.';
  return '';
}
/** Alles, was ein neuer Pfad nicht treffen darf: Dateien und Ordner. */
export function takenSet(paths) { const s = new Set(); for (const p of paths) { let d = fold(p); while (d && !s.has(d)) { s.add(d); d = dirOf(d); } } return s; }
/** Freier Pfad: „Skript.pdf“ → „Skript (2).pdf“ */
export function freePath(path, taken) {
  if (!taken.has(fold(path))) return path;
  const dir = dirOf(path), name = baseName(path), dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) { const p = `${dir ? `${dir}/` : ''}${stem} (${i})${ext}`; if (!taken.has(fold(p))) return p; }
}

export const STATUS = { added: 'neu', removed: 'gelöscht', renamed: 'verschoben', modified: 'geändert' };
/** Wer hat's geändert? Aus der Commit-Nachricht, ohne Personennamen. */
export function sourceOf(message, author) {
  if (author === 'Claude' || /Co-Authored-By: Claude/i.test(message)) return 'Claude'; // zuerst: Claude schreibt auch über „LifeOS: …“
  return /^LifeOS: /.test(message) ? 'LifeOS' : /^vault backup/i.test(message) ? 'Obsidian' : /^Training /.test(message) ? 'Trainings-App' : 'Git';
}
/** Commits (neueste zuerst) zu Tagen zusammenfassen; je Datei und Tag zählt das Ergebnis. */
export function changesByDay(commits, dayOf) {
  const days = new Map();
  for (const c of [...commits].reverse()) {
    const key = dayOf(c.date), day = days.get(key) || days.set(key, new Map()).get(key);
    for (const f of c.files) {
      if (!visible(f.path) && !(f.from && visible(f.from))) continue;
      const prev = day.get(f.from || f.path), base = { path: f.path, date: c.date, source: c.source };
      if (f.status === 'renamed') { day.delete(f.from); day.set(f.path, prev?.status === 'added' ? { ...base, status: 'added' } : { ...base, status: 'renamed', from: prev?.from || f.from }); }
      else if (f.status === 'removed') { day.delete(f.path); if (prev?.status !== 'added') day.set(prev?.from || f.path, { ...base, path: prev?.from || f.path, status: 'removed' }); }
      else if (f.status === 'added') day.set(f.path, { ...base, status: prev?.status === 'removed' ? 'modified' : 'added' });
      else day.set(f.path, { ...base, status: prev && prev.status !== 'removed' ? prev.status : 'modified', from: prev?.from });
    }
  }
  return [...days].map(([day, m]) => ({ day, items: [...m.values()].sort((a, b) => b.date.localeCompare(a.date) || de(a.path, b.path)) })).filter((d) => d.items.length).sort((a, b) => b.day.localeCompare(a.day));
}
