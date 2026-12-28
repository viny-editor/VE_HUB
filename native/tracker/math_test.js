// Teste das contas da aba TRACK: gera um movimento conhecido e confere o resultado em pixels.
const M = require('../../client/tabs/track/math.js');
let failures = 0;
const check = (ok, what) => { console.log((ok ? 'ok    ' : 'FALHA ') + what); if (!ok) failures++; };
const dim = { W: 1920, H: 1080, srcW: 3840, srcH: 2160 };
const RAD = Math.PI / 180;
const turn = (v, a) => [Math.cos(a) * v[0] - Math.sin(a) * v[1], Math.sin(a) * v[0] + Math.cos(a) * v[1]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// câmera: o desenho no original anda, gira e cresce
const feature = (k) => ({ c: [1900 + 6 * k + 20 * Math.sin(k), 1000 - 3 * k + 15 * Math.cos(k * 1.3)], a: k * 0.004, s: 1 + k * 0.002 });
const t = { lo: 0, hi: 59, ref: 20, frames: {} };
for (let k = 0; k < 60; k++) t.frames[k] = feature(k);
// o clipe rastreado tem animação própria (um punch-in)
const own = [];
for (let k = 0; k < 60; k++) own.push({ pos: [0.5 + k * 0.001, 0.52], high: 60 + k * 0.1, wide: 60 + k * 0.1, rot: 2, anchor: [0.5, 0.5] });
const shown = (k) => own[k];
// um ponto preso ao desenho (deslocado do centro) no original, no quadro k
const stuck = (k, off) => { const f = feature(k), r = feature(20), v = turn(off, f.a - r.a); return [f.c[0] + v[0] * f.s / r.s, f.c[1] + v[1] * f.s / r.s]; };

// 1. seguir: um clipe posto sobre um ponto do desenho continua sobre ele
const offset = [400, -250];
const start = M.toSeq(own[20], stuck(20, offset), dim);
const follower = own.map(() => ({ pos: [start[0] / 1920, start[1] / 1080], high: 100, wide: 100, rot: -10 }));
const use = { position: true, scale: true, rotation: true };
const out = M.follow(t, shown, follower, 0, use, dim);
let worst = 0, sizes = 0, turns = 0;
for (let k = 0; k < 60; k++) {
  worst = Math.max(worst, dist([out[k].pos[0] * 1920, out[k].pos[1] * 1080], M.toSeq(own[k], stuck(k, offset), dim)));
  sizes = Math.max(sizes, Math.abs(out[k].high - 100 * feature(k).s / feature(20).s * own[k].high / own[20].high));
  turns = Math.max(turns, Math.abs(out[k].rot - (-10 + (feature(k).a - feature(20).a) / RAD)));
}
check(worst < 1e-6 && sizes < 1e-9 && turns < 1e-9, `seguir gruda no desenho (erro ${worst.toExponential(1)} px)`);
const only = M.follow(t, shown, follower, 0, { position: true }, dim);
check(only.every((m) => m.high === 100 && m.rot === -10), 'só posição não mexe em escala nem rotação');
// um clipe que começa no quadro 30 do rastreado e passa do fim
const late = M.follow(t, shown, follower.slice(0, 50), 30, use, dim);
check(late.length === 50 && dist(late[45].pos, late[29].pos) < 1e-12, 'clipe que passa do fim para no último ponto');

// 2. null: em cima do desenho
const n = M.nul(t, shown, use, dim);
let off = 0;
for (let k = 0; k < 60; k++) off = Math.max(off, dist([n[k].pos[0] * 1920, n[k].pos[1] * 1080], M.toSeq(own[k], feature(k).c, dim)));
check(n.length === 60 && off < 1e-6 && Math.abs(n[20].high - 100) < 1e-9 && Math.abs(n[20].rot) < 1e-9, 'null fica em cima do ponto, 100% e 0° no quadro de referência');

// 3. travar: cada ponto do desenho cai onde a animação própria o colocaria se a câmera não andasse
const lock = M.stabilize(t, own, 0, use, dim);
let err = 0;
for (let k = 0; k < 60; k++)
  for (const p of [[0, 0], [700, -300], [-900, 500]])
    err = Math.max(err, dist(M.toSeq(lock[k], stuck(k, p), dim), M.toSeq(own[k], stuck(20, p), dim)));
check(err < 1e-6, `travar segura o desenho inteiro (erro ${err.toExponential(1)} px)`);

// 4. suavizar: o tremor diminui e o movimento lento continua
const soft = M.stabilize(t, own, 8, use, dim);
const rough = (list) => {                         // quanto o ponto treme (segunda diferença)
  let sum = 0;
  const q = list.map((m, k) => M.toSeq(m, feature(k).c, dim));
  for (let k = 1; k < 59; k++) sum += Math.hypot(q[k - 1][0] - 2 * q[k][0] + q[k + 1][0], q[k - 1][1] - 2 * q[k][1] + q[k + 1][1]);
  return sum / 58;
};
const travel = (list) => dist(M.toSeq(list[0], feature(0).c, dim), M.toSeq(list[59], feature(59).c, dim));
check(rough(soft) < rough(own) * 0.08 && Math.abs(travel(soft) - travel(own)) < travel(own) * 0.1,
  `suavizar tira o tremor (${rough(own).toFixed(1)} → ${rough(soft).toFixed(2)} px) e mantém o passeio`);
check(M.smooth([0, 1, 2, 3, 4, 5], 2).every((v, i) => Math.abs(v - i) < 1e-9), 'movimento reto passa sem mudar, inclusive nas pontas');

// 4b. tamanho: o tremor de medição não chega na imagem, um zoom de verdade chega inteiro
const zoom = (noise) => {
  const frames = {};
  for (let k = 0; k < 60; k++) frames[k] = { c: [960, 540], a: 0, s: (1 + 0.004 * k + 0.00002 * k * k) * (1 + noise * Math.sin(k * 2.4)) };
  return { ref: 0, lo: 0, hi: 59, frames };
};
const still = own.map(() => ({ pos: [0.5, 0.5], high: 100, wide: 100, rot: 0, anchor: [0.5, 0.5] }));
const wide = (noise) => M.stabilize(zoom(noise), still, 0, use, dim).map((m, k) => m.wide * (1 + 0.004 * k + 0.00002 * k * k));
const exact = Math.max(...wide(0).map((v) => Math.abs(v - 100)));
const shaky = (list) => list.slice(1, -1).reduce((sum, v, i) => sum + Math.abs(list[i] - 2 * v + list[i + 2]), 0) / (list.length - 2);
const raw = shaky(Array.from({ length: 60 }, (_, k) => 100 * (1 + 0.005 * Math.sin(k * 2.4))));
check(exact < 1e-7 && shaky(wide(0.005)) < raw * 0.25, `tamanho: zoom passa inteiro (erro ${exact.toExponential(1)}%), tremor ${raw.toFixed(2)} → ${shaky(wide(0.005)).toFixed(2)}%`);

// 5. zoom para não mostrar borda
const flat = own.map(() => ({ pos: [0.5, 0.5], high: 50, wide: 50, rot: 0, anchor: [0.5, 0.5] }));
const locked = M.stabilize(t, flat, 0, use, dim);
const c = M.cover(locked, dim);
check(c.z > 1 && c.full && c.list.every((m) => M.covers(m, dim)) && !c.list.every((m) => M.covers({ ...m, high: m.high / 1.01, wide: m.wide / 1.01 }, dim)),
  `zoom mínimo que cobre as bordas: ${c.z.toFixed(3)}×`);

// 6. resposta do motor
const e = M.fromEngine({ ref: 1, frames: [null, [10, 20, 0.5, 2], [11, 21, 0.6, 2]] }, 7, 4, 4);
check(e.ref === 8 && e.lo === 8 && e.hi === 9 && e.frames[8].c[0] === 42 && !e.frames[7], 'resposta do motor vira quadros do clipe');

// 7. corrigir: um lado é refeito a partir do quadro g com outro detalhe do mesmo desenho
const full = () => ({ lo: 0, hi: 59, ref: 20, frames: Object.fromEntries(Array.from({ length: 60 }, (_, k) => [k, { ...feature(k) }])) });
const other = [-500, 320];                                  // o detalhe novo, longe do ponto antigo
const redo = (g, lo, hi) => {                               // o que o motor devolveria rastreando o detalhe a partir de g
  const frames = {};
  for (let k = lo; k <= hi; k++) frames[k] = { c: stuck(k, other), a: feature(k).a - feature(g).a, s: feature(k).s / feature(g).s };
  return { ref: g, lo, hi, frames };
};
const wrong = full();
for (let k = 41; k < 60; k++) wrong.frames[k] = { c: [0, 0], a: 3, s: 9 };      // depois do 40 o rastreio se perdeu
const fixed = M.merge(wrong, M.place(redo(40, 40, 59), [stuck(40, other)]), 'f');
let gap = 0, spin = 0, grow = 0;
for (let k = 0; k < 60; k++) {
  gap = Math.max(gap, dist(fixed.frames[k].c, feature(k).c));
  spin = Math.max(spin, Math.abs(fixed.frames[k].a - feature(k).a));
  grow = Math.max(grow, Math.abs(fixed.frames[k].s - feature(k).s));
}
check(fixed.lo === 0 && fixed.hi === 59 && fixed.ref === 20 && gap < 1e-6 && spin < 1e-9 && grow < 1e-9,
  `corrigir para frente continua no mesmo ponto, sem salto (erro ${gap.toExponential(1)} px)`);
check(dist(fixed.frames[50].p[0], stuck(50, other)) < 1e-6, 'a marca desenhada é a do detalhe novo');
const short = M.merge(full(), M.place(redo(40, 40, 50), [stuck(40, other)]), 'f');
check(short.hi === 50 && short.lo === 0, 'o lado refeito vai até onde o rastreio novo chegou');
const back = M.merge(full(), M.place(redo(30, 0, 30), [stuck(30, other)]), 'b');
check(back.lo === 0 && back.hi === 59 && back.ref === 20 && back.frames[45] && dist(back.frames[5].c, feature(5).c) < 1e-6, 'corrigir para trás guarda o que vinha depois');
const beyond = M.merge(full(), M.place(redo(40, 30, 40), [stuck(40, other)]), 'b');
check(beyond.ref === 40 && beyond.lo === 30 && beyond.hi === 59, 'sem o quadro de referência, ele passa a ser o da correção');
const both = M.merge(full(), M.place(redo(30, 10, 55), [stuck(30, other)]), 'fb');
check(both.lo === 10 && both.hi === 55 && dist(both.frames[20].c, feature(20).c) < 1e-6, 'os dois lados refeitos, no mesmo ponto');
// marcas giradas: o retângulo que volta ao motor tem o mesmo centro e tamanho
const quad = [[-100, -40], [100, -40], [100, 40], [-100, 40]].map((v) => { const r = turn(v, 0.5); return [800 + r[0], 600 + r[1]]; });
check(M.box(quad).every((v, i) => Math.abs(v - [700, 560, 900, 640][i]) < 1e-9), 'cantos girados viram um retângulo do mesmo tamanho');
const spun = M.place({ lo: 0, hi: 1, ref: 0, frames: { 0: { c: [900, 600], a: 0, s: 1 }, 1: { c: [910, 600], a: Math.PI / 2, s: 2 } } }, [[800, 600], [1000, 600]]);
check(dist(spun.frames[0].p[1], [1000, 600]) < 1e-9 && dist(spun.frames[1].p[0], [910, 400]) < 1e-9 && dist(spun.frames[1].p[1], [910, 800]) < 1e-9,
  'as marcas andam, giram e crescem com o rastreio');

console.log(failures + ' falha(s)');
process.exit(failures ? 1 : 0);
