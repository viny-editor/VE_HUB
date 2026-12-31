/* Aba TEMPO: quanto tempo você passa em cada projeto. A conta é feita pelo core/timer.js, no serviço
 * invisível; aqui só se mostra o que ele gravou e se mandam os pedidos (play, pausar, opções).
 * O pomodoro, quando vier, entra nesta aba. */
(function () {
  'use strict';
  var T = window.VETimer, DEMO = VE.DEMO, esc = VE.esc;
  if (!T || VE.UXP) return;
  var bar = document.getElementById('clock');
  var f = DEMO ? null : T.files(VE.node.fs, VE.node.path, VE.dataDir('VE_HUB'));
  var ui = null, r = null, st = T.fresh(), data = {}, open = {}, project = '', stamp = '', drawn = '', said = '', warned = null, backup = null, asking = false, asked = 0;

  var HTML =
    '<div class="tm">' +
      '<div class="tm-main">' +
        '<div class="panel"><div class="panel-body tm-now">' +
          '<p class="tm-name t" data-r="name"></p>' +
          '<div class="tm-line"><div class="tm-clock" data-r="clock">0:00:00</div><button class="btn red" data-r="go">Play</button></div>' +
          '<p class="tm-sub"><span>hoje neste projeto</span><span data-r="total"></span></p>' +
          '<p class="msg" data-r="msg"></p>' +
        '</div></div>' +
        '<div class="seg" data-r="mode">' +
          '<button data-v="manual" title="Eu dou o play — Só conta depois que você aperta Play">Eu dou o play</button>' +
          '<button data-v="auto" title="Automático — Conta sozinho sempre que você usa o Premiere">Automático</button></div>' +
        '<div class="tl-row"><span>Pausar após</span><div class="seg tm-limit" data-r="limit" title="Pausar após — Tempo sem usar o Premiere até a contagem parar sozinha">' +
          T.LIMITS.map(function (m) { return '<button data-v="' + m + '">' + m + ' min</button>'; }).join('') + '</div></div>' +
        '<label class="check" data-r="resume" title="Voltar sozinho — Depois de pausar por falta de uso, volta a contar quando você mexer no Premiere"><i></i>Voltar sozinho quando eu mexer</label>' +
        '<p class="tl-hint">Usar é mexer no Premiere ou deixar a timeline tocando. Os minutos parados não entram na conta.</p>' +
      '</div>' +
      '<div class="panel tm-list"><div class="panel-bar"><span>Projetos</span></div><div class="panel-body" data-r="list"></div></div>' +
    '</div>';

  function name(p) { return String(p).split(/[\\/]/).pop().replace(/\.prproj$/i, ''); }
  function clock(s) { s = Math.floor(s); return Math.floor(s / 3600) + ':' + VE.pad(Math.floor(s / 60) % 60) + ':' + VE.pad(s % 60); }
  function long(s) {
    var m = Math.floor(s / 60);
    return m >= 60 ? Math.floor(m / 60) + ' h ' + VE.pad(m % 60) + ' min' : m || !s ? m + ' min' : '< 1 min';
  }
  function hour(t) { var d = new Date(t); return VE.pad(d.getHours()) + ':' + VE.pad(d.getMinutes()); }
  function day(k) {
    var p = k.split('-');
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(VE.lang() === 'en' ? 'en-US' : 'pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
  }
  function counting() { return st.on && !st.asleep; }
  // o que já passou desde o último sinal de uso: aparece no relógio, mas só entra na conta no próximo sinal
  function tail() { return counting() ? Math.max(0, Math.min(Date.now() - st.seen, st.limit * 60000 + T.EVERY)) / 1000 : 0; }
  function sums(p) {
    var today = T.dayOf(Date.now()), d = data[p] || { s: 0 }, own = p && p === st.project;
    return { today: (own ? (st.day === today ? st.today : 0) : (d.h && d.h[today]) || 0) + (own ? tail() : 0), total: (own ? st.total : d.s) + (own ? tail() : 0) };
  }

  // ---------- conversa com o motor ----------
  function read() {
    if (DEMO) return;
    var s = '';
    try { s = String(VE.node.fs.statSync(f.state).mtimeMs); } catch (e) { return; }
    if (s === stamp) return;
    stamp = s;
    st = f.readState();
    try { data = f.readData(); } catch (e) { /* tenta na próxima */ }
  }
  // o serviço não respondeu: o painel conta até ele voltar (na próxima abertura do Premiere)
  function takeOver() {
    if (backup && backup.alive()) return;
    backup = T.engine({ fs: VE.node.fs, path: VE.node.path, dir: VE.dataDir('VE_HUB'),
      sample: T.sampler({ cp: VE.node.cp, mac: !VE.WIN, now: Date.now, evalScript: function (code, cb) { VE.jsx(code).then(cb); } }) });
  }
  async function send(c) {
    if (DEMO) { T.command(st, data, Date.now(), c); st.today = 5047; st.total = 11520; return paint(); }
    c.id = Date.now();
    f.ask(c);
    for (var i = 0; i < 60; i++) {
      await VE.sleep(100);
      read();
      if (st.ack >= c.id) return paint();
      if (i === 30) takeOver();
    }
    if (ui) { said = ''; ui.status('A contagem não respondeu. Reinicie o Premiere.', 'err'); }
  }

  // ---------- tela ----------
  function say() {
    var away = Date.now() - st.seen;
    if (!project) return ['Abra um projeto no Premiere.', ''];
    if (counting()) return away > 60000 ? ['Contando · sem uso há ' + Math.floor(away / 60000) + ' min', 'work'] : ['Contando', 'ok'];
    if (st.on) return [st.why === 'idle' || !st.stopped ? 'Esperando você mexer no Premiere.' : '', ''];
    if (st.why === 'idle') return ['Pausou sozinho: sem uso desde ' + hour(st.stopped) + '.', 'err'];
    if (st.mode === 'auto') return ['Pausado por você até o próximo Play.', ''];
    return [st.why === 'user' ? 'Pausado.' : 'Aperte Play para começar.', ''];
  }
  function on(box, v) { Array.prototype.forEach.call(r(box).children, function (b) { b.classList.toggle('active', b.dataset.v === String(v)); }); }
  function rows() {
    var today = T.dayOf(Date.now());
    var list = Object.keys(data).filter(function (p) { return data[p].s > 0 || p === st.project; }).sort(function (a, b) { return (b === project) - (a === project) || data[b].d - data[a].d; });
    if (!list.length) return '<p class="tl-hint">Nenhum tempo contado ainda.</p>';
    return list.map(function (p) {
      var s = sums(p), h = Object.assign({}, data[p].h);
      if (s.today > 0) h[today] = s.today;
      var days = Object.keys(h).sort().reverse();
      return '<button class="tm-row' + (p === project ? ' now' : '') + '" data-p="' + esc(p) + '" title="' + esc(p) + '"><span class="t">' + esc(name(p)) + '</span><b>' + long(s.total) + '</b></button>' +
        (open[p] ? '<div class="tm-days">' + (days.map(function (k) { return '<p><span>' + (k === today ? 'Hoje' : esc(day(k))) + '</span><span>' + long(h[k]) + '</span></p>'; }).join('') || '<p><span>Sem o detalhe por dia.</span></p>') + '</div>' : '');
    }).join('');
  }
  // só mexe na tela quando o texto muda: redesenhar sem precisar dobra a memória de tela do painel
  function put(el, text) { if (el.__text !== text) { el.__text = text; el.textContent = text; } }
  function paint() {
    var s = sums(project), text = clock(s.today), idle = !st.on && st.why === 'idle';
    if (bar) {
      bar.hidden = !st.on && !idle;
      put(bar, (counting() ? '● ' : '❚❚ ') + clock(sums(st.project).today).slice(0, -3));
      bar.classList.toggle('on', counting()); bar.classList.toggle('bad', idle);
    }
    if (!ui) return;
    ui.tone(counting() ? 'on' : idle ? 'bad' : '');
    if (ui.page.hidden) return;
    put(r('name'), project ? name(project) : '—');
    put(r('clock'), text);
    r('clock').classList.toggle('live', counting());
    put(r('total'), 'total: ' + long(s.total));
    put(r('go'), st.on ? 'Pausar' : 'Play');
    r('go').classList.toggle('red', !st.on);
    r('go').disabled = !project && !st.on;
    on('mode', st.mode); on('limit', st.limit);
    r('resume').classList.toggle('on', st.mode === 'auto' || st.resume);
    r('resume').classList.toggle('off', st.mode === 'auto');       // no automático já é assim
    var m = say(), html = rows();
    if (m.join('|') !== said) { said = m.join('|'); ui.status(m[0], m[1]); }
    if (html + VE.lang() !== drawn) { drawn = html + VE.lang(); r('list').innerHTML = html; }
  }
  // o projeto aberto agora (o motor só pergunta quando está contando)
  function look() {
    if (DEMO || asking || Date.now() - asked < 3000) return;
    asking = true; asked = Date.now();
    VE.project().then(function (p) { asking = false; project = p; paint(); });
  }
  function tick() {
    read();
    // voltou a mexer com o play desligado por falta de uso: avisa por cima do Premiere, uma vez
    if (warned === null) warned = st.back;
    if (st.back !== warned) { warned = st.back; if (st.back && Date.now() - st.back < 30000 && VE.toast) VE.toast('O tempo está pausado desde ' + hour(st.stopped) + '. Dê play na aba Tempo.'); }
    if (ui && !ui.page.hidden && !document.hidden) look();
    paint();
  }

  function init(u) {
    ui = u; r = u.r;
    if (DEMO) {
      var P = '/Clientes/Cliente - Video 1.prproj', now = Date.now(), d = {};
      project = P;
      d[T.dayOf(now)] = 5047; d[T.dayOf(now - 864e5)] = 6473;
      data[P] = { s: 11520, d: now, h: d };
      data['/Clientes/Canal - Video 12 - Titulo bem comprido, daqueles enormes.prproj'] = { s: 31860, d: now - 9e7, h: {} };
      st.project = P; st.today = 5047; st.total = 11520; st.day = T.dayOf(now);
    }
    r('go').addEventListener('click', function () { send(st.on ? { do: 'pause' } : { do: 'play', project: project }); });
    r('mode').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) send({ do: 'set', set: { mode: b.dataset.v } }); });
    r('limit').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) send({ do: 'set', set: { limit: Number(b.dataset.v) } }); });
    r('resume').addEventListener('click', function () { if (st.mode !== 'auto') send({ do: 'set', set: { resume: !st.resume } }); });
    r('list').addEventListener('click', function (e) { var b = e.target.closest('[data-p]'); if (b) { open[b.dataset.p] = !open[b.dataset.p]; paint(); } });
    if (bar) bar.addEventListener('click', function () { VE.open('time'); });
    if (!DEMO) setTimeout(function () { send({ do: 'ping' }); }, 1500);
    setInterval(tick, 1000);
    tick();
  }

  VE.tab({ id: 'time', label: 'TEMPO', html: HTML, init: init, eager: true, show: function () { asked = 0; tick(); } });
})();
