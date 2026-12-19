/* Aba AUTOCUT — tira os silêncios do clip de voz selecionado.
 * 1) ANALISAR: o ffmpeg procura os silêncios no arquivo do clip (só o trecho usado na timeline)
 * 2) CORTAR: o Premiere corta (lâmina) nas bordas de cada silêncio e apaga os pedaços,
 *    juntando o resto (JUNTAR) ou deixando o buraco. Só nas tracks dos clips selecionados.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, path = VE.node.path;
  var ui, r, prefs, PREFS_FILE, busy = false, plan = null, last = null, confirmUndo = false;

  var HTML =
    '<div class="panel tool">' +
      '<p class="msg" data-r="msg">Selecione o clip com a voz (vídeo + áudio) e clique em ANALISAR.</p>' +
    '</div>' +
    '<div class="panel"><div class="panel-bar"><span>AUTOCUT</span><span class="deco" data-r="sum"></span></div>' +
      '<div class="panel-body ac">' +
        '<div class="acrow"><span class="label">VOLUME DO SILÊNCIO</span><input type="range" data-r="db" min="-60" max="-15" step="1"><b data-r="dbv"></b></div>' +
        '<div class="acrow"><span class="label">SILÊNCIO MÍNIMO</span><input type="range" data-r="min" min="0.1" max="2" step="0.05"><b data-r="minv"></b></div>' +
        '<div class="acrow"><span class="label">FOLGA NAS FALAS</span><input type="range" data-r="pad" min="0" max="0.4" step="0.01"><b data-r="padv"></b></div>' +
        '<div class="seg" data-r="mode">' +
          '<button data-m="ripple" title="Apaga os silêncios e junta o resto (as outras tracks não andam)">CORTAR E JUNTAR</button>' +
          '<button data-m="gap" title="Apaga os silêncios e deixa o buraco">DEIXAR BURACO</button>' +
        '</div>' +
        '<div class="seg" data-r="scope">' +
          '<button data-s="sel" title="Corta só as tracks dos clips selecionados">TRACKS SELECIONADAS</button>' +
          '<button data-s="all" title="Corta todas as tracks da timeline nos mesmos pontos">TODAS AS TRACKS</button>' +
        '</div>' +
        '<div class="acbar" data-r="bar"></div>' +
        '<div class="row2"><button class="btn save" data-r="scan">ANALISAR</button><button class="btn red save" data-r="cut" disabled>CORTAR</button></div>' +
        '<div class="row2"><button class="btn save" data-r="undo" disabled title="Volta a timeline como estava antes do último corte">DESFAZER AUTOCUT</button></div>' +
        '<p class="hint">Dica: salve o projeto antes (Cmd+S). Em TODAS AS TRACKS, música e b-roll também são cortados.</p>' +
      '</div></div>';

  function status(m, k) { ui.status(m, k); }
  function save() { if (!DEMO) VE.saveJSON(PREFS_FILE, prefs); }
  function fmt(s) { var m = Math.floor(s / 60); return m + ':' + ('0' + (s - m * 60).toFixed(1)).slice(-4); }

  function syncInputs() {
    r('db').value = prefs.db; r('dbv').textContent = prefs.db + ' dB';
    r('min').value = prefs.min; r('minv').textContent = Number(prefs.min).toFixed(2) + ' s';
    r('pad').value = prefs.pad; r('padv').textContent = Number(prefs.pad).toFixed(2) + ' s';
    var sc = r('scope').querySelectorAll('button');
    for (var j = 0; j < sc.length; j++) sc[j].classList.toggle('active', sc[j].dataset.s === prefs.scope);
    var b = r('mode').querySelectorAll('button');
    for (var i = 0; i < b.length; i++) b[i].classList.toggle('active', b[i].dataset.m === prefs.mode);
  }

  // silêncios de um trecho do arquivo [a, a+len] (segundos da mídia)
  function detect(file, a, len) {
    var ff = VE.ffmpeg();
    if (!ff) return Promise.reject(new Error('Preciso do ffmpeg (vem com o YT Downloader, ou: brew install ffmpeg).'));
    return new Promise(function (res, rej) {
      VE.node.cp.execFile(ff, ['-hide_banner', '-nostats', '-ss', String(a), '-t', String(len), '-i', file, '-vn',
        '-af', 'silencedetect=noise=' + prefs.db + 'dB:d=' + prefs.min, '-f', 'null', '-'],
      { timeout: 600000, maxBuffer: 64 * 1024 * 1024 }, function (err, out, errOut) {
        var txt = String(errOut || ''), list = [], m, re = /silence_(start|end): (-?[\d.]+)/g, cur = null;
        while ((m = re.exec(txt))) {
          var t = Math.max(0, parseFloat(m[2]));
          if (m[1] === 'start') cur = t; else if (cur !== null) { list.push([cur, t]); cur = null; }
        }
        if (cur !== null) list.push([cur, len]);
        if (err && !list.length && !/silence|Output/.test(txt)) return rej(new Error('O ffmpeg não leu o arquivo: ' + path.basename(file)));
        res(list);
      });
    });
  }

  async function scan() {
    if (busy) return;
    if (DEMO) { plan = { t0: 0, t1: 60, ranges: [[3, 4.2], [11, 12.5], [20, 20.8], [33, 36], [47, 48]] }; return draw(); }
    busy = true; plan = null; draw();
    try {
      status('Lendo seleção', 'work');
      var info = await VE.call('vc_info');
      if (!info.ok) throw new Error(info.error);
      // usa os clips da track de áudio mais baixa (a da voz), um depois do outro
      var low = Math.min.apply(null, info.clips.map(function (c) { return c.track; }));
      var clips = info.clips.filter(function (c) { return c.track === low; });
      var frame = 1 / info.fps, ranges = [];
      for (var i = 0; i < clips.length; i++) {
        var c = clips[i];
        status('Procurando silêncios (' + (i + 1) + '/' + clips.length + ')', 'work');
        var len = (c.end - c.start) * c.speed;
        var sil = await detect(c.path, c.inPoint, len);
        sil.forEach(function (s) {
          var a = c.start + s[0] / c.speed + prefs.pad, b = c.start + s[1] / c.speed - prefs.pad;
          if (s[0] <= 0.001) a = c.start;             // começo do clip: corta desde a borda
          if (s[1] >= len - 0.001) b = c.end;         // fim do clip: até a borda
          a = Math.round(a / frame) * frame; b = Math.round(b / frame) * frame;
          if (b - a >= frame * 2) ranges.push([a, b]);
        });
      }
      plan = { seq: info.seq, t0: info.t0, t1: info.t1, ranges: ranges };
      draw();
      status(ranges.length ? 'Confira a barra (vermelho = sai) e clique em CORTAR.' : 'Nenhum silêncio com essas configurações. Suba o VOLUME DO SILÊNCIO.', ranges.length ? 'ok' : 'err');
    } catch (e) { status(e.message, 'err'); } finally { busy = false; }
  }

  function draw() {
    var bar = r('bar');
    r('cut').disabled = !(plan && plan.ranges.length);
    if (!plan) { bar.innerHTML = ''; r('sum').textContent = ''; return; }
    var span = plan.t1 - plan.t0 || 1, gone = 0;
    bar.innerHTML = plan.ranges.map(function (g) {
      gone += g[1] - g[0];
      return '<i style="left:' + ((g[0] - plan.t0) / span * 100) + '%;width:' + Math.max(0.3, (g[1] - g[0]) / span * 100) + '%"></i>';
    }).join('');
    r('sum').textContent = plan.ranges.length + ' CORTES · −' + gone.toFixed(1) + ' s · ' + fmt(span) + ' → ' + fmt(span - gone);
  }

  async function cut() {
    if (busy || !plan || !plan.ranges.length) return;
    if (DEMO) return status('Cortado (demo)', 'ok');
    busy = true;
    try {
      status('Cortando ' + plan.ranges.length + ' silêncios', 'work');
      var res = await VE.call('vc_apply', plan.ranges.slice().reverse(), prefs.mode === 'ripple', prefs.scope === 'all');
      if (!res.ok) throw new Error(res.error);
      last = res; confirmUndo = false; r('undo').disabled = false;
      status('Pronto: ' + res.ranges + ' silêncios tirados (' + res.cut + ' pedaços). Para voltar: DESFAZER AUTOCUT.', 'ok');
      plan = null; draw();
    } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
  }

  async function undo() {
    if (busy || !last) return;
    busy = true;
    try {
      status('Desfazendo o AutoCut', 'work');
      var res = await VE.call('vc_undo', last.seq, last.before, last.after, confirmUndo);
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
    prefs = Object.assign({ db: -38, min: 0.4, pad: 0.08, mode: 'ripple', scope: 'sel' }, DEMO ? {} : VE.loadJSON(PREFS_FILE, {}));
    syncInputs();
    ['db', 'min', 'pad'].forEach(function (k) {
      r(k).addEventListener('input', function () { prefs[k] = Number(this.value); syncInputs(); });
      r(k).addEventListener('change', function () { save(); if (plan) { plan = null; draw(); status('Mudou a configuração: ANALISAR de novo.'); } });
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
    r('scan').addEventListener('click', scan);
    r('cut').addEventListener('click', cut);
  }

  VE.tab({ id: 'autocut', label: 'AUTOCUT', html: HTML, init: init });
})();
