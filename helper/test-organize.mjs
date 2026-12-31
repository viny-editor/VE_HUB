// Testa o ORGANIZAR (aba WATCH) com um projeto do Premiere de mentira: regras, movimento, desfazer.
// uso: node helper/test-organize.mjs      (sai com 1 se algo falhar)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const box = { module: { exports: {} } };
vm.runInNewContext(fs.readFileSync(path.join(root, 'client/tabs/watch/organize.js'), 'utf8'), box);
const O = box.module.exports;
let bad = 0, n = 0;
const is = (what, got, want) => { n++; if (got !== want) { bad++; console.log(`FALHOU ${what}: deu ${got}, esperava ${want}`); } };

// ---------- Premiere de mentira ----------
let next = 1;
const list = (a) => new Proxy(a, { get: (t, k) => (k === 'numItems' || k === 'numTracks' || k === 'numSequences' ? t.length : t[k]) });
function item(name, o = {}) {
  const it = { name, nodeId: 'i' + next++, type: o.bin ? 2 : 1, kids: [], color: 0, up: null, seq: !!o.seq, file: o.file || '', sec: o.sec || 0, children: null };
  it.children = list(it.kids);
  it.isSequence = () => it.seq;
  it.isMulticamClip = () => !!o.multicam;
  it.getMediaPath = () => it.file;
  it.getInPoint = () => ({ seconds: 0 });
  it.getOutPoint = () => ({ seconds: it.sec });
  it.getColorLabel = () => it.color;
  it.setColorLabel = (c) => { it.color = c; };
  it.createBin = (nm) => put(it, item(nm, { bin: true }));
  it.deleteBin = () => { it.up.kids.splice(it.up.kids.indexOf(it), 1); };
  it.moveBin = (to) => { if (o.stuck) return; it.up.kids.splice(it.up.kids.indexOf(it), 1); put(to, it); };
  return it;
}
function put(bin, it) { bin.kids.push(it); it.up = bin; return it; }
function project(build) {
  const rootItem = item('raiz', { bin: true }), seqs = [];
  const P = { rootItem, sequences: list(seqs), activeSequence: null, path: '/x/Projeto.prproj', name: 'Projeto' };
  const h = {
    bin: (up, nm) => put(up, item(nm, { bin: true })),
    clip: (up, nm, file, sec, o) => put(up, item(nm, { file, sec, ...o })),
    seq: (up, nm, uses = [], o = {}) => { const it = put(up, item(nm, { seq: true, ...o })); const s = { name: nm, projectItem: it, videoTracks: list([{ clips: list(uses.map((x) => ({ projectItem: x }))) }]), audioTracks: list([{ clips: list([{ get projectItem() { throw new Error('sem item'); } }]) }]) }; seqs.push(s); return Object.assign(it, { s }); },
  };
  const out = build(rootItem, h) || {};
  P.activeSequence = out.active ? out.active.s : seqs[0] || null;
  const ctx = { app: { project: P }, ProjectItemType: { BIN: 2, CLIP: 1, ROOT: 3 }, $: { global: {} } };
  vm.createContext(ctx);
  const src = fs.readFileSync(path.join(root, 'host/host.jsx'), 'utf8');
  const cut = (name) => { const a = src.indexOf('function ' + name + '('); return src.slice(a, src.indexOf('\n}', a) + 2); };
  vm.runInContext([cut('vb_json'), cut('vh_projectFile').split('\n')[0], cut('vh_projectPath'), src.slice(src.indexOf('function vo_isBin'))].join('\n'), ctx);
  return { P, h, rootItem, ...out, call: (fn, ...a) => JSON.parse(vm.runInContext(`${fn}(${a.map((x) => JSON.stringify(x)).join(',')})`, ctx)) };
}
const std = (r, h, up = h.bin(r, 'Organizador Premiere.prproj')) => ({ up, sfx: h.bin(up, 'Sfx'), music: h.bin(up, 'Trilha Sonora'), seq: h.bin(up, 'Sequências'), nest: h.bin(up, 'Nest'), renders: h.bin(up, 'Renders'), assets: h.bin(up, 'Assets'), others: h.bin(up, 'Outros') });
const run = (p, o = {}) => { const scan = p.call('vo_scan', O.NAMES, !!o.quick); if (!scan.ok) throw new Error(scan.error); const plan = O.plan(scan, o); return { scan, plan, res: plan.moves.length ? p.call('vo_move', scan.path, plan.moves.map((m) => ({ id: m.id, to: m.to })), O.NAMES, O.MAKE) : null }; };

{ // o padrão dele, com tudo solto na raiz
  const p = project((r, h) => {
    const b = std(r, h), brutos = h.bin(r, '02_BRUTOS'), x = {};
    x.nestUsed = h.seq(b.seq, 'Nested Sequence 01'); x.nestNamed = h.seq(b.seq, 'mapa zoom');
    x.main = h.seq(b.seq, 'v5', [x.nestUsed, x.nestNamed]); x.newSeq = h.seq(r, 'SHORT v1'); x.cam = h.seq(r, 'Multicam', [], { multicam: true });
    x.far = h.seq(h.bin(b.others, 'PACK'), 'Texture Adjustment'); x.farMain = h.seq(b.seq, 'pack aberto', [x.far]);
    x.whoosh = h.clip(r, 'woosh.wav', '/Volumes/A/Assets/Sfx/riser/woosh.wav', 1); x.short = h.clip(r, 'ding.wav', '/Users/x/Downloads/ding.wav', 2);
    x.song = h.clip(r, 'ES_1_High Tech.mp3', '/Users/x/Epidemic Sound/Music/ES_1_High Tech.mp3', 180); x.songSfx = h.clip(b.sfx, 'ES_2_Stay.mp3', '/Users/x/Epidemic Sound/Music/ES_2_Stay.mp3', 170);
    x.longSfx = h.clip(r, 'ES_3_City.mp3', '/Users/x/Epidemic Sound/SFX/ES_3_City.mp3', 200); x.mic = h.clip(r, 'raw_mic.wav', '/p/02_BRUTOS/raw_mic.wav', 1300);
    x.render = h.clip(r, 'KG_Timer.mov', '/p/04_EXPORTS/Motion_MOV/KG_Timer.mov'); x.raw = h.clip(r, 'gameplay.mp4', '/p/02_BRUTOS/Video/gameplay.mp4'); x.unknown = h.clip(r, 'clip.mp4', '/Users/x/Desktop/clip.mp4');
    x.png = h.clip(r, 'logo.png', '/p/logo.png'); x.adj = h.clip(r, 'Adjustment Layer', ''); x.srt = h.clip(r, 'fala.srt', '/p/fala.srt'); x.kept = h.clip(brutos, 'x.wav', '/p/Sfx/x.wav', 1); x.beside = h.clip(b.up, 'boom.wav', '/p/Sfx/boom.wav', 1);
    return { b, x, brutos, active: x.main };
  });
  const { plan, res } = run(p), at = (k) => p.x[k].up.name;
  is('nada falhou', res.failed.length, 0);
  for (const [k, bin] of Object.entries({ nestUsed: 'Nest', nestNamed: 'Nest', main: 'Sequências', newSeq: 'Sequências', cam: 'raiz', far: 'PACK', whoosh: 'Sfx', short: 'Sfx', song: 'Trilha Sonora', songSfx: 'Trilha Sonora', longSfx: 'Sfx', mic: 'raiz', render: 'Renders', raw: 'raiz', unknown: 'raiz', png: 'Assets', adj: 'Outros', srt: 'Outros', kept: '02_BRUTOS', beside: 'Sfx' })) is(k, at(k), bin);
  is('soltos sem certeza', plan.left.map((i) => i.name).sort().join(), 'Multicam,clip.mp4,gameplay.mp4,raw_mic.wav');
  is('de novo não faz nada', run(p).plan.moves.length, 0);
  // desfazer devolve cada um ao lugar
  const back = p.call('vo_move', '/x/Projeto.prproj', res.done.map((d) => ({ id: d.id, to: '#' + d.from })), O.NAMES, null);
  is('desfazer sem falha', back.failed.length, 0);
  is('desfeito nest', at('nestUsed'), 'Sequências'); is('desfeito som', at('whoosh'), 'raiz'); is('desfeito música', at('songSfx'), 'Sfx'); is('desfeito ao lado', at('beside'), 'Organizador Premiere.prproj');
  is('projeto trocado não mexe', p.call('vo_move', '/y.prproj', [], O.NAMES, null).ok, false);
}
{ // ele tirou do lugar: o Hub não insiste; outro item com o mesmo nome conta como novo
  const p = project((r, h) => { const b = std(r, h), v3 = h.seq(b.seq, 'v3'), m = h.seq(b.seq, 'final', [v3]); return { b, v3, active: m }; });
  const a = run(p), moved = {}; is('v3 foi para Nest', p.v3.up.name, 'Nest');
  moved[a.plan.moves[0].key] = { to: 'nest', id: p.v3.nodeId, s: a.scan.session };
  p.v3.moveBin(p.b.seq); is('respeita', run(p, { moved }).plan.moves.length, 0);
  const again = p.h.seq(p.b.seq, 'v3'); p.active.s.videoTracks[0].clips.push({ projectItem: again });
  is('mesmo nome, item novo', run(p, { moved }).plan.moves.map((m) => m.id).join(), again.nodeId);
}
{ // automático: só o que nasceu agora, em qualquer pasta, com qualquer nome
  const p = project((r, h) => { const b = std(r, h), old = h.clip(r, 'antigo.wav', '/p/Sfx/antigo.wav', 1), work = h.bin(r, 'MINHA PASTA'), m = h.seq(work, 'v1'); return { b, old, work, active: m }; });
  const s0 = p.call('vo_stamp').stamp, before = p.call('vo_scan', O.NAMES, true).all;
  is('sem novidade, mesma marca', p.call('vo_stamp').stamp, s0);
  const nest = p.h.seq(p.work, 'explosão'); p.active.s.videoTracks[0].clips.push({ projectItem: nest });
  const plain = p.h.seq(p.work, 'teste solto'), som = p.h.clip(p.rootItem, 'novo.wav', '/p/Sfx/novo.wav', 1);
  is('marca mudou', p.call('vo_stamp').stamp === s0, false);
  const all = p.call('vo_scan', O.NAMES, true).all, only = Object.fromEntries(all.filter((i) => !before.includes(i)).map((i) => [i, 1]));
  is('três novos', Object.keys(only).length, 3); run(p, { quick: true, only });
  is('nest novo', nest.up.name, 'Nest'); is('sequência na pasta dele fica', plain.up.name, 'MINHA PASTA'); is('som novo', som.up.name, 'Sfx'); is('antigo fica', p.old.up.name, 'raiz');
}
{ // nest aberto logo depois de criado: a leitura rápida não vê, a completa vê
  const p = project((r, h) => { const b = std(r, h), nest = h.seq(r, 'zoom'), m = h.seq(b.seq, 'v1', [nest]); return { nest, m, active: nest }; });
  const used = (q) => p.call('vo_scan', O.NAMES, q).items.find((i) => i.name === 'zoom').used;
  is('rápida não vê', used(true), false); is('completa vê', used(false), true);
}
{ // sem as pastas padrão: cria só as que precisa, sem repetir a que já existe
  const p = project((r, h) => { h.bin(r, 'Sequences'); h.seq(r, 'v1'); h.clip(r, 'a.wav', '/p/sfx/a.wav', 1); });
  is('não é padrão', p.call('vo_scan', O.NAMES, true).home, 0);
  const { res } = run(p); const bins = () => p.rootItem.kids.filter((k) => k.type === 2).map((k) => k.name).sort().join();
  is('criou só Sfx', res.made.length, 1); is('pastas na raiz', bins(), 'Sequences,Sfx');
  p.call('vo_drop', '/x/Projeto.prproj', res.made); is('pasta com coisa dentro não some', bins(), 'Sequences,Sfx');
  p.call('vo_move', '/x/Projeto.prproj', res.done.map((d) => ({ id: d.id, to: '#' + d.from })), O.NAMES, null);
  p.call('vo_drop', '/x/Projeto.prproj', res.made); is('desfazer tira a pasta vazia que criou', bins(), 'Sequences');
}
{ // o Premiere não moveu: aparece como falha
  const p = project((r, h) => { const b = std(r, h); h.clip(r, 'preso.wav', '/p/sfx/preso.wav', 1, { stuck: true }); return { b }; });
  is('conta a falha', run(p).res.failed.length, 1);
}
{ // nomes de pasta: número na frente, acento e inglês
  const p = project((r, h) => { h.bin(r, '01_SEQUENCES'); const m = h.bin(r, '04 - Músicas'); h.clip(r, 's.mp3', '/p/music/s.mp3', 100); return { m }; });
  run(p); is('Músicas', p.m.kids.length, 1);
}
{ // som ou música pelo nome da Epidemic; nest pelo nome, mesmo sem uso
  const a = (f, sec) => { const x = O.audio({ name: f, path: '/Users/x/Downloads/' + f, sec }); return x.is; };
  is('teclado longo', a('189186_Keyboard, Razer, Typing, Fast.mp3', 90), 'sfx'); is('relógio longo', a('ES_169969_Clocks, Tick, Small Pocket Watch, Ticking.mp3', 120), 'sfx');
  is('música curta', a('ES_146480_High Tech - Rocket Jr.mp3', 20), 'music'); is('música com vírgula', a('ES_1464_Hey, You - Rocket Jr.mp3', 20), 'music');
  is('efeito antigo', a('ES_Whoosh To Hit 2 - SFX Producer.mp3', 2), 'sfx'); is('efeito novo', a('ES_Whoosh, Fast - Epidemic Sound.mp3', 70), 'sfx');
  is('nest sem uso', O.rule({ kind: 'seq', where: 'loose', name: 'Nested Sequence 01', used: false }), 'nest');
}
console.log(bad ? `${bad} de ${n} falharam` : `${n} conferências, tudo certo`);
process.exit(bad ? 1 : 0);
