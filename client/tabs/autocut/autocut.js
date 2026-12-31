/* Aba AUTOCUT — tira os silêncios da voz (clips selecionados, entre In e Out ou a sequência inteira).
 * 1) ANALISAR: o ffmpeg procura os silêncios no arquivo do clip (só o trecho usado na timeline).
 *    Ritmo, tempos e folgas são recalculados na hora; só volume e trecho pedem outra análise.
 *    A forma de onda mostra o que sai (vermelho): clique num silêncio para mantê-lo; clique fora leva a agulha até lá.
 * 2) CORTAR: o Premiere corta (lâmina) nas bordas de cada silêncio e apaga os pedaços,
 *    juntando o resto (JUNTAR) ou deixando o buraco. Só nas tracks dos clips selecionados.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, path = VE.node.path;
  var ui, r, prefs, PREFS_FILE, busy = false, raw = null, plan = null, last = null, confirmUndo = false;
  var RAW_MIN = 0.05;   // a análise guarda todo silêncio a partir daqui; o resto é filtrado no painel
  var BIN = 100;        // picos por segundo na forma de onda
  var view = null;      // trecho visível da onda [de, até], em segundos da timeline
  var KEYS = ['min', 'talk', 'pre', 'post'];
  var PRESETS = [
    { name: 'Calmo', min: 0.8, talk: 0, pre: 0.15, post: 0.2 },
    { name: 'Natural', min: 0.4, talk: 0, pre: 0.08, post: 0.08 },
    { name: 'Rápido', min: 0.2, talk: 0.1, pre: 0.04, post: 0.05 },
    { name: 'Shorts', min: 0.1, talk: 0.15, pre: 0.02, post: 0.02 }
  ];

  var HTML =
    '<div class="panel tool">' +
      '<p class="msg" data-r="msg">Selecione o clip com a voz (vídeo + áudio) e clique em ANALISAR.</p>' +
    '</div>' +
    '<div class="panel"><div class="panel-bar"><span>AUTOCUT</span><span class="deco" data-r="sum"></span></div>' +
      '<div class="panel-body ac">' +
        '<div class="seg" data-r="where">' +
          '<button data-w="sel" title="Só os clips selecionados">SELECIONADOS</button>' +
          '<button data-w="io" title="Entre o In e o Out da timeline">IN / OUT</button>' +
          '<button data-w="seq" title="A sequência inteira. A voz é a track do clip selecionado (sem seleção: a primeira com áudio)">SEQUÊNCIA</button>' +
        '</div>' +
        '<div class="chips" data-r="presets"></div>' +
        '<div class="acrow"><span class="label">VOLUME DO SILÊNCIO</span><input type="range" data-r="db" min="-60" max="-15" step="1"><b data-r="dbv"></b></div>' +
        '<div class="acrow"><span class="label">SILÊNCIO MÍNIMO</span><input type="range" data-r="min" min="0.05" max="2" step="0.05"><b data-r="minv"></b></div>' +
        '<div class="acrow" title="Barulho mais curto que isso entre dois silêncios (clique, respiração) sai junto. 0 = mantém tudo"><span class="label">FALA MÍNIMA</span><input type="range" data-r="talk" min="0" max="0.6" step="0.01"><b data-r="talkv"></b></div>' +
        '<div class="acrow"><span class="label">FOLGA ANTES</span><input type="range" data-r="pre" min="0" max="0.4" step="0.01"><b data-r="prev"></b></div>' +
        '<div class="acrow"><span class="label">FOLGA DEPOIS</span><input type="range" data-r="post" min="0" max="0.4" step="0.01"><b data-r="postv"></b></div>' +
        '<div class="seg" data-r="mode">' +
          '<button data-m="ripple" title="Apaga os silêncios e junta o resto (as outras tracks não andam)">CORTAR E JUNTAR</button>' +
          '<button data-m="gap" title="Apaga os silêncios e deixa o buraco">DEIXAR BURACO</button>' +
        '</div>' +
        '<div class="seg" data-r="scope">' +
          '<button data-s="sel" title="Corta só as tracks dos clips selecionados">TRACKS SELECIONADAS</button>' +
          '<button data-s="all" title="Corta todas as tracks da timeline nos mesmos pontos">TODAS AS TRACKS</button>' +
        '</div>' +
        '<label class="accopy" title="Corta numa cópia da sequência; a original fica intacta"><input type="checkbox" data-r="copy"> Cortar numa sequência nova</label>' +
        '<canvas class="acwave" data-r="wave" title="Clique num silêncio para manter ou tirar · Rolagem: zoom · Shift+rolagem: anda · Duplo clique: ver tudo"></canvas>' +
        '<div class="acinfo" data-r="winfo"><span></span><button class="btn sm" data-r="allcut" hidden title="Tira de novo todos os silêncios que você marcou para manter">CORTAR TODOS</button></div>' +
        '<div class="row2 acgo"><button class="btn save" data-r="scan">ANALISAR</button><button class="btn red save" data-r="cut" disabled>CORTAR</button></div>' +
        '<div class="row2"><button class="btn save" data-r="undo" disabled title="Volta a timeline como estava antes do último corte">DESFAZER AUTOCUT</button></div>' +
        '<p class="hint">Em TODAS AS TRACKS, música e b-roll também são cortados.</p>' +
      '</div></div>';

  function status(m, k) { ui.status(m, k); }
  function save() { if (!DEMO) VE.saveJSON(PREFS_FILE, prefs); }
  function fmt(s) { var m = Math.floor(s / 60); return m + ':' + ('0' + (s - m * 60).toFixed(1)).slice(-4); }

  function syncInputs() {
    r('db').value = prefs.db; r('dbv').textContent = prefs.db + ' dB';
    r('min').value = prefs.min; r('minv').textContent = Number(prefs.min).toFixed(2) + ' s';
    ['talk', 'pre', 'post'].forEach(function (k) { r(k).value = prefs[k]; r(k + 'v').textContent = Number(prefs[k]).toFixed(2) + ' s'; });
    r('copy').checked = !!prefs.copy;
    var wh = r('where').querySelectorAll('button');
    for (var w = 0; w < wh.length; w++) wh[w].classList.toggle('active', wh[w].dataset.w === prefs.where);
    var all = PRESETS.concat(prefs.own);
    r('presets').innerHTML = all.map(function (p, i) {
      var on = KEYS.every(function (k) { return Math.abs(p[k] - prefs[k]) < 0.001; }) && (p.db === undefined || p.db === prefs.db);
      return '<button data-p="' + i + '" class="' + (on ? 'on' : '') + '">' + VE.esc(p.name) +
        (i >= PRESETS.length ? '<i data-x="' + (i - PRESETS.length) + '" title="Apagar este ritmo">×</i>' : '') + '</button>';
    }).join('') + '<button data-p="+" title="Salvar os ajustes atuais como um ritmo seu">+ Salvar</button>';
    var sc = r('scope').querySelectorAll('button');
    for (var j = 0; j < sc.length; j++) sc[j].classList.toggle('active', sc[j].dataset.s === prefs.scope);
    var b = r('mode').querySelectorAll('button');
    for (var i = 0; i < b.length; i++) b[i].classList.toggle('active', b[i].dataset.m === prefs.mode);
  }

  // silêncios de um trecho do arquivo [a, a+len] (segundos da mídia)
  // e, junto, o pico do áudio a cada 1/BIN s (0–255) para desenhar a forma de onda
  function detect(file, a, len) {
    var ff = VE.ffmpeg();
    if (!ff) return Promise.reject(new Error('Preciso do ffmpeg (vem com o YT Downloader, ou: brew install ffmpeg).'));
    return new Promise(function (res, rej) {
      var p = VE.node.cp.spawn(ff, ['-hide_banner', '-nostats', '-ss', String(a), '-t', String(len), '-i', file, '-vn',
        '-af', 'silencedetect=noise=' + prefs.db + 'dB:d=' + RAW_MIN, '-ac', '1', '-ar', String(BIN * 40), '-f', 's16le', '-'],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      var txt = '', peaks = new Uint8Array(Math.ceil(len * BIN) + 2), n = 0, odd = null;
      var timer = setTimeout(function () { p.kill(); }, 600000);
      p.stderr.setEncoding('utf8');
      p.stderr.on('data', function (d) { txt += d; });
      p.stdout.on('data', function (d) {
        if (odd) { d = Buffer.concat([odd, d]); odd = null; }
        if (d.length % 2) { odd = d.slice(d.length - 1); d = d.slice(0, d.length - 1); }
        for (var i = 0; i < d.length; i += 2, n++) {
          var v = Math.abs(d.readInt16LE(i)) >> 7, k = (n / 40) | 0;
          if (v > peaks[k]) peaks[k] = v > 255 ? 255 : v;
        }
      });
      p.on('error', rej);
      p.on('close', function (code) {
        clearTimeout(timer);
        var list = [], m, re = /silence_(start|end): (-?[\d.]+)/g, cur = null;
        while ((m = re.exec(txt))) {
          var t = Math.max(0, parseFloat(m[2]));
          if (m[1] === 'start') cur = t; else if (cur !== null) { list.push([cur, t]); cur = null; }
        }
        if (cur !== null) list.push([cur, len]);
        if (code !== 0 || !n) return rej(new Error('O ffmpeg não leu o áudio de: ' + path.basename(file)));
        res({ sil: list, peaks: peaks });
      });
    });
  }

  // silêncios de um clip → trechos a cortar, pelas configurações atuais
  function cutsOf(c, sil, frame) {
    var len = (c.end - c.start) * c.speed, m = [], out = [];
    sil.forEach(function (s) {
      var a = Math.max(0, s[0]) / c.speed, b = Math.min(len, s[1]) / c.speed;
      if (b - a < prefs.min) return;
      var p = m[m.length - 1];
      if (p && a - p[1] < prefs.talk) p[1] = b; else m.push([a, b]);   // barulho curto no meio sai junto
    });
    var dur = c.end - c.start;
    m.forEach(function (s) {
      var a = s[0] <= 0.001 ? c.start : c.start + s[0] + prefs.post;       // nas pontas do clip corta desde a borda
      var b = s[1] >= dur - 0.001 ? c.end : c.start + s[1] - prefs.pre;
      a = Math.round(a / frame) * frame; b = Math.round(b / frame) * frame;
      if (b - a >= frame * 2 - 1e-6) out.push([a, b]);
    });
    return out;
  }

  // refaz o plano a partir da análise guardada (instantâneo)
  function compute() {
    plan = null;
    if (raw) {
      var ranges = [];
      raw.clips.forEach(function (c) { ranges = ranges.concat(cutsOf(c, c.sil, 1 / raw.fps)); });
      ranges.sort(function (a, b) { return a[0] - b[0]; });
      // mantidos: guardados por um instante dentro do silêncio, para valerem mesmo mudando o ritmo
      ranges.forEach(function (g) { g.keep = raw.kept.some(function (t) { return t >= g[0] && t <= g[1]; }); });
      plan = { t0: raw.t0, t1: raw.t1, all: ranges, ranges: ranges.filter(function (g) { return !g.keep; }) };
    }
    draw();
  }

  async function scan() {
    if (busy) return;
    if (DEMO) {
      var sil = [];
      for (var d = 1; d < 58; d += 2.3) sil.push([d, d + 0.15 + (d * 7 % 10) / 10]);
      var pk = new Uint8Array(60 * BIN);
      for (var q = 0; q < pk.length; q++) pk[q] = sil.some(function (z) { return q / BIN > z[0] && q / BIN < z[1]; }) ? 1 : 40 + Math.abs(Math.sin(q / 7) * Math.sin(q / 31)) * 180;
      raw = { t0: 0, t1: 60, fps: 30, kept: [], clips: [{ start: 0, end: 60, speed: 1, sil: sil, peaks: pk }] };
      view = [0, 60];
      return compute();
    }
    busy = true; raw = null; compute();
    try {
      status('Lendo a timeline', 'work');
      var info = await VE.call('vc_info', prefs.where);
      if (!info.ok) throw new Error(info.error);
      var clips = info.clips, next = 0, done = 0, db = prefs.db;
      async function worker() {
        while (next < clips.length) {
          var c = clips[next++];
          Object.assign(c, await detect(c.path, c.inPoint, (c.end - c.start) * c.speed));
          status('Procurando silêncios na A' + (info.voice + 1) + ' (' + (++done) + '/' + clips.length + ')', 'work');
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      if (db !== prefs.db) throw new Error('O volume mudou durante a análise: clique em ANALISAR de novo.');
      raw = info; raw.kept = []; view = [raw.t0, raw.t1]; compute();
      status(plan.ranges.length ? 'Voz na A' + (info.voice + 1) + '. Vermelho = sai. Clique num silêncio para mantê-lo e depois em CORTAR.'
        : 'Nenhum silêncio com essas configurações. Suba o VOLUME DO SILÊNCIO.', plan.ranges.length ? 'ok' : 'err');
    } catch (e) { status(e.message, 'err'); } finally { busy = false; }
  }

  function draw() {
    r('cut').disabled = !(plan && plan.ranges.length);
    var kept = plan ? plan.all.length - plan.ranges.length : 0;
    r('allcut').hidden = !kept;
    r('wave').hidden = r('winfo').hidden = !plan;
    if (!plan) { r('sum').textContent = ''; return; }
    var span = plan.t1 - plan.t0 || 1, gone = 0;
    plan.ranges.forEach(function (g) { gone += g[1] - g[0]; });
    r('sum').textContent = plan.ranges.length + ' CORTES · −' + gone.toFixed(1) + ' s · ' + fmt(span) + ' → ' + fmt(span - gone);
    r('winfo').firstChild.textContent = fmt(view[0]) + ' – ' + fmt(view[1]) + (kept ? ' · ' + kept + (kept > 1 ? ' mantidos' : ' mantido') : '');
    wave();
  }

  // pico (0–255) entre dois instantes da timeline
  function peak(a, b) {
    var top = 0;
    raw.clips.forEach(function (c) {
      if (!c.peaks || b <= c.start || a >= c.end) return;
      var i = Math.floor((Math.max(a, c.start) - c.start) * c.speed * BIN), j = Math.ceil((Math.min(b, c.end) - c.start) * c.speed * BIN);
      for (j = Math.min(c.peaks.length, Math.max(j, i + 1)); i < j; i++) if (c.peaks[i] > top) top = c.peaks[i];
    });
    return top;
  }
  // altura em dB (-60 a 0): a linha tracejada é o VOLUME DO SILÊNCIO
  function level(v) { return v ? Math.max(0, 1 + 20 * Math.log10(v / 255) / 60) : 0; }

  function wave() {
    var cv = r('wave'), w = cv.clientWidth, h = cv.clientHeight, d = window.devicePixelRatio || 1;
    if (!raw || !plan || !w) return;
    cv.width = w * d; cv.height = h * d;
    var g = cv.getContext('2d'), per = (view[1] - view[0]) / w, mid = h / 2;
    function x(t) { return (t - view[0]) / per; }
    g.scale(d, d);
    plan.all.forEach(function (c) {
      if (c[1] < view[0] || c[0] > view[1]) return;
      var a = x(c[0]), l = Math.max(1, x(c[1]) - a);
      g.fillStyle = c.keep ? 'rgba(61,220,132,.16)' : 'rgba(255,77,77,.30)';
      g.fillRect(a, 0, l, h);
      g.fillStyle = c.keep ? '#3ddc84' : '#ff4d4d';
      g.fillRect(a, 0, l, 3);
    });
    g.fillStyle = '#8fb0ff';
    for (var i = 0; i < w; i++) {
      var y = Math.max(0.5, level(peak(view[0] + i * per, view[0] + (i + 1) * per)) * (mid - 4));
      g.fillRect(i, mid - y, 1, y * 2);
    }
    var t = Math.max(0, 1 + prefs.db / 60) * (mid - 4);
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.setLineDash([3, 3]);
    [mid - t, mid + t].forEach(function (yy) { g.beginPath(); g.moveTo(0, yy); g.lineTo(w, yy); g.stroke(); });
  }

  function timeAt(e) { var b = r('wave').getBoundingClientRect(); return view[0] + (e.clientX - b.left) / b.width * (view[1] - view[0]); }
  // corte sob o mouse (com 3 px de folga: de longe, um silêncio curto fica fino demais)
  function cutAt(e) {
    var t = timeAt(e), slack = (view[1] - view[0]) / r('wave').clientWidth * 3, best = null, dist = slack;
    plan.all.forEach(function (g) {
      var d = t < g[0] ? g[0] - t : t > g[1] ? t - g[1] : 0;
      if (d <= dist && (!best || d < dist)) { best = g; dist = d; }
    });
    return best;
  }
  async function onWave(e) {
    if (!plan || busy) return;
    var g = cutAt(e);
    if (g) {
      if (g.keep) raw.kept = raw.kept.filter(function (t) { return t < g[0] || t > g[1]; });
      else raw.kept.push((g[0] + g[1]) / 2);
      status((g.keep ? 'Vai sair: ' : 'Mantido: ') + 'silêncio de ' + (g[1] - g[0]).toFixed(2) + ' s em ' + fmt(g[0]), 'ok');
      return compute();
    }
    if (DEMO) return;
    var t = Math.max(0, timeAt(e));
    if (VE.UXP) return VE.jsx('vb_setPlayhead("' + Math.round(t * 254016e6) + '")');
    await VE.jsx('(function(){var s=app.project.activeSequence;if(s&&s.sequenceID===' + JSON.stringify(raw.id) + ')s.setPlayerPosition(String(Math.round(' + t + '*254016000000)));})()');
  }
  function onWheel(e) {
    if (!plan) return;
    e.preventDefault();
    var span = view[1] - view[0], full = plan.t1 - plan.t0;
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      var mv = (e.deltaX || e.deltaY) / r('wave').clientWidth * span;
      view = [view[0] + mv, view[1] + mv];
    } else {
      var at = timeAt(e), z = Math.min(full, Math.max(1, span * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.01))), f = (at - view[0]) / span;
      view = [at - z * f, at - z * f + z];
    }
    var len = view[1] - view[0];
    if (view[0] < plan.t0) view = [plan.t0, plan.t0 + len];
    if (view[1] > plan.t1) view = [Math.max(plan.t0, plan.t1 - len), plan.t1];
    draw();
  }

  async function cut() {
    if (busy || !plan || !plan.ranges.length) return;
    if (DEMO) return status('Cortado (demo)', 'ok');
    // sem seleção só a track da voz seria cortada, e o vídeo sairia de sincronia
    if (prefs.scope === 'sel' && !raw.picked) return status('Nenhum clip selecionado: escolha TODAS AS TRACKS, ou selecione os clips das tracks a cortar e clique em ANALISAR de novo.', 'err');
    busy = true;
    try {
      status('Cortando ' + plan.ranges.length + ' silêncios', 'work');
      var ranges = plan.ranges.slice().reverse(), id = raw.id, name = '';
      if (prefs.copy) {
        var cp = await VE.call('vc_copy', raw.id, raw.seq + ' (AutoCut)');
        if (!cp.ok) throw new Error(cp.error);
        id = cp.id; name = cp.name;
      }
      var res = await VE.call('vc_apply', ranges, prefs.mode === 'ripple', prefs.scope === 'all', { id: id, sig: raw.sig, tracks: raw.tracks });
      if (!res.ok) throw new Error(res.error);
      name = name || res.name || '';   // o Hub UXP sempre corta numa sequência nova
      last = res; confirmUndo = false; r('undo').disabled = false;
      status('Pronto: ' + res.ranges + ' silêncios tirados (' + res.cut + ' pedaços)' + (name ? ' em "' + name + '". A original está intacta.' : '. Para voltar: DESFAZER AUTOCUT.'), 'ok');
      raw = null; compute();
    } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
  }

  async function undo() {
    if (busy || !last) return;
    busy = true;
    try {
      status('Desfazendo o AutoCut', 'work');
      var res = await VE.call('vc_undo', last.seq, last.before, last.after, confirmUndo, last.from);
      if (res.changed) {
        confirmUndo = true;
        return status('Você mexeu na timeline depois do corte. Clique de novo para voltar tudo, inclusive essas mudanças.', 'err');
      }
      if (!res.ok) throw new Error(res.error);
      if (!res.done) throw new Error('Não consegui voltar tudo; use Cmd+Z.');
      last = null; confirmUndo = false; r('undo').disabled = true;
      status('Timeline de volta como antes do corte.', 'ok');
    } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
  }

  function init(u) {
    ui = u; r = u.r;
    PREFS_FILE = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'autocut.json');
    prefs = Object.assign({ db: -38, min: 0.4, talk: 0, mode: 'ripple', scope: 'sel', where: 'sel', copy: true, own: [] }, DEMO ? {} : VE.loadJSON(PREFS_FILE, {}));
    // versões antigas tinham uma folga só
    ['pre', 'post'].forEach(function (k) { if (prefs[k] === undefined) prefs[k] = prefs.pad === undefined ? 0.08 : prefs.pad; });
    delete prefs.pad;
    syncInputs();
    function stale() { if (raw) { raw = null; compute(); status('Mudou o volume ou o trecho: clique em ANALISAR de novo.'); } }
    ['db'].concat(KEYS).forEach(function (k) {
      r(k).addEventListener('input', function () { prefs[k] = Number(this.value); syncInputs(); if (k !== 'db') compute(); });
      r(k).addEventListener('change', function () { save(); if (k === 'db') stale(); });
    });
    r('copy').addEventListener('change', function () { prefs.copy = this.checked; save(); VE.releaseFocus(); });
    r('where').addEventListener('click', function (e) {
      var b = e.target.closest('[data-w]'); if (!b || busy || prefs.where === b.dataset.w) return;
      prefs.where = b.dataset.w; save(); syncInputs(); stale(); VE.releaseFocus();
    });
    r('presets').addEventListener('click', async function (e) {
      var x = e.target.closest('[data-x]'), b = e.target.closest('[data-p]');
      if (x) { prefs.own.splice(Number(x.dataset.x), 1); save(); return syncInputs(); }
      if (!b || busy) return;
      if (b.dataset.p === '+') {
        var name = await VE.askName('Salvar ritmo', '', 'Guarda o volume, os tempos e as folgas atuais');
        if (!name) return;
        var mine = { name: name, db: prefs.db };
        KEYS.forEach(function (k) { mine[k] = prefs[k]; });
        prefs.own = prefs.own.filter(function (p) { return p.name !== name; }).concat([mine]);
        save(); syncInputs();
        return status('Ritmo salvo: ' + name, 'ok');
      }
      var p = PRESETS.concat(prefs.own)[Number(b.dataset.p)], db = prefs.db;
      KEYS.forEach(function (k) { prefs[k] = p[k]; });
      if (p.db !== undefined) prefs.db = p.db;
      save(); syncInputs();
      if (prefs.db !== db) stale(); else compute();
    });
    r('mode').addEventListener('click', function (e) {
      var b = e.target.closest('[data-m]'); if (!b) return;
      prefs.mode = b.dataset.m; save(); syncInputs(); VE.releaseFocus();
    });
    r('scope').addEventListener('click', function (e) {
      var b = e.target.closest('[data-s]'); if (!b) return;
      prefs.scope = b.dataset.s; save(); syncInputs(); VE.releaseFocus();
    });
    r('undo').addEventListener('click', undo);
    r('wave').addEventListener('click', onWave);
    r('wave').addEventListener('wheel', onWheel, { passive: false });
    r('wave').addEventListener('dblclick', function () { if (plan) { view = [plan.t0, plan.t1]; draw(); } });
    r('allcut').addEventListener('click', function () { raw.kept = []; compute(); VE.releaseFocus(); });
    new ResizeObserver(function () { wave(); }).observe(r('wave'));
    draw();
    r('scan').addEventListener('click', scan);
    r('cut').addEventListener('click', cut);
  }

  VE.tab({ id: 'autocut', label: 'AUTOCUT', html: HTML, init: init });
})();
