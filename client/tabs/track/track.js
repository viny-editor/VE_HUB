/* TRACK (na aba TOOLS): rastreia um ponto ou uma área de um vídeo e usa o movimento na sequência.
 * O quadro aparece aqui no painel; o rastreio roda no vídeo original (ffmpeg + bin/ve-track), as
 * contas ficam em math.js e a gravação em host.jsx (vr_*): um segundo Motion, que Cmd+Z tira.
 */
(function () {
  'use strict';
  if (VE.DEMO || VE.UXP || VE.WIN) return;            // o ve-track só foi compilado para Mac
  var M = window.VETrack, esc = VE.esc, node = VE.node;
  var BIN = node.path.join(VE.EXT_DIR, 'bin', 've-track');
  var FILE = node.path.join(VE.dataDir('VE_HUB'), 'track.json');
  var TICKS = 254016000000, VIEW = 960;
  var store = VE.loadJSON(FILE, null) || {};
  var prefs = Object.assign({ mode: 'p', position: true, scale: true, rotation: true, zoom: true, smooth: 0.5, applied: [] }, store);
  var ui = null, shot = null, track = null, marks = [], rect = null, frame = 0, picture = null, wanted = 0, drag = null, busy = false;
  var fix = null;      // marca ajustada num quadro já rastreado, ainda não rastreada de novo: {k, p (frações), mon}
  var mon = { on: false, timer: 0, gen: 0, note: '', tone: 0, said: 0 };     // marcação no Program Monitor

  var HTML =
    '<style>' +
      '.tk-wrap{display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;overflow-y:auto}' +
      '.tk-wrap>*{flex-shrink:0}' +
      '.tk-wrap canvas{width:100%;display:block;border:1px solid var(--line);border-radius:6px;cursor:crosshair;background:#050914}' +
      '.tk-note{color:var(--muted);font-size:11px;margin:0;line-height:1.45}' +
      '.tk-line{display:flex;align-items:center;gap:10px;font-size:11px;color:var(--muted)}' +
      '.tk-line input[type=range]{flex:1;min-width:0;accent-color:var(--red-hi)}' +
      '.tk-line .link{cursor:pointer;margin-left:auto}' +
      '.tk-box{display:flex;flex-direction:column;gap:8px}' +
      '.tk-wrap .check.off{opacity:.4;pointer-events:none}' +
      '.tk-wrap .btn{min-height:30px}' +
    '</style>' +
    '<div class="tk-wrap">' +
      '<div class="msgrow"><p class="msg" data-r="msg">Pare o playhead sobre o vídeo e clique em Pegar quadro.</p></div>' +
      '<button class="btn red" data-do="monitor" hidden title="Marca e rastreia em cima do vídeo, no próprio Premiere">Marcar no Program Monitor</button>' +
      '<button class="btn save" data-do="grab">Pegar quadro do playhead</button>' +
      '<div class="tk-box" data-r="view" hidden>' +
        '<div class="seg" data-r="mode"><button data-m="p">Pontos</button><button data-m="a">Área</button></div>' +
        '<canvas data-r="cv" width="960" height="540"></canvas>' +
        '<div class="tk-line" data-r="scrubrow" hidden><input type="range" data-r="scrub" min="0" max="1" step="1"><span data-r="at"></span></div>' +
        '<div class="tk-line"><span data-r="hint"></span><span class="link" data-do="clear">Limpar</span></div>' +
        '<div class="row2"><button class="btn save" data-way="b">◀ Para trás</button><button class="btn red save" data-way="fb">Os dois</button>' +
          '<button class="btn save" data-way="f">Para frente ▶</button></div>' +
      '</div>' +
      '<div class="panel" data-r="use" hidden><div class="panel-bar"><span>Usar o rastreio</span></div><div class="panel-body tk-box">' +
        '<div class="tk-line"><span class="check" data-k="position"><i></i>Posição</span><span class="check" data-k="scale"><i></i>Escala</span>' +
          '<span class="check" data-k="rotation"><i></i>Rotação</span></div>' +
        '<div class="row2"><button class="btn red save" data-do="follow" title="Os clipes selecionados na timeline passam a acompanhar o ponto">Selecionados seguem</button>' +
          '<button class="btn save" data-do="null" title="Cria um clipe vazio que acompanha o ponto; use o Parent para prender clipes nele">Criar null</button></div>' +
        '<p class="tk-note">Estabilizar o próprio vídeo rastreado:</p>' +
        '<div class="row2"><button class="btn save" data-do="lock" title="O ponto fica parado">Travar</button>' +
          '<button class="btn save" data-do="smooth" title="Tira o tremor e mantém o movimento da câmera">Suavizar</button></div>' +
        '<div class="tk-line"><span>Suavidade</span><input type="range" data-r="smooth" min="0.2" max="2" step="0.1"><span data-r="smoothText"></span></div>' +
        '<div class="tk-line"><span class="check" data-k="zoom"><i></i>Zoom para não mostrar borda preta</span></div>' +
      '</div></div>' +
      '<button class="btn save" data-do="remove" title="Tira o segundo Motion dos clipes selecionados">Tirar dos clipes selecionados</button>' +
      '<p class="tk-note">O movimento vai num segundo Motion: o seu continua no primeiro. Cmd+Z logo depois de aplicar tira o efeito.</p>' +
    '</div>';

  function status(text, kind) {
    if (ui) ui.status(text, kind);
    mon.note = text;                                    // o mesmo aviso aparece no monitor
    mon.tone = kind === 'ok' ? 1 : kind === 'err' ? 2 : 0;
    mon.said = Date.now();
  }
  function r(name) { return ui.r(name); }
  function save() { VE.saveJSON(FILE, prefs); }

  // ---------- o vídeo original ----------
  function tool(name) {
    var found = name === 'ffmpeg' ? VE.ffmpeg() : VE.which(name);
    if (!found) throw new Error('Falta o ' + name + ' neste Mac.');
    return found;
  }
  function runBuffer(file, args) {
    return new Promise(function (res, rej) {
      node.cp.execFile(file, args, { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, timeout: 60000 }, function (err, out, errOut) {
        if (err) return rej(new Error(String(errOut || err.message).trim().split('\n').pop()));
        res(out);
      });
    });
  }
  async function probe(file) {
    var out = await runBuffer(tool('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,avg_frame_rate,r_frame_rate:stream_tags=rotate:stream_side_data=rotation', '-of', 'json', file]);
    var s = JSON.parse(out.toString('utf8')).streams[0];
    if (!s) throw new Error('Esse arquivo não tem vídeo.');
    var turn = Number((s.side_data_list || []).map(function (d) { return d.rotation; }).filter(Boolean)[0] || (s.tags || {}).rotate || 0);
    var rate = String(s.avg_frame_rate !== '0/0' ? s.avg_frame_rate : s.r_frame_rate).split('/');
    var side = Math.abs(turn) % 180 === 90;
    return { w: side ? s.height : s.width, h: side ? s.width : s.height, fps: Number(rate[0]) / Number(rate[1] || 1) || 30 };
  }
  // os argumentos do ffmpeg que entregam os quadros do vídeo original que o Premiere mostra, um por quadro
  // da sequência, a partir do quadro k do clipe. Os tempos originais (-copyts) evitam o arredondamento do
  // -ss, que trocava o quadro quando a taxa do vídeo não é a da sequência
  function video(k, filters) {
    var t = (shot.clip.inPoint + k * shot.tb) / TICKS, a = TICKS, b = shot.tb;
    while (b) { var rest = a % b; a = b; b = rest; }
    var rate = (TICKS / a) + '/' + (shot.tb / a);
    return ['-v', 'error', '-copyts', '-start_at_zero', '-ss', Math.max(0, t - 1 / shot.fps - 0.002).toFixed(6), '-i', shot.clip.media, '-map', '0:v:0',
      '-vf', 'settb=AVTB,setpts=PTS-' + (t + 0.000005).toFixed(6) + '/TB,fps=' + rate + ':start_time=0:round=up,' + filters];
  }
  async function still(k) {
    var out = await runBuffer(tool('ffmpeg'), video(k, 'scale=' + VIEW + ':-2').concat(['-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '3', 'pipe:1']));
    if (!out.length) throw new Error('Não consegui ler esse quadro do vídeo.');
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { rej(new Error('Quadro ilegível.')); };
      img.src = 'data:image/jpeg;base64,' + out.toString('base64');
    });
  }

  async function grab() {
    var res = await VE.call('vr_grab');
    if (!res.ok) return status(res.error, 'err');
    if (!node.fs.existsSync(res.clip.media)) return status('Não achei o arquivo do clipe: ' + res.clip.media, 'err');
    status('Lendo o quadro', 'work');
    var info = await probe(res.clip.media);
    shot = res;
    shot.srcW = info.w; shot.srcH = info.h; shot.fps = info.fps;
    shot.count = Math.round((res.clip.end - res.clip.start) / res.tb);
    shot.ref = Math.max(0, Math.min(shot.count - 1, Math.round((res.at - res.clip.start) / res.tb)));
    track = null; marks = []; rect = null; fix = null; frame = shot.ref;
    picture = await still(frame);
    r('cv').height = Math.round(VIEW * shot.srcH / shot.srcW);
    r('view').hidden = false;
    paint();
    status(shot.clip.name + ': marque o que o rastreio deve seguir.', 'ok');
  }

  // ---------- rastrear ----------
  function ready() { return prefs.mode === 'a' ? rect && Math.abs(rect[2] - rect[0]) > 0.01 && Math.abs(rect[3] - rect[1]) > 0.01 : marks.length > 0; }

  // tamanho em que o rastreio roda: até 960 de largura, menor se o trecho for longo
  function workSize(frames) {
    var w = Math.min(960, shot.srcW, Math.floor(Math.sqrt(1.4e9 / frames * shot.srcW / shot.srcH)));
    w -= w % 2;
    var h = Math.round(w * shot.srcH / shot.srcW / 2) * 2;
    if (w < Math.min(480, shot.srcW)) throw new Error('Trecho longo demais para rastrear de uma vez: corte o clipe em pedaços.');
    return [w, h];
  }

  function engine(first, count, args, size) {
    var feed = video(first, 'scale=' + size[0] + ':' + size[1] + ',format=gray').concat(['-frames:v', String(count), '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1']);
    return new Promise(function (res, rej) {
      var source = node.cp.spawn(tool('ffmpeg'), feed);
      var follow = node.cp.spawn(BIN, args);
      var out = [], errors = '', fail = '';
      source.stdout.pipe(follow.stdin);
      follow.stdin.on('error', function () {});
      source.stderr.on('data', function (d) { fail += d; });
      source.on('error', function (e) { fail = e.message; follow.kill(); });
      follow.on('error', function (e) { source.kill(); rej(e); });
      follow.stdout.on('data', function (d) { out.push(d); });
      follow.stderr.on('data', function (d) {
        errors += d;
        var read = String(d).match(/lidos (\d+)/g);
        if (read) {
          var n = Number(read[read.length - 1].slice(6));
          status(n < count - 29 ? 'Lendo o vídeo ' + n + ' de ' + count : 'Rastreando ' + count + ' quadros', 'work');
        }
      });
      follow.on('close', function (code) {
        source.kill();
        try {
          if (code) throw new Error(fail.trim() || errors.replace(/lidos \d+\n/g, '').trim() || 'o rastreador parou');
          res(JSON.parse(Buffer.concat(out).toString('utf8')));
        } catch (e) { rej(e); }
      });
    });
  }

  // way: f, b ou fb. Com um rastreio pronto, `g` é o quadro de onde refazer (o à mostra, se vier vazio):
  // o outro lado fica como está
  async function run(way, g) {
    if (!shot) return;
    var old = track, area = old ? old.mode === 'a' : prefs.mode === 'a', ref, seed;
    if (old) {
      ref = g == null ? frame : g;
      if (!old.frames[ref]) {
        var near = ref > old.hi ? old.hi : old.lo;
        await goTo(near);
        return status('Este quadro não foi rastreado: voltei ao ' + (near + 1) + ', o ' + (near === old.hi ? 'último' : 'primeiro') +
          ' com marca. Ajuste se precisar e clique de novo.', 'ok');
      }
      seed = seen(ref);
    } else {
      if (!ready()) return status(area ? 'Arraste um retângulo em cima do que deve ser seguido.' : 'Clique em um ou dois pontos da imagem.', 'err');
      ref = shot.ref;
      seed = area ? corners(rect) : marks.slice();
    }
    if (!node.fs.existsSync(BIN)) throw new Error('Falta o rastreador (bin/ve-track).');
    try { node.fs.chmodSync(BIN, 0o755); } catch (e) {}   // o instalador de .zxp pode tirar a permissão de execução
    var first = way === 'f' ? ref : 0;
    var count = way === 'f' ? shot.count - ref : way === 'b' ? ref + 1 : shot.count;
    if (count < 2) return status('Não há quadros ' + (way === 'b' ? 'antes' : 'depois') + ' deste no clipe.', 'err');
    var size = workSize(count), px = function (x) { return (x * size[0] - 0.5).toFixed(2); }, py = function (y) { return (y * size[1] - 0.5).toFixed(2); };
    var args = [String(size[0]), String(size[1]), String(ref - first), way, area ? 'a' : 'p'];
    var spots = pixels(seed);                          // as marcas no quadro de partida, em pixels do original
    if (area) {
      var b = M.box(spots);
      b = [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(shot.srcW, b[2]), Math.min(shot.srcH, b[3])];
      spots = corners(b);
      args.push(px(b[0] / shot.srcW), py(b[1] / shot.srcH), px(b[2] / shot.srcW), py(b[3] / shot.srcH));
    } else seed.forEach(function (p) { args.push(px(p[0]), py(p[1])); });
    status('Lendo o vídeo', 'work');
    var out = await engine(first, count, args, size);
    if (out.error === 'flat') return status(area ? 'Essa área é lisa demais: desenhe sobre algo com bordas ou detalhes.' :
      'O ponto ' + (out.point + 1) + ' caiu numa área lisa: marque um canto ou detalhe com contraste.', 'err');
    var fresh = M.place(M.fromEngine(out, first, shot.srcW / size[0], shot.srcH / size[1]), spots);
    var next = old ? M.merge(old, fresh, way) : fresh;
    next.mode = area ? 'a' : 'p';
    next.shape = area || seed.length > 1 || !!(old && old.shape);
    track = next; fix = null;
    var lost = [];
    if (out.lostBackward >= 0) lost.push('para trás no quadro ' + (first + out.lostBackward + 1));
    if (out.lostForward >= 0) lost.push('para frente no quadro ' + (first + out.lostForward + 1));
    // perdeu o alvo: já para no último quadro bom, que é onde se corrige
    if (lost.length) await goTo(out.lostForward >= 0 ? fresh.hi : fresh.lo);
    else if (frame !== ref) await show(ref);
    else paint();
    var text = old ? 'Corrigido: ' + (next.hi - next.lo + 1) + ' de ' + shot.count + ' quadros rastreados.' :
      'Rastreados ' + (fresh.hi - fresh.lo + 1) + ' de ' + count + ' quadros.';
    status(text + (lost.length ? ' Perdeu o alvo ' + lost.join(' e ') + '. Voltei ao último quadro bom: ajuste a marca e clique em ' +
      (out.lostForward >= 0 ? 'Frente ▶' : '◀ Trás') + '.' : mon.on ? ' Arraste o playhead para conferir.' : ' Confira no controle abaixo da imagem.'),
      lost.length ? 'err' : 'ok');
  }

  // ---------- desenho ----------
  function frac(list) { return list.map(function (q) { return [q[0] / shot.srcW, q[1] / shot.srcH]; }); }
  function pixels(list) { return list.map(function (q) { return [q[0] * shot.srcW, q[1] * shot.srcH]; }); }
  function corners(b) { return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]; }
  // o que está marcado no quadro k de um rastreio, em frações do original: o ajuste, se houver, ou o rastreado
  function seen(k) { return fix && fix.k === k ? fix.p : track.frames[k] ? frac(track.frames[k].p) : null; }

  function paint() {
    if (!ui || !shot) return;
    var cv = r('cv'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    if (picture) g.drawImage(picture, 0, 0, W, H);
    g.lineWidth = 3;
    var pending = !!(track && fix && fix.k === frame);
    if (track) {                                      // o caminho do centro
      g.strokeStyle = 'rgba(255,255,255,.55)';
      g.beginPath();
      for (var k = track.lo; k <= track.hi; k++) {
        var f = track.frames[k], x = f.c[0] / shot.srcW * W, y = f.c[1] / shot.srcH * H;
        if (k === track.lo) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    var list = track ? seen(frame) : prefs.mode === 'a' ? (rect ? corners(rect) : null) : marks;
    var area = track ? track.mode === 'a' : prefs.mode === 'a';
    if (list && list.length) {
      g.strokeStyle = pending ? '#f0a843' : '#46d39a';
      if (area) {
        g.beginPath();
        list.forEach(function (p, i) { if (i) g.lineTo(p[0] * W, p[1] * H); else g.moveTo(p[0] * W, p[1] * H); });
        g.closePath(); g.stroke();
      } else {
        list.forEach(function (p) {
          var x = p[0] * W, y = p[1] * H, box = 16;
          g.strokeRect(x - box, y - box, box * 2, box * 2);
          g.beginPath(); g.moveTo(x - 7, y); g.lineTo(x + 7, y); g.moveTo(x, y - 7); g.lineTo(x, y + 7); g.stroke();
        });
      }
    }
    r('hint').textContent = track ? (pending ? 'Escolha o lado para rastrear a partir deste quadro.' : 'Para corrigir, arraste a marca e escolha o lado.') :
      prefs.mode === 'a' ? 'Arraste um retângulo só em cima do objeto.' : 'Clique: 1 ponto = posição; 2 = também giro e tamanho.';
    ui.page.querySelector('[data-do="clear"]').textContent = pending ? 'Cancelar ajuste' : 'Limpar';
    r('mode').querySelectorAll('button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-m') === prefs.mode); });
    r('scrubrow').hidden = !track;
    r('use').hidden = !track;
    if (!track) return;
    var scrub = r('scrub');
    scrub.min = track.lo; scrub.max = track.hi; scrub.value = frame;
    r('at').textContent = 'quadro ' + (frame + 1) + (frame === track.ref ? ' (ref.)' : '');
    ui.page.querySelectorAll('[data-k]').forEach(function (b) {
      var k = b.getAttribute('data-k');
      b.classList.toggle('on', !!prefs[k]);
      b.classList.toggle('off', !track.shape && (k === 'scale' || k === 'rotation'));
    });
    r('smooth').value = prefs.smooth;
    r('smoothText').textContent = Number(prefs.smooth).toFixed(1) + ' s';
  }

  async function show(k) {
    if (fix && fix.k !== k) fix = null;                 // o ajuste vale só no quadro em que foi feito
    frame = k;
    paint();
    var mine = ++wanted;
    var img = await still(k);
    if (mine !== wanted) return;
    picture = img;
    paint();
  }

  // leva o painel (e o playhead, com a marcação no monitor aberta) até um quadro do clipe
  async function goTo(k) {
    if (mon.on) await VE.call('vr_seek', shot.seq, shot.clip.start + k * shot.tb);
    await show(k);
  }

  // ---------- usar ----------
  function use() {
    return { position: !!prefs.position, scale: !!prefs.scale && track.shape, rotation: !!prefs.rotation && track.shape };
  }
  function motion(a) { return { pos: [a[0], a[1]], high: a[2], wide: a[3], rot: a[4], anchor: [a[5], a[6]] }; }
  function rows(list) { return list.map(function (m) { return [m.pos[0], m.pos[1], m.high, m.wide, m.rot].map(function (v) { return Math.round(v * 1e6) / 1e6; }); }); }

  // o clipe rastreado como está agora (o trecho rastreado vale se o ponto de entrada e a duração não mudaram)
  async function sample() {
    var s = await VE.call('vr_sample', shot.seq, shot.clip);
    if (!s.ok) throw new Error(s.error);
    if (s.clip.inPoint !== shot.clip.inPoint || s.count !== shot.count) throw new Error('O clipe rastreado foi cortado ou aparado. Pegue o quadro e rastreie de novo.');
    shot.clip = s.clip;
    // com "Scale to Frame Size" o Premiere encaixa a imagem por fora do Scale: as contas usam o tamanho real
    s.fit = s.toFrame ? Math.min(shot.W / shot.srcW, shot.H / shot.srcH) : 1;
    var real = function (a) { var m = motion(a); m.high *= s.fit; m.wide *= s.fit; return m; };
    s.own = s.own.map(real);
    s.shown = s.shown ? s.shown.map(real) : s.own;
    s.dim = { W: shot.W, H: shot.H, srcW: shot.srcW, srcH: shot.srcH };
    return s;
  }
  async function write(items, first) {
    var res = await VE.call('vr_write', shot.seq, items, prefs.applied, !!first);
    (res.done || []).forEach(function (d) { if (d.out) prefs.applied.push(d.out); });
    prefs.applied = prefs.applied.slice(-300);
    save();
    if (!res.ok) throw new Error(res.error);
    return res.done.map(function (d) { return d.name; }).join(', ');
  }
  function span() { return [shot.clip.start + track.lo * shot.tb, shot.clip.start + (track.hi + 1) * shot.tb]; }

  async function followClips() {
    status('Gravando', 'work');
    var s = await sample(), range = span();
    var res = await VE.call('vr_targets', shot.seq, shot.clip.id, range[0], range[1]);
    if (!res.ok) return status(res.error, 'err');
    var items = res.clips.map(function (c) {
      var off = Math.round((c.start - shot.clip.start) / shot.tb);
      var values = M.follow(track, function (k) { return s.shown[k]; }, c.own.map(motion), off, use(), s.dim);
      return { id: c.id, name: c.name, track: c.track, start: c.start, values: rows(values) };
    });
    var names = await write(items);
    status(names + ' agora acompanha o rastreio.', 'ok');
  }

  async function makeNull() {
    status('Criando o null', 'work');
    var s = await sample(), range = span(), values = M.nul(track, function (k) { return s.shown[k]; }, use(), s.dim);
    var res = await VE.call('vr_null', shot.seq, shot.clip.track, range[0], range[1]);
    if (!res.ok) return status(res.error, 'err');
    if (res.clip.count !== values.length) return status('O null ficou com outra duração. Desfaça (Cmd+Z) e tente de novo.', 'err');
    var c = res.clip;
    await write([{ id: c.id, name: c.name, track: c.track, start: c.start, values: rows(values) }], true);
    status('Null criado em V' + (c.track + 1) + ' e selecionado. No Parent, prenda nele o que deve acompanhar.', 'ok');
  }

  async function steady(sigma) {
    status('Gravando', 'work');
    var s = await sample();
    var list = M.stabilize(track, s.own, sigma, use(), s.dim), note = '';
    if (prefs.zoom && M.covers(s.own[track.ref], s.dim)) {
      var c = M.cover(list, s.dim);
      list = c.list;
      if (c.z > 1.0005) note = ' Zoom de ' + Math.round((c.z - 1) * 100) + '% para cobrir as bordas.';
      if (!c.full) note = ' O tremor é grande demais para cobrir as bordas mesmo com 3× de zoom.';
    }
    var clip = shot.clip;
    list.forEach(function (m) { m.high /= s.fit; m.wide /= s.fit; });
    await write([{ id: clip.id, name: clip.name, track: clip.track, start: clip.start, values: rows(list) }]);
    status((sigma ? 'Suavizado.' : 'Travado.') + note, 'ok');
  }

  function doUse(what) {
    fix = null;                                         // usa o rastreio como está
    if (what === 'follow') return followClips();
    if (what === 'null') return makeNull();
    return steady(what === 'smooth' ? prefs.smooth * TICKS / shot.tb : 0);
  }

  async function remove() {
    var res = await VE.call('vr_remove', shot ? shot.seq : '');
    status(res.ok ? 'Tirado de ' + res.names.join(', ') + '.' : res.error, res.ok ? 'ok' : 'err');
  }

  // ---------- marcar no Program Monitor ----------
  // A camada é desenhada pela biblioteca (monitor.mm) e fala em frações do quadro da sequência; as
  // marcas daqui são em frações do vídeo original. A passagem é pelo Motion do clipe naquele quadro.
  function monCmd(cmd, arg) { return VE.call('vk_monitor', VE.nativeLib(), cmd, arg || ''); }
  function monButton() {
    var b = ui.page.querySelector('[data-do="monitor"]');
    b.textContent = mon.on ? 'Fechar a marcação no monitor' : 'Marcar no Program Monitor';
  }
  function dim() { return { W: shot.W, H: shot.H, srcW: shot.srcW, srcH: shot.srcH }; }
  function shownMotion(a) {
    var m = motion(a), fit = shot.toFrame ? Math.min(shot.W / shot.srcW, shot.H / shot.srcH) : 1;
    m.high *= fit; m.wide *= fit;
    return m;
  }
  async function monAt(wantFit) {
    var at = await VE.call('vr_at', shot.seq, shot.clip, !!wantFit);
    if (!at.ok) return null;
    if (wantFit) shot.toFrame = at.toFrame;
    if (at.inPoint !== shot.clip.inPoint || at.count !== shot.count) return null;       // cortado ou aparado
    return at;
  }
  // o clipe sob o playhead passa a ser o marcado
  async function retarget() {
    await grab();
    var at = shot && await monAt(true);
    mon.note = '';
    return at;
  }

  async function monEvent(e, at) {
    if (e[0] === 'x') return monClose();
    // sem esperar: o laço não pode parar
    if (e[0] === 't') { if (!busy && (at || !track)) act(function () { return run(e[1], at && at.k); }); return; }
    if (e[0] === 'u') { if (!busy && track) act(function () { return doUse(e[1]); }); return; }
    mon.gen = Number(e[1]);
    if (busy) return;
    if (e[0] === 'cancel') { fix = null; mon.note = ''; mon.tone = 0; mon.said = 0; return paint(); }
    if (e[0] === 'mode') { prefs.mode = e[2]; save(); }
    if (e[0] === 'mode' || e[0] === 'clear') {
      marks = []; rect = null; track = null; fix = null; mon.note = ''; mon.tone = 0;
      if (frame !== shot.ref) show(shot.ref).catch(function (err) { console.warn('track:', err); });
      return paint();
    }
    if (!at || !at.inside) {
      if (track) return;
      at = await retarget(); if (!at || !at.inside) return;
    }
    var m = shownMotion(at.motion), d = dim(), list = [];
    for (var i = 2; i + 1 < e.length; i += 2) {
      var p = M.toSource(m, [Number(e[i]) * d.W, Number(e[i + 1]) * d.H], d);
      list.push([p[0] / d.srcW, p[1] / d.srcH]);
    }
    if (track) {                                        // correção: a marca ajustada espera o lado ser escolhido
      var now = track.frames[at.k], out = function (q) { return q[0] < 0 || q[0] > 1 || q[1] < 0 || q[1] > 1; };
      if (!now || list.length !== now.p.length) return;
      var centre = list.reduce(function (c, q) { return [c[0] + q[0] / list.length, c[1] + q[1] / list.length]; }, [0, 0]);
      if (track.mode === 'a' ? out(centre) : list.some(out)) return status('Essa marca saiu do vídeo rastreado.', 'err');
      fix = { k: at.k, p: list, mon: true };
      mon.note = ''; mon.tone = 0; mon.said = 0;
      if (frame !== at.k) show(at.k).catch(function (err) { console.warn('track:', err); });
      return paint();
    }
    mon.note = '';
    if (at.k !== shot.ref) {                            // as marcas são deste quadro
      shot.ref = at.k; marks = []; rect = null;
      show(at.k).catch(function (err) { console.warn('track:', err); });
    }
    var clamp = function (v) { return Math.min(1, Math.max(0, v)); };
    if (e[0] === 'm') {
      var inside = list.filter(function (q) { return q[0] >= 0 && q[0] <= 1 && q[1] >= 0 && q[1] <= 1; });
      if (inside.length < list.length) status('Esse ponto está fora do vídeo que vai ser rastreado.', 'err');
      marks = inside;
    } else {
      rect = null;
      if (list.length === 2) {
        // mesmo centro e tamanho do desenhado: com o clipe girado, a caixa em volta dos 4 cantos pegaria fundo demais
        var one = [Number(e[2]) * d.W, Number(e[3]) * d.H], two = [Number(e[4]) * d.W, Number(e[5]) * d.H];
        var mid = M.toSource(m, [(one[0] + two[0]) / 2, (one[1] + two[1]) / 2], d);
        var half = [Math.abs(two[0] - one[0]) * 50 / m.wide, Math.abs(two[1] - one[1]) * 50 / m.high];
        var box = [clamp((mid[0] - half[0]) / d.srcW), clamp((mid[1] - half[1]) / d.srcH), clamp((mid[0] + half[0]) / d.srcW), clamp((mid[1] + half[1]) / d.srcH)];
        if (box[2] - box[0] > 0.005 && box[3] - box[1] > 0.005) rect = box;
      }
    }
    paint();
  }

  function monModel(at) {
    var lines = ['s ' + shot.W + ' ' + shot.H, 'p ' + prefs.mode, 'g ' + mon.gen, 'f ' + (busy ? 1 : 0) + ' ' + (track ? 1 : 0)];
    var note = mon.note, tone = mon.tone;
    if (!at) { note = 'O clipe mudou na timeline.' + (track ? ' Clique em Limpar e marque de novo.' : ' Marque de novo.'); tone = 2; }
    // o resultado de um botão fica alguns segundos, mesmo com o playhead fora do clipe
    else if (!at.inside) { if (!busy && Date.now() - mon.said > 6000) { note = 'O playhead saiu do clipe marcado.'; tone = 0; } }
    else {
      var m = shownMotion(at.motion), d = dim();
      var spot = function (p) {                         // de fração do original para fração da sequência
        var q = M.toSeq(m, [p[0] * d.srcW, p[1] * d.srcH], d);
        return (q[0] / d.W).toFixed(6) + ' ' + (q[1] / d.H).toFixed(6);
      };
      var list = null;
      if (track) {
        var step = Math.max(1, Math.ceil((track.hi - track.lo) / 200)), way = [];
        for (var k = track.lo; k <= track.hi; k += step) way.push(spot([track.frames[k].c[0] / d.srcW, track.frames[k].c[1] / d.srcH]));
        lines.push('t ' + way.join(' '));
        if (fix && fix.k === at.k) {
          list = fix.p;
          lines.push('h 1');
          if (!busy) { note = 'Ajuste neste quadro: clique em Frente ▶, ◀ Trás ou Os dois para rastrear daqui.'; tone = 0; }
        } else if (track.frames[at.k]) list = seen(at.k);
        else if (!busy && Date.now() - mon.said > 6000) { note = 'Este quadro ficou fora do rastreio. Frente ▶ ou ◀ Trás levam ao mais perto.'; tone = 0; }
      } else if (at.k === shot.ref) {
        list = prefs.mode === 'a' ? (rect ? [[rect[0], rect[1]], [rect[2], rect[1]], [rect[2], rect[3]], [rect[0], rect[3]]] : null) : marks;
      } else if (!busy && !note && (prefs.mode === 'a' ? rect : marks.length)) {
        note = 'Suas marcas são de outro quadro: volte a ele, ou marque de novo aqui.';
      }
      if (list && list.length) {
        lines.push('m ' + list.map(spot).join(' '));
        if (!track && !busy && !note) note = 'Agora rastreie: ◀ Trás, Os dois ou Frente ▶.';
      }
    }
    lines.push('k ' + tone);
    if (note) lines.push('q ' + VE.t(note).replace(/[\r\n]+/g, ' '));
    return lines.join('\n');
  }

  async function monLoop() {
    if (!mon.on) return;
    try {
      var res = await monCmd('poll');
      var events = res.ok && res.r ? res.r.split('\n').filter(Boolean) : [];
      var at = await monAt(false);
      if (fix && fix.mon && at && at.k !== fix.k && !busy) { fix = null; paint(); }   // saiu do quadro sem rastrear
      // nada marcado e o playhead foi para outro clipe: a marcação passa para ele
      if (!busy && !track && !marks.length && !rect && (!at || !at.inside)) {
        var other = await VE.call('vr_grab');
        var key = other.ok ? [other.seq, other.clip.id, other.clip.start, other.clip.end, other.clip.inPoint].join() : '';
        // uma tentativa por clipe: se ele não abrir (mídia offline, por exemplo), não fica repetindo
        if (other.ok && key !== mon.tried && (!at || other.seq !== shot.seq || other.clip.id !== shot.clip.id || other.clip.start !== shot.clip.start)) {
          mon.tried = key;
          at = await retarget();
        }
      }
      for (var i = 0; i < events.length && mon.on; i++) await monEvent(events[i].split(' '), at);
      if (!mon.on) return;
      if (events.length) at = await monAt(false);
      if (!mon.on) return;
      var sent = await monCmd('show', monModel(at));
      if (!sent.ok || sent.r !== 'ok') { monClose(); return status(sent.error || sent.r, 'err'); }
    } catch (err) { console.warn('monitor:', err); }
    if (mon.on) mon.timer = setTimeout(monLoop, 120);
  }

  function monClose() {
    mon.on = false;
    clearTimeout(mon.timer);
    monButton();
    return monCmd('hide');
  }

  async function monToggle() {
    if (mon.on) return monClose();
    var now = await VE.call('vr_grab');
    if (!now.ok) return status(now.error, 'err');
    var same = shot && now.seq === shot.seq && now.clip.id === shot.clip.id && now.clip.start === shot.clip.start &&
      now.clip.inPoint === shot.clip.inPoint && Math.round((now.clip.end - now.clip.start) / now.tb) === shot.count;
    if (!same) await grab();
    if (!shot || !(await monAt(true))) return;
    mon.on = true; mon.gen = 0; mon.note = ''; mon.tone = 0; mon.tried = '';
    if (track) status('Rastreio no monitor. Arraste a marca para corrigir; Limpar marca de novo.', 'ok');
    else if (ui) ui.status('Marque em cima do vídeo, no Program Monitor.', 'ok');
    monButton();
    monLoop();
  }

  // um de cada vez; o erro aparece na linha de estado
  async function act(fn) {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (e) { status(e.message || String(e), 'err'); console.warn('track:', e); } finally { busy = false; }
  }

  // ---------- marcas ----------
  // só eventos de mouse: no Premiere o pointerdown nunca chega ao painel
  function at(e) {
    var b = r('cv').getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))];
  }
  function near(a, b) { var box = r('cv').getBoundingClientRect(); return Math.hypot((a[0] - b[0]) * box.width, (a[1] - b[1]) * box.height); }
  function down(e) {
    if (!shot || busy) return;
    e.preventDefault();
    if (track) return fixDown(at(e));
    var p = at(e);
    if (prefs.mode === 'a') { drag = { from: p }; rect = [p[0], p[1], p[0], p[1]]; }
    else {
      var hit = -1;
      marks.forEach(function (m, i) { if (near(m, p) < 12) hit = i; });
      if (hit < 0) { if (marks.length >= 2) marks.shift(); marks.push(p); hit = marks.length - 1; drag = { point: hit, fresh: true }; }
      else drag = { point: hit, start: p };
    }
    paint();
  }
  // com o rastreio pronto, mexer na marca ajusta o quadro à mostra; vale quando o lado é escolhido
  function fixDown(p) {
    var now = seen(frame);
    if (!now) return;
    var start = now.map(function (q) { return q.slice(); }), hit = 0;
    if (track.mode === 'a') {
      var xs = start.map(function (q) { return q[0]; }), ys = start.map(function (q) { return q[1]; });
      var inside = p[0] >= Math.min.apply(null, xs) && p[0] <= Math.max.apply(null, xs) && p[1] >= Math.min.apply(null, ys) && p[1] <= Math.max.apply(null, ys);
      drag = { fix: inside ? 'move' : 'draw', from: p, start: start };
    } else {
      start.forEach(function (m, i) { if (near(m, p) < near(start[hit], p)) hit = i; });
      drag = { fix: 'point', point: hit, from: p, start: start };
    }
  }
  function fixMove(p) {
    if (!drag.moved && near(drag.from, p) < 3) return;
    drag.moved = true;
    var list = drag.start.map(function (q) { return q.slice(); });
    if (drag.fix === 'point') list[drag.point] = p;
    else if (drag.fix === 'move') list = list.map(function (q) { return [q[0] + p[0] - drag.from[0], q[1] + p[1] - drag.from[1]]; });
    else list = corners([Math.min(drag.from[0], p[0]), Math.min(drag.from[1], p[1]), Math.max(drag.from[0], p[0]), Math.max(drag.from[1], p[1])]);
    fix = { k: frame, p: list };
    paint();
  }
  function fixUp() {
    var b = drag.fix === 'draw' && drag.moved && fix ? M.box(fix.p) : null;
    if (b && (b[2] - b[0] < 0.01 || b[3] - b[1] < 0.01)) fix = null;
    // um clique sem arrastar leva o ponto para lá
    if (drag.fix === 'point' && !drag.moved && near(drag.start[drag.point], drag.from) >= 3) {
      var list = drag.start.slice();
      list[drag.point] = drag.from;
      fix = { k: frame, p: list };
    }
  }
  function move(e) {
    if (!drag) return;
    var p = at(e);
    if (drag.fix) return fixMove(p);
    if (drag.from) rect = [Math.min(drag.from[0], p[0]), Math.min(drag.from[1], p[1]), Math.max(drag.from[0], p[0]), Math.max(drag.from[1], p[1])];
    else { if (drag.start && near(drag.start, p) < 3) return; drag.moved = true; marks[drag.point] = p; }
    paint();
  }
  function up() {
    if (!drag) return;
    if (drag.fix) { fixUp(); drag = null; return paint(); }
    if (drag.start && !drag.moved) marks.splice(drag.point, 1);      // clique em cima de um ponto tira
    drag = null;
    paint();
  }

  function init(u) {
    ui = u;
    u.page.addEventListener('click', function (e) {
      var b = e.target.closest('[data-do],[data-way],[data-m],[data-k]');
      if (!b) return;
      if (b.hasAttribute('data-way')) return act(function () { return run(b.getAttribute('data-way'), frame); });
      if (b.hasAttribute('data-m')) {
        prefs.mode = b.getAttribute('data-m'); save(); track = null; fix = null;
        if (shot && frame !== shot.ref) return act(function () { return show(shot.ref); });
        return paint();
      }
      if (b.hasAttribute('data-k')) { var k = b.getAttribute('data-k'); prefs[k] = !prefs[k]; save(); return paint(); }
      var what = b.getAttribute('data-do');
      if (what === 'clear') {
        if (fix) { fix = null; return paint(); }         // só o ajuste
        marks = []; rect = null; track = null;
        if (shot && frame !== shot.ref) return act(function () { return show(shot.ref); });
        return paint();
      }
      if (what === 'monitor') {
        if (mon.on) return monClose();
        return act(monToggle);
      }
      act(what === 'grab' ? grab : what === 'remove' ? remove : function () { return doUse(what); });
    });
    // só onde a biblioteca nativa existe (Premiere no Mac)
    if (VE.nativeLib && node.fs.existsSync(VE.nativeLib())) u.page.querySelector('[data-do="monitor"]').hidden = false;
    u.r('cv').addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    u.r('scrub').addEventListener('input', function () { show(Number(this.value)).catch(function (e) { status(e.message, 'err'); }); });
    u.r('smooth').addEventListener('input', function () { prefs.smooth = Number(this.value); r('smoothText').textContent = prefs.smooth.toFixed(1) + ' s'; });
    u.r('smooth').addEventListener('change', save);
  }

  VE.tool({ id: 'track', label: 'Track', title: 'Track — Rastreia um ponto ou uma área do vídeo e usa o movimento', html: HTML, init: init, show: function () { paint(); } });
})();
