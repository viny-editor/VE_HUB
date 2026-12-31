/* Aba DOWNLOAD — baixa com o yt-dlp (sem precisar de nenhum app aberto) e importa no projeto.
 * Precisa do yt-dlp e do ffmpeg no Mac (brew install yt-dlp ffmpeg deno).
 * Quando o download termina, importa em "YT Downloads" ▸ Vídeos / SFX / B-roll.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, fs = VE.node.fs, path = VE.node.path;
  var DOWNLOADS = DEMO ? '' : path.join(VE.HOME, 'Downloads');
  var running = {};   // id -> processo
  var ROOT_BIN = 'YT Downloads';
  var STATE_FILE = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'download.json');
  var ACTIVE = ['sent', 'queued', 'starting', 'downloading', 'processing', 'importing'];
  var QLABEL = { '1080': '1080P', '720': '720P', max: 'MÁX', wav: 'WAV', mp3: 'MP3' };

  var ui, r;
  var state = {
    kind: 'video', vq: '1080', aq: 'wav', range: false, dest: 'project', place: false,
    projectDir: '', jobs: [], seq: 0
  };

  var HTML =
    '<div class="panel tool dl-form">' +
      '<div class="dl-row">' +
        '<input class="field sm grow" data-r="url" type="text" placeholder="https://youtube.com/watch?v=..." autocomplete="off" spellcheck="false">' +
        '<button class="btn sm" data-r="paste" title="Colar o link copiado">COLAR</button>' +
      '</div>' +
      '<div class="dl-row">' +
        '<div class="seg grow" data-r="kind">' +
          '<button data-v="video">VÍDEO</button><button data-v="sfx" title="Só o áudio (SFX, música)">ÁUDIO</button>' +
        '</div>' +
        '<div class="seg grow" data-r="vq"><button data-v="1080">1080P</button><button data-v="720">720P</button><button data-v="max">MÁX</button></div>' +
        '<div class="seg grow" data-r="aq"><button data-v="wav">WAV</button><button data-v="mp3">MP3</button></div>' +
      '</div>' +
      '<div class="dl-row wr">' +
        '<label class="check" data-r="useRange"><i></i>SÓ UM TRECHO</label>' +
        '<span class="range" data-r="range">' +
          '<input class="field sm t" data-r="start" type="text" placeholder="0:00">' +
          '<span class="arrow">→</span>' +
          '<input class="field sm t" data-r="end" type="text" placeholder="fim">' +
        '</span>' +
      '</div>' +
      '<div class="dl-row wr">' +
        '<div class="seg grow" data-r="dest" title="Onde salvar o arquivo">' +
          '<button data-v="project">PASTA DO PROJETO</button><button data-v="app">DOWNLOADS</button>' +
        '</div>' +
        '<label class="check" data-r="place" title="Quando terminar, coloca no playhead numa track livre"><i></i>NO PLAYHEAD</label>' +
      '</div>' +
      '<div class="path" data-r="destPath">...</div>' +
      '<button class="btn red go" data-r="go">BAIXAR E IMPORTAR <span class="arrow">↓</span></button>' +
      '<p class="msg" data-r="msg">Cole o link e aperte Enter.</p>' +
    '</div>' +
    '<div class="panel binds-panel">' +
      '<div class="panel-bar"><span>FILA.DIR</span><span class="deco link" data-r="clear" title="Tirar da lista o que já terminou">LIMPAR</span></div>' +
      '<div class="list-scroll" data-r="jobs"></div>' +
    '</div>';

  // ---------- memória ----------
  function save() {
    VE.saveJSON(STATE_FILE, {
      kind: state.kind, vq: state.vq, aq: state.aq, dest: state.dest, place: state.place, seq: state.seq,
      jobs: state.jobs.slice(-40)
    });
  }
  function load() {
    var d = VE.loadJSON(STATE_FILE, {});
    ['kind', 'vq', 'aq', 'dest', 'place', 'seq'].forEach(function (k) { if (d[k] != null) state[k] = d[k]; });
    if (Array.isArray(d.jobs)) state.jobs = d.jobs;
    if (DEMO) state.jobs = demoJobs();
  }

  // ---------- motor ----------
  // o yt-dlp precisa de ffmpeg e ffprobe na mesma pasta
  function ffDir() {
    var probe = VE.which('ffprobe');
    if (probe && fs.existsSync(path.join(path.dirname(probe), VE.WIN ? 'ffmpeg.exe' : 'ffmpeg'))) return path.dirname(probe);
    return path.dirname(VE.ffmpeg());
  }
  function env() { return VE.toolEnv({ PYTHONIOENCODING: 'utf-8' }); }
  var H264 = '[vcodec^=avc1]';
  function videoFormat(h) {
    return 'bv*[height<=' + h + ']' + H264 + '+ba[ext=m4a]/bv*[height<=' + h + ']+ba/b[height<=' + h + ']/b';
  }
  function argsFor(job) {
    var suffix = job.range ? '%(section_start&  trecho {}|)s' : '';
    var a = ['--ignore-config', '--no-playlist', '--newline', '--progress', '--no-simulate',
      '--progress-template', 'download:VEP|%(progress._percent_str)s|%(progress.eta)s',
      '--print', 'before_dl:VET|%(title)s', '--print', 'after_move:VEF|%(filepath)s',
      '--ffmpeg-location', ffDir(),
      '-o', path.join(job.folder, '%(title).120B [%(id)s ' + job.quality + ']' + suffix + '.%(ext)s')];
    if (job.quality === 'wav' || job.quality === 'mp3') a.push('-f', 'ba/b', '-x', '--audio-format', job.quality, '--audio-quality', '0');
    else a.push('-f', job.quality === 'max' ? 'bv*+ba/b' : videoFormat(job.quality), '--merge-output-format', 'mp4');
    if (job.range) a.push('--download-sections', '*' + (job.start || '0') + '-' + (job.end || 'inf'), '--force-keyframes-at-cuts');
    a.push('--', job.url);
    return a;
  }

  // o Premiere não lê bem VP9/AV1: converte para H.264 quando precisar
  function toH264(job, file) {
    var ff = VE.ffmpeg();
    return new Promise(function (res, rej) {
      // "ffmpeg -i" sem saída só lista os streams (não depende do ffprobe)
      VE.node.cp.execFile(ff, ['-hide_banner', '-i', file], function (err, out, info) {
        var v = /Stream #.*?: Video: (\w+)/.exec(info || ''), a = /Stream #.*?: Audio: (\w+)/.exec(info || '');
        var vok = !v || v[1] === 'h264', aok = !a || a[1] === 'aac';
        if (vok && aok && /\.mp4$/i.test(file)) return res(file);
        job.status = 'processing'; job.phase = vok ? 'Ajustando o áudio' : 'Convertendo para H.264'; job.progress = null; render();
        var out2 = file.replace(/\.[^.]+$/, '') + ' h264.mp4';
        running[job.id] = VE.node.cp.execFile(ff, ['-v', 'error', '-y', '-i', file]
          .concat(vok ? ['-c:v', 'copy'] : (VE.WIN ? ['-c:v', 'libx264', '-crf', '18', '-preset', 'fast'] : ['-c:v', 'h264_videotoolbox', '-q:v', '70']).concat(['-pix_fmt', 'yuv420p', '-tag:v', 'avc1']))
          .concat(['-c:a', 'aac', '-b:a', '256k', out2]), { maxBuffer: 16 * 1024 * 1024 }, function (e2) {
            if (e2) return rej(new Error('Não consegui converter para H.264.'));
            try { fs.unlinkSync(file); } catch (e) {}
            res(out2);
          });
      });
    });
  }

  function friendly(t) {
    if (/not a bot|Sign in to confirm/i.test(t)) return 'O YouTube pediu login para este vídeo. Baixe pelo app YT Downloader, com os cookies ligados.';
    if (/Private video|unavailable/i.test(t)) return 'Vídeo privado ou indisponível.';
    var m = /ERROR:\s*(.+)/.exec(t);
    return (m ? m[1] : 'O yt-dlp falhou. Atualize com: brew upgrade yt-dlp').slice(0, 180);
  }

  function start(job) {
    var bin = VE.which('yt-dlp');
    if (!bin || !VE.ffmpeg()) return fail(job, 'Preciso do yt-dlp e do ffmpeg: ' + (VE.WIN ? 'winget install yt-dlp.yt-dlp Gyan.FFmpeg DenoLand.Deno' : 'brew install yt-dlp ffmpeg deno'));
    try { fs.mkdirSync(job.folder, { recursive: true }); } catch (e) { return fail(job, 'Não consegui criar a pasta ' + job.folder); }
    var p = VE.node.cp.spawn(bin, argsFor(job), { env: env(), detached: !VE.WIN, windowsHide: true });
    var buf = '', errText = '', file = '';
    running[job.id] = p;
    job.status = 'starting'; job.phase = 'Lendo o link';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', function (d) {
      var lines = (buf + d).split('\n'); buf = lines.pop();
      lines.forEach(function (l) {
        var f = l.split('|');
        if (f[0] === 'VET') job.title = l.slice(4);
        else if (f[0] === 'VEF') file = l.slice(4);
        else if (f[0] === 'VEP') {
          job.status = 'downloading'; job.phase = 'Baixando';
          var pct = parseFloat(f[1]), eta = parseFloat(f[2]);
          job.progress = isNaN(pct) ? null : pct; job.eta = isNaN(eta) ? null : eta;
        } else if (/^\[(Merger|ExtractAudio|VideoConvertor|FixupM3u8)/.test(l)) { job.status = 'processing'; job.phase = 'Finalizando'; }
      });
      render();
    });
    p.stderr.on('data', function (d) {
      errText = (errText + d).slice(-4000);
      // trechos são baixados pelo ffmpeg, que não informa porcentagem ao yt-dlp
      if (job.range && job.status === 'starting') { job.status = 'downloading'; job.phase = 'Baixando o trecho'; render(); }
    });
    p.on('error', function (e) { errText += 'ERROR: ' + e.message; });
    p.on('close', async function (code) {
      delete running[job.id];
      if (job.status === 'canceled') return pump();
      try {
        await VE.peek([file]);
        if (code !== 0 || !file || !fs.existsSync(file)) throw new Error(friendly(errText));
        if (job.quality !== 'wav' && job.quality !== 'mp3') file = await toH264(job, file);
        delete running[job.id];
        if (job.status !== 'canceled') { job.files = [file]; job.status = 'done'; job.phase = 'Baixado'; job.progress = 100; }
      } catch (e) { delete running[job.id]; if (job.status !== 'canceled') fail(job, e.message); }
      save(); render(); pump(); tick();
    });
    render();
  }
  function fail(job, msg) { job.status = 'error'; job.error = msg; job.phase = 'Erro'; save(); render(); }
  function pump() {
    state.jobs.forEach(function (j) { if (j.status === 'queued' && Object.keys(running).length < 2) start(j); });
  }
  function kill(id) {
    var p = running[id];
    if (p && VE.WIN) VE.node.cp.execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, function () {});
    else if (p) try { process.kill(-p.pid, 'SIGTERM'); } catch (e) { try { p.kill(); } catch (e2) {} }
    delete running[id];
  }

  // ---------- projeto ----------
  async function refreshProject() {
    var p = await VE.project();
    state.projectDir = /\.prproj$/i.test(p || '') ? path.dirname(p) : '';
  }
  function binFor(kind, range) {
    if (kind === 'sfx') return 'SFX';
    return range ? 'B-roll' : 'Vídeos';
  }
  function destFolder() {
    if (state.dest === 'project' && state.projectDir) return path.join(state.projectDir, ROOT_BIN);
    return DOWNLOADS;
  }

  // ---------- pedidos ----------
  async function submit() {
    var url = r('url').value.trim();
    if (!/^https?:\/\//i.test(url)) {
      return ui.status(url ? 'O link precisa começar com https://' : 'Cole um link do YouTube.', 'err');
    }
    var range = state.range;
    var start = range ? r('start').value.trim() : '';
    var end = range ? r('end').value.trim() : '';
    if (range && !start && !end) return ui.status('Preencha o início e/ou o fim do trecho.', 'err');
    if (DEMO) return ui.status('Pré-visualização: abra dentro do Premiere.', 'err');
    await refreshProject();
    var quality = state.kind === 'sfx' ? state.aq : state.vq;
    var id = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    state.seq += 1;
    state.jobs.push({
      id: id, n: state.seq, url: url, title: url, kind: state.kind, quality: quality, range: range, start: start, end: end,
      folder: destFolder(), bin: binFor(state.kind, range), place: state.place, status: 'queued',
      phase: 'Na fila', progress: null, files: [], imported: [], error: null, created: Date.now()
    });
    save();
    r('url').value = '';
    r('url').focus();
    ui.status('Na fila! Cole o próximo link e aperte Enter.', 'ok');
    render();
    pump();
  }

  function cancelJob(id) {
    var job = state.jobs.filter(function (j) { return j.id === id; })[0];
    if (!job) return;
    if (['sent', 'queued', 'starting', 'downloading', 'processing'].indexOf(job.status) >= 0) {
      job.status = 'canceled';
      job.phase = 'Cancelado';
      kill(id);
    } else {
      state.jobs = state.jobs.filter(function (j) { return j.id !== id; });
    }
    save();
    render();
    pump();
  }

  // ---------- ciclo ----------
  var ticking = false;
  async function tick() {
    if (ticking || DEMO) return;
    ticking = true;
    try {
      var changed = false;

      // importa o que ficou pronto
      for (var i = 0; i < state.jobs.length; i++) {
        var job = state.jobs[i];
        if (job.status !== 'done') continue;
        var pending = job.files.filter(function (f) { return job.imported.indexOf(f) < 0; });
        if (!pending.length) continue;
        job.status = 'importing';
        job.phase = 'Importando no Premiere';
        render();
        try {
          var res = await VE.call('vh_importFiles', pending, [ROOT_BIN, job.bin]);
          if (!res.ok) throw new Error(res.error);
          job.imported = job.imported.concat(pending);
          job.status = 'imported';
          job.phase = 'Importado → ' + ROOT_BIN + ' ▸ ' + job.bin;
          if (job.place) {
            var kind = job.kind === 'sfx' ? 'audio' : 'video';
            var pl = await VE.call('vh_placeAtPlayhead', pending[0], [ROOT_BIN, job.bin], kind);
            job.phase = pl.ok ? 'Na timeline em ' + pl.track : 'Importado (não coube no playhead: ' + pl.error + ')';
          }
        } catch (e) {
          job.status = 'import_error';
          job.error = String(e.message || e);
          job.phase = 'Erro ao importar';
        }
        changed = true;
      }
      if (changed) { save(); render(); }
      renderDest();
      renderBadge();
    } finally {
      ticking = false;
    }
  }

  // ---------- tela ----------
  function setSeg(name, value) {
    var bs = r(name).querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('active', bs[i].dataset.v === value);
  }
  function renderControls() {
    setSeg('kind', state.kind);
    setSeg('vq', state.vq);
    setSeg('aq', state.aq);
    setSeg('dest', state.dest);
    r('vq').hidden = state.kind !== 'video';
    r('aq').hidden = state.kind !== 'sfx';
    r('useRange').classList.toggle('on', state.range);
    r('place').classList.toggle('on', !!state.place);
    r('range').hidden = !state.range;
  }
  function shortPath(p) { return String(p || '').replace(/^\/Users\/[^/]+/, '~'); }
  function renderDest() {
    var txt;
    if (state.dest === 'project') {
      txt = state.projectDir ? shortPath(path.join(state.projectDir, ROOT_BIN)) : 'Salve o projeto primeiro. Até lá, vai para Downloads.';
    } else {
      txt = shortPath(DOWNLOADS);
    }
    if (DEMO) txt = '~/Projetos/Cliente/YT Downloads';
    txt = '→ ' + txt + '  ·  bin ' + ROOT_BIN + ' ▸ ' + binFor(state.kind, state.range);
    var el = r('destPath');
    if (el.__text !== txt) { el.__text = txt; el.textContent = txt; el.title = txt; }        // comparar com a tela não serve: em inglês ela é outra
  }
  function renderBadge() {
    var n = state.jobs.filter(function (j) { return ACTIVE.indexOf(j.status) >= 0; }).length;
    ui.badge(n ? String(n) : '');
  }
  function fmtEta(s) {
    if (s == null) return '';
    s = Math.round(s);
    return s >= 60 ? Math.floor(s / 60) + 'm' + VE.pad(s % 60) + 's' : s + 's';
  }
  function render() {
    var box = r('jobs');
    renderBadge();
    if (!state.jobs.length) {
      box.innerHTML = '<p class="empty">Nenhum download ainda.</p>';
      return;
    }
    box.innerHTML = state.jobs.slice().reverse().map(function (j) {
      var active = ACTIVE.indexOf(j.status) >= 0;
      var pct = j.progress == null ? null : Math.round(j.progress);
      var cls = j.status === 'imported' ? 'ok' : (['error', 'import_error'].indexOf(j.status) >= 0 ? 'bad' : '');
      var moving = ['downloading', 'processing'].indexOf(j.status) >= 0;
      var bits = [];
      if (active && pct != null && moving) bits.push('[' + pct + '%]');
      bits.push('<span class="' + cls + '">' + VE.esc(String(j.phase || '').toUpperCase()) + '</span>');
      if (active && j.eta != null && moving) bits.push('ETA ' + fmtEta(j.eta));
      bits.push('<span class="tag">' + (QLABEL[j.quality] || VE.esc(j.quality)) + (j.range ? ' · TRECHO' : '') + '</span>');
      var bar = '';
      if (active || j.status === 'imported') {
        var w = j.status === 'imported' ? 100 : (pct == null ? 8 : Math.max(4, pct));
        bar = '<div class="pbar"><div class="pfill' + (j.status === 'imported' ? ' done' : '') + '" style="width:' + w + '%"></div></div>';
      }
      var err = j.error && !active ? '<div class="js bad">! ' + VE.esc(j.error) + '</div>' : '';
      return '<div class="job">' +
        '<div class="jt"><span class="hn">' + VE.pad(j.n) + '</span>' +
        '<span class="jtitle" title="' + VE.esc(j.url) + '">' + VE.esc(j.title) + '</span>' +
        '<button class="jx" data-x="' + j.id + '" title="' + (active ? 'Cancelar' : 'Tirar da lista') + '">×</button></div>' +
        '<div class="js">' + bits.join('  ') + '</div>' + bar + err + '</div>';
    }).join('');
  }

  function demoJobs() {
    return [
      { id: 'a', n: 1, title: 'Minecraft cinematic 4K', quality: '1080', status: 'imported', phase: 'Importado → YT Downloads ▸ Vídeos', files: [], imported: [] },
      { id: 'b', n: 2, title: 'Vine boom sound effect', quality: 'wav', status: 'downloading', phase: 'Baixando', progress: 62, eta: 8, files: [], imported: [] },
      { id: 'c', n: 3, title: 'https://youtube.com/watch?v=xyz', quality: '720', range: true, status: 'sent', phase: 'Enviado', files: [], imported: [] }
    ];
  }

  async function pasteLink() {
    try {
      var t = DEMO ? '' : await VE.clipboardText();
      if (t) { r('url').value = t.trim(); r('url').focus(); }
      else ui.status('A área de transferência está vazia.', 'err');
    } catch (e) { ui.status('Não consegui colar. Use ⌘V no campo.', 'err'); }
  }

  function init(u) {
    ui = u; r = u.r;
    load();
    state.jobs.forEach(function (j) {
      if (['sent', 'queued', 'starting', 'downloading', 'processing'].indexOf(j.status) >= 0) {
        j.status = 'error'; j.error = 'Interrompido quando o painel fechou. Cole o link de novo.'; j.phase = 'Erro';
      }
    });
    window.addEventListener('beforeunload', function () { Object.keys(running).forEach(kill); });
    function segClick(name, key, after) {
      r(name).addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        state[key] = b.dataset.v; save(); renderControls(); if (after) after();
      });
    }
    segClick('kind', 'kind', renderDest);
    segClick('vq', 'vq');
    segClick('aq', 'aq');
    segClick('dest', 'dest', renderDest);
    r('useRange').addEventListener('click', function () { state.range = !state.range; renderControls(); renderDest(); });
    r('place').addEventListener('click', function () { state.place = !state.place; save(); renderControls(); });
    r('go').addEventListener('click', submit);
    r('url').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    r('paste').addEventListener('click', pasteLink);
    r('clear').addEventListener('click', function () {
      state.jobs = state.jobs.filter(function (j) { return ACTIVE.indexOf(j.status) >= 0; });
      save(); render();
    });
    r('jobs').addEventListener('click', function (e) {
      var x = e.target.closest('[data-x]');
      if (x) cancelJob(x.dataset.x);
    });
    renderControls();
    render();
    renderDest();
    if (DEMO) return;
    refreshProject().then(renderDest);
    setInterval(tick, 700);
    var asking = false;          // Premiere ocupado: não acumula pedidos na fila dele
    setInterval(function () {
      if (asking) return;
      asking = true;
      refreshProject().then(renderDest).catch(function () {}).then(function () { asking = false; });
    }, 4000);
  }

  // eager: a fila continua andando (e importando) mesmo com outra aba aberta
  VE.tab({ id: 'download', label: 'DOWNLOAD', html: HTML, init: init, eager: true });
})();
