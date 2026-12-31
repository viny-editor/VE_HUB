// Procura texto cortado, botão fora da tela e lista espremida em todas as abas, em 108 tamanhos e nos dois idiomas.
// node helper/layout/auditar.mjs [pt,en] [filtro]
// COBERTO por botão que fica fixo embaixo (Criar, Cortar, Aplicar) é esperado: o conteúdo rola por trás.
import { server, browser, VIEWS, open } from './lib.mjs'; import fs from 'node:fs';
const med = fs.readFileSync(new URL('./medir.js', import.meta.url), 'utf8');
const WS = [260, 300, 330, 380, 440, 460, 520, 585, 618, 760, 960, 1280], HS = [260, 330, 380, 440, 480, 560, 640, 760, 887], langs = (process.argv[2] || 'pt,en').split(','), so = process.argv[3];
const s = await server(), b = await browser(), jobs = [], res = {}; let n = 0; const erros = new Set();
for (const l of langs) for (const w of WS) jobs.push([l, w]);
await Promise.all([...Array(6)].map(async () => {
  const p = await b.page(); let cur = '';
  for (let j; (j = jobs.shift());) { const [l, w] = j;
    if (cur !== l) { await p.size(600, 700); await p.go(s.url); if (l === 'en') { await p.js("document.querySelector('.langsw b[data-l=en]').click();1"); await new Promise(k => setTimeout(k, 600)); } cur = l; }
    for (const h of HS) { await p.size(w, h); for (const v of VIEWS) { const e = await p.js(open(v)); if (e) erros.add(e); n++; for (const x of await p.js(med)) { const m = /^(.*?")(?: (.*))?$/.exec(x) || [0, x, '']; ((res[m[1]] ||= {})[v] ||= []).push(l + w + 'x' + h + (m[2] ? '(' + m[2] + ')' : '')); } } }
  }
  p.logs.forEach(x => erros.add(x.slice(0, 200)));
}));
await b.close(); s.close();
console.log(n, 'telas medidas'); if (erros.size) console.log('ERROS', [...erros]);
const ord = Object.entries(res).filter(([k]) => so ? k.includes(so) : !k.startsWith('reticencias')).map(([k, v]) => [k, v, Object.values(v).flat().length]).sort((a, b) => b[2] - a[2]);
for (const [k, v, q] of ord.slice(0, 70)) { const f = Object.values(v).flat(); console.log(String(q).padStart(4), k, '·', Object.keys(v).length > 6 ? 'todas' : Object.keys(v).join(','), '·', f[0], f.length > 1 ? '… ' + f[f.length - 1] : ''); }
console.log('tipos distintos:', ord.length);
process.exit(0);
