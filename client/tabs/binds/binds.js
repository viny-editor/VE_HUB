/* Aba BINDS — clipes e efeitos salvos da timeline, com tecla de atalho.
 *
 * Tipos de bind (library.json):
 *   clip   { kind:'clip', ... }   clipe(s) com efeitos: cola no playhead, nas tracks de origem
 *                                 (ou onde for solto, arrastando para a timeline). smart: até o próximo corte
 *   fx     { kind:'fx', anchor }  só os ATRIBUTOS de um clip (efeitos, Movimento, Opacidade, Volume,
 *                                 keyframes): aplica nos clips selecionados. anchor: start | end | fit
 *   native { kind:'native', fxName, audio }  efeito do próprio Premiere, pelo nome
 *   combo  { kind:'combo', fx, clip }        efeito nos selecionados + clipe no playhead (ids)
 * Todos: { id, name, folder, key:{code,mods,label}, uses, created }
 * Os binds ficam em ~/Library/Application Support/VE_BINDS (os mesmos do plugin VE_BINDS).
 */
(function () {
  'use strict';
  var DEMO = VE.DEMO, fs = VE.node.fs, path = VE.node.path;
  var DATA_DIR, CLIPS_DIR, LIB_FILE, PREFS_FILE, HELPER, KEYS_BIN;
  var ui, r, lib, prefs, busy = false;
  var openId = null;     // bind com o menu ⋯ aberto
  var lastUndo = null;   // { steps, seq, label }

  var HTML =
    '<div class="panel tool">' +
      '<div class="toolrow">' +
        '<button class="btn red save" data-r="saveClip" title="Salvar o clipe selecionado (cola de volta no playhead)">+ Clipe</button>' +
        '<button class="btn save fxsave" data-r="saveFx" title="Salvar só os efeitos/animação do clip selecionado (aplica em outros clips)">+ Efeito</button>' +
        '<button class="btn icon" data-r="find" title="Busca rápida (⌘K): binds e efeitos do Premiere">⌕</button>' +
        '<div class="seg mode" data-r="mode" title="Modo de colagem dos clipes">' +
          '<button data-mode="overwrite" class="active" title="Cola por cima (Cmd+V)">Sobrescrever</button>' +
          '<button data-mode="insert" title="Empurra a timeline (Shift+Cmd+V)">Inserir</button>' +
        '</div>' +
      '</div>' +
      '<div class="msgrow"><p class="msg" data-r="msg">Selecione um clipe na timeline e salve.</p>' +
        '<button class="undo" data-r="undo" hidden title="Desfazer o último bind usado">DESFAZER</button></div>' +
    '</div>' +
    '<div class="panel binds-panel">' +
      '<div class="panel-bar"><span>Meus binds</span><span class="deco" data-r="shown"></span>' +
        '<span class="deco link" data-r="dbmenuBtn" title="Exportar, importar, ordem, tecla da busca">⋯ Menu</span></div>' +
      '<div class="dbmenu" data-r="dbmenu" hidden>' +
        '<button data-db="export">EXPORTAR PASTA ABERTA</button>' +
        '<button data-db="import">IMPORTAR BINDS</button>' +
        '<button data-db="sort"></button>' +
        '<button data-db="palkey"></button>' +
      '</div>' +
      '<div class="list-head">' +
        '<div class="seg tabs" data-r="tabs">' +
          '<button data-tab="all" class="active">TODAS <b></b></button>' +
          '<button data-tab="video">VÍDEO <b></b></button>' +
          '<button data-tab="audio">ÁUDIO <b></b></button>' +
          '<button data-tab="fx">EFEITO <b></b></button>' +
        '</div>' +
        '<input class="field sm" data-r="q" type="text" placeholder="Buscar…" autocomplete="off" spellcheck="false">' +
      '</div>' +
      '<div class="chips" data-r="folders"></div>' +
      '<div class="list-scroll" data-r="listScroll">' +
        '<ul class="binds" data-r="list"></ul>' +
        '<div class="empty" data-r="empty">Nenhum bind salvo ainda.</div>' +
      '</div>' +
    '</div>' +
    // busca rápida
    '<div class="overlay" data-r="pal" hidden>' +
      '<div class="panel pal">' +
        '<div class="panel-bar"><span>Busca rápida</span><span class="deco link" data-r="palClose">ESC ×</span></div>' +
        '<input class="field sm" data-r="palIn" type="text" placeholder="bind, efeito do Premiere ou zoom (ex.: 130)" autocomplete="off" spellcheck="false">' +
        '<ul class="pal-list" data-r="palList"></ul>' +
        '<div class="pal-foot">↑↓ ESCOLHE · ENTER USA · ⌘ENTER VIRA BIND · ESC FECHA</div>' +
      '</div>' +
    '</div>' +
    // tecla
    '<div class="overlay" data-r="keyBox" hidden>' +
      '<div class="panel keypanel">' +
        '<div class="panel-bar"><span>Tecla de atalho</span><span class="deco link" data-r="keyClose">ESC ×</span></div>' +
        '<div class="panel-body">' +
          '<p class="label" data-r="keyName"></p>' +
          '<div class="keycap" tabindex="0" data-r="keyCap">APERTE A TECLA</div>' +
          '<p class="hint" data-r="keyHint">F1–F20, teclado numérico ou combinação com ⌘ / ⌃ / ⌥. As teclas só funcionam com o Premiere na frente.</p>' +
          '<div class="row"><button class="btn sm" data-r="keyRemove">TIRAR A TECLA</button><button class="btn sm" data-r="keyCancel">CANCELAR</button></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    // escolher par do combo
    '<div class="overlay" data-r="pick" hidden>' +
      '<div class="panel pal">' +
        '<div class="panel-bar"><span data-r="pickTitle">JUNTAR</span><span class="deco link" data-r="pickClose">ESC ×</span></div>' +
        '<ul class="pal-list" data-r="pickList"></ul>' +
      '</div>' +
    '</div>';

  // ---------- utilidades ----------
  function persist() { VE.saveJSON(LIB_FILE, lib); ui.badge(VE.pad(lib.length)); }
  function savePrefs() { VE.saveJSON(PREFS_FILE, prefs); }
  function status(msg, kind) { ui.status(kind === 'err' ? friendly(msg) : msg, kind); }
  function setBusy(b) { busy = b; ui.page.classList.toggle('busy', b); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {} }
  function copyDir(src, dst) { VE.copyDir(src, dst); }
  function byId(id) { return lib.filter(function (c) { return c.id === id; })[0] || null; }
  function kindOfBind(c) { return c.kind || 'clip'; }
  function fmtDur(sec) {
    if (!(sec >= 0)) return '--';
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return VE.pad(m) + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  }
  function tagOf(c) {
    var k = kindOfBind(c);
    if (k === 'fx') return { t: 'FX', cls: 'fx' };
    if (k === 'native') return { t: 'PR', cls: 'pr' };
    if (k === 'combo') return { t: 'CMB', cls: 'cb' };
    if (c.hasAudio && c.hasVideo) return { t: 'A+V', cls: 'av' };
    if (c.hasAudio) return { t: 'AUD', cls: 'a' };
    return { t: 'VID', cls: 'v' };
  }

  // mensagens de erro em português de gente
  var FRIENDLY = [
    [/1002|1719|1743|not allowed|assistive|não tem permissão|-25211/i,
      VE.WIN ? 'O Windows bloqueou o teclado. Abra o Premiere sem ser como administrador.'
        : 'Sem permissão de teclado. Ajustes do Sistema › Privacidade e Segurança › Acessibilidade › ative o Adobe Premiere Pro.'],
    [/EvalScript error|Sem resposta do Premiere/i, 'O Premiere não respondeu. Tente de novo (ou dê duplo clique na versão para recarregar).'],
    [/ETIMEDOUT|timed out|killed/i, 'O Premiere demorou demais para responder. Tente de novo.'],
    [/ENOENT/i, 'Arquivo não encontrado. O bind pode ter sido apagado ou o disco desconectado.']
  ];
  function friendly(msg) {
    msg = String(msg || 'Erro desconhecido.');
    for (var i = 0; i < FRIENDLY.length; i++) if (FRIENDLY[i][0].test(msg)) return FRIENDLY[i][1];
    return msg;
  }

  function helper(args) { return VE.helper(args); }

  // back: o que desfazer pela API (escalas antigas de um zoom ou efeitos aplicados direto)
  function setUndo(steps, seq, label, until, back) {
    var u = lastUndo = steps > 0 || back ? { steps: steps, seq: seq, label: label, until: until, back: back } : null;
    if (VE.UXP && u && until) VE.jsx('vb_snapshot()').then(function (s) { u.after = s; });
    r('undo').hidden = !lastUndo;
  }
  async function onUndo() {
    if (!lastUndo || busy) return;
    var u = lastUndo;
    setUndo(0);
    setBusy(true);
    try {
      VE.releaseFocus();
      var gone = await VE.undoNew(u);
      for (var i = 0; i < u.steps && !gone; i++) {
        await helper(['undo', '--seq=' + u.seq]);
        await VE.sleep(120);
        // modo direto gera um número variável de passos: desfaz até a timeline voltar ao que era
        if (u.until && (await VE.jsx('vb_snapshot()')) === u.until) break;
      }
      if (u.back) await VE.undoBack(u.back);
      status('Desfeito: ' + u.label, 'ok');
    } catch (e) { status(e.message, 'err'); } finally { setBusy(false); }
  }

  function bump(c) { c.uses = (c.uses || 0) + 1; c.lastUsed = Date.now(); persist(); }

  // ---------- salvar ----------
  async function onSave(kind) {
    if (busy) return;
    if (DEMO) return status('Pré-visualização: abra dentro do Premiere.', 'err');
    setBusy(true);
    try {
      status('Lendo seleção', 'work');
      var info = JSON.parse(await VE.jsx('vb_selection()'));
      if (!info.ok) throw new Error(info.error);
      if (kind === 'fx') {
        var pos = {};
        info.layout.forEach(function (p) { pos[p.s.toFixed(4) + '-' + p.e.toFixed(4)] = 1; });
        if (Object.keys(pos).length > 1) throw new Error('Para salvar um EFEITO selecione um clip só (o áudio linkado pode ir junto).');
      }

      // clip simples (sem efeitos/keyframes): guarda só os dados, sem área de transferência
      if (kind === 'clip') {
        var cap = await VE.call('vd_capture', null);
        if (!cap.ok) throw new Error(cap.error);
        if (cap.direct) {
          var dn = await VE.askName('Salvar clipe', info.items[0].name.replace(/\.[a-z0-9]{2,4}$/i, ''),
            info.items.length + (info.items.length > 1 ? ' itens · ' : ' item · ') + fmtDur(info.duration) + ' · instantâneo');
          if (dn === null) return status('Cancelado.');
          addBind({ id: uid(), kind: 'clip', name: dn || info.items[0].name, direct: cap.direct, origin: cap.origin,
            count: info.items.length, duration: info.duration, layout: info.layout,
            hasAudio: info.items.some(function (x) { return x.media === 'Audio'; }),
            hasVideo: info.items.some(function (x) { return x.media !== 'Audio'; }),
            sources: info.items.map(function (x) { return x.path; }).filter(Boolean) });
          return status('Salvo: ' + (dn || info.items[0].name), 'ok');
        }
      }

      status('Copiando da timeline', 'work');
      var before = await helper(['count']);
      VE.releaseFocus();
      await helper(['copy', '--seq=' + info.seq]);
      var changed = false;
      for (var i = 0; i < 20; i++) {
        await VE.sleep(100);
        if ((await helper(['count'])) !== before) { changed = true; break; }
      }
      if (!changed) throw new Error('O Premiere não copiou. Clique na timeline, aperte ' + (VE.WIN ? 'Ctrl+C' : 'Cmd+C') + ' e salve de novo.');
      await VE.sleep(150);

      var id = uid();
      var dir = path.join(CLIPS_DIR, id);
      var snap = JSON.parse(await helper(['save', dir]));
      if (!snap.items) throw new Error('Clipboard vazio.');

      var defName = info.items[0].name.replace(/\.[a-z0-9]{2,4}$/i, '');
      var name = await VE.askName(kind === 'fx' ? 'Salvar efeito' : 'Salvar clipe', defName,
        (kind === 'fx' ? 'EFEITO · aplica nos clips selecionados · ' : VE.pad(info.items.length) + ' ITEM(S) · ') +
        fmtDur(info.duration) + ' · ' + info.seq);
      if (name === null) { rmrf(dir); status('Cancelado.'); return; }

      var item = {
        id: id,
        kind: kind,
        name: name || defName,
        folder: prefs.folder || '',
        count: info.items.length,
        duration: info.duration,
        hasAudio: info.items.some(function (x) { return x.media === 'Audio'; }),
        hasVideo: info.items.some(function (x) { return x.media !== 'Audio'; }),
        sources: info.items.map(function (x) { return x.path; }).filter(Boolean),
        layout: info.layout,
        origin: info.origin,
        created: new Date().toISOString(),
        uses: 0
      };
      if (kind === 'fx') item.anchor = 'start';
      lib.unshift(item);
      persist();
      render();
      status((kind === 'fx' ? 'Efeito salvo: ' : 'Salvo: ') + item.name + ' · no ⋯ dá para pôr uma tecla', 'ok');
    } catch (e) {
      status(e.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  function addBind(item) {
    item.folder = prefs.folder || '';
    item.created = new Date().toISOString();
    item.uses = 0;
    lib.unshift(item);
    persist();
    render();
  }

  // ---------- usar ----------
  function rowOf(c) { return r('list').querySelector('.bind[data-id="' + c.id + '"]'); }

  // byKey: veio de um atalho, com o olho no Premiere → o erro também aparece flutuando sobre ele
  function toast(m) { sendKeys('TOAST ' + Buffer.from(VE.t(m), 'utf8').toString('base64')); }
  VE.toast = toast;
  async function run(c, at, byKey) {
    if (busy) { if (byKey) toast('Calma: ainda estou aplicando o anterior.'); return; }
    var li = rowOf(c);
    if (li) { li.classList.add('flash'); setTimeout(function () { li.classList.remove('flash'); }, 300); }
    if (DEMO) return status('Usado: ' + c.name + ' (demo)', 'ok');
    var k = kindOfBind(c);
    setBusy(true);
    if (li) li.classList.add('busy');
    try {
      var res;
      if (k === 'fx') res = await applyFx(c);
      else if (k === 'native') res = await applyNative(c.fxName, c.audio);
      else if (k === 'combo') res = await runCombo(c);
      else res = await pasteClip(c, at);
      bump(c);
      setUndo(res.steps, res.seq, c.name, res.until, res.back);
      status(res.msg, res.warn ? 'err' : 'ok');
      if (byKey && res.warn) toast(c.name + ': ' + res.msg);
    } catch (e) {
      status(e.message, 'err');
      if (byKey) toast(c.name + ': ' + e.message);
    } finally {
      if (li && li.isConnected) li.classList.remove('busy');
      var again = rowOf(c);
      if (again) again.classList.remove('busy');
      setBusy(false);
    }
  }

  // clipe no playhead. at (opcional): {ticks, v, a} — ponto e tracks escolhidos ao arrastar
  async function pasteClip(clip, at) {
    var seq = await VE.jsx('vb_activeSeq()');
    if (!seq) throw new Error('Abra uma sequência na timeline.');
    if (at) await VE.jsx('vb_setPlayhead(' + JSON.stringify(at.ticks) + ')');
    var dir = path.join(CLIPS_DIR, clip.id);
    if (!clip.direct && !fs.existsSync(path.join(dir, 'pasteboard.json'))) throw new Error('Arquivos deste bind sumiram.');
    var lay = layoutOf(clip), topV = 0, topA = 0;
    // cola na próxima track livre no trecho do playhead; ao arrastar, a track solta vale
    var o = await VE.call('vb_freeBase', lay, clip.duration || 0);
    if (!o.ok) throw new Error(o.error);
    if (at && at.kind === 'v') o.v = at.v;
    if (at && at.kind === 'a') o.a = at.a;
    lay.forEach(function (p) { if (p.kind === 'v') topV = Math.max(topV, p.track); else topA = Math.max(topA, p.track); });
    await VE.jsx('vb_ensureForPaste(' + JSON.stringify({
      v: o.v >= 0 ? o.v + topV + 1 : 0, a: o.a >= 0 ? o.a + topA + 1 : 0 }) + ')');
    if (clip.direct) return placeDirect(clip, o, seq);
    var before = await VE.jsx('vb_clipCount()');
    var sig = await VE.jsx('vb_snapshot()');
    VE.releaseFocus();
    var args = ['paste', dir, '--seq=' + seq, '--v=' + Math.max(0, o.v), '--a=' + Math.max(0, o.a)];
    if (prefs.insert) args.push('insert');
    var pasted = false;
    await helper(args);
    // o Premiere cola de forma assíncrona: espera os clipes aparecerem
    for (var i = 0; i < 380 && !pasted; i++) {
      await VE.sleep(20);
      pasted = (await VE.jsx('vb_clipCount()')) !== before;
    }
    if (!pasted) throw new Error('O Premiere não colou (tempo esgotado). Tente de novo.');
    // na próxima vez este bind vai direto pela API, se os clips permitirem
    try {
      var list = await VE.call('vb_newList', sig);
      if (list.length && !clip.smart) {
        var up = await VE.call('vd_capture', list);
        if (up.ok && up.direct) { clip.direct = up.direct; persist(); }
      }
    } catch (e) {}
    var where = [];
    if (o.v >= 0) where.push('V' + (o.v + 1));
    if (o.a >= 0) where.push('A' + (o.a + 1));
    var msg = 'Colado' + (where.length ? ' em ' + where.join(' + ') : ' no playhead') + ': ' + clip.name;
    var steps = 1, warn = false;
    if (clip.smart) {
      await VE.sleep(200);
      var ex = await VE.call('vb_extendToCut', sig);
      if (ex.ok) {
        steps += ex.changed;
        msg += ex.tooShort ? ' · não deu para esticar até o corte (mídia curta)' : ' · até o próximo corte';
      } else msg += ' · ' + ex.error;
    }
    return { steps: steps, seq: seq, msg: msg, warn: warn };
  }

  async function placeDirect(clip, o, seq) {
    var snap = await VE.jsx('vb_snapshot()');
    var res = await VE.call('vd_place', clip.direct, o.v, o.a, !!prefs.insert, '');
    if (!res.ok) throw new Error(res.error);
    var msg = 'Colado: ' + clip.name, undoSnap = snap;
    if (clip.smart) {
      var ex = await VE.call('vb_extendToCut', snap);
      if (ex.ok) msg += ex.tooShort ? ' · mídia curta para chegar ao corte' : ' · até o próximo corte';
    }
    return { steps: 30, until: undoSnap, seq: seq, msg: msg };
  }

  // Posição relativa das camadas do bind. Binds antigos (sem layout) assumem 1 track de cada tipo.
  function layoutOf(clip) {
    if (clip.layout && clip.layout.length) return clip.layout;
    var l = [];
    if (clip.hasVideo) l.push({ kind: 'v', track: 0, s: 0, e: clip.duration });
    if (clip.hasAudio) l.push({ kind: 'a', track: 0, s: 0, e: clip.duration });
    return l;
  }

  // EFEITO: Colar atributos nos clips selecionados. Cada tamanho de clip recebe a animação ajustada
  // (o helper muda a duração do clip no clipboard e move os keyframes conforme a âncora).
  function applyFx(fx) {
    var dir = path.join(CLIPS_DIR, fx.id);
    if (!fs.existsSync(path.join(dir, 'pasteboard.json'))) return Promise.reject(new Error('Arquivos deste efeito sumiram.'));
    return applyFxDir(dir, fx.anchor || 'start', fx.name, fx.withMotion);
  }

  // usado também pela aba EDIT (copiar/colar efeitos rápidos)
  // Tira do clip guardado o que não é efeito (Movimento, Opacidade, Volume), para a colagem não mexer
  // no enquadramento de quem recebe. Devolve null se não sobrar nenhum efeito (aí cola tudo).
  function onlyFx(xml) {
    var objs = {}, m, kept = 0;
    var re = /<(\w*FilterComponent) ObjectID="(\d+)"[\s\S]*?<\/\1>/g;
    while ((m = re.exec(xml))) {
      var mn = /<MatchName>([^<]*)/.exec(m[0]);
      objs[m[2]] = mn ? mn[1] : 'audio';
      if (!/^AE\.ADBE (Motion|Opacity|AEMask2?)$/.test(objs[m[2]])) kept++;
    }
    if (!kept) return null;
    return xml.replace(/<(VideoComponentChain|AudioComponentChain) ObjectID[\s\S]*?<\/\1>/g, function (chain) {
      var i = 0;
      return chain.replace(/[ \t]*<Default(Motion|Opacity)(ComponentID)?>[^<]*<\/Default\1(ComponentID)?>\r?\n?/g, '')
        .replace(/[ \t]*<Component Index="\d+" ObjectRef="(\d+)"\/>\r?\n?/g, function (line, id) {
          if (/^AE\.ADBE (Motion|Opacity)$/.test(objs[id] || '')) return '';
          return line.replace(/Index="\d+"/, 'Index="' + (i++) + '"');
        });
    });
  }
  // cópia temporária do bind só com os efeitos (o bind guardado não muda)
  function onlyFxDir(dir) {
    var list = JSON.parse(fs.readFileSync(path.join(dir, 'pasteboard.json'), 'utf8')), out = null;
    var tmp = path.join(VE.node.os.tmpdir(), 'vehub_fx_' + path.basename(dir));
    list.forEach(function (entry) {
      entry.forEach(function (e) {
        var buf = fs.readFileSync(path.join(dir, e.file)), txt = buf.length > 200 ? buf.toString('utf8') : '';
        if (txt.indexOf('<PremiereData') >= 0) { txt = onlyFx(txt); if (!txt) return; buf = Buffer.from(txt, 'utf8'); out = tmp; }
        fs.mkdirSync(tmp, { recursive: true });
        fs.writeFileSync(path.join(tmp, e.file), buf);
      });
    });
    if (!out) return dir;
    fs.copyFileSync(path.join(dir, 'pasteboard.json'), path.join(tmp, 'pasteboard.json'));
    return tmp;
  }

  async function applyFxDir(dir, anchor, name, withMotion) {
    // direto pela API quando dá (sem janela e sem clipboard); senão, cola
    var plan = withMotion ? { why: 'com movimento' } : VE.fxPlan(dir);
    if (!plan.why) {
      var d = await VE.call('vf_direct', plan, anchor);
      if (d.ok) return { steps: 0, back: { kind: 'fx', id: d.id, list: d.added }, seq: d.seq, direct: true, msg: name + ' aplicado em ' + d.clips + ' clip' + (d.clips > 1 ? 's' : '') + howFit(anchor) };
      if (d.stop) throw new Error(d.error);
      plan = { why: d.error };
    }
    VE.lastFxWhy = plan.why;
    if (!withMotion) dir = onlyFxDir(dir);
    var tg = await VE.call('vb_fxTargets');
    if (!tg.ok) throw new Error(tg.error);
    var byDur = {}, order = [];
    tg.groups.forEach(function (g) {
      if (!byDur[g.dur]) { byDur[g.dur] = []; order.push(g.dur); }
      byDur[g.dur] = byDur[g.dur].concat(g.items);
    });
    var steps = 0;
    try {
      for (var i = 0; i < order.length; i++) {
        if (order.length > 1) {
          VE.say && VE.say('Aplicando ' + name + ' (' + (i + 1) + '/' + order.length + ')');
          await VE.call('vb_select', byDur[order[i]]);
        }
        VE.releaseFocus();
        await VE.helper(['attrs', dir, '--seq=' + tg.seq, '--dur=' + order[i], '--anchor=' + anchor]);
        steps++;
        if (i < order.length - 1) await VE.sleep(250);
      }
    } finally {
      if (order.length > 1) await VE.call('vb_select', tg.all);
    }
    var n = tg.groups.length;
    return { steps: steps, seq: tg.seq, msg: name + ' aplicado em ' + n + ' clip' + (n > 1 ? 's' : '') + howFit(anchor) };
  }
  function howFit(a) { return a === 'fit' ? ' (ajustado ao tamanho)' : a === 'end' ? ' (no fim do clip)' : ''; }
  // no UXP, desfazer uma colagem é tirar os clips dela, sem teclado. false = precisa do Cmd+Z
  VE.undoNew = async function (u) {
    if (!VE.UXP || !u.steps || !u.until || !u.after) return false;
    var rn = await VE.call('vb_undoNew', u.seq, u.until, u.after);
    if (!rn.ok && !rn.keys) throw new Error(rn.error);
    return !!rn.ok;
  };
  // desfaz o que o Cmd+Z do Premiere não volta: zoom e efeito direto
  VE.undoBack = async function (b) {
    var rb = b.kind === 'style' ? await VE.call('vf_styleBack', b.id, b.added, b.old) : b.kind === 'fx' ? await VE.call('vf_remove', b.id, b.list) : await VE.call('vh_zoomBack', b.id, b.old);
    if (!rb.ok) throw new Error(rb.error);
  };
  VE.applyFxDir = applyFxDir;

  async function applyNative(name, audio) {
    var z = /^@zoom:([\d.]+)$/.exec(name);
    if (z) {
      var rz = await VE.call('vh_zoom', Number(z[1]));
      if (!rz.ok) throw new Error(rz.error);
      return { steps: 0, back: { id: rz.id, old: rz.old }, seq: await VE.jsx('vb_activeSeq()'), msg: 'Escala ' + z[1] + '% em ' + rz.clips + ' clip' + (rz.clips > 1 ? 's' : '') +
        (rz.keyed ? ' (' + rz.keyed + ' com keyframes ficou como estava)' : '') };
    }
    var res = await VE.call('vh_applyNative', name, !!audio);
    if (!res.ok) throw new Error(res.error);
    var seq = await VE.jsx('vb_activeSeq()');
    return { steps: res.added ? 0 : 1, back: res.added && { kind: 'fx', id: res.id, list: res.added }, seq: seq, msg: name + ' aplicado em ' + res.clips + ' clip' + (res.clips > 1 ? 's' : '') };
  }

  async function runCombo(c) {
    var fx = byId(c.fx), clip = byId(c.clip);
    if (!fx || !clip) throw new Error('Uma parte deste combo foi apagada. Exclua o combo e monte de novo.');
    var snap = await VE.jsx('vb_snapshot()');
    var a = kindOfBind(fx) === 'native' ? await applyNative(fx.fxName, fx.audio) : await applyFx(fx);
    var b = await pasteClip(clip);
    return { steps: b.until ? 30 + a.steps : a.steps + b.steps, until: b.until ? snap : '', back: a.back, seq: b.seq, msg: fx.name + ' nos selecionados + ' + clip.name + ' no playhead' };
  }

  // ---------- renomear / apagar / opções ----------
  async function onRename(c) {
    var n = await VE.askName('Renomear', c.name, '');
    if (!n) return;
    c.name = n;
    persist(); render();
  }
  function usedInCombos(c) {
    return lib.filter(function (x) { return kindOfBind(x) === 'combo' && (x.fx === c.id || x.clip === c.id); });
  }
  function onDelete(c, btn) {
    if (!btn.classList.contains('armed')) {
      btn.classList.add('armed');
      var combos = usedInCombos(c).length;
      btn.textContent = combos ? 'APAGAR (E ' + combos + ' COMBO)?' : 'CLIQUE DE NOVO PARA APAGAR';
      setTimeout(function () { if (btn.isConnected) { btn.classList.remove('armed'); btn.textContent = 'EXCLUIR'; } }, 3000);
      return;
    }
    var gone = [c].concat(usedInCombos(c));
    gone.forEach(function (x) { if (!DEMO && kindOfBind(x) !== 'combo' && kindOfBind(x) !== 'native') rmrf(path.join(CLIPS_DIR, x.id)); });
    var ids = gone.map(function (x) { return x.id; });
    lib = lib.filter(function (x) { return ids.indexOf(x.id) < 0; });
    openId = null;
    persist(); render(); syncKeys();
    status('Apagado: ' + c.name);
  }

  function optsHtml(c) {
    var k = kindOfBind(c), o = [];
    o.push('<button data-o="rename">RENOMEAR</button>');
    o.push('<button data-o="key">' + (c.key ? 'TECLA ' + VE.esc(c.key.label) + ' · TROCAR' : '+ TECLA') + '</button>');
    if (k === 'clip') {
      o.push('<button data-o="smart" class="' + (c.smart ? 'on' : '') + '" title="O clipe colado termina no próximo corte da timeline">ATÉ O PRÓXIMO CORTE</button>');
      o.push('<button data-o="combo">JUNTAR COM EFEITO</button>');
    }
    if (k === 'fx') {
      o.push('<button data-o="fit" class="' + (c.anchor === 'fit' ? 'on' : '') + '" title="A animação estica/encolhe para ocupar o clip inteiro">AJUSTAR AO TAMANHO DO CLIP</button>');
      o.push('<button data-o="end" class="' + (c.anchor === 'end' ? 'on' : '') + '" title="A animação fica no fim do clip (saídas)">ANIMAÇÃO NO FIM DO CLIP</button>');
      o.push('<button data-o="motion" class="' + (c.withMotion ? 'on' : '') + '" title="Cola também posição, escala e opacidade do clip de onde o bind foi salvo">LEVAR MOVIMENTO E OPACIDADE</button>');
    }
    if (k === 'fx' || k === 'native') o.push('<button data-o="combo">JUNTAR COM CLIPE</button>');
    (prefs.folders || []).forEach(function (f) {
      if (f.id !== (c.folder || '')) o.push('<button data-o="move" data-to="' + f.id + '">→ ' + VE.esc(f.name) + '</button>');
    });
    if (c.folder) o.push('<button data-o="move" data-to="">→ SEM PASTA</button>');
    o.push('<button data-o="delete" class="danger">EXCLUIR</button>');
    return o.join('');
  }

  function onOpt(c, btn) {
    var o = btn.dataset.o;
    if (o === 'rename') return onRename(c);
    if (o === 'key') return askKey(c);
    if (o === 'delete') return onDelete(c, btn);
    if (o === 'smart') { c.smart = !c.smart; persist(); render(); return status(c.smart ? 'Vai terminar no próximo corte: ' + c.name : 'Tamanho original: ' + c.name, 'ok'); }
    if (o === 'motion') { c.withMotion = !c.withMotion; persist(); render(); return status((c.withMotion ? 'Cola também movimento e opacidade: ' : 'Cola só o efeito: ') + c.name, 'ok'); }
    if (o === 'fit' || o === 'end') {
      c.anchor = c.anchor === o ? 'start' : o;
      persist(); render();
      return status({ start: 'Animação a partir do início do clip', fit: 'Animação ajustada ao tamanho do clip', end: 'Animação no fim do clip' }[c.anchor] + ': ' + c.name, 'ok');
    }
    if (o === 'move') {
      c.folder = btn.dataset.to;
      openId = null; persist(); render();
      return status('Movido: ' + c.name, 'ok');
    }
    if (o === 'combo') return pickCombo(c);
  }

  // ---------- combo ----------
  function pickCombo(c) {
    var wantFx = kindOfBind(c) === 'clip';
    var cands = lib.filter(function (x) {
      var k = kindOfBind(x);
      return wantFx ? (k === 'fx' || k === 'native') : k === 'clip';
    });
    if (!cands.length) return status(wantFx ? 'Salve um EFEITO primeiro (+ EFEITO).' : 'Salve um CLIPE primeiro (+ CLIPE).', 'err');
    r('pickTitle').textContent = wantFx ? 'JUNTAR ' + c.name.toUpperCase() + ' COM EFEITO' : 'JUNTAR ' + c.name.toUpperCase() + ' COM CLIPE';
    r('pickList').innerHTML = cands.map(function (x) {
      var t = tagOf(x);
      return '<li data-id="' + x.id + '"><span class="kind ' + t.cls + '">' + t.t + '</span><span class="pn">' + VE.esc(x.name) + '</span></li>';
    }).join('');
    r('pick').hidden = false;
    r('pickList').onclick = function (e) {
      var li = e.target.closest('li');
      if (!li) return;
      var other = byId(li.dataset.id);
      r('pick').hidden = true;
      var fx = wantFx ? other : c, clip = wantFx ? c : other;
      var combo = {
        id: uid(), kind: 'combo', name: fx.name + ' + ' + clip.name, fx: fx.id, clip: clip.id,
        folder: c.folder || '', hasVideo: clip.hasVideo, hasAudio: clip.hasAudio, duration: clip.duration,
        created: new Date().toISOString(), uses: 0
      };
      lib.splice(lib.indexOf(c) + 1, 0, combo);
      openId = null;
      persist(); render();
      status('Combo criado: ' + combo.name + ' · efeito nos selecionados + clipe no playhead', 'ok');
    };
  }

  // ---------- lista ----------
  var TABS = {
    all: function () { return true; },
    video: function (c) { var k = kindOfBind(c); return (k === 'clip' || k === 'combo') && !!c.hasVideo; },
    audio: function (c) { var k = kindOfBind(c); return (k === 'clip' || k === 'combo') && !!c.hasAudio && !c.hasVideo; },
    fx: function (c) { var k = kindOfBind(c); return k === 'fx' || k === 'native' || k === 'combo'; }
  };
  var EMPTY_TAB = { all: 'Nenhum bind salvo ainda.', video: 'Nenhum bind de vídeo ainda.', audio: 'Nenhum bind de áudio ainda.',
    fx: 'Nenhum efeito ainda. Selecione um clip com efeitos e clique + EFEITO.' };

  function inFolder(c) { return !prefs.folder || (c.folder || '') === prefs.folder; }
  function sorted(list) {
    if (prefs.sort !== 'uses') return list;
    return list.slice().sort(function (a, b) { return (b.uses || 0) - (a.uses || 0) || (b.lastUsed || 0) - (a.lastUsed || 0); });
  }

  function renderFolders() {
    var fs_ = prefs.folders || [];
    var html = '<button data-f="" class="' + (!prefs.folder ? 'on' : '') + '">TODAS AS PASTAS</button>';
    fs_.forEach(function (f) {
      var n = lib.filter(function (c) { return c.folder === f.id; }).length;
      html += '<button data-f="' + f.id + '" class="' + (prefs.folder === f.id ? 'on' : '') + '" title="Duplo clique: renomear (nome vazio apaga a pasta)">' +
        VE.esc(f.name) + ' <b>' + n + '</b></button>';
    });
    html += '<button data-f="+" class="add" title="Nova pasta">+ PASTA</button>';
    r('folders').innerHTML = html;
  }

  function render() {
    var q = norm(r('q').value.trim());
    var tab = TABS[prefs.tab] ? prefs.tab : 'all';
    var ul = r('list');
    ul.innerHTML = '';
    var inF = lib.filter(inFolder);
    var inTab = inF.filter(TABS[tab]);
    var shown = sorted(inTab.filter(function (c) { return !q || norm(c.name).indexOf(q) >= 0; }));
    ui.badge(VE.pad(lib.length));
    r('shown').textContent = q ? shown.length + '/' + inTab.length : (prefs.sort === 'uses' ? 'MAIS USADOS' : '');
    r('empty').style.display = shown.length ? 'none' : 'block';
    r('empty').textContent = inTab.length ? 'Nada encontrado.' : EMPTY_TAB[tab];
    var btns = r('tabs').querySelectorAll('button');
    for (var b = 0; b < btns.length; b++) {
      var key = btns[b].dataset.tab;
      btns[b].classList.toggle('active', key === tab);
      btns[b].querySelector('b').textContent = '[' + VE.pad(inF.filter(TABS[key]).length) + ']';
    }
    renderFolders();
    renderDbMenu();

    shown.forEach(function (c) {
      var t = tagOf(c), k = kindOfBind(c);
      var li = document.createElement('li');
      li.className = 'bind' + (openId === c.id ? ' open' : '');
      li.dataset.id = c.id;
      var hint = { clip: 'Clique: cola no playhead · arraste para a timeline: cola onde soltar',
        fx: 'Clique: aplica nos clips selecionados', native: 'Clique: aplica nos clips selecionados (efeito do Premiere)',
        combo: 'Clique: efeito nos selecionados + clipe no playhead' }[k];
      li.title = hint + ' · arraste na lista: reordena' + (c.sources && c.sources.length ? '\n' + c.sources.join('\n') : '');
      var sub = k === 'fx' ? 'EFEITO' + ({ fit: ' · AJUSTA AO CLIP', end: ' · NO FIM' }[c.anchor] || '')
        : k === 'native' ? 'PREMIERE · ' + (c.audio ? 'ÁUDIO' : 'VÍDEO')
        : k === 'combo' ? 'EFEITO + CLIPE'
        : fmtDur(c.duration) + (c.count > 1 ? ' · ' + VE.pad(c.count) + ' ITENS' : '') + (c.smart ? ' · ATÉ O CORTE' : '');
      if (c.uses) sub += ' · ' + c.uses + '×';
      li.innerHTML =
        '<div class="brow"><span class="hn"></span><span class="kind ' + t.cls + '">' + t.t + '</span>' +
        '<div class="body"><div class="t"></div><div class="s"></div></div>' +
        (c.key ? '<span class="keychip" data-o="key" title="Tecla de atalho">' + VE.esc(c.key.label) + '</span>' : '') +
        '<button class="more" title="Opções">⋯</button></div>' +
        (openId === c.id ? '<div class="opts">' + optsHtml(c) + '</div>' : '');
      li.querySelector('.hn').textContent = VE.pad(lib.indexOf(c) + 1);
      li.querySelector('.t').textContent = c.name;
      li.querySelector('.s').textContent = sub;
      li.addEventListener('click', function (e) {
        var ob = e.target.closest('[data-o]');
        if (ob) { e.stopPropagation(); return onOpt(c, ob); }
        if (e.target.closest('.more')) { openId = openId === c.id ? null : c.id; return render(); }
        if (e.target.closest('.opts')) return;
        run(c);
      });
      li.draggable = true;
      li.addEventListener('dragstart', function (e) { onDragStart(e, c, li); });
      li.addEventListener('dragend', function (e) { onDragEnd(e, c, li); });
      ul.appendChild(li);
    });
  }

  function renderDbMenu() {
    var m = r('dbmenu');
    m.querySelector('[data-db="sort"]').textContent = 'ORDEM: ' + (prefs.sort === 'uses' ? 'MAIS USADOS' : 'MINHA') + ' · TROCAR';
    m.querySelector('[data-db="palkey"]').textContent = 'TECLA DA BUSCA RÁPIDA: ' + (prefs.paletteKey ? prefs.paletteKey.label : 'NENHUMA');
  }

  async function onFolderClick(e) {
    var b = e.target.closest('[data-f]');
    if (!b) return;
    var f = b.dataset.f;
    if (f === '+') {
      var n = await VE.askName('Nova pasta', '', 'Ex.: WHOOSH, ZOOMS, TRANSIÇÕES');
      if (!n) return;
      var nf = { id: uid(), name: n.toUpperCase() };
      prefs.folders = (prefs.folders || []).concat([nf]);
      prefs.folder = nf.id;
      savePrefs(); render();
      return status('Pasta criada: ' + nf.name + ' · os próximos binds salvos entram nela', 'ok');
    }
    prefs.folder = f;
    savePrefs(); render(); VE.releaseFocus();
  }
  async function onFolderRename(e) {
    var b = e.target.closest('[data-f]');
    if (!b || !b.dataset.f || b.dataset.f === '+') return;
    var f = (prefs.folders || []).filter(function (x) { return x.id === b.dataset.f; })[0];
    var n = await VE.askName('Renomear pasta', f.name, 'Deixe vazio para apagar a pasta (os binds voltam para SEM PASTA)');
    if (n === null) return;
    if (!n) {
      prefs.folders = prefs.folders.filter(function (x) { return x.id !== f.id; });
      lib.forEach(function (c) { if (c.folder === f.id) c.folder = ''; });
      if (prefs.folder === f.id) prefs.folder = '';
      persist(); status('Pasta apagada: ' + f.name + ' (nenhum bind foi apagado)', 'ok');
    } else f.name = n.toUpperCase();
    savePrefs(); render();
  }

  function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

  // ---------- arrastar ----------
  // Na própria lista: reordena. Para fora (timeline, só CLIPE): o Premiere recebe um arquivo-marcador de
  // 1 quadro; vemos onde ele caiu (track + tempo), tiramos o marcador e colamos o bind ali.
  var dragging = null;     // {id, tag, file, snap, inside}
  var DROPS_DIR = '';

  function dropsDir() {
    if (!DROPS_DIR) {
      DROPS_DIR = path.join(DATA_DIR, 'drops');
      fs.mkdirSync(DROPS_DIR, { recursive: true });
    }
    return DROPS_DIR;
  }
  // WAV mudo de 1 quadro (48 kHz, 16 bits, mono, 1/30 s)
  function silentWav() {
    var n = 1600, data = n * 2, b = Buffer.alloc(44 + data);
    b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVE', 8);
    b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(data, 40);
    return b;
  }
  function findFfmpeg() { return VE.ffmpeg(); }
  function prepareTemplates() {
    if (DEMO || (VE.UXP && !window.VE_APP)) return;   // o painel UXP não arrasta para fora
    var d = dropsDir();
    var wav = path.join(d, 'modelo.wav'), mp4 = path.join(d, 'modelo.mp4');
    if (!fs.existsSync(wav)) fs.writeFileSync(wav, silentWav());
    if (!fs.existsSync(mp4)) {
      var ff = findFfmpeg();
      if (ff) VE.run(ff, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=30', '-frames:v', '1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', mp4], { timeout: 30000 }).catch(function () {});
    }
    fs.readdirSync(d).forEach(function (f) {
      if (f.indexOf('VE_DROP_') !== 0) return;
      try { if (Date.now() - fs.statSync(path.join(d, f)).mtimeMs > 6 * 3600e3) fs.unlinkSync(path.join(d, f)); } catch (e) {}
    });
  }

  function clearDropMarks() {
    var marked = ui.page.querySelectorAll('.bind.drop-before, .bind.drop-after');
    for (var i = 0; i < marked.length; i++) marked[i].classList.remove('drop-before', 'drop-after');
  }

  function onDragStart(e, c, li) {
    if (busy || e.target.closest('.opts, .more')) { e.preventDefault(); return; }
    var dt = e.dataTransfer;
    dt.effectAllowed = 'copyMove';
    dt.setData('text/x-ve-bind', c.id);
    dragging = { id: c.id, inside: false };
    li.classList.add('dragging');
    if (DEMO || kindOfBind(c) !== 'clip' || (VE.UXP && !window.VE_APP)) return; // efeitos: arrastar só reordena
    var model = path.join(dropsDir(), c.hasVideo ? 'modelo.mp4' : 'modelo.wav');
    if (!fs.existsSync(model)) {
      if (c.hasVideo) status('Para arrastar binds de vídeo preciso do ffmpeg (vem com o YT Downloader). Clique para colar.', 'err');
      return;
    }
    var tag = 'VE_DROP_' + uid();
    var file = path.join(dropsDir(), tag + path.extname(model));
    fs.copyFileSync(model, file);
    dt.setData('com.adobe.cep.dnd.file.0', file);
    dragging.tag = tag;
    dragging.file = file;
    dragging.snap = VE.jsx('vb_snapshot()');
    status('Solte numa track da timeline (ou na lista para reordenar)', 'work');
  }

  async function onDragEnd(e, c, li) {
    li.classList.remove('dragging');
    clearDropMarks();
    var d = dragging;
    dragging = null;
    if (!d || d.inside || !d.tag) return;
    var found = null;
    try {
      setBusy(true);
      for (var i = 0; i < 25 && !found; i++) {
        await VE.sleep(150);
        var f = await VE.call('vb_findDrop', d.tag);
        if (f.found) found = f;
      }
      if (!found) {
        await VE.call('vb_removeDrop', d.tag);
        return status('Nada foi solto na timeline. Arraste o bind até uma track' + (c.hasVideo ? ' de vídeo.' : ' de áudio.'), '');
      }
      // tira o marcador; se ele cortou algum clipe ao cair, desfaz (Cmd+Z) para restaurar
      var snap = await d.snap;
      if (found.sig === snap) {
        await VE.call('vb_removeDrop', d.tag);
      } else {
        for (var k = 0; k < 3; k++) {
          await helper(['undo', '--seq=' + found.seq]);
          await VE.sleep(300);
          if (!(await VE.call('vb_findDrop', d.tag)).found) break;
        }
        await VE.call('vb_removeDrop', d.tag);
        if ((await VE.jsx('vb_snapshot()')) !== snap) {
          found = null;
          return status('O marcador mexeu na timeline e não consegui desfazer. Use Cmd+Z e cole de novo.', 'err');
        }
      }
    } catch (err) {
      found = null;
      status(err.message || String(err), 'err');
    } finally {
      setBusy(false);
      try { fs.unlinkSync(d.file); } catch (x) {}
    }
    if (!found) return;
    var o = c.origin || { v: -1, a: -1 };
    var at = { ticks: found.ticks, v: o.v, a: o.a, kind: found.kind };
    if (found.kind === 'v') at.v = found.track; else at.a = found.track;
    await run(c, at);
  }

  function onListDragOver(e) {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDropMarks();
    var over = e.target.closest && e.target.closest('.bind');
    if (!over || over.dataset.id === dragging.id) { dragging.target = null; return; }
    var box = over.getBoundingClientRect();
    dragging.after = e.clientY > box.top + box.height / 2;
    dragging.target = over.dataset.id;
    over.classList.add(dragging.after ? 'drop-after' : 'drop-before');
  }
  function onListDrop(e) {
    if (!dragging) return;
    e.preventDefault();
    dragging.inside = true;
    clearDropMarks();
    if (!dragging.target) return;
    if (prefs.sort === 'uses') return status('Com a ordem MAIS USADOS não dá para reordenar. Troque no ⋯ MENU.', 'err');
    var from = lib.findIndex(function (c) { return c.id === dragging.id; });
    var moved = lib.splice(from, 1)[0];
    var to = lib.findIndex(function (c) { return c.id === dragging.target; });
    lib.splice(dragging.after ? to + 1 : to, 0, moved);
    persist();
    render();
    status('Ordem salva: ' + moved.name + ' agora é ' + VE.pad(lib.indexOf(moved) + 1), 'ok');
  }

  // ---------- teclas de atalho (programa bin/vehub-keys) ----------
  // código físico (KeyboardEvent.code) -> código de tecla do Mac
  var MAC = {
    KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6, KeyX: 7, KeyC: 8, KeyV: 9, KeyB: 11, KeyQ: 12,
    KeyW: 13, KeyE: 14, KeyR: 15, KeyY: 16, KeyT: 17, Digit1: 18, Digit2: 19, Digit3: 20, Digit4: 21, Digit6: 22,
    Digit5: 23, Equal: 24, Digit9: 25, Digit7: 26, Minus: 27, Digit8: 28, Digit0: 29, BracketRight: 30, KeyO: 31,
    KeyU: 32, BracketLeft: 33, KeyI: 34, KeyP: 35, KeyL: 37, KeyJ: 38, Quote: 39, KeyK: 40, Semicolon: 41,
    Backslash: 42, Comma: 43, Slash: 44, KeyN: 45, KeyM: 46, Period: 47, Backquote: 50,
    NumpadDecimal: 65, NumpadMultiply: 67, NumpadAdd: 69, NumpadDivide: 75, NumpadEnter: 76, NumpadSubtract: 78,
    NumpadEqual: 81, Numpad0: 82, Numpad1: 83, Numpad2: 84, Numpad3: 85, Numpad4: 86, Numpad5: 87, Numpad6: 88,
    Numpad7: 89, Numpad8: 91, Numpad9: 92,
    F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
    F13: 105, F14: 107, F15: 113, F16: 106, F17: 64, F18: 79, F19: 80, F20: 90
  };
  // modificadores: Carbon no Mac, MOD_* no Windows (lá o código da tecla é o próprio e.keyCode)
  var CARBON = VE.WIN ? { cmd: 8, shift: 4, opt: 1, ctrl: 2 } : { cmd: 256, shift: 512, opt: 2048, ctrl: 4096 };
  var keysProc = null, keysOn = 0, keyFails = {};

  function keyLabel(e) {
    var s = '';
    if (e.ctrlKey) s += VE.WIN ? 'Ctrl+' : '⌃';
    if (e.altKey) s += VE.WIN ? 'Alt+' : '⌥';
    if (e.shiftKey) s += VE.WIN ? 'Shift+' : '⇧';
    if (e.metaKey) s += VE.WIN ? 'Win+' : '⌘';
    var k = e.code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'NUM ');
    return s + k;
  }

  function startKeys() {
    if (DEMO || !fs.existsSync(KEYS_BIN)) return;
    if (VE.UXP) return startKeysUXP();
    var cmd = VE.WIN ? 'powershell.exe' : KEYS_BIN;
    var cmdArgs = VE.WIN ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', KEYS_BIN] : [];
    var pidFile = path.join(DATA_DIR, 'vehub-keys.pid');
    try { process.kill(Number(fs.readFileSync(pidFile, 'utf8')), 'SIGTERM'); } catch (e) {} // cópia antiga (painel recarregado)
    if (!VE.WIN) try { fs.chmodSync(KEYS_BIN, 0o755); } catch (e) {} // o instalador de .zxp pode tirar a permissão de execução
    spawnKeys(cmd, cmdArgs, pidFile);
  }
  // no UXP as teclas passam pelo programa auxiliar: ele só abre se houver alguma tecla escolhida
  var keysWait = false;
  async function startKeysUXP() {
    if (keysProc || keysWait || !(prefs.paletteKey || lib.some(function (c) { return c.key; }))) return;
    keysWait = true;
    try {
      var old = await VE.run('/usr/bin/pgrep', ['-x', 'vehub-keys']).catch(function (e) { if (/auxiliar/i.test(e.message)) throw e; return ''; });
      if (old) return status('O Hub antigo está aberto e já cuida das teclas. Feche ele para usar as daqui.', 'err');
      spawnKeys(KEYS_BIN, []);
    } catch (e) { status(e.message, 'err'); } finally { keysWait = false; }
  }
  function spawnKeys(cmd, cmdArgs, pidFile) {
    try {
      keysProc = VE.node.cp.spawn(cmd, cmdArgs, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    } catch (e) { keysProc = null; return; }
    if (pidFile) fs.writeFileSync(pidFile, String(keysProc.pid));
    var buf = '';
    keysProc.stdout.setEncoding('utf8');
    keysProc.stdout.on('data', function (d) {
      buf += d;
      var lines = buf.split('\n');
      buf = lines.pop();
      lines.forEach(onKeysLine);
    });
    keysProc.on('exit', function () { keysProc = null; keysOn = 0; renderKeysFoot(); });
    window.addEventListener('beforeunload', function () { try { keysProc && keysProc.kill(); } catch (e) {} });
  }
  function onKeysLine(line) {
    if (line === 'READY') return syncKeys();
    if (line.indexOf('ACTIVE') === 0) { keysOn = Number(line.split(' ')[1]) || 0; return renderKeysFoot(); }
    if (line === 'INACTIVE') { keysOn = -1; return renderKeysFoot(); }
    if (line.indexOf('FAIL ') === 0) { keyFails[line.split(' ')[1]] = true; return; }
    if (line.indexOf('KEY ') === 0) {
      var id = line.slice(4);
      if (id === 'palette') return openPalette();
      var c = byId(id);
      if (c) run(c, null, true);
    }
  }
  function sendKeys(line) { if (keysProc && keysProc.stdin.writable) keysProc.stdin.write(line + '\n'); }
  function syncKeys() {
    if (VE.UXP && !keysProc) return startKeysUXP();
    keyFails = {};
    sendKeys('CLEAR');
    lib.forEach(function (c) { if (c.key) sendKeys('ADD ' + c.id + ' ' + c.key.code + ' ' + c.key.mods); });
    if (prefs.paletteKey) sendKeys('ADD palette ' + prefs.paletteKey.code + ' ' + prefs.paletteKey.mods);
    sendKeys('APPLY');
  }
  function renderKeysFoot() {
    var n = lib.filter(function (c) { return c.key; }).length + (prefs.paletteKey ? 1 : 0);
    if (!keysProc) return ui.foot(n ? 'TECLAS OFF' : '');
    ui.foot(n ? 'TECLAS ' + n + (keysOn < 0 ? ' · ESPERANDO O PREMIERE' : ' · ON') : 'SEM TECLAS');
  }

  // target: bind ou 'palette'
  function askKey(target) {
    var isPal = target === 'palette';
    r('keyName').textContent = (isPal ? 'BUSCA RÁPIDA' : target.name.toUpperCase());
    var cur = isPal ? prefs.paletteKey : target.key;
    r('keyCap').textContent = cur ? cur.label : 'APERTE A TECLA';
    r('keyCap').className = 'keycap';
    r('keyRemove').hidden = !cur;
    r('keyBox').hidden = false;
    sendKeys('PAUSE');
    window.focus();
    r('keyCap').focus();
    function close() {
      r('keyBox').hidden = true;
      document.removeEventListener('keydown', onKey, true);
      sendKeys('RESUME');
      VE.releaseFocus();
    }
    function set(k) {
      if (isPal) prefs.paletteKey = k; else target.key = k;
      // a mesma tecla em outro bind sai de lá
      if (k) {
        lib.forEach(function (c) { if (c !== target && c.key && c.key.code === k.code && c.key.mods === k.mods) c.key = null; });
        if (!isPal && prefs.paletteKey && prefs.paletteKey.code === k.code && prefs.paletteKey.mods === k.mods) prefs.paletteKey = null;
      }
      persist(); savePrefs(); close(); render(); syncKeys(); renderKeysFoot();
      status(k ? 'Tecla ' + k.label + ' → ' + (isPal ? 'busca rápida' : target.name) : 'Tecla tirada', 'ok');
    }
    function onKey(e) {
      e.preventDefault(); e.stopPropagation();
      if (/^(Meta|Control|Alt|Shift)/.test(e.code)) return;
      if (e.code === 'Escape') return close();
      var code = MAC[e.code];
      if (VE.WIN && code !== undefined) code = e.code === 'NumpadEnter' ? undefined : e.keyCode;
      if (code === undefined) { r('keyCap').textContent = 'TECLA NÃO SUPORTADA'; return; }
      var mods = (e.metaKey ? CARBON.cmd : 0) | (e.shiftKey ? CARBON.shift : 0) | (e.altKey ? CARBON.opt : 0) | (e.ctrlKey ? CARBON.ctrl : 0);
      var plainOk = /^(F\d+|Numpad)/.test(e.code);
      if (!plainOk && !(mods & (CARBON.cmd | CARBON.opt | CARBON.ctrl))) {
        r('keyCap').textContent = keyLabel(e) + ' ✗';
        r('keyCap').className = 'keycap bad';
        r('keyHint').textContent = 'Sozinha essa tecla atrapalharia o Premiere. Use F1–F20, teclado numérico ou junte com ' + (VE.WIN ? 'Ctrl / Alt.' : '⌘ / ⌃ / ⌥.');
        return;
      }
      set({ code: code, mods: mods, label: keyLabel(e) });
    }
    document.addEventListener('keydown', onKey, true);
    r('keyCancel').onclick = close;
    r('keyClose').onclick = close;
    r('keyRemove').onclick = function () { set(null); };
  }

  // ---------- busca rápida ----------
  var pal = null, nativeList = null;

  async function loadNatives() {
    if (nativeList || DEMO) return nativeList || [];
    var res = await VE.call('vh_effectList');
    if (!res.ok) return [];
    nativeList = res.v.map(function (n) { return { native: true, name: n, audio: false }; })
      .concat(res.a.map(function (n) { return { native: true, name: n, audio: true }; }));
    return nativeList;
  }

  async function openPalette() {
    if (!r('pal').hidden) return;
    pal = { items: [], results: [], index: 0 };
    r('pal').hidden = false;
    r('palIn').value = '';
    window.focus();
    r('palIn').focus();
    filterPalette();
    var nat = DEMO ? [{ native: true, name: 'Gaussian Blur', audio: false }, { native: true, name: 'Lumetri Color', audio: false },
      { native: true, name: 'DeNoise', audio: true }] : await loadNatives();
    if (!pal) return;
    pal.natives = nat;
    filterPalette();
  }
  function closePalette() { r('pal').hidden = true; pal = null; VE.releaseFocus(); }

  function filterPalette() {
    if (!pal) return;
    var toks = norm(r('palIn').value).trim().split(/\s+/).filter(Boolean);
    var all = lib.map(function (c) { return { bind: c, name: c.name }; }).concat(pal.natives || []);
    var scored = [];
    all.forEach(function (it, i) {
      var n = norm(it.name);
      if (!toks.every(function (t) { return n.indexOf(t) >= 0; })) return;
      var score = toks.length ? (n.indexOf(toks[0]) === 0 ? 0 : 10) + (it.bind ? 0 : 3) + n.length / 100 : (it.bind ? 0 : 50);
      scored.push({ it: it, i: i, s: score });
    });
    scored.sort(function (a, b) { return a.s - b.s || a.i - b.i; });
    pal.results = scored.slice(0, 80).map(function (x) { return x.it; });
    // só um número (130, 130%): escala dos clips selecionados
    var zm = /^(\d{1,4}(?:[.,]\d+)?)\s*%?$/.exec(r('palIn').value.trim());
    var pct = zm ? Number(zm[1].replace(',', '.')) : 0;
    if (pct >= 1 && pct <= 1000) pal.results.unshift({ native: true, zoom: true, name: 'Zoom ' + pct + '%', fxName: '@zoom:' + pct, audio: false });
    pal.index = 0;
    renderPalette();
  }
  function renderPalette() {
    var ul = r('palList');
    if (!pal.results.length) { ul.innerHTML = '<li class="none">Nada encontrado.</li>'; return; }
    ul.innerHTML = pal.results.map(function (it, i) {
      var t = it.bind ? tagOf(it.bind) : { t: it.zoom ? 'ZOOM' : it.audio ? 'PR·A' : 'PR', cls: 'pr' };
      var key = it.bind && it.bind.key ? '<span class="keychip">' + VE.esc(it.bind.key.label) + '</span>' : '';
      var add = it.native ? '<button class="addbind" data-add="' + i + '" title="Virar bind (para pôr tecla)">+ BIND</button>' : '';
      return '<li data-i="' + i + '" class="' + (i === pal.index ? 'sel' : '') + '"><span class="kind ' + t.cls + '">' + t.t + '</span>' +
        '<span class="pn">' + VE.esc(it.name) + '</span>' + key + add + '</li>';
    }).join('');
    var sel = ul.querySelector('.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }
  function nativeToBind(it) {
    var exists = lib.filter(function (c) { return c.kind === 'native' && c.fxName === (it.fxName || it.name) && !!c.audio === !!it.audio; })[0];
    if (exists) return exists;
    var c = { id: uid(), kind: 'native', name: it.name, fxName: it.fxName || it.name, audio: !!it.audio, folder: prefs.folder || '',
      created: new Date().toISOString(), uses: 0 };
    lib.unshift(c);
    persist(); render();
    return c;
  }
  function choosePalette(i, asBind) {
    var it = pal && pal.results[i];
    if (!it) return;
    closePalette();
    if (it.native && asBind) {
      var c = nativeToBind(it);
      openId = c.id; render();
      return status('Virou bind: ' + c.name + ' · no ⋯ dá para pôr uma tecla', 'ok');
    }
    if (it.bind) return run(it.bind, null, true);
    // efeito do Premiere direto
    if (busy) return;
    setBusy(true);
    applyNative(it.fxName || it.name, it.audio).then(function (res) {
      setUndo(res.steps, res.seq, it.name, '', res.back);
      status(res.msg, 'ok');
    }, function (e) { status(e.message, 'err'); toast((it.fxName || it.name) + ': ' + e.message); }).then(function () { setBusy(false); });
  }

  // ---------- exportar / importar ----------
  function pickSave(defName) {
    try {
      return VE.pick({ save: true, title: 'Exportar binds', start: path.join(VE.HOME, 'Desktop'), types: ['vebinds'], name: defName });
    } catch (e) { return ''; }
  }
  function pickOpen() {
    try {
      return VE.pick({ title: 'Importar binds', start: path.join(VE.HOME, 'Desktop'), types: ['vebinds', 'zip'] });
    } catch (e) { return ''; }
  }

  async function onExport() {
    if (DEMO) return status('Pré-visualização: abra dentro do Premiere.', 'err');
    var folder = (prefs.folders || []).filter(function (f) { return f.id === prefs.folder; })[0];
    var items = lib.filter(inFolder);
    // combos levam junto as partes
    items.slice().forEach(function (c) {
      if (kindOfBind(c) !== 'combo') return;
      [c.fx, c.clip].forEach(function (id) { var x = byId(id); if (x && items.indexOf(x) < 0) items.push(x); });
    });
    if (!items.length) return status('Nada para exportar nesta pasta.', 'err');
    var name = (folder ? folder.name : 'VE_BINDS') + '.vebinds';
    var out = await pickSave(name);
    if (!out) return;
    if (!/\.vebinds$/i.test(out)) out += '.vebinds';
    var tmp = path.join(VE.node.os.tmpdir(), 'vehub-export-' + uid());
    try {
      fs.mkdirSync(path.join(tmp, 'clips'), { recursive: true });
      var clean = items.map(function (c) { var x = Object.assign({}, c); delete x.key; delete x.uses; delete x.lastUsed; return x; });
      fs.writeFileSync(path.join(tmp, 'vebinds.json'), JSON.stringify({ format: 'vebinds', version: 1,
        folder: folder ? folder.name : '', binds: clean }, null, 2));
      items.forEach(function (c) {
        var src = path.join(CLIPS_DIR, c.id);
        if (fs.existsSync(src)) copyDir(src, path.join(tmp, 'clips', c.id));
      });
      try { fs.unlinkSync(out); } catch (e) {}
      await VE.zip(tmp, out);
      status('Exportado: ' + items.length + ' bind(s) → ' + path.basename(out), 'ok');
    } catch (e) { status('Não consegui exportar: ' + e.message, 'err'); } finally { rmrf(tmp); }
  }

  async function onImport() {
    if (DEMO) return status('Pré-visualização: abra dentro do Premiere.', 'err');
    var file = await pickOpen();
    if (!file) return;
    var tmp = path.join(VE.node.os.tmpdir(), 'vehub-import-' + uid());
    try {
      await VE.unzip(file, tmp);
      var man = VE.loadJSON(path.join(tmp, 'vebinds.json'), null);
      if (!man || man.format !== 'vebinds') throw new Error('Esse arquivo não é um pacote de binds do VE_HUB.');
      var folderName = (man.folder || path.basename(file).replace(/\.(vebinds|zip)$/i, '')).toUpperCase();
      var folder = (prefs.folders || []).filter(function (f) { return f.name === folderName; })[0];
      if (!folder) { folder = { id: uid(), name: folderName }; prefs.folders = (prefs.folders || []).concat([folder]); }
      var map = {};
      man.binds.forEach(function (c) { map[c.id] = uid(); });
      var added = man.binds.map(function (c) {
        var x = Object.assign({}, c, { id: map[c.id], folder: folder.id, uses: 0, key: null });
        if (x.kind === 'combo') { x.fx = map[x.fx] || x.fx; x.clip = map[x.clip] || x.clip; }
        var src = path.join(tmp, 'clips', c.id);
        if (fs.existsSync(src)) copyDir(src, path.join(CLIPS_DIR, x.id));
        return x;
      });
      lib = added.concat(lib);
      prefs.folder = folder.id;
      persist(); savePrefs(); render();
      status('Importado: ' + added.length + ' bind(s) na pasta ' + folder.name, 'ok');
    } catch (e) { status('Não consegui importar: ' + e.message, 'err'); } finally { rmrf(tmp); }
  }

  function onDbMenu(e) {
    var b = e.target.closest('[data-db]');
    if (!b) return;
    r('dbmenu').hidden = true;
    var a = b.dataset.db;
    if (a === 'export') return onExport();
    if (a === 'import') return onImport();
    if (a === 'sort') { prefs.sort = prefs.sort === 'uses' ? 'manual' : 'uses'; savePrefs(); render(); return; }
    if (a === 'palkey') return askKey('palette');
  }

  // ---------- início ----------
  function init(u) {
    ui = u; r = u.r;
    if (VE.WIN) Array.prototype.forEach.call(ui.page.querySelectorAll('[title], .pal-foot, [data-r="keyHint"]'), function (el) {
      var fix = function (t) { return t.replace(/Shift\+Cmd|Cmd/g, function (m) { return m === 'Cmd' ? 'Ctrl' : 'Ctrl+Shift'; }).replace(/⌘K/g, 'Ctrl+K').replace(/⌘ \/ ⌃ \/ ⌥/g, 'Ctrl / Alt').replace(/⌘/g, 'Ctrl+'); };
      if (el.title) el.title = fix(el.title); else el.textContent = fix(el.textContent);
    });
    if (!DEMO) {
      DATA_DIR = VE.dataDir('VE_BINDS');
      HELPER = path.join(VE.EXT_DIR, 'bin', 'clipboard.js');
      KEYS_BIN = VE.WIN ? path.join(VE.EXT_DIR, 'bin', 'win', 'keys.ps1') : path.join(VE.EXT_DIR, 'bin', 'vehub-keys');
      CLIPS_DIR = path.join(DATA_DIR, 'clips');
      LIB_FILE = path.join(DATA_DIR, 'library.json');
      PREFS_FILE = path.join(DATA_DIR, 'prefs.json');
      fs.mkdirSync(CLIPS_DIR, { recursive: true });
    }
    lib = DEMO ? demoLib() : VE.loadJSON(LIB_FILE, []);
    prefs = DEMO ? { insert: false, folders: [{ id: 'f1', name: 'WHOOSH' }, { id: 'f2', name: 'ZOOMS' }] } : VE.loadJSON(PREFS_FILE, { insert: false });
    if (!prefs.folders) prefs.folders = [];

    r('saveClip').addEventListener('click', function () { onSave('clip'); });
    r('saveFx').addEventListener('click', function () { onSave('fx'); });
    r('find').addEventListener('click', openPalette);
    r('undo').addEventListener('click', onUndo);
    r('mode').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      prefs.insert = b.dataset.mode === 'insert';
      savePrefs(); renderMode(); VE.releaseFocus();
    });
    r('tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      prefs.tab = b.dataset.tab;
      savePrefs(); render(); VE.releaseFocus();
    });
    r('folders').addEventListener('click', onFolderClick);
    r('folders').addEventListener('dblclick', onFolderRename);
    r('dbmenuBtn').addEventListener('click', function () { r('dbmenu').hidden = !r('dbmenu').hidden; });
    r('dbmenu').addEventListener('click', onDbMenu);
    r('q').addEventListener('input', render);
    r('q').addEventListener('keydown', function (e) { if (e.key === 'Escape') { this.value = ''; render(); VE.releaseFocus(); } });
    r('listScroll').addEventListener('dragover', onListDragOver);
    r('listScroll').addEventListener('drop', onListDrop);

    // busca rápida
    r('palIn').addEventListener('input', filterPalette);
    r('palIn').addEventListener('keydown', function (e) {
      if (!pal) return;
      if (e.key === 'Escape') { e.preventDefault(); return closePalette(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); pal.index = Math.min(pal.results.length - 1, pal.index + 1); return renderPalette(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); pal.index = Math.max(0, pal.index - 1); return renderPalette(); }
      if (e.key === 'Enter') { e.preventDefault(); return choosePalette(pal.index, e.metaKey || e.ctrlKey); }
    });
    r('palList').addEventListener('click', function (e) {
      var add = e.target.closest('[data-add]');
      if (add) return choosePalette(Number(add.dataset.add), true);
      var li = e.target.closest('li[data-i]');
      if (li) choosePalette(Number(li.dataset.i), false);
    });
    r('palClose').addEventListener('click', closePalette);
    r('pal').addEventListener('mousedown', function (e) { if (e.target === r('pal')) closePalette(); });
    r('pickClose').addEventListener('click', function () { r('pick').hidden = true; });
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK' && !ui.page.hidden) { e.preventDefault(); openPalette(); }
      if (e.key === 'Escape' && !r('pick').hidden) r('pick').hidden = true;
    });

    try { prepareTemplates(); } catch (e) { console.error(e); }
    renderMode();
    render();
    startKeys();
    renderKeysFoot();
  }

  function renderMode() {
    var btns = r('mode').querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', (btns[i].dataset.mode === 'insert') === !!prefs.insert);
    }
  }

  function demoLib() {
    return [
      { id: '1', name: 'Whoosh rápido', duration: 0.84, count: 1, hasAudio: true, folder: 'f1', key: { code: 96, mods: 0, label: 'F5' }, uses: 12 },
      { id: '2', name: 'Glitch + RGB split', duration: 0.5, count: 2, hasAudio: true, hasVideo: true, uses: 3 },
      { id: '3', kind: 'fx', name: 'Zoom punch 120%', duration: 0.33, count: 1, hasVideo: true, anchor: 'fit', folder: 'f2', uses: 7 },
      { id: '4', name: 'Boom grave', duration: 2.1, count: 1, hasAudio: true, smart: false },
      { id: '5', name: 'Flash branco transição', duration: 0.25, count: 1, hasVideo: true, smart: true },
      { id: '6', kind: 'native', name: 'Gaussian Blur', fxName: 'Gaussian Blur' },
      { id: '7', kind: 'combo', name: 'Zoom punch 120% + Whoosh rápido', fx: '3', clip: '1', hasAudio: true }
    ];
  }

  VE.tab({ id: 'binds', label: 'BINDS', html: HTML, init: init, eager: true });
})();
