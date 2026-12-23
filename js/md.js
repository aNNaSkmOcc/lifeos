/* Kleiner Markdown-Renderer für Vault-Notizen. Alles wird zuerst maskiert, es gelangt nie fremdes HTML in die Seite. */
import { splitRow } from './vault.js';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function inline(src) {
  const keep = []; const hold = (h) => `\u0000${keep.push(h) - 1}\u0000`;
  let s = String(src ?? '').replace(/\u0000/g, '');
  s = s.replace(/`([^`]+)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  s = s.replace(/!\[\[([^\]]+)\]\]/g, (_, n) => hold(`<a href="#" class="chip" data-act="note" data-note="${esc(n.split('|')[0].replace(/\\$/, ''))}">🖼 ${esc(n.split('|')[0].split('/').pop())}</a>`));
  s = s.replace(/\[\[([^\]|]+)(?:\\?\|([^\]]+))?\]\]/g, (_, n, a) => hold(`<a href="#" data-act="note" data-note="${esc(n.replace(/\\$/, ''))}">${esc(a || n.split('/').pop().replace(/#/, ' › '))}</a>`));
  s = s.replace(/!?\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => hold(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${inline(t || u)}</a>`));
  s = s.replace(/https?:\/\/[^\s<>)\u0000]+/g, (u) => hold(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>`));
  s = esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/~~(.+?)~~/g, '<del>$1</del>').replace(/==(.+?)==/g, '<mark>$1</mark>')
    .replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>');
  while (/\u0000\d+\u0000/.test(s)) s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
  return s;
}

export function markdown(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/%%[\s\S]*?%%/g, '').split('\n');
  return blocks(lines);
}

function blocks(lines) {
  let html = '', para = [];
  const flush = () => { if (para.length) html += `<p>${para.map(inline).join('<br>')}</p>`; para = []; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; let m;
    if ((m = /^\s*(```|~~~)/.exec(l))) {
      flush(); const code = []; while (++i < lines.length && !lines[i].trim().startsWith(m[1])) code.push(lines[i]);
      html += `<pre><code>${esc(code.join('\n'))}</code></pre>`;
    } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { flush(); html += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); html += '<hr>'; }
    else if (/^>/.test(l)) {
      flush(); const q = []; while (i < lines.length && /^>/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); i--;
      const c = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(q[0]);
      html += c ? `<aside class="callout"><strong>${inline(c[2] || c[1])}</strong>${blocks(q.slice(1))}</aside>` : `<blockquote>${blocks(q)}</blockquote>`;
    } else if (/^\s*\|/.test(l) && /^\s*\|[\s:|-]+\|?\s*$/.test(lines[i + 1] || '')) {
      flush(); const head = splitRow(l); i += 2; const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(splitRow(lines[i++])); i--;
      html += `<div class="scroll"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      flush(); const items = [];
      for (; i < lines.length; i++) {
        const x = /^(\s*)([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(lines[i]);
        if (x) items.push({ d: Math.min(4, Math.floor(x[1].replace(/\t/g, '    ').length / 2)), n: /\d/.test(x[2]) ? x[2] : '', box: x[3], t: x[4] });
        else if (/^\s+\S/.test(lines[i]) && items.length) items.at(-1).t += '\n' + lines[i].trim();
        else break;
      } i--;
      html += `<ul class="md">${items.map((x) => `<li class="d${x.d}${x.box ? ' box' : ''}${x.box && x.box !== ' ' ? ' on' : ''}"><span class="mk">${x.box ? (x.box === ' ' ? '☐' : '☑') : x.n || '•'}</span><div>${x.t.split('\n').map(inline).join('<br>')}</div></li>`).join('')}</ul>`;
    } else if (!l.trim()) flush();
    else para.push(l.trim());
  }
  flush(); return html;
}
