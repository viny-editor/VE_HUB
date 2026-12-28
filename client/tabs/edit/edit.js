/* Aba EDIT — ferramentas rápidas da timeline.
 * Usa a API do Premiere quando ela existe (efeitos, colocar clips) e os comandos do próprio menu do
 * Premiere quando não existe (aninhar, congelar quadro, texto, camada de ajuste nova).
 * Os nomes dos menus valem para o Premiere em português e em inglês.
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, fs = VE.node.fs, path = VE.node.path;
  var ui, r, busy = false, lastUndo = null, QUICK_DIR = '';

  // [rótulo, id, dica]
  var GROUPS = [
    ['NOVO', [
      ['COR SÓLIDA', 'solid', 'Escolha a cor: entra no playhead (5 s) na primeira track livre, no tamanho da sequência'],
      ['CAMADA DE AJUSTE', 'adjust', 'Por cima dos clips selecionados (ou 5 s no playhead), na primeira track livre'],
      ['TEXTO', 'text', 'Texto novo no playhead (Gráficos › Nova camada › Texto)'],
      ['COLAR IMAGEM', 'image', 'Imagem do clipboard (print, navegador) vira PNG na pasta do projeto e entra no playhead'],
      ['CONGELAR QUADRO', 'freeze', 'O quadro do playhead vira imagem de 2 s na track livre de cima (PNG fica em VE_IMAGENS)']
    ]],
    ['CLIPS', [
      ['ANINHAR', 'nest', 'Junta os clips selecionados numa sequência aninhada'],
      ['DESANINHAR', 'unnest', 'Traz de volta o conteúdo do aninhado selecionado, no mesmo lugar'],
      ['DUPLICAR', 'dup', 'Copia os clips selecionados para a track livre de cima, no mesmo tempo'],
      ['ENCAIXAR NO QUADRO', 'fit', 'O clip inteiro cabe no quadro (Clip › Video Options › Fit to frame)'],
      ['PREENCHER QUADRO', 'fill', 'O clip cobre o quadro todo, cortando as sobras (Fill frame)'],
      ['ESPELHAR', 'mirror', 'Efeito Inverter horizontalmente nos clips selecionados'],
      ['TRANSFORM', 'transform', 'Efeito Transformar nos clips selecionados (tem desfoque de movimento)']
    ]],
    ['COPIAR ESTILO', [
      ['COPIAR FX', 'copyfx', 'Guarda efeitos, Movimento, Opacidade e keyframes do clip selecionado'],
      ['COLAR FX', 'pastefx', 'Cola nos clips selecionados no tempo original'],
      ['COLAR AJUSTADO', 'pastefit', 'A animação estica/encolhe para o tamanho de cada clip'],
      ['COLAR NO FIM', 'pasteend', 'A animação fica no fim de cada clip (saídas)']
    ]]
  ];

  var ICONS = {
    solid: '<rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor"/>',
    adjust: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 18l5-5 3 3 3-3 4 4"/>',
    freeze: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M10 8v8M14 8v8"/>',
    nest: '<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    unnest: '<rect x="3" y="3" width="13" height="13" rx="2" stroke-dasharray="3 3"/><rect x="10" y="10" width="11" height="11" rx="2"/>',
    dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3M14 11v6M11 14h6"/>',
    fit: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 9l-2 3 2 3M16 9l2 3-2 3"/>',
    fill: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1" fill="currentColor" stroke="none"/>',
    mirror: '<path d="M12 3v18M9 7l-6 10h6zM15 7l6 10h-6z"/>',
    transform: '<path d="M7 7h10v10H7z"/><path d="M5 5h4v4H5zM15 5h4v4h-4zM5 15h4v4H5zM15 15h4v4h-4z" fill="currentColor"/>',
    copyfx: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/><path d="M11 17l6-6M11 12v-.01M17 17v-.01"/>',
    pastefx: '<path d="M9 5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 3h6v4H9z"/><path d="M9 16l6-6M9 11v-.01M15 16v-.01"/>',
    pastefit: '<path d="M9 5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 3h6v4H9z"/><path d="M8 14h8M10 11.5L8 14l2 2.5M14 11.5L16 14l-2 2.5"/>',
    pasteend: '<path d="M9 5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M9 3h6v4H9z"/><path d="M8 14h7M12 11l3 3-3 3M17 10v8"/>',
    undo: '<path d="M9 7L4 12l5 5M4 12h10a6 6 0 0 1 0 12" transform="translate(0 -3)"/>',
  };
  function svg(k) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS[k] + '</svg>';
  }
  var HTML =
    '<div class="dmsg"><p class="msg" data-r="msg"></p><span class="quick" data-r="quick"></span><button class="ib small" data-r="undo" title="Desfazer a última ferramenta" disabled></button></div>' +
    '<div class="dbar" data-r="bar"></div>';

  function status(m, k) { ui.status(m, k); }
  function setUndo(steps, seq, label, back, until, after) {
    lastUndo = steps > 0 || back ? { steps: steps, seq: seq, label: label, back: back, until: until, after: after } : null;
    r('undo').disabled = !lastUndo;
  }
  async function onUndo() {
    if (!lastUndo || busy) return;
    var u = lastUndo; setUndo(0); busy = true;
    try {
      VE.releaseFocus();
      if (!(await VE.undoNew(u))) for (var i = 0; i < u.steps; i++) { await VE.helper(['undo', '--seq=' + u.seq]); await VE.sleep(120); }
      if (u.back) await VE.undoBack(u.back);
      status('Desfeito: ' + u.label, 'ok');
    } catch (e) { status(e.message, 'err'); } finally { busy = false; }
  }

  async function seqName() {
    var s = await VE.jsx('vb_activeSeq()');
    if (!s) throw new Error('Abra uma sequência na timeline.');
    return s;
  }
  function menu(levels, dialogs, timeline) {
    VE.releaseFocus();
    return seqName().then(function (seq) {
      return VE.helper(['menu', '--path=' + JSON.stringify(levels), '--dialogs=' + (dialogs || 0),
        '--seq=' + seq, '--timeline=' + (timeline === false ? '0' : '1')]).then(function (out) { return { seq: seq, out: out }; });
    });
  }
  function must(res) { if (!res.ok) throw new Error(res.error); return res; }

  // ---------- cor sólida ----------
  var SWATCHES = ['#000000', '#ffffff', '#b3342a', '#ffd400', '#3ddc84', '#3b8bff', '#7c4dff', '#ff5fa2'];
  var pop = null;

  function hexOk(v) {
    v = String(v).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(v)) v = v.replace(/./g, '$&$&');
    return /^[0-9a-f]{6}$/i.test(v) ? '#' + v.toLowerCase() : null;
  }
  function toHsv(hex) {
    var n = parseInt(hex.slice(1), 16), R = (n >> 16) / 255, G = (n >> 8 & 255) / 255, B = (n & 255) / 255;
    var max = Math.max(R, G, B), d = max - Math.min(R, G, B), h = 0;
    if (d) h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
    return { h: h * 60, s: max ? d / max : 0, v: max };
  }
  function toHex(c) {
    return '#' + [5, 3, 1].map(function (n) {
      var k = (n + c.h / 60) % 6;
      return ('0' + Math.round(255 * (c.v - c.v * c.s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16)).slice(-2);
    }).join('');
  }

  function closeColor() { if (pop) { pop.remove(); pop = null; } }
  function openColor(btn) {
    if (pop) return closeColor();
    var saved = VE.loadJSON(path.join(quickDir(), 'cor.json'), null);
    var hex = (saved && hexOk(saved.hex)) || SWATCHES[0], hsv = toHsv(hex);
    pop = document.createElement('div');
    pop.id = 'colorpop';
    pop.innerHTML = '<div class="cp-sv"><i></i></div><input class="cp-hue" type="range" min="0" max="359">' +
      '<div class="cp-sw">' + SWATCHES.map(function (c) { return '<button data-c="' + c + '" style="background:' + c + '"></button>'; }).join('') + '</div>' +
      '<div class="cp-row"><span class="cp-now"></span><input class="field" type="text" maxlength="7" spellcheck="false"><button class="btn sm red">CRIAR</button></div>';
    document.body.appendChild(pop);
    var sv = pop.querySelector('.cp-sv'), dot = sv.firstChild, hue = pop.querySelector('.cp-hue'),
      input = pop.querySelector('.field'), now = pop.querySelector('.cp-now');
    function paint(typing) {
      sv.style.backgroundColor = 'hsl(' + hsv.h + ',100%,50%)';
      dot.style.left = hsv.s * 100 + '%';
      dot.style.top = (1 - hsv.v) * 100 + '%';
      hue.value = Math.round(hsv.h);
      now.style.background = hex;
      if (!typing) input.value = hex.toUpperCase();
    }
    function set(c, typing) { hex = c; hsv = toHsv(c); paint(typing); }
    function drag(e) {
      var b = sv.getBoundingClientRect();
      hsv.s = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width));
      hsv.v = 1 - Math.max(0, Math.min(1, (e.clientY - b.top) / b.height));
      hex = toHex(hsv); paint();
    }
    sv.addEventListener('mousedown', function (e) {
      e.preventDefault(); drag(e);
      function up() { document.removeEventListener('mousemove', drag); document.removeEventListener('mouseup', up); }
      document.addEventListener('mousemove', drag); document.addEventListener('mouseup', up);
    });
    hue.addEventListener('input', function () { hsv.h = Number(hue.value); hex = toHex(hsv); paint(); });
    input.addEventListener('input', function () { var c = hexOk(input.value); if (c) set(c, true); });
    input.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter') create();
      if (e.key === 'Escape') closeColor();
    });
    pop.querySelector('.cp-sw').addEventListener('click', function (e) { if (e.target.dataset.c) set(e.target.dataset.c); });
    function create() {
      closeColor();
      VE.saveJSON(path.join(quickDir(), 'cor.json'), { hex: hex });
      run(btn, function () { return placeSolid(hex); });
    }
    pop.querySelector('.btn').addEventListener('click', create);
    paint();
  }

  // PNG da cor no tamanho da sequência, importado em "VE Imagens"
  async function placeSolid(hex) {
    var seq = await seqName();
    var info = must(await VE.call('vq_seqInfo'));
    var pd = must(await VE.call('vt_projectDir'));
    var file = path.join(pd.dir, 'VE_IMAGENS', 'cor_' + hex.slice(1).toUpperCase() + '_' + info.w + 'x' + info.h + '.png');
    await VE.peek([file]);
    if (!fs.existsSync(file)) {
      var c = document.createElement('canvas');
      c.width = info.w; c.height = info.h;
      var g = c.getContext('2d');
      g.fillStyle = hex; g.fillRect(0, 0, c.width, c.height);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, c.toDataURL('image/png').split(',')[1], 'base64');
    }
    var res = must(await VE.call('vt_placeStill', file, 5));
    return { steps: nSteps(res, 2), seq: seq, msg: 'Cor ' + hex.toUpperCase() + ' em ' + res.track + ' (5 s)' };
  }

  // passos de Cmd+Z: o motor UXP conta os dele
  function nSteps(res, n) { return VE.UXP && res.steps !== undefined ? res.steps : n; }

  // ---------- ações ----------
  var ACTIONS = {
    adjust: async function () {
      var seq = await seqName();
      var res = await VE.call('vt_placeAdjustment');
      if (!res.ok && res.error === 'noitem') {
        status('Criando a camada de ajuste no projeto', 'work');
        await menu([['Arquivo', 'File'], ['Novo', 'New'], ['Camada de ajuste', 'Adjustment Layer']], 1, false);
        for (var i = 0; i < 20 && !(await VE.call('vt_hasAdjustment')).has; i++) await VE.sleep(150);
        res = await VE.call('vt_placeAdjustment');
      }
      must(res);
      return { steps: nSteps(res, 1), seq: seq, msg: 'Camada de ajuste em ' + res.track + ' (' + res.dur.toFixed(2) + ' s)' };
    },
    text: async function () {
      var m = await menu([['Gr[aá]ficos', 'Graphics'], ['Nova camada', 'New Layer'], ['Texto', 'Text']], 0);
      return { steps: 1, seq: m.seq, msg: 'Texto novo no playhead: digite no Monitor do programa' };
    },
    image: async function () {
      var seq = await seqName();
      var pd = must(await VE.call('vt_projectDir'));
      var file = path.join(pd.dir, 'VE_IMAGENS', 'imagem_' + stamp() + '.png');
      var img = JSON.parse(await VE.helper(['image', file]));
      var res = must(await VE.call('vh_placeAtPlayhead', file, ['VE Imagens'], 'image'));
      return { steps: nSteps(res, 1), seq: seq, msg: 'Imagem ' + img.w + '×' + img.h + ' em ' + res.track + ' · salva em ' + path.basename(pd.dir) + '/VE_IMAGENS' };
    },
    freeze: async function () {
      var seq = await seqName();
      var pd = must(await VE.call('vt_projectDir'));
      var file = path.join(pd.dir, 'VE_IMAGENS', 'congelado_' + stamp() + '.png');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      must(await VE.call('vt_exportFrame', file));
      for (var i = 0; i < 40; i++) { await VE.peek([file]); if (fs.existsSync(file)) break; await VE.sleep(150); }
      if (!fs.existsSync(file)) throw new Error('O Premiere não exportou o quadro.');
      await VE.sleep(300);
      var res = must(await VE.call('vt_placeStill', file, 2));
      return { steps: nSteps(res, 2), seq: seq, msg: 'Quadro congelado (2 s) em ' + res.track + ' · PNG em VE_IMAGENS' };
    },
    nest: async function () {
      if (VE.UXP) { var n = must(await VE.call('vt_nest')); return { steps: 0, seq: n.seq, msg: 'Aninhado em ' + n.name + '. Para voltar, Cmd+Z na timeline.' }; }
      var m = await menu([['Clipe?', 'Clip'], ['Aninhar', 'Nest']], 1);
      return { steps: 1, seq: m.seq, msg: 'Aninhado' };
    },
    unnest: async function () {
      var info = must(await VE.call('vt_unnestOpen'));
      await VE.sleep(400);
      var before = await VE.helper(['count']);
      VE.releaseFocus();
      await VE.helper(['copy', '--seq=' + info.inner]);
      var ok = false;
      for (var i = 0; i < 20 && !ok; i++) { await VE.sleep(100); ok = (await VE.helper(['count'])) !== before; }
      var back = must(await VE.call('vt_unnestBack', info));
      if (!ok) throw new Error('O Premiere não copiou o conteúdo do aninhado. O aninhado foi tirado: use Cmd+Z.');
      var dir = path.join(quickDir(), 'unnest');
      VE.node.fs.rmSync(dir, { recursive: true, force: true });
      await VE.helper(['save', dir]);
      var keys = await VE.jsx('vt_keys()');
      var o = info.kind === 'v' ? { v: info.track, a: 0 } : { v: 0, a: info.track };
      VE.releaseFocus();
      await VE.helper(['paste', dir, '--seq=' + back.seq, '--v=' + o.v, '--a=' + o.a]);
      await VE.sleep(500);
      var tr = await VE.call('vt_trimOutside', info.nestStart, info.nestEnd, keys);
      return { steps: VE.UXP ? 1 + nSteps(back, 0) + nSteps(tr, 0) : 2 + (tr.fixed || 0), seq: back.seq, msg: 'Desaninhado: ' + info.count + ' clip(s) de ' + info.inner };
    },
    dup: async function () {
      if (VE.UXP) { var d = must(await VE.call('vt_dup')); return { steps: 1, seq: d.seq, msg: 'Duplicado em ' + [d.v >= 0 ? 'V' + (d.v + 1) : '', d.a >= 0 ? 'A' + (d.a + 1) : ''].filter(Boolean).join(' + ') }; }
      var info = must(await VE.call('vt_dupInfo'));
      var before = await VE.helper(['count']);
      VE.releaseFocus();
      await VE.helper(['copy', '--seq=' + info.seq]);
      var ok = false;
      for (var i = 0; i < 20 && !ok; i++) { await VE.sleep(100); ok = (await VE.helper(['count'])) !== before; }
      if (!ok) throw new Error('O Premiere não copiou. Clique na timeline e tente de novo.');
      var dir = path.join(quickDir(), 'dup');
      VE.node.fs.rmSync(dir, { recursive: true, force: true });
      await VE.helper(['save', dir]);
      await VE.jsx('vb_setPlayhead(' + JSON.stringify(info.ticks) + ')');
      VE.releaseFocus();
      await VE.helper(['paste', dir, '--seq=' + info.seq, '--v=' + Math.max(0, info.v), '--a=' + Math.max(0, info.a)]);
      var where = [];
      if (info.v >= 0) where.push('V' + (info.v + 1));
      if (info.a >= 0) where.push('A' + (info.a + 1));
      return { steps: 1, seq: info.seq, msg: 'Duplicado em ' + where.join(' + ') };
    },
    fit: async function () {
      if (VE.UXP) return fitUXP(false);
      var m = await menu([['Clipe?', 'Clip'], ['Op[cç][oõ]es de v[ií]deo', 'Video Options'],
        ['Fit to frame', 'Ajustar ao quadro', 'Encaixar no quadro', 'Set to Frame Size']], 0);
      return { steps: 1, seq: m.seq, msg: 'Clip encaixado no quadro' };
    },
    fill: async function () {
      if (VE.UXP) return fitUXP(true);
      var m = await menu([['Clipe?', 'Clip'], ['Op[cç][oõ]es de v[ií]deo', 'Video Options'],
        ['Fill frame', 'Preencher( o)? quadro']], 0);
      return { steps: 1, seq: m.seq, msg: 'Clip preenchendo o quadro' };
    },
    mirror: async function () {
      var seq = await seqName();
      var res = must(await VE.call('vt_addEffect', ['Horizontal Flip', 'Inverter horizontal.*', 'Virar horizontal.*', 'Espelh.*horizontal.*']));
      return { steps: res.added ? 0 : nSteps(res, res.clips), back: res.added && { kind: 'fx', id: res.id, list: res.added }, seq: seq, msg: res.name + ' em ' + res.clips + ' clip(s)' };
    },
    transform: async function () {
      var seq = await seqName();
      var res = must(await VE.call('vt_addEffect', ['Transform', 'Transformar', 'Transforma[cç][aã]o']));
      return { steps: res.added ? 0 : nSteps(res, res.clips), back: res.added && { kind: 'fx', id: res.id, list: res.added }, seq: seq, msg: res.name + ' em ' + res.clips + ' clip(s)' };
    },
    copyfx: async function () {
      var info = JSON.parse(await VE.jsx('vb_selection()'));
      if (!info.ok) throw new Error(info.error);
      var pos = {};
      info.layout.forEach(function (p) { pos[p.s.toFixed(4) + '-' + p.e.toFixed(4)] = 1; });
      if (Object.keys(pos).length > 1) throw new Error('Selecione um clip só (o áudio linkado pode ir junto).');
      if (VE.UXP) {
        var cp = must(await VE.call('vf_capture'));
        if (cp.style) {
          var nm = cp.name.replace(/\.[a-z0-9]{2,4}$/i, '');
          VE.saveJSON(path.join(quickDir(), 'fx.json'), { name: nm, style: cp.style });
          showQuick();
          return { steps: 0, msg: 'Estilo copiado de ' + nm + '. Selecione outros clips e use COLAR.' };
        }
        VE.lastFxWhy = cp.why;
      }
      var before = await VE.helper(['count']);
      VE.releaseFocus();
      await VE.helper(['copy', '--seq=' + info.seq]);
      var ok = false;
      for (var i = 0; i < 20 && !ok; i++) { await VE.sleep(100); ok = (await VE.helper(['count'])) !== before; }
      if (!ok) throw new Error('O Premiere não copiou. Clique na timeline e tente de novo.');
      var dir = path.join(quickDir(), 'fx');
      VE.node.fs.rmSync(dir, { recursive: true, force: true });
      await VE.helper(['save', dir]);
      var name = info.items[0].name.replace(/\.[a-z0-9]{2,4}$/i, '');
      VE.saveJSON(path.join(quickDir(), 'fx.json'), { name: name });
      showQuick();
      return { steps: 0, msg: 'Estilo copiado de ' + name + '. Selecione outros clips e use COLAR.' };
    },
    pastefx: function () { return pasteQuick('start'); },
    pastefit: function () { return pasteQuick('fit'); },
    pasteend: function () { return pasteQuick('end'); }
  };

  async function fitUXP(fill) {
    var f = must(await VE.call('vt_fit', fill));
    return { steps: 0, back: { id: f.id, old: f.old }, seq: f.seq, msg: (fill ? 'Quadro preenchido em ' : 'Encaixado no quadro: ') + f.clips + ' clip(s)' + (f.skipped ? ' · ' + f.skipped + ' ficou como estava' : '') };
  }
  async function pasteStyle(q, anchor) {
    var p = must(await VE.call('vf_pasteStyle', q.style, anchor));
    return { steps: 0, back: { kind: 'style', id: p.id, added: p.added, old: p.old }, seq: p.seq, msg: 'Estilo de ' + q.name + ' em ' + p.clips + ' clip(s)' };
  }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + VE.pad(d.getMonth() + 1) + VE.pad(d.getDate()) + '_' + VE.pad(d.getHours()) + VE.pad(d.getMinutes()) + VE.pad(d.getSeconds());
  }
  function quickDir() {
    if (!QUICK_DIR) { QUICK_DIR = path.join(VE.dataDir('VE_HUB'), 'rapido'); fs.mkdirSync(QUICK_DIR, { recursive: true }); }
    return QUICK_DIR;
  }
  function quickInfo() { return DEMO ? { name: 'Zoom punch' } : VE.loadJSON(path.join(quickDir(), 'fx.json'), null); }
  function showQuick() { var q = quickInfo(); r('quick').textContent = q ? 'FX copiado: ' + q.name : ''; }

  function pasteQuick(anchor) {
    var q = quickInfo(), dir = path.join(quickDir(), 'fx');
    if (VE.UXP && q && q.style) return pasteStyle(q, anchor);
    if (!q || !fs.existsSync(path.join(dir, 'pasteboard.json'))) return Promise.reject(new Error('Use COPIAR FX num clip primeiro.'));
    if (!VE.applyFxDir) return Promise.reject(new Error('A aba BINDS não carregou.'));
    return VE.applyFxDir(dir, anchor, q.name);
  }

  function act(id, btn) {
    if (busy) return;
    if (id === 'solid') return openColor(btn);
    closeColor();
    return run(btn, ACTIONS[id]);
  }
  async function run(btn, action) {
    if (busy) return;
    if (DEMO) return status('Pré-visualização: abra dentro do Premiere.', 'err');
    busy = true;
    btn.classList.add('busy');
    status(btn.dataset.n, 'work');
    try {
      var was = VE.UXP ? await VE.jsx('vb_snapshot()') : '';
      var res = await action();
      if (res.steps || res.back) setUndo(res.steps, res.seq, btn.dataset.n, res.back, was, VE.UXP ? await VE.jsx('vb_snapshot()') : '');
      status(res.msg, 'ok');
    } catch (e) {
      var m = String(e.message || e);
      if (/1002|1719|1743|assistive|-25211/i.test(m)) m = 'Sem permissão de teclado. Ajustes do Sistema › Privacidade e Segurança › Acessibilidade › ative o Adobe Premiere Pro.';
      status(m, 'err');
    } finally { busy = false; btn.classList.remove('busy'); }
  }

  function init(u) {
    ui = u; r = u.r;
    var NAMES = {solid: 'Cor sólida', adjust: 'Camada de ajuste', text: 'Texto', image: 'Colar imagem', freeze: 'Congelar quadro', nest: 'Aninhar', unnest: 'Desaninhar', dup: 'Duplicar', fit: 'Encaixar no quadro', fill: 'Preencher quadro', mirror: 'Espelhar', transform: 'Transform', copyfx: 'Copiar efeitos', pastefx: 'Colar efeitos', pastefit: 'Colar ajustado ao tamanho', pasteend: 'Colar no fim do clip'};
    r('bar').innerHTML = GROUPS.map(function (g) {
      return g[1].map(function (b) {
        return '<button class="ib" data-a="' + b[1] + '" data-n="' + NAMES[b[1]] + '" title="' + VE.esc(NAMES[b[1]] + ' — ' + b[2]) + '">' + svg(b[1]) + '</button>';
      }).join('');
    }).join('<span class="sep"></span>') +
      '';
    r('undo').innerHTML = svg('undo');
    r('bar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]');
      if (b) act(b.dataset.a, b);
    });
    r('undo').addEventListener('click', onUndo);
    showQuick();
    document.addEventListener('mousedown', function (e) {
      if (pop && !pop.contains(e.target) && !e.target.closest('[data-a="solid"]')) closeColor();
    });
  }

  VE.dock({ init: init, html: HTML });
})();
