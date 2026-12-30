// Confere as traduções de client/core/i18n.js: mostra os textos das abas e do host que ainda não têm inglês.
// uso: node helper/test-i18n.mjs      (sai com 1 se faltar algum)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const src = read('client/core/i18n.js');
const words = vm.runInNewContext(src.slice(src.indexOf('var WORDS = ') + 12, src.indexOf('\n  ];') + 4));
let bad = 0;
const fail = (m) => { bad++; console.log(m); };

const known = new Set(), pieces = [];
for (const [pt, en] of words) {
  if (known.has(pt)) fail('repetida: ' + pt);
  known.add(pt);
  const names = (s) => (s.match(/\{\w[!+*]?\}/g) || []).map((x) => x[1]).sort().join('');
  if (!en || names(pt) !== names(en)) fail('trechos diferentes: ' + pt);
  pieces.push(' ' + pt.replace(/\{\w[!+*]?\}/g, '\u0001') + ' ');
}

// textos entre aspas de um arquivo .js, sem comentários nem expressões regulares
function literals(s) {
  const out = [];
  let i = 0, line = 1;
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i); line += s.slice(i, e).split('\n').length - 1; i = e + 2; continue; }
    if (c === '/' && /(^|[=(,:;!&|?{}[]|return)\s*$/.test(s.slice(Math.max(0, i - 12), i))) {
      let set = false;
      for (i++; i < s.length && s[i] !== '\n'; i++) {
        if (s[i] === '\\') i++; else if (s[i] === '[') set = true; else if (s[i] === ']') set = false; else if (s[i] === '/' && !set) break;
      }
      i++; continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1, t = '';
      while (j < s.length && s[j] !== c) { if (s[j] === '\\') { t += s[j + 1] === 'n' ? '\n' : s[j + 1]; j += 2; } else t += s[j++]; }
      out.push([line, t]); i = j + 1; continue;
    }
    i++;
  }
  return out;
}
const PT = /[à-úÀ-Ú]|\b(de|da|do|em|no|na|um|uma|que|com|sem|para|os|as|clipes?|pasta|nada|falta|arquivos?|quadros?|curva|salvar?|tirar?|apagar?|colar|lendo|baixando)\b/i;
// nomes que ficam gravados no projeto ou no disco, menus do Premiere e exemplos do modo de demonstração
const KEEP = /^(VE |VE_|Curva VE_HUB|Aplicando a curva|Tirando a curva|Tirar curva VE_HUB|curva nativa|gráfico:|Whoosh|Boom|Flash branco|Zoom punch|Vídeos|Áudio|Audio|Op\[|Clipe\?|Novo$|Nova camada|Arquivo$|Gr\[|Transforma|Preencher\(|Ajustar ao quadro|Inverter|Virar|Pedido desconhecido|código|Desenho|Linhas?|ESC ×|sem-|data-|No playhead em A2|Importado → YT|Separador de milhar|Antes do número|Depois do número|Fonte \()/;
function check(file, list) {
  for (const [line, raw] of list) {
    if (file.endsWith('edit.js') && /^[A-ZÀ-Ú ]+$/.test(raw)) continue;      // rótulos antigos, fora da tela
    let texts = [raw];
    if (/<\w|\w>|\/>|="/.test(raw)) {
      texts = [...raw.matchAll(/(?:title|placeholder)="([^"]*)/g)].map((m) => m[1]);
      texts.push(...raw.replace(/<[^>]*>/g, '\u0001').replace(/^[^<>\u0001]*">/, '\u0001').replace(/<[^>]*$/, '').split('\u0001'));
    }
    for (const full of texts.flatMap((x) => x.split(/ — | · |\n/))) {
      const t = full.trim().replace(/\s+/g, ' ');
      if (!/[A-Za-zÀ-ú]{2}/.test(t) || !PT.test(t) || KEEP.test(t) || known.has(t) || known.has(t.replace(/:$/, ''))) continue;
      if (/^(M|m)?[\d.\- ,MLHVCSQTAZmlhvcsqtaz]+$/.test(t) || /[{};=]|^[.#[$]|^--|rgba?\(|^https:|^com\.adobe/.test(t)) continue;
      if (t.length > 1 && pieces.some((p) => p.includes(t))) continue;
      fail(file + ':' + line + '  ' + t);
    }
  }
}
const js = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((d) => d.isDirectory() ? js(dir + '/' + d.name) : /\.js$/.test(d.name) ? [dir + '/' + d.name] : []);
for (const f of js('client')) if (!/i18n\.js|remote\.js|service\.js|fxdirect\.js/.test(f)) check(f, literals(read(f)));
check('client/index.html', [[0, read('client/index.html').replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->|<svg[\s\S]*?<\/svg>/g, '')]]);
check('host/host.jsx', literals(read('host/host.jsx').split(/\r?\n/).map((l) => /error:|throw new Error|return "|VR_OTHER =|where|why:/.test(l) ? l : '').join('\n')).filter(([, t]) => /^[A-ZÀ-Ú]|^ /.test(t)));
console.log(bad ? bad + ' para conferir' : words.length + ' textos, nenhum sem tradução');
process.exit(bad ? 1 : 0);
