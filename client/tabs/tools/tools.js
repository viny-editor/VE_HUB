/* Aba TOOLS — batidas da música, bounce, textos animados, contador e legendas.
 * Parent e Track também moram aqui: cada um é um módulo próprio que se registra com VE.tool.
 * Textos e contador são modelos .mogrt (pasta mogrt/), editáveis no Premiere.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, path = VE.node.path, fs = VE.node.fs;
  var ui, r, prefs, PREFS_FILE, busy = false, lastBounce = null, beats = null, prevStart = 0;

  var COLORS = ['#ffffff', '#ffd400', '#3b8bff', '#b3342a', '#3ddc84'];
  var FONTS = ['Inter', 'Montserrat', 'Oswald', 'Bangers'];
  var STYLES = [['rise', 'Subir'], ['wpop', 'Pop por palavra'], ['pop', 'Pop out'], ['type', 'Máquina de escrever'], ['one', 'Uma por vez'], ['flicker', 'Flicker']];
  var BOUNCE = [['pop', 'Pop'], ['bounce', 'Quicar'], ['drop', 'Cair'], ['up', 'Subir'], ['side', 'De lado']];

  function chips(name, list) {
    return '<div class="cv-presets" data-r="' + name + '">' + list.map(function (x) { return '<button data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function range(name, label, min, max, step) {
    return '<div class="tl-row"><span>' + label + '</span><input type="range" data-r="' + name + '" min="' + min + '" max="' + max + '" step="' + step + '"><b data-r="' + name + 'v"></b></div>';
  }

  var HTML =
    '<div class="tl">' +
      '<div class="seg" data-r="sec">' +
        '<button data-s="beat" title="Batidas — Acha o ritmo da música e marca no próprio clip">Batidas</button>' +
        '<button data-s="bounce" title="Bounce — Entrada ou saída com salto no clip selecionado">Bounce</button>' +
        '<button data-s="text" title="Texto animado — Cria um texto com animação no playhead">Texto</button>' +
        '<button data-s="count" title="Contador — Números subindo ou descendo, com prefixo e sufixo">Contador</button>' +
        '<button data-s="cap" title="Legendas — Transcreve a voz do clip selecionado e cria a faixa de legendas">Legendas</button>' +
        '<button data-s="scale" title="Escala — Linha pontilhada com bordas e a medida, para dar noção de tamanho">Escala</button>' +
        VE.tools.map(function (t) { return '<button data-s="' + t.id + '" title="' + t.title + '">' + t.label + '</button>'; }).join('') +
      '</div>' +
      '<p class="msg" data-r="msg"></p>' +

      '<div class="tl-sec" data-sec="beat">' +
        '<div class="seg" data-r="every"><button data-v="1">Toda batida</button><button data-v="2">De 2 em 2</button><button data-v="4">De 4 em 4</button></div>' +
        '<div class="row2"><button class="btn red save" data-r="mark">Marcar batidas</button><button class="btn save" data-r="clear">Apagar marcas</button></div>' +
        '<p class="tl-hint">Selecione a música na timeline. As marcas vão no próprio clip e andam com ele. Apagar tira só as “VE beat” do clip selecionado.</p>' +
      '</div>' +

      '<div class="tl-sec" data-sec="bounce">' +
        chips('btype', BOUNCE) +
        '<div class="seg" data-r="edge"><button data-v="in">Na entrada</button><button data-v="out">Na saída</button></div>' +
        range('bdur', 'Duração', 0.2, 2, 0.05) +
        '<div class="row2"><button class="btn red save" data-r="bapply">Aplicar</button><button class="btn save" data-r="bundo" disabled>Tirar</button></div>' +
        '<p class="tl-hint">Vale para os clips de vídeo selecionados. Usa a escala ou a posição do Motion.</p>' +
      '</div>' +

      '<div class="tl-sec" data-sec="cap">' +
        '<div class="tl-row"><span>Idioma</span><select class="field" data-r="lang"><option value="auto">Detectar sozinho</option><option value="pt">Português</option><option value="en">Inglês</option><option value="es">Espanhol</option></select></div>' +
        range('cwords', 'Palavras', 1, 10, 1) +
        '<div class="tl-row"><label class="check" data-r="upper"><i></i>MAIÚSCULAS</label><label class="check" data-r="plain"><i></i>Sem pontuação</label></div>' +
        '<div class="row2"><button class="btn red save" data-r="caption">Criar legendas</button></div>' +
        '<p class="tl-hint">Selecione o clip com a voz. A transcrição roda no seu computador. Para mudar o visual, selecione as legendas e use Properties; salve como Track Style para repetir.</p>' +
      '</div>' +

      '<div class="tl-sec" data-sec="scale">' +
        '<div class="tl-row"><input class="field" data-r="stext" type="text" spellcheck="false" placeholder="2,5 METROS"></div>' +
        '<div class="tl-row"><select class="field" data-r="sfont"></select><span data-r="scolors"></span></div>' +
        range('sdur', 'Duração', 2, 10, 0.25) +
        '<div class="row2"><button class="btn red save" data-r="screate">Criar no playhead</button></div>' +
        '<p class="tl-hint">Em Properties: linha (tamanho, posição, rotação, traços e bordas) e texto (posição, tamanho e rotação), separados.</p>' +
      '</div>' +

      '<div class="tl-sec" data-sec="draw">' +
        '<canvas class="tl-prev" data-r="prev" width="640" height="360"></canvas>' +
        '<div class="tl-sec" data-r="textbox">' +
          '<div class="tl-row"><input class="field" data-r="text" type="text" spellcheck="false" placeholder="Escreva o texto…"></div>' +
          chips('style', STYLES) +
          '<div class="tl-row"><label class="check" data-r="caps"><i></i>MAIÚSCULAS</label></div>' +
        '</div>' +
        '<div class="tl-sec" data-r="countbox">' +
          '<div class="tl-row"><span>De</span><input class="field" data-r="from" type="text"><span>até</span><input class="field" data-r="to" type="text"></div>' +
          '<div class="tl-row"><span>Antes</span><input class="field" data-r="prefix" type="text" placeholder="$"><span>depois</span><input class="field" data-r="suffix" type="text" placeholder="k"></div>' +
          '<div class="tl-row"><select class="field" data-r="decimals"><option value="0">Sem casas</option><option value="1">1 casa</option><option value="2">2 casas</option></select>' +
            '<select class="field" data-r="sep"><option value=",">1,000</option><option value=".">1.000</option><option value="">1000</option></select></div>' +
        '</div>' +
        '<div class="tl-row"><select class="field" data-r="font"></select><span data-r="colors"></span></div>' +
        range('size', 'Tamanho', 0.05, 0.3, 0.005) +
        range('pos', 'Altura', 0.1, 0.9, 0.01) +
        range('dur', 'Duração', 1, 8, 0.25) +
        '<div class="tl-row"><label class="check" data-r="stroke"><i></i>Contorno</label><label class="check" data-r="shadow"><i></i>Sombra</label></div>' +
        '<p class="tl-hint">Depois de criado, mude texto, fonte, cor e tamanho em Properties. Esticar a camada mantém a entrada e a saída.</p>' +
        '<div class="row2"><button class="btn red save" data-r="create">Criar no playhead</button></div>' +
      '</div>' +
      // por último: os nomes (data-r) das ferramentas acima são achados primeiro
      VE.tools.map(function (t) { return '<div class="tl-sec" data-sec="' + t.id + '" hidden>' + t.html + '</div>'; }).join('') +
    '</div>';

  function status(m, k) { ui.status(m, k); }
  function save() { if (!DEMO) VE.saveJSON(PREFS_FILE, prefs); }
  function num(v, d) { var n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? d : n; }

  // ---------- batidas ----------
  function decode(file, a, len) {
    var ff = VE.ffmpeg();
    if (!ff) return Promise.reject(new Error('Preciso do ffmpeg (brew install ffmpeg).'));
    return new Promise(function (res, rej) {
      VE.node.cp.execFile(ff, ['-v', 'error', '-ss', String(a), '-t', String(len), '-i', file, '-vn', '-ac', '1', '-ar', '22050', '-f', 'f32le', '-'],
        { encoding: 'buffer', timeout: 300000, maxBuffer: 256 * 1024 * 1024 }, function (err, out) {
          if (err || !out.length) return rej(new Error('O ffmpeg não leu o áudio de ' + path.basename(file)));
          res(new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length - out.length % 4)));
        });
    });
  }

  async function mark() {
    var info = await VE.call('vc_info');
    if (!info.ok) throw new Error('Selecione a música na timeline.');
    var c = info.clips[0];
    status('Ouvindo a música', 'work');
    var found = VEBeats.detect(await decode(c.path, c.inPoint, (c.end - c.start) * c.speed), 22050);
    var list = VEBeats.every(found.beats, prefs.every)
      .map(function (b) { return c.inPoint + b.t; });   // tempo da mídia: a marca fica presa ao clip
    if (!list.length) throw new Error('Não achei um ritmo nesse trecho.');
    var res = await VE.call('vq_addBeats', list, c.inPoint, c.inPoint + (c.end - c.start) * c.speed);
    if (!res.ok) throw new Error(res.error);
    status(res.added + ' marcas no clip · ' + Math.round(found.bpm / c.speed) + ' BPM', 'ok');
  }

  async function clearMarks() {
    var res = await VE.call('vq_clearBeats');
    if (!res.ok) throw new Error(res.error);
    status(res.removed + ' marcas de batida apagadas do clip.', 'ok');
  }

  // ---------- bounce ----------
  // [quadro, escala, dx, dy] do começo (escondido) até o repouso
  function samples(type, frames) {
    var out = [];
    function bounce(u) {
      var n = 7.5625, d = 2.75;
      if (u < 1 / d) return n * u * u;
      if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75;
      if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375;
      return n * (u -= 2.625 / d) * u + 0.984375;
    }
    function back(u) { var c = 2.2; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); }
    for (var f = 0; f <= frames; f++) {
      var u = f / frames, s = 1, dx = 0, dy = 0;
      if (type === 'pop') s = back(u);
      else if (type === 'bounce') s = bounce(u);
      else if (type === 'drop') dy = -(1 - bounce(u));
      else if (type === 'up') dy = 1 - back(u);
      else dx = -(1 - back(u));
      out.push([f, Math.max(0, s), dx, dy]);
    }
    return out;
  }

  async function applyBounce() {
    var info = await VE.call('vq_seqInfo');
    if (!info.ok) throw new Error(info.error);
    var type = prefs.btype, frames = Math.max(4, Math.round(prefs.bdur * info.fps));
    var scale = type === 'pop' || type === 'bounce';
    var res = await VE.call('vq_bounce', samples(type, frames), scale ? 1 : 0, prefs.edge);
    if (!res.ok) throw new Error(res.error);
    lastBounce = res.clips;
    r('bundo').disabled = false;
    status('Bounce em ' + res.clips.length + ' clip(s)' + (res.skipped ? ' · ' + res.skipped + ' já tinha animação' : ''), 'ok');
  }

  async function undoBounce() {
    var res = await VE.call('vq_unbounce', lastBounce);
    if (!res.ok) throw new Error(res.error);
    lastBounce = null;
    r('bundo').disabled = true;
    status('Bounce tirado de ' + res.clips + ' clip(s).', 'ok');
  }

  // ---------- texto e contador ----------
  function options() {
    return {
      type: prefs.sec === 'count' ? 'count' : prefs.style,
      text: prefs.caps ? prefs.text.toLocaleUpperCase('pt-BR') : prefs.text,
      from: num(prefs.from, 0), to: num(prefs.to, 100), prefix: prefs.prefix, suffix: prefs.suffix,
      decimals: Number(prefs.decimals), sep: prefs.sep, font: prefs.font, color: prefs.color,
      size: Number(prefs.size), pos: Number(prefs.pos), dur: Number(prefs.dur), stroke: prefs.stroke, shadow: prefs.shadow
    };
  }

  // A prévia toca duas vezes quando algo muda (ou enquanto o mouse está em cima) e para com o texto inteiro
  // na tela: animar sem parar custava uns 20% de um núcleo com a aba aberta.
  var frameId = 0, loops = 0;
  function drawing() { return ui && !ui.page.hidden && (prefs.sec === 'text' || prefs.sec === 'count'); }
  function play() {
    prevStart = performance.now(); loops = 0;
    if (!frameId && drawing()) frameId = requestAnimationFrame(preview);
  }
  function preview(now) {
    frameId = 0;
    if (!drawing()) return;
    var o = options(), t = (now - prevStart) / 1000;
    if (t > o.dur + 0.5) {
      prevStart = now; t = 0;
      if (++loops >= 2 && !r('prev').matches(':hover')) return VEAnim.draw(r('prev'), o, Math.max(0, o.dur - 0.35));
    }
    VEAnim.draw(r('prev'), o, Math.max(0, Math.min(t, o.dur)));
    frameId = requestAnimationFrame(preview);
  }

  // o resultado é um modelo do Premiere: tudo continua editável em Properties
  var MODELS = { rise: 'VE Texto Subir', wpop: 'VE Texto Pop por palavra', pop: 'VE Texto Pop out',
    type: 'VE Texto Maquina de escrever', one: 'VE Texto Uma por vez', flicker: 'VE Texto Flicker', count: 'VE Contador' };
  var PSFONT = { Inter: 'Inter18pt-Black', Montserrat: 'Montserrat-Black', Oswald: 'Oswald-Bold', Bangers: 'Bangers-Regular' };

  function fields(o) {
    var rgb = [1, 3, 5].map(function (i) { return parseInt(o.color.substr(i, 2), 16); });
    var set = { 'Cor': { color: rgb }, 'Contorno': o.stroke ? 14 : 0, 'Sombra': !!o.shadow,
      'Tamanho': Math.min(100, Math.round(o.size / 0.11 * 50)) };
    if (o.type === 'count') {
      var num = function (n) { return o.sep === '.' ? String(n).replace('.', ',') : String(n); };
      set['De'] = { text: num(o.from) }; set['Até'] = { text: num(o.to) }; set['Casas decimais'] = o.decimals;
      set['Separador de milhar'] = !!o.sep; set['Formato 1.000,00'] = o.sep === '.';
      set['Antes do número'] = { text: o.prefix || ' ' };
      set['Depois do número'] = { text: o.suffix || ' ' };
      set['Fonte (o texto aqui não muda)'] = { font: PSFONT[o.font] };
    } else set['Texto'] = { text: o.text, font: PSFONT[o.font] };
    return set;
  }

  async function create() {
    var o = options();
    if (o.type !== 'count' && !o.text.trim()) throw new Error('Escreva o texto.');
    var set = fields(o);
    var info = await VE.call('vq_seqInfo');
    if (!info.ok) throw new Error(info.error);
    set['Posição'] = [0.5, o.pos];
    var file = path.join(VE.EXT_DIR, 'mogrt', MODELS[o.type] + '.mogrt');
    status('Colocando na timeline', 'work');
    var res = await VE.call('vq_addMogrt', file, o.dur, set);
    if (!res.ok) throw new Error(res.error);
    status('Criado em ' + res.track + ' · edite em Properties' + (res.missing ? ' · sem ajustar: ' + res.missing : ''), res.missing ? 'err' : 'ok');
  }

  // ---------- escala ----------
  async function createScale() {
    if (!prefs.stext.trim()) throw new Error('Escreva a medida.');
    var rgb = [1, 3, 5].map(function (i) { return parseInt(prefs.color.substr(i, 2), 16); });
    status('Colocando na timeline', 'work');
    var res = await VE.call('vq_addMogrt', path.join(VE.EXT_DIR, 'mogrt', 'VE Escala.mogrt'), Number(prefs.sdur),
      { 'Texto': { text: prefs.stext, font: PSFONT[prefs.sfont] }, 'Cor': { color: rgb } });
    if (!res.ok) throw new Error(res.error);
    status('Criado em ' + res.track + ' · edite em Properties' + (res.missing ? ' · sem ajustar: ' + res.missing : ''), res.missing ? 'err' : 'ok');
  }

  // ---------- legendas ----------
  function run(cmd, args, env) {
    return new Promise(function (res, rej) {
      VE.node.cp.execFile(cmd, args, { env: env, timeout: 1800000, maxBuffer: 64 * 1024 * 1024 }, function (err, out, stderr) {
        if (err) return rej(new Error(String(stderr || err.message).trim().split('\n').pop().slice(0, 160)));
        res(out);
      });
    });
  }

  // o Python com mlx-whisper: o do captions.json ou um venv na pasta de dados do plugin
  function engine() {
    var dir = VE.dataDir('VE_HUB');
    var list = [VE.loadJSON(path.join(dir, 'captions.json'), {}).python,
      VE.WIN ? path.join(dir, 'whisper', 'Scripts', 'python.exe') : path.join(dir, 'whisper', 'bin', 'python')];
    for (var i = 0; i < list.length; i++) if (list[i] && fs.existsSync(list[i])) return list[i];
    throw new Error('Falta o motor de transcrição (veja “Legendas” no README).');
  }

  async function caption() {
    var py = engine(), ff = VE.ffmpeg();
    if (!ff) throw new Error('Preciso do ffmpeg.');
    var info = await VE.call('vc_info');
    if (!info.ok) throw new Error(info.error);
    var proj = await VE.call('vt_projectDir');
    if (!proj.ok) throw new Error('Salve o projeto primeiro (o SRT vai para a pasta dele).');
    var c = info.clips[0], speed = c.speed || 1;
    var tmp = fs.mkdtempSync(path.join(VE.node.os.tmpdir(), 've_cap_'));
    var wav = path.join(tmp, 'voz.wav'), json = path.join(tmp, 'palavras.json');
    try {
      status('Separando o áudio', 'work');
      await run(ff, ['-v', 'error', '-ss', String(c.inPoint), '-t', String((c.end - c.start) * speed), '-i', c.path, '-vn', '-ac', '1', '-ar', '16000', wav], process.env);
      status('Transcrevendo', 'work');
      var env = VE.toolEnv({ HF_HUB_OFFLINE: '1', PYTHONIOENCODING: 'utf-8' });
      await run(py, [path.join(VE.EXT_DIR, 'helper', 'transcrever.py'), wav, json, prefs.lang], env);
      var words = JSON.parse(fs.readFileSync(json, 'utf8')).words;
      var cues = VECaptions.group(words, { max: Number(prefs.cwords), upper: prefs.upper, plain: prefs.plain, speed: speed });
      if (!cues.length) throw new Error('Não ouvi nenhuma fala nesse trecho.');
      var dir = path.join(proj.dir, 'VE_LEGENDAS');
      fs.mkdirSync(dir, { recursive: true });
      var file = path.join(dir, path.basename(c.path).replace(/\.[^.]+$/, '') + '_' + Date.now().toString(36) + '.srt');
      fs.writeFileSync(file, VECaptions.srt(cues), 'utf8');
      status('Criando a faixa', 'work');
      var res = await VE.call('vq_addCaptions', file, c.start);
      if (!res.ok) throw new Error(res.error);
      status(cues.length + ' legendas na timeline.', 'ok');
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    }
  }

  // ---------- interface ----------
  function guard(fn) {
    return async function () {
      if (busy) return;
      if (DEMO) return status('Feito (demo)', 'ok');
      busy = true;
      try { await fn(); } catch (e) { status(e.message, 'err'); } finally { busy = false; VE.releaseFocus(); }
    };
  }

  function section(id) { return ui.page.querySelector('[data-sec="' + id + '"]'); }
  // a ferramenta registrada que está aberta (Parent, Track), se for o caso
  function guest() { return VE.tools.filter(function (t) { return t.id === prefs.sec; })[0]; }
  function showGuest() {
    var t = guest();
    if (!t) return;
    if (!t._ui) {
      t._ui = VE.makeUI(t, section(t.id), null);
      try { t.init(t._ui); } catch (e) { t._ui.status(String(e.message || e), 'err'); console.error(e); }
    }
    if (t.show) t.show(t._ui);
  }

  function sync() {
    function on(name, val) {
      var b = r(name).querySelectorAll('button');
      for (var i = 0; i < b.length; i++) {
        var match = (b[i].dataset.v || b[i].dataset.s) === String(val);
        b[i].classList.toggle(r(name).classList.contains('seg') ? 'active' : 'on', match);
      }
    }
    on('sec', prefs.sec); on('every', prefs.every); on('btype', prefs.btype); on('edge', prefs.edge); on('style', prefs.style);
    var canvas = prefs.sec === 'text' || prefs.sec === 'count';
    VE.tools.forEach(function (t) { section(t.id).hidden = prefs.sec !== t.id; });
    r('msg').hidden = !!guest();                 // elas têm a própria linha de mensagem
    ui.page.querySelector('[data-sec="beat"]').hidden = prefs.sec !== 'beat';
    ui.page.querySelector('[data-sec="bounce"]').hidden = prefs.sec !== 'bounce';
    ui.page.querySelector('[data-sec="draw"]').hidden = !canvas;
    ui.page.querySelector('[data-sec="scale"]').hidden = prefs.sec !== 'scale';
    r('sdur').value = prefs.sdur;
    r('sdurv').textContent = Number(prefs.sdur).toFixed(2) + ' s';
    var ssw = r('scolors').querySelectorAll('.sw');
    for (var n = 0; n < ssw.length; n++) ssw[n].classList.toggle('on', ssw[n].dataset.c === prefs.color);
    ui.page.querySelector('[data-sec="cap"]').hidden = prefs.sec !== 'cap';
    r('cwords').value = prefs.cwords;
    r('cwordsv').textContent = prefs.cwords;
    r('textbox').hidden = prefs.sec !== 'text';
    r('countbox').hidden = prefs.sec !== 'count';
    ['bdur', 'size', 'pos', 'dur'].forEach(function (k) {
      r(k).value = prefs[k];
      r(k + 'v').textContent = k === 'size' || k === 'pos' ? Math.round(prefs[k] * 100) + '%' : Number(prefs[k]).toFixed(2) + ' s';
    });
    ['stroke', 'shadow', 'upper', 'plain', 'caps'].forEach(function (k) { r(k).classList.toggle('on', !!prefs[k]); });
    var sw = r('colors').querySelectorAll('.sw');
    for (var i = 0; i < sw.length; i++) sw[i].classList.toggle('on', sw[i].dataset.c === prefs.color);
    play();
  }

  function init(u) {
    ui = u; r = u.r;
    PREFS_FILE = DEMO ? '' : path.join(VE.dataDir('VE_HUB'), 'tools.json');
    prefs = Object.assign({ sec: 'beat', every: 1, btype: 'pop', edge: 'in', bdur: 0.6, style: 'rise', text: VE.t('SEU TEXTO AQUI'),
      from: '0', to: '1000', prefix: '$', suffix: '', decimals: '0', sep: ',', font: 'Inter', color: '#ffffff',
      size: 0.11, pos: 0.5, dur: 3, stroke: true, shadow: true, lang: 'auto', stext: VE.t('2,5 METROS'), sfont: 'Bangers', sdur: 5, cwords: 4, upper: false, plain: false, caps: false }, DEMO ? {} : VE.loadJSON(PREFS_FILE, {}));

    if (!section(prefs.sec) && prefs.sec !== 'text' && prefs.sec !== 'count') prefs.sec = 'beat';      // o Track, por exemplo, não existe no Windows
    if (FONTS.indexOf(prefs.font) < 0) prefs.font = FONTS[0];
    if (prefs.color === '#ff3d4f') prefs.color = '#b3342a';
    r('font').innerHTML = FONTS.map(function (f) { return '<option>' + f + '</option>'; }).join('');
    r('sfont').innerHTML = r('font').innerHTML;
    r('scolors').innerHTML = COLORS.map(function (c) { return '<button class="sw" data-c="' + c + '" style="background:' + c + '"></button> '; }).join('');
    r('colors').innerHTML = COLORS.map(function (c) { return '<button class="sw" data-c="' + c + '" style="background:' + c + '"></button> '; }).join('');
    ['text', 'from', 'to', 'prefix', 'suffix', 'decimals', 'sep', 'font', 'lang', 'stext', 'sfont'].forEach(function (k) {
      r(k).value = prefs[k];
      r(k).addEventListener('input', function () { prefs[k] = this.value; play(); save(); });
    });
    ['bdur', 'size', 'pos', 'dur', 'cwords', 'sdur'].forEach(function (k) {
      r(k).addEventListener('input', function () { prefs[k] = Number(this.value); sync(); save(); });
    });
    ['sec', 'every', 'btype', 'edge', 'style'].forEach(function (k) {
      r(k).addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        var v = b.dataset.v || b.dataset.s;
        prefs[k] = k === 'every' ? Number(v) : v;
        status('');
        save(); sync(); VE.releaseFocus();
        if (k === 'sec') showGuest();
      });
    });
    r('colors').addEventListener('click', function (e) {
      var b = e.target.closest('.sw'); if (!b) return;
      prefs.color = b.dataset.c; save(); sync(); VE.releaseFocus();
    });
    r('scolors').addEventListener('click', function (e) {
      var b = e.target.closest('.sw'); if (!b) return;
      prefs.color = b.dataset.c; save(); sync(); VE.releaseFocus();
    });
    ['stroke', 'shadow', 'upper', 'plain', 'caps'].forEach(function (k) {
      r(k).addEventListener('click', function () { prefs[k] = !prefs[k]; save(); sync(); });
    });
    r('mark').addEventListener('click', guard(mark));
    r('clear').addEventListener('click', guard(clearMarks));
    r('bapply').addEventListener('click', guard(applyBounce));
    r('bundo').addEventListener('click', guard(undoBounce));
    r('create').addEventListener('click', guard(create));
    r('caption').addEventListener('click', guard(caption));
    r('screate').addEventListener('click', guard(createScale));
    r('prev').addEventListener('mouseenter', play);
    sync();
  }

  VE.tab({ id: 'tools', label: 'TOOLS', html: HTML, init: init, show: function () { play(); showGuest(); } });
})();
