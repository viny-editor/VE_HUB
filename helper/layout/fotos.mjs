// node fotos.mjs saida.png pt 380x640,618x887 binds,download   -> folha com todas as combinações
import { server, browser, VIEWS, open } from './lib.mjs'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [out, lang, sizes, views] = process.argv.slice(2);
const s = await server(), b = await browser(), p = await b.page(), d = fs.mkdtempSync(path.join(os.tmpdir(), 'folha-')), list = [];
await p.size(600, 700); await p.go(s.url); if (lang === 'en') { await p.js("document.querySelector('.langsw b[data-l=en]').click();1"); await new Promise(k => setTimeout(k, 600)); }
for (const v of (views === 'todas' ? VIEWS : views.split(','))) for (const z of sizes.split(',')) { const [w, h] = z.split('x').map(Number); await p.size(w, h); await p.js(open(v)); await new Promise(k => setTimeout(k, 60)); const f = path.join(d, list.length + '.png'); await p.shot(f); list.push([f, v + ' ' + z]); }
const MX = +(process.env.MX || 1900), html = '<body style="margin:0;background:#464646;width:' + MX + 'px;font:12px sans-serif;color:#ff8"><div style="display:flex;flex-wrap:wrap;gap:8px">' + list.map(([f, t]) => '<div>' + t + '<br><img src="data:image/png;base64,' + fs.readFileSync(f).toString('base64') + '"></div>').join('') + '</div>';
await p.size(MX, 600); await p.js('document.open();document.write(' + JSON.stringify(html) + ');document.close();Promise.all([...document.images].map(i=>i.decode())).then(()=>1)');
await p.size(MX, await p.js('document.documentElement.scrollHeight')); await p.shot(out);
await b.close(); s.close(); fs.rmSync(d, { recursive: true }); process.exit(0);
