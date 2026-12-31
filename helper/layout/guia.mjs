// Fotos do guia (docs/img), com dados de exemplo e em português: node helper/layout/guia.mjs [nome,nome]
import { server, browser, open } from './lib.mjs'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const IMG = fileURLToPath(new URL('../../docs/img/', import.meta.url)), so = process.argv[2]?.split(',');
const s = await server(), b = await browser(), p = await b.page(), W = 380;
const size = h => p.send('Emulation.setDeviceMetricsOverride', { width: W, height: h, deviceScaleFactor: 2, mobile: false });
const espera = ms => new Promise(k => setTimeout(k, ms));
const PG = t => `const pg=document.querySelector('.page-${t}'),q=n=>pg.querySelector('[data-r='+n+']');`;
const TL = id => `const pg=document.querySelector('.page-tools [data-sec=${id}]'),q=n=>pg.querySelector('[data-r='+n+']');`;
const linha = (a, b, c, d, t) => `<div class="pa-item"><span><b>${a}</b> ${b} → <b>${c}</b> ${d}</span><small>${t}</small><span class="link">Desvincular</span></div>`;
const balao = 'data:image/png;base64,' + fs.readFileSync(new URL('./balao.png', import.meta.url)).toString('base64');
const pasta = (n, q, on) => `<li class="frow${on ? ' sel' : ''}"><label class="check${on ? ' on' : ''}"><i></i></label><div class="body"><div class="t">${n}</div></div><span class="s">${q}</span></li>`;
// nome: [tela, altura, preparo, recorte]. recorte: seletor cuja base fecha a foto (as da TOOLS mostram só a ferramenta)
const FOTOS = {
  binds: ['binds', 760],
  busca: ['janela/busca', 620],
  download: ['download', 560, `const l=document.querySelectorAll('.page-download .job');[...l].slice(0,-1).forEach(x=>x.remove())`],
  assets: ['assets', 700],
  watch: ['watch', 640, PG('watch') + `q('org').click();await new Promise(r=>setTimeout(r,400));q('orgauto').classList.add('on');q('root').textContent='/Projetos/Cliente/Material';q('all').disabled=false;q('sum').textContent='3 vigiadas';q('list').innerHTML=${JSON.stringify(pasta('Arquivos soltos na raiz', 2) + pasta('Brutos', 14, 1) + pasta('Música', 6, 1) + pasta('SFX', 23, 1) + pasta('Referências', 5))}`],
  curvas: ['curves', 980, PG('curves') + `q('graphrow').hidden=q('graphs').hidden=false`],
  parent: ['tools/parent', 600, TL('parent') + `q('kids').textContent='Quem Legenda "olha isso" vai seguir?';q('kids').hidden=false;q('parents').innerHTML='<button class="pa-item"><b>V1</b><span>Gameplay.mp4</span><small>0:00–0:42</small></button><button class="pa-item"><b>V2</b><span>Seta vermelha.png</span><small>0:03–0:11</small></button>';q('links').innerHTML=${JSON.stringify(linha('V4', 'Nome', 'V2', 'Seta', '0:03–0:11') + linha('V2', 'Seta', 'V1', 'Gameplay', '0:03–0:11'))};q('msg').textContent='Selecione na timeline o clipe que vai seguir outro.';q('msg').className='msg'`],
  track: ['tools/track', 1040, TL('track') + `q('msg').textContent='Rastreados 150 de 150.';q('msg').className='msg ok';q('hint').textContent='Área marcada.';q('mode').querySelectorAll('button').forEach(x=>x.classList.toggle('active',x.dataset.m==='a'));pg.querySelectorAll('.check:not([data-k=rotation])').forEach(x=>x.classList.add('on'));q('smoothText').textContent='1,0 s';const im=new Image();im.src=${JSON.stringify(balao)};await im.decode();const c=q('cv');c.getContext('2d').drawImage(im,0,0,c.width,c.height)`],
  autocut: ['autocut', 860, `[...document.querySelectorAll('.page-autocut button')].find(x=>/analisar/i.test(x.textContent)).click();await new Promise(r=>setTimeout(r,900))`],
  tempo: ['time', 600, PG('time') + `q('go').click();await new Promise(r=>setTimeout(r,300))`],
  batidas: ['tools/beat', 700, '', '.page-tools'], bounce: ['tools/bounce', 700, '', '.page-tools'], texto: ['tools/text', 800, `await new Promise(r=>setTimeout(r,7500))`, '.page-tools'],
  contador: ['tools/count', 800, `await new Promise(r=>setTimeout(r,7500))`, '.page-tools'], legendas: ['tools/cap', 700, '', '.page-tools'], escala: ['tools/scale', 700, '', '.page-tools'],
};
await size(700); await p.go(s.url);
for (const [nome, [tela, h, preparo, recorte]] of Object.entries(FOTOS)) {
  if (so && !so.includes(nome)) continue;
  await size(h);
  const e = await p.js(open(tela)); if (e) throw new Error(nome + ': ' + e);
  if (preparo) await p.js(`(async()=>{${preparo};return 1})()`);
  // no Premiere o rodapé mostra a conexão; no navegador ele diz "offline"
  await p.js(`document.querySelector('#conn').textContent='ONLINE';document.querySelector('#host').textContent='PPRO 27.0';document.querySelector('#dot').classList.remove('off');1`);
  await espera(150);
  let clip;
  if (recorte) clip = await p.js(`(()=>{const pg=document.querySelector('${recorte}'),t=pg.getBoundingClientRect().top;let f=0;pg.querySelectorAll('button,p,input,canvas,select,label').forEach(x=>{const r=x.getBoundingClientRect();if(r.height)f=Math.max(f,r.bottom)});return {x:0,y:t,width:${W},height:Math.ceil(Math.min(f-t+12,pg.getBoundingClientRect().height)),scale:1}})()`);
  const d = await p.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) });
  fs.writeFileSync(IMG + nome + '.png', Buffer.from(d.result.data, 'base64'));
  console.log(nome, W, clip ? clip.height : h);
}
if (p.logs.length) console.log('ERROS', p.logs.slice(0, 5));
await b.close(); s.close(); process.exit(0);
