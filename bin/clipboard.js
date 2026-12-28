// VE_BINDS — helper nativo macOS (JXA). Uso:
//   osascript -l JavaScript clipboard.js count
//   osascript -l JavaScript clipboard.js copy --seq=<nome>  (foca timeline + Cmd+C)
//   osascript -l JavaScript clipboard.js save <dir>         (snapshot do clipboard -> dir)
//   osascript -l JavaScript clipboard.js paste <dir> --seq=<nome> [--v=N] [--a=N] [insert] [nokeys]
//     --v/--a: track de origem (0 = V1/A1) para colar nas mesmas tracks
//   osascript -l JavaScript clipboard.js attrs <dir> --seq=<nome> --dur=<ticks> --anchor=start|end|fit
//     cola os ATRIBUTOS do bind (efeitos, Movimento, Opacidade, Volume, keyframes) nos clips
//     selecionados, com o clip do clipboard ajustado para a duração <ticks> do clip de destino
//   osascript -l JavaScript clipboard.js undo --seq=<nome>
//
// O snapshot guarda TODOS os tipos do pasteboard, inclusive o formato interno
// do Premiere, então o que volta é o clipe exato (efeitos, keyframes, etc).
ObjC.import('AppKit');
ObjC.import('Foundation');
ObjC.import('CoreGraphics');

function pb() { return $.NSPasteboard.generalPasteboard; }

function writeText(path, text) {
  $.NSString.alloc.initWithUTF8String(text)
    .writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null);
}
function readText(path) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null);
  return s.isNil() ? null : ObjC.unwrap(s);
}

var WINDOW_NAMES = ['Window', 'Janela', 'Ventana', 'Fenêtre', 'Fenster', 'Finestra'];
var TIMELINES_NAMES = ['Timelines', 'Linhas do tempo', 'Linha do tempo', 'Líneas de tiempo', 'Montages', 'Schnittfenster', 'Timeline'];

function firstByName(collection, names) {
  var all = collection.name();
  for (var i = 0; i < names.length; i++) {
    var idx = all.indexOf(names[i]);
    if (idx >= 0) return collection[idx];
  }
  return null;
}

// Foca o painel Timeline clicando em Window › Timelines › <sequência>.
// Funciona mesmo com o painel HTML em foco (onde atalhos de teclado não chegam ao Premiere).
function focusTimeline(se, seqName) {
  var proc = se.processes.whose({ bundleIdentifier: { _beginsWith: 'com.adobe.PremierePro' } })[0];
  proc.frontmost = true;
  if (!seqName) return false;
  var bar = proc.menuBars[0].menuBarItems;
  var win = firstByName(bar, WINDOW_NAMES) || bar[bar.length - 2]; // Window fica antes de Help
  var items = win.menus[0].menuItems;
  var tl = firstByName(items, TIMELINES_NAMES);
  if (!tl) {
    // idioma desconhecido: procura o submenu que contém o nome da sequência
    var n = items.length;
    for (var i = 0; i < n && !tl; i++) {
      try {
        if (items[i].menus.length && items[i].menus[0].menuItems.name().indexOf(seqName) >= 0) tl = items[i];
      } catch (e) {}
    }
  }
  if (!tl) return false;
  var subs = tl.menus[0].menuItems;
  var names = subs.name();
  var idx = names.indexOf(seqName);
  if (idx < 0) return false;
  // o menu não diz qual delas é a ativa, e Shift+3 pula para a próxima: a ação cairia na sequência errada
  if (names.lastIndexOf(seqName) !== idx) throw new Error('Há duas sequências abertas com o nome "' + seqName + '". Feche ou renomeie uma: assim eu não sei em qual aplicar. Nada foi feito.');
  subs[idx].click();
  return true;
}

// O Premiere só importa o clipboard do sistema quando o app é (re)ativado. Clicando no painel ele
// já está em primeiro plano, então usaria a cópia interna antiga. Este próprio processo (invisível,
// sem janela nem ícone no Dock) pega o foco por um instante e devolve: nada aparece na tela.
function reactivatePremiere(se) {
  var proc = se.processes.whose({ bundleIdentifier: { _beginsWith: 'com.adobe.PremierePro' } })[0];
  var app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  app.activateIgnoringOtherApps(true);
  var me = Number($.NSProcessInfo.processInfo.processIdentifier);
  var mine = false;
  for (var i = 0; i < 20 && !mine; i++) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.02));
    mine = Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier) === me;
  }
  if (!mine) { // reserva: se o macOS negar o foco, usa o Finder como antes
    se.processes.byName('Finder').frontmost = true;
    for (var f = 0; f < 20 && proc.frontmost(); f++) delay(0.02);
  }
  delay(0.08);
  proc.frontmost = true;
  for (var j = 0; j < 30 && !proc.frontmost(); j++) delay(0.02);
  delay(0.15);
}

// Quem chamou por tecla de atalho ainda pode estar segurando Cmd/Shift: espera soltar
// (senão o Cmd+V viraria Cmd+Shift+V etc.).
function waitModifiersUp() {
  for (var i = 0; i < 60; i++) {
    if ((Number($.NSEvent.modifierFlags) & 0x1F0000) === 0) return;
    delay(0.025);
  }
}

var EDIT_NAMES = ['Edit', 'Editar', 'Edición', 'Édition', 'Bearbeiten', 'Modifica'];
var ATTRS_RE = /^(paste attributes|colar atributos|pegar atributos|coller les attributs|attribute einf|incolla attributi)/i;

function premiereProc(se) {
  return se.processes.whose({ bundleIdentifier: { _beginsWith: 'com.adobe.PremierePro' } })[0];
}

// Janelas do Premiere vistas pelo sistema. O System Events devolve sempre zero janelas no Premiere 27,
// então não serve para saber se um diálogo abriu.
function dialogIds(pid) {
  var l = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0))) || []; // 1 = só as visíveis
  return l.filter(function (w) {
    var b = w.kCGWindowBounds || {};
    // a camada de um diálogo varia (0 ou 8); menus e dicas ficam em 101+
    return w.kCGWindowOwnerPID === pid && w.kCGWindowLayer < 25 && b.Width > 150 && b.Height > 80;
  }).map(function (w) { return w.kCGWindowNumber; });
}

// Prepara o bin/ve-dialog: ele leva a janela que abrir para fora da tela e confirma, sem ela aparecer.
// Tem de estar pronto ANTES do clique no menu. null = não rodou (usa o modo com a janela à vista).
function hider(pid) {
  try {
    var me = ObjC.unwrap($.NSProcessInfo.processInfo.arguments).map(function (a) { return ObjC.unwrap(a); })
      .filter(function (a) { return /clipboard\.js$/.test(a); })[0];
    var bin = me.replace(/clipboard\.js$/, 've-dialog');
    if (!$.NSFileManager.defaultManager.isExecutableFileAtPath(bin)) return null;
    var t = $.NSTask.alloc.init, out = $.NSPipe.pipe;
    t.launchPath = bin; t.arguments = [String(pid)]; t.standardOutput = out; t.standardError = $.NSFileHandle.fileHandleWithNullDevice;
    t.launch;
    var h = out.fileHandleForReading, first = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(h.availableData, 4)) || '';
    if (first.indexOf('READY') !== 0) return null;
    return function () {
      var txt = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(h.readDataToEndOfFile, 4)) || '';
      return txt.trim();
    };
  } catch (e) { return null; }
}
function noDialog(what) { return new Error('A janela de ' + what + ' não abriu no Premiere, então nada foi aplicado. Confira se o clip está selecionado e tente de novo.'); }
function stuckDialog(what) { return new Error('A janela de ' + what + ' ficou aberta no Premiere. Confirme ou cancele por lá.'); }

// click: abre o diálogo (só na primeira vez)
function runDialog(se, pid, click, what) {
  var before = dialogIds(pid), done = hider(pid);
  if (click) click();
  if (!done) return confirmDialog(se, pid, before, what);
  var r = done();
  if (/OK$/.test(r)) return;
  throw /STUCK/.test(r) ? stuckDialog(what) : noDialog(what);
}

// Espera um diálogo NOVO abrir e só então aperta Return (= OK). Sem diálogo, não aperta nada:
// Return na timeline renderiza e volta o playhead para o início.
function confirmDialog(se, pid, before, what) {
  var id = null;
  for (var j = 0; j < 100 && id === null; j++) {
    delay(0.05);
    dialogIds(pid).forEach(function (n) { if (before.indexOf(n) < 0) id = n; });
  }
  if (id === null) throw noDialog(what);
  var proc = premiereProc(se);
  delay(0.15);
  for (var t = 0; t < 3; t++) {
    if (dialogIds(pid).indexOf(id) < 0) return;
    if (!proc.frontmost()) { proc.frontmost = true; delay(0.2); }
    se.keyCode(36);
    for (var k = 0; k < 40; k++) { delay(0.05); if (dialogIds(pid).indexOf(id) < 0) return; }
  }
  throw stuckDialog(what);
}

// Editar › Colar atributos..., depois Return na janela (ela não tem botões acessíveis).
function pasteAttributes(seqName) {
  waitModifiersUp();
  var se = Application('System Events');
  reactivatePremiere(se);
  if (!focusTimeline(se, seqName)) se.keyCode(20, { using: 'shift down' });
  delay(0.2);
  var proc = premiereProc(se);
  var bar = proc.menuBars[0].menuBarItems;
  var edit = firstByName(bar, EDIT_NAMES) || bar[2];
  var items = edit.menus[0].menuItems;
  var names = items.name();
  var item = null;
  for (var i = 0; i < names.length; i++) if (ATTRS_RE.test(String(names[i] || ''))) { item = items[i]; break; }
  if (!item) throw new Error('Não achei Editar › Colar atributos no menu do Premiere.');
  // enabled() não serve: o Premiere só atualiza o estado do menu quando ele abre (a seleção é conferida antes, no painel)
  runDialog(se, proc.unixId(), function () { item.click(); }, 'Colar atributos');
  return 'ok';
}

// Clica num item do menu do Premiere. levels: [[regex PT/EN do 1º nível], [2º nível], ...]
// dialogs: quantas janelas confirmar com Return depois do clique (ex.: Aninhar pede um nome).
function menuItem(levels) {
  var se = Application('System Events');
  var proc = premiereProc(se);
  var cur = proc.menuBars[0].menuBarItems, item = null;
  for (var l = 0; l < levels.length; l++) {
    var res = levels[l].map(function (x) { return new RegExp('^(' + x + ')', 'i'); });
    var names = cur.name();
    item = null;
    for (var i = 0; i < names.length && !item; i++) {
      var n = String(names[i] || '').replace(/…$|\.\.\.$/, '');
      for (var r = 0; r < res.length; r++) if (res[r].test(n)) { item = cur[i]; break; }
    }
    if (!item) return null;
    if (l < levels.length - 1) cur = item.menus[0].menuItems;
  }
  return item;
}
function clickMenu(levels, dialogs, seqName, needTimeline) {
  waitModifiersUp();
  var se = Application('System Events');
  reactivatePremiere(se);
  if (needTimeline && !focusTimeline(se, seqName)) se.keyCode(20, { using: 'shift down' });
  delay(0.2);
  var proc = premiereProc(se);
  var item = menuItem(levels);
  if (!item) throw new Error('Não achei esse comando no menu do Premiere (' + levels.map(function (l) { return l[0]; }).join(' › ') + ').');
  // o Premiere só atualiza o "ligado/desligado" dos menus quando eles abrem: não dá para confiar em enabled()
  var pid = proc.unixId();
  for (var d = 0; d < dialogs; d++) {
    runDialog(se, pid, d === 0 ? function () { item.click(); } : null, 'confirmação');
  }
  if (!dialogs) item.click();
  return 'ok';
}

// Salva a imagem do clipboard (print, imagem copiada do navegador) como PNG.
function saveImage(out) {
  var p = pb();
  var types = ['public.png', 'public.tiff', 'public.jpeg'];
  var data = null;
  for (var i = 0; i < types.length && !data; i++) {
    var d = p.dataForType(types[i]);
    if (!d.isNil()) data = d;
  }
  if (!data) {
    var img = $.NSImage.alloc.initWithPasteboard(p);
    if (img.isNil()) throw new Error('Não tem imagem no clipboard. Copie uma imagem (ou tire um print com Cmd+Ctrl+Shift+4) e tente de novo.');
    data = img.TIFFRepresentation;
  }
  var rep = $.NSBitmapImageRep.imageRepWithData(data);
  if (rep.isNil()) throw new Error('Não consegui ler a imagem do clipboard.');
  var png = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
  $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError($(out).stringByDeletingLastPathComponent, true, $(), $());
  if (!png.writeToFileAtomically(out, true)) throw new Error('Não consegui salvar a imagem em ' + out);
  return JSON.stringify({ ok: true, w: Number(rep.pixelsWide), h: Number(rep.pixelsHigh) });
}

// Ajusta o clip do clipboard para a duração do clip de destino (dt, em ticks), para o Premiere
// não esticar nada sozinho, e move os keyframes conforme a âncora:
//   start: keyframes no mesmo lugar a partir do início do clip
//   end:   a animação fica grudada no fim do clip
//   fit:   a animação estica/encolhe para ocupar o clip inteiro
function retime(xml, dtStr, anchor) {
  var m = /<TrackItem Version="\d+">[\s\S]*?<Start>(-?\d+)<\/Start>\s*<End>(-?\d+)<\/End>/.exec(xml);
  if (!m || !dtStr) return xml;
  var S = BigInt(m[1]), E = BigInt(m[2]), ds = E - S, dt = BigInt(dtStr);
  if (ds <= 0n || dt <= 0n) return xml;
  var inPt = null;
  xml = xml.replace(/<Start>(-?\d+)<\/Start>(\s*)<End>(-?\d+)<\/End>/g, function (all, a, sp, b) {
    return BigInt(b) - BigInt(a) === ds ? '<Start>' + a + '</Start>' + sp + '<End>' + (BigInt(a) + dt) + '</End>' : all;
  });
  xml = xml.replace(/<InPoint>(-?\d+)<\/InPoint>(\s*)<OutPoint>(-?\d+)<\/OutPoint>/g, function (all, a, sp, b) {
    if (BigInt(b) - BigInt(a) !== ds) return all;
    if (inPt === null) inPt = BigInt(a);
    return '<InPoint>' + a + '</InPoint>' + sp + '<OutPoint>' + (BigInt(a) + dt) + '</OutPoint>';
  });
  if (anchor !== 'end' && anchor !== 'fit') return xml;
  if (inPt === null) return xml;
  return xml.replace(/<Keyframes>([^<]*)<\/Keyframes>/g, function (all, body) {
    var out = body.split(';').map(function (k) {
      if (!k) return k;
      var c = k.indexOf(',');
      var t;
      try { t = BigInt(k.slice(0, c)); } catch (e) { return k; }
      var nt = anchor === 'end' ? t + (dt - ds) : inPt + ((t - inPt) * dt) / ds;
      return String(nt) + k.slice(c);
    });
    return '<Keyframes>' + out.join(';') + '</Keyframes>';
  });
}

function keys(combo, seqName) {
  waitModifiersUp();
  var se = Application('System Events');
  if (combo === 'paste' || combo === 'insert') reactivatePremiere(se);
  if (!focusTimeline(se, seqName)) {
    // plano B: Shift+3 = atalho padrão "Timeline" (tecla física 3, independe do layout)
    se.keyCode(20, { using: 'shift down' });
  }
  delay(0.2);
  if (combo === 'copy') se.keyCode(8, { using: 'command down' });               // C
  else if (combo === 'undo') se.keyCode(6, { using: 'command down' });          // Z
  else if (combo === 'insert') se.keyCode(9, { using: ['command down', 'shift down'] }); // Shift+Cmd+V
  else se.keyCode(9, { using: 'command down' });                                  // V
}

function save(dir) {
  $.NSFileManager.defaultManager
    .createDirectoryAtPathWithIntermediateDirectoriesAttributesError(dir, true, $(), null);
  var items = pb().pasteboardItems;
  var out = [];
  var bytes = 0;
  for (var i = 0; i < items.count; i++) {
    var item = items.objectAtIndex(i);
    var types = item.types;
    var entry = [];
    for (var j = 0; j < types.count; j++) {
      var t = ObjC.unwrap(types.objectAtIndex(j));
      var data = item.dataForType(t);
      if (data.isNil()) continue;
      var f = 'item' + i + '_' + j + '.bin';
      data.writeToFileAtomically(dir + '/' + f, true);
      bytes += Number(data.length);
      entry.push({ type: t, file: f });
    }
    out.push(entry);
  }
  writeText(dir + '/pasteboard.json', JSON.stringify(out));
  return JSON.stringify({ ok: true, items: out.length, bytes: bytes,
    types: out.length ? out[0].map(function (e) { return e.type; }) : [] });
}

// O Premiere grava junto um ID da instância (GUID em UTF-16, ~72 bytes). Se ao colar ele vê o
// próprio ID, ignora o XML e usa o clipboard interno (= a última cópia feita). Trocamos esse ID
// por um aleatório no mesmo formato, para ele ler os dados do bind como vindos de outra instância.
function freshInstanceId(d) {
  if (Number(d.length) > 200) return d;
  var s = $.NSString.alloc.initWithDataEncoding(d, $.NSUTF16LittleEndianStringEncoding);
  if (s.isNil()) return d;
  var str = ObjC.unwrap(s);
  if (!/^[0-9a-fA-F-]{16,}$/.test(str)) return d;
  var hex = '0123456789abcdef';
  var fresh = str.replace(/[0-9a-fA-F]/g, function () { return hex[Math.floor(Math.random() * 16)]; });
  return $(fresh).dataUsingEncoding($.NSUTF16LittleEndianStringEncoding);
}

// Renumera as tracks da minissequência do Premiere (CopyPasteSequence) somando `off`,
// para o clipe colado cair na mesma track de onde foi copiado (ex.: track 0 -> 2 = V3).
function shiftGroup(xml, groupTag, trackTag, off) {
  if (!off) return xml;
  var uids = [];
  xml = xml.replace(new RegExp('<' + groupTag + ' [\\s\\S]*?</' + groupTag + '>'), function (block) {
    return block.replace(/<Track Index="(\d+)" ObjectURef="([^"]+)"\/>/g, function (m, i, uid) {
      uids.push(uid);
      return '<Track Index="' + (Number(i) + off) + '" ObjectURef="' + uid + '"/>';
    });
  });
  uids.forEach(function (uid) {
    var re = new RegExp('<' + trackTag + ' ObjectUID="' + uid + '"[\\s\\S]*?</ClipTrack>');
    xml = xml.replace(re, function (block) {
      return block.replace(/<Index>(\d+)<\/Index>/g, function (m, i) { return '<Index>' + (Number(i) + off) + '</Index>'; });
    });
  });
  return xml;
}

function shiftTracks(d, offV, offA, xform) {
  if (!offV && !offA && !xform) return d;
  var s = $.NSString.alloc.initWithDataEncoding(d, $.NSUTF8StringEncoding);
  if (s.isNil()) return d;
  var xml = ObjC.unwrap(s);
  if (xml.indexOf('<PremiereData') < 0) return d;
  if (xform) xml = xform(xml);
  xml = shiftGroup(xml, 'VideoTrackGroup', 'VideoClipTrack', offV);
  xml = shiftGroup(xml, 'AudioTrackGroup', 'AudioClipTrack', offA);
  return $(xml).dataUsingEncoding($.NSUTF8StringEncoding);
}

function restore(dir, offV, offA, xform) {
  var txt = readText(dir + '/pasteboard.json');
  if (!txt) throw new Error('Snapshot não encontrado em ' + dir);
  var data = JSON.parse(txt);
  var objs = $.NSMutableArray.array;
  data.forEach(function (entry) {
    var pi = $.NSPasteboardItem.alloc.init;
    entry.forEach(function (e) {
      var d = $.NSData.dataWithContentsOfFile(dir + '/' + e.file);
      if (!d.isNil()) pi.setDataForType(shiftTracks(freshInstanceId(d), offV, offA, xform), e.type);
    });
    objs.addObject(pi);
  });
  pb().clearContents;
  if (!pb().writeObjects(objs)) throw new Error('Falha ao escrever no clipboard');
}

function run(argv) {
  try {
    var cmd = argv[0];
    if (cmd === 'count') return String(pb().changeCount);
    var seq = (argv.filter(function (a) { return a.indexOf('--seq=') === 0; })[0] || '').slice(6);
    if (cmd === 'copy') { keys('copy', seq); return 'ok'; }
    if (cmd === 'undo') { keys('undo', seq); return 'ok'; }
    if (cmd === 'save') return save(argv[1]);
    var num = function (k) {
      var a = argv.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0];
      return a ? Math.max(0, parseInt(a.split('=')[1], 10) || 0) : 0;
    };
    var opt = function (k) {
      var a = argv.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0];
      return a ? a.slice(k.length + 3) : '';
    };
    if (cmd === 'attrs') {
      var dur = opt('dur'), anchor = opt('anchor') || 'start';
      restore(argv[1], 0, 0, function (xml) { return retime(xml, dur, anchor); });
      delay(0.05);
      return pasteAttributes(seq);
    }
    if (cmd === 'menu') {
      var lv = JSON.parse(opt('path'));
      if (opt('dry')) { var it = menuItem(lv); return it ? it.name() + ' · ' + (it.enabled() ? 'ligado' : 'desligado') : 'NAO ACHEI'; }
      return clickMenu(lv, Number(opt('dialogs') || 0), seq, opt('timeline') !== '0');
    }
    if (cmd === 'image') return saveImage(argv[1]);
    if (cmd === 'retime') { // só para teste: imprime o XML ajustado
      var txt = readText(argv[1]);
      return retime(txt, opt('dur'), opt('anchor') || 'start');
    }
    if (cmd === 'paste') {
      restore(argv[1], num('v'), num('a'));
      if (argv.indexOf('nokeys') < 0) { delay(0.05); keys(argv.indexOf('insert') >= 0 ? 'insert' : 'paste', seq); }
      return 'ok';
    }
    return 'ERR comando desconhecido';
  } catch (e) {
    return 'ERR ' + e.message;
  }
}
