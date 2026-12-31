// Testa a contagem de tempo (client/core/timer.js) com um relógio de mentira.
// uso: node helper/test-time.mjs      (sai com 1 se algo falhar)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cp from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 've_time_'));
fs.copyFileSync(path.join(root, 'client/core/timer.js'), path.join(tmp, 'timer.cjs'));
const T = req(path.join(tmp, 'timer.cjs'));
let bad = 0, n = 0;
const is = (what, got, want) => { n++; const ok = typeof want === 'number' && typeof got === 'number' ? Math.abs(got - want) < 0.11 : got === want; if (!ok) { bad++; console.log(`FALHOU ${what}: deu ${got}, esperava ${want}`); } };
const MIN = 60000, T0 = new Date(2026, 11, 30, 20, 0, 0).getTime();
const sum = (data, p) => data[p] ? data[p].s / 60 : 0;
// anda de 10 em 10 s; uses(t) diz se houve uso naquele instante
function go(st, data, from, to, uses, project) { for (let t = from; t <= to; t += 10000) T.step(st, data, t, { at: uses(t) ? t : 0, project: typeof project === 'function' ? project(t) : project ?? null }); }
const yes = () => true, no = () => false;

{ // play: conta com uso, e a parada maior que o limite não entra
  const st = T.fresh(), d = {};
  go(st, d, T0, T0 + 5 * MIN, yes, 'A');
  is('sem play não conta', sum(d, 'A'), 0);
  T.command(st, d, T0, { do: 'play', project: 'A' });
  go(st, d, T0, T0 + 30 * MIN, yes, 'A');
  is('30 min de uso', sum(d, 'A'), 30);
  go(st, d, T0 + 30 * MIN, T0 + 34 * MIN, no, 'A');
  is('dentro do limite segue ligado', st.on, true);
  go(st, d, T0 + 34 * MIN, T0 + 40 * MIN, no, 'A');
  is('passou do limite: pausou', st.on, false);
  is('minutos parados não contam', sum(d, 'A'), 30);
  is('pausado desde o último uso', st.stopped, T0 + 30 * MIN);
  go(st, d, T0 + 41 * MIN, T0 + 50 * MIN, yes, 'A');
  is('voltar a mexer não religa o play', sum(d, 'A'), 30);
  is('mas avisa que voltou', st.back, T0 + 41 * MIN);
  T.command(st, d, T0 + 50 * MIN, { do: 'play', project: 'A' });
  is('play limpa o aviso', st.back, 0);
}
{ // pausa curta (menor que o limite) conta inteira
  const st = T.fresh(), d = {};
  T.command(st, d, T0, { do: 'play', project: 'A' });
  go(st, d, T0, T0 + 10 * MIN, (t) => t < T0 + 3 * MIN || t >= T0 + 7 * MIN, 'A');
  is('pausa de 4 min conta', sum(d, 'A'), 10);
  T.command(st, d, T0 + 11 * MIN, { do: 'pause' });
  is('pausar guarda até o clique', sum(d, 'A'), 11);
  go(st, d, T0 + 11 * MIN, T0 + 20 * MIN, yes, 'A');
  is('pausado por mim não conta nem avisa', sum(d, 'A') + st.back, 11);
}
{ // play com "voltar a contar sozinho"
  const st = T.fresh(), d = {};
  T.command(st, d, T0, { do: 'set', set: { resume: true, limit: 2 } });
  T.command(st, d, T0, { do: 'play', project: 'A' });
  go(st, d, T0, T0 + 30 * MIN, (t) => t <= T0 + 10 * MIN || t >= T0 + 20 * MIN, 'A');
  is('10 + 10 min, sem os 10 parados', sum(d, 'A'), 20);
  is('limite de 2 min', st.limit, 2);
  go(st, d, T0 + 30 * MIN, T0 + 40 * MIN, no, 'A');
  is('cochilando', st.asleep, true);
  T.command(st, d, T0 + 40 * MIN, { do: 'set', set: { resume: false } });
  is('tirar a opção desliga o cochilo', st.on, false);
}
{ // automático
  const st = T.fresh(), d = {};
  T.command(st, d, T0, { do: 'set', set: { mode: 'auto' } });
  go(st, d, T0, T0 + 10 * MIN, no, 'A');
  is('automático sem uso não conta', sum(d, 'A'), 0);
  go(st, d, T0 + 10 * MIN, T0 + 40 * MIN, yes, 'A');
  is('automático começa sozinho', sum(d, 'A'), 30);
  go(st, d, T0 + 40 * MIN, T0 + 60 * MIN, no, 'A');
  go(st, d, T0 + 60 * MIN, T0 + 70 * MIN, yes, 'A');
  is('automático volta sozinho', sum(d, 'A'), 40);
  T.command(st, d, T0 + 70 * MIN, { do: 'pause' });
  go(st, d, T0 + 70 * MIN, T0 + 80 * MIN, yes, 'A');
  is('pausar vale também no automático', sum(d, 'A'), 40);
  T.command(st, d, T0 + 80 * MIN, { do: 'set', set: { mode: 'manual' } });
  is('voltar para o play fica parado', st.on, false);
}
{ // troca de projeto, meia-noite e computador dormindo
  const st = T.fresh(), d = {}, night = new Date(2026, 11, 31, 0, 0, 0).getTime();
  T.command(st, d, T0, { do: 'play', project: 'A' });
  go(st, d, T0, T0 + 30 * MIN, yes, (t) => t < T0 + 20 * MIN ? 'A' : 'B');
  is('projeto A', sum(d, 'A'), 20); is('projeto B', sum(d, 'B'), 10);
  go(st, d, T0 + 30 * MIN, T0 + 31 * MIN, yes, '');
  go(st, d, T0 + 31 * MIN, T0 + 40 * MIN, yes, 'B');
  is('sem projeto aberto não conta para ninguém', sum(d, 'B'), 20 - 1);
  const s2 = T.fresh(), e = {};
  T.command(s2, e, night - 10 * MIN, { do: 'play', project: 'A' });
  go(s2, e, night - 10 * MIN, night + 5 * MIN, yes, 'A');
  is('antes da meia-noite', e.A.h['2026-12-30'] / 60, 10); is('depois da meia-noite', e.A.h['2026-12-31'] / 60, 5);
  T.step(s2, e, night + 9 * 60 * MIN, { at: night + 9 * 60 * MIN, project: 'A' });
  is('o Mac dormiu: a noite não conta', sum(e, 'A'), 15); is('e pausou', s2.on, false);
}
{ // o motor com arquivos: guarda o que já existia, atende a tela e só um conta
  const dir = path.join(tmp, 'dados'); fs.mkdirSync(dir);
  const old = { '/x/Antigo.prproj': { s: 2420, d: 1797975274288 }, A: { s: 60, d: 1, h: { '2026-12-22': 60 } } };
  fs.writeFileSync(path.join(dir, 'time.json'), JSON.stringify(old));
  let clock = T0;
  const mk = (session) => T.engine({ fs, path, dir, session, still: true, now: () => clock, sample: async () => ({ at: clock, project: 'A' }) });
  const f = T.files(fs, path, dir), panel = mk(false);
  f.ask({ id: 1, do: 'ping' }); await panel.tick();
  is('responde à tela', f.readState().ack, 1);
  f.ask({ id: 2, do: 'set', set: { limit: 10 } }); f.ask({ id: 3, do: 'play', project: 'A' }); await panel.tick();
  is('dois pedidos juntos', f.readState().ack + f.readState().limit, 13);
  for (let i = 0; i < 12; i++) { clock += 10000; await panel.tick(); }
  is('2 min no arquivo', f.readData().A.s, 180); is('estado traz o total', f.readState().total, 180); is('e o de hoje', f.readState().today, 120);
  is('projeto antigo intacto', JSON.stringify(f.readData()['/x/Antigo.prproj']), JSON.stringify({ s: 2420, d: 1797975274288, h: {} }));
  is('dia antigo intacto', f.readData().A.h['2026-12-22'], 60);
  const service = mk(true);
  clock += 10000; await panel.tick(); await service.tick();
  is('o serviço assumiu', panel.alive(), false); is('sem contar em dobro', f.readData().A.s, 190);
  is('continua ligado na troca', f.readState().on, true);
  clock += 20 * 60 * MIN; service.stop();
  const next = mk(true); clock += 10000; await next.tick();
  is('Premiere aberto no dia seguinte: pausado', f.readState().on, false); is('sem avisar', f.readState().back > 0, true); is('sem somar a noite', f.readData().A.s, 190);
  next.stop();
  fs.writeFileSync(path.join(dir, 'time.json'), '{quebrado'); mk(true).stop();
  is('arquivo ilegível foi guardado', fs.readdirSync(dir).some((x) => x.includes('ilegivel')), true);
}
if (process.platform === 'darwin') { // leitura de verdade deste Mac (sem Premiere: o script responde de mentira)
  let tick = 0;
  const s = T.sampler({ cp, mac: false, now: Date.now, evalScript: (c, r) => r('/p/A.prproj\nseq\n' + tick + '\n5') });
  is('primeira leitura não é uso', (await s()).at, 0); is('nada mudou', (await s()).at, 0);
  tick++; is('playhead andou', (await s()).at > 0, true); is('projeto', (await s()).project, '/p/A.prproj');
  const m = T.sampler({ cp, mac: true, now: Date.now, evalScript: (c, r) => r('') }), v = await m();
  is('leitura do Mac responde', typeof v.at, 'number');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `${bad} de ${n} falharam` : `${n} ok`);
process.exit(bad ? 1 : 0);
