// VE_HUB — lado ExtendScript (Premiere Pro). Seções: núcleo + BINDS (vb_) + DOWNLOAD/ASSETS (vh_)
// BINDS só lê informação da timeline; a cópia/cola real é feita pelo clipboard nativo
// do Premiere (bin/clipboard.js), que preserva efeitos, keyframes, velocidade, volume etc.

function vb_json(o) {
  // JSON mínimo (ExtendScript não tem JSON nativo garantido)
  if (o === null || o === undefined) return "null";
  var t = typeof o;
  if (t === "number") return isFinite(o) ? String(o) : "null";
  if (t === "boolean") return o ? "true" : "false";
  if (t === "string") {
    return '"' + o.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
      .replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t") + '"';
  }
  if (o instanceof Array) {
    var a = [];
    for (var i = 0; i < o.length; i++) a.push(vb_json(o[i]));
    return "[" + a.join(",") + "]";
  }
  var p = [];
  for (var k in o) if (o.hasOwnProperty(k)) p.push(vb_json(k) + ":" + vb_json(o[k]));
  return "{" + p.join(",") + "}";
}

var VB_EPS = 0.0005; // segundos de folga ao comparar tempos

// Lê os clipes selecionados percorrendo as tracks, para saber em que track cada um está.
function vb_selection() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Nenhuma sequência aberta." });
    var found = [];
    var kinds = [["v", seq.videoTracks], ["a", seq.audioTracks]];
    for (var k = 0; k < kinds.length; k++) {
      var tracks = kinds[k][1];
      for (var t = 0; t < tracks.numTracks; t++) {
        var clips = tracks[t].clips;
        for (var c = 0; c < clips.numItems; c++) {
          var ti = clips[c];
          if (!ti.isSelected()) continue;
          var path = "";
          try { if (ti.projectItem) path = ti.projectItem.getMediaPath(); } catch (e1) {}
          found.push({ kind: kinds[k][0], track: t, s: ti.start.seconds, e: ti.end.seconds,
                       name: ti.name, media: kinds[k][0] === "a" ? "Audio" : "Video", path: path });
        }
      }
    }
    if (!found.length) return vb_json({ ok: false, error: "Selecione um ou mais clipes na timeline." });

    var start = null, end = null, minT = { v: null, a: null };
    for (var i = 0; i < found.length; i++) {
      var f = found[i];
      if (start === null || f.s < start) start = f.s;
      if (end === null || f.e > end) end = f.e;
      if (minT[f.kind] === null || f.track < minT[f.kind]) minT[f.kind] = f.track;
    }
    var items = [], layout = [];
    for (var j = 0; j < found.length; j++) {
      var g = found[j];
      items.push({ name: g.name, media: g.media, path: g.path });
      layout.push({ kind: g.kind, track: g.track - minT[g.kind], s: g.s - start, e: g.e - start });
    }
    // origin: track mais baixa de cada tipo (0 = V1/A1), para colar de volta nas mesmas tracks
    return vb_json({ ok: true, seq: seq.name, items: items, layout: layout, duration: end - start,
                     origin: { v: minT.v === null ? -1 : minT.v, a: minT.a === null ? -1 : minT.a } });
  } catch (err) {
    return vb_json({ ok: false, error: String(err) });
  }
}

function vb_ensureTracks(seq, kind, needed) {
  var tracks = kind === "v" ? seq.videoTracks : seq.audioTracks;
  var missing = needed - tracks.numTracks;
  if (missing <= 0) return true;
  try {
    app.enableQE();
    var q = qe.project.getActiveSequence();
    if (kind === "v") q.addTracks(missing, tracks.numTracks, 0);
    else q.addTracks(0, 0, missing, 1, tracks.numTracks, 0, 0);
  } catch (e) {}
  tracks = kind === "v" ? seq.videoTracks : seq.audioTracks;
  return tracks.numTracks >= needed;
}

// Garante que a sequência tenha tracks suficientes para colar nas tracks de origem.
function vb_ensureForPaste(need) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return "0";
    if (need.v > 0) vb_ensureTracks(seq, "v", need.v);
    if (need.a > 0) vb_ensureTracks(seq, "a", need.a);
    return "1";
  } catch (e) { return "0"; }
}

// Total de clipes na sequência ativa: usado para saber quando o Premiere terminou de colar.
function vb_clipCount() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return "-1";
    var n = 0, groups = [seq.videoTracks, seq.audioTracks];
    for (var g = 0; g < groups.length; g++)
      for (var t = 0; t < groups[g].numTracks; t++) n += groups[g][t].clips.numItems;
    return String(n);
  } catch (e) { return "-1"; }
}

function vb_hostVersion() {
  try { return app.version; } catch (e) { return ""; }
}

function vb_activeSeq() {
  try { var s = app.project.activeSequence; return s ? s.name : ""; } catch (e) { return ""; }
}

// ======================================================================
// Funções compartilhadas pelas abas DOWNLOAD e ASSETS (prefixo vh_)
// ======================================================================

// no Windows o Premiere devolve o caminho com o prefixo \\?\
function vh_projectFile() { return String(app.project.path || "").replace(/^\\\\\?\\/, ""); }

function vh_projectPath() {
  try { return app.project && app.project.path ? vh_projectFile() : ""; } catch (e) { return ""; }
}

// Acha (ou cria) a pasta do Projeto seguindo um caminho, ex.: ["YT Downloads", "Vídeos"].
function vh_bin(names) {
  var parent = app.project.rootItem;
  for (var i = 0; i < names.length; i++) {
    var found = null;
    for (var c = 0; c < parent.children.numItems; c++) {
      var it = parent.children[c];
      if (it.type === ProjectItemType.BIN && it.name === names[i]) { found = it; break; }
    }
    parent = found || parent.createBin(names[i]);
  }
  return parent;
}

function vh_samePath(a, b) {
  return String(a).replace(/\\/g, "/").toLowerCase() === String(b).replace(/\\/g, "/").toLowerCase();
}

// Procura no projeto inteiro um item que já aponte para esse arquivo (evita importar duplicado).
// Se o item achado estiver offline (ex.: veio de um template, ou o projeto abriu antes do disco),
// religa ao arquivo antes de reaproveitar; se não der, ignora o item e o arquivo é importado de novo.
function vh_findByPath(item, file) {
  for (var c = 0; c < item.children.numItems; c++) {
    var it = item.children[c];
    if (it.type === ProjectItemType.BIN) {
      var r = vh_findByPath(it, file);
      if (r) return r;
    } else {
      try {
        if (!vh_samePath(it.getMediaPath(), file)) continue;
        if (it.isOffline() && new File(file).exists) {
          try { it.changeMediaPath(file, true); } catch (e2) {}
        }
        if (!it.isOffline()) return it;
      } catch (e) {}
    }
  }
  return null;
}

// Importa arquivos numa pasta do projeto. files: array de caminhos; bin: array de nomes.
function vh_importFiles(files, bin) {
  try {
    if (!app.project) return vb_json({ ok: false, error: "Abra um projeto no Premiere." });
    var target = vh_bin(bin);
    var todo = [];
    for (var i = 0; i < files.length; i++) if (!vh_findByPath(app.project.rootItem, files[i])) todo.push(files[i]);
    if (todo.length) app.project.importFiles(todo, true, target, false);
    for (var j = 0; j < todo.length; j++)
      if (!vh_findByPath(app.project.rootItem, todo[j])) return vb_json({ ok: false, error: "O Premiere não importou " + new File(todo[j]).name });
    return vb_json({ ok: true, imported: todo.length, skipped: files.length - todo.length });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// A track [i] está livre entre t0 e t1?
function vh_free(track, t0, t1) {
  for (var c = 0; c < track.clips.numItems; c++) {
    var cl = track.clips[c];
    if (cl.start.seconds < t1 - VB_EPS && cl.end.seconds > t0 + VB_EPS) return false;
  }
  return true;
}

// Coloca um arquivo no playhead, na primeira track livre (sem cortar nada que já está na timeline).
// kind: "audio" | "video" | "image"
function vh_placeAtPlayhead(file, bin, kind) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var item = vh_findByPath(app.project.rootItem, file);
    if (!item) {
      app.project.importFiles([file], true, vh_bin(bin), false);
      item = vh_findByPath(app.project.rootItem, file);
    }
    if (!item) return vb_json({ ok: false, error: "O Premiere não conseguiu importar o arquivo." });

    var t0 = seq.getPlayerPosition().seconds;
    var dur = 5;
    try { dur = item.getOutPoint().seconds - item.getInPoint().seconds; } catch (e1) {}
    if (!(dur > 0)) dur = 5;
    var t1 = t0 + dur;

    var hasVideo = kind !== "audio";
    var group = hasVideo ? seq.videoTracks : seq.audioTracks;
    var idx = -1;
    for (var t = 0; t < 99; t++) {
      if (t >= group.numTracks) vb_ensureTracks(seq, hasVideo ? "v" : "a", t + 1);
      if (t >= group.numTracks) break;
      var ok = vh_free(group[t], t0, t1);
      // vídeo com áudio: a track de áudio de mesmo número também precisa estar livre
      if (ok && kind === "video") {
        if (t >= seq.audioTracks.numTracks) vb_ensureTracks(seq, "a", t + 1);
        if (t < seq.audioTracks.numTracks) ok = vh_free(seq.audioTracks[t], t0, t1);
      }
      if (ok) { idx = t; break; }
    }
    if (idx < 0) return vb_json({ ok: false, error: "Não achei track livre no playhead." });
    group[idx].overwriteClip(item, t0);
    return vb_json({ ok: true, track: (hasVideo ? "V" : "A") + (idx + 1), name: item.name });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// ======================================================================
// BINDS: arrastar para a timeline
// O painel arrasta um arquivo-marcador de 1 quadro (VE_DROP_<id>). O Premiere solta onde o
// usuário escolheu; aqui achamos esse ponto (track + tempo), tiramos o marcador e o bind é
// colado ali.
// ======================================================================

function vb_isDrop(ti, tag) {
  try {
    if (String(ti.name).indexOf(tag) >= 0) return true;
    return ti.projectItem && String(ti.projectItem.getMediaPath()).indexOf(tag) >= 0;
  } catch (e) { return false; }
}

// "Assinatura" da timeline (todas as tracks e clipes), sem o marcador.
function vb_sig(tag) {
  var seq = app.project.activeSequence;
  if (!seq) return "";
  var out = [], groups = [["v", seq.videoTracks], ["a", seq.audioTracks]];
  for (var g = 0; g < groups.length; g++) {
    var tracks = groups[g][1];
    for (var t = 0; t < tracks.numTracks; t++) {
      var clips = tracks[t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        if (tag && vb_isDrop(clips[c], tag)) continue;
        out.push(groups[g][0] + t + ":" + clips[c].start.ticks + "-" + clips[c].end.ticks);
      }
    }
  }
  return out.join("|");
}

function vb_snapshot() {
  try { return vb_sig(""); } catch (e) { return ""; }
}

// Onde o marcador caiu?
function vb_findDrop(tag) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ found: false, error: "Abra uma sequência na timeline." });
    var groups = [["v", seq.videoTracks], ["a", seq.audioTracks]];
    for (var g = 0; g < groups.length; g++) {
      var tracks = groups[g][1];
      for (var t = 0; t < tracks.numTracks; t++) {
        var clips = tracks[t].clips;
        for (var c = 0; c < clips.numItems; c++) {
          if (!vb_isDrop(clips[c], tag)) continue;
          return vb_json({ found: true, kind: groups[g][0], track: t, ticks: String(clips[c].start.ticks),
                           seconds: clips[c].start.seconds, seq: seq.name, sig: vb_sig(tag) });
        }
      }
    }
    return vb_json({ found: false, seq: seq.name });
  } catch (e) { return vb_json({ found: false, error: String(e) }); }
}

function vb_collectDropItems(item, tag, out) {
  for (var c = 0; c < item.children.numItems; c++) {
    var it = item.children[c];
    if (it.type === ProjectItemType.BIN) vb_collectDropItems(it, tag, out);
    else if (String(it.name).indexOf(tag) >= 0) out.push(it);
  }
}

// Tira o marcador da timeline e do painel Projeto.
function vb_removeDrop(tag) {
  var removed = 0;
  try {
    var seq = app.project.activeSequence;
    if (seq) {
      var groups = [seq.videoTracks, seq.audioTracks];
      for (var g = 0; g < groups.length; g++)
        for (var t = 0; t < groups[g].numTracks; t++) {
          var clips = groups[g][t].clips;
          for (var c = clips.numItems - 1; c >= 0; c--)
            if (vb_isDrop(clips[c], tag)) { clips[c].remove(false, false); removed++; }
        }
    }
    var items = [];
    vb_collectDropItems(app.project.rootItem, tag, items);
    if (items.length) {
      var bin = app.project.rootItem.createBin("VE_DROP_LIXO");
      for (var i = 0; i < items.length; i++) items[i].moveBin(bin);
      bin.deleteBin();
    }
    return vb_json({ ok: true, removed: removed, items: items.length });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vb_setPlayhead(ticks) {
  try { app.project.activeSequence.setPlayerPosition(String(ticks)); return "1"; } catch (e) { return "0"; }
}

// ======================================================================
// BINDS: efeitos (colar atributos), efeitos do Premiere, tamanho inteligente
// ======================================================================

// Clips selecionados agrupados por posição (vídeo + áudio linkados ficam juntos).
// groups: [{ dur: ticks, items: [[tipo, track, índice]] }]
function vb_fxTargets() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var byPos = {}, order = [], all = [];
    var groups = [["v", seq.videoTracks], ["a", seq.audioTracks]];
    for (var g = 0; g < groups.length; g++) {
      var tracks = groups[g][1];
      for (var t = 0; t < tracks.numTracks; t++) {
        var clips = tracks[t].clips;
        for (var c = 0; c < clips.numItems; c++) {
          var ti = clips[c];
          if (!ti.isSelected()) continue;
          var key = ti.start.ticks + "-" + ti.end.ticks;
          if (!byPos[key]) {
            byPos[key] = { dur: String(Number(ti.end.ticks) - Number(ti.start.ticks)), items: [] };
            byPos[key].dur = vh_subTicks(ti.end.ticks, ti.start.ticks);
            order.push(key);
          }
          byPos[key].items.push([groups[g][0], t, c]);
          all.push([groups[g][0], t, c]);
        }
      }
    }
    var out = [];
    for (var i = 0; i < order.length; i++) out.push(byPos[order[i]]);
    if (!out.length) return vb_json({ ok: false, error: "Selecione na timeline os clips que vão receber o efeito." });
    return vb_json({ ok: true, seq: seq.name, groups: out, all: all });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// diferença de ticks sem perder precisão (ticks passam de 2^53 em timecodes altos)
function vh_subTicks(a, b) {
  a = String(a); b = String(b);
  var d = Number(a) - Number(b);
  if (Math.abs(Number(a)) < 9e15) return String(d);
  // números grandes: subtrai como texto (ambos positivos e a >= b)
  var res = "", carry = 0, i = a.length - 1, j = b.length - 1;
  while (i >= 0) {
    var x = Number(a.charAt(i)) - carry - (j >= 0 ? Number(b.charAt(j)) : 0);
    carry = x < 0 ? 1 : 0;
    res = String(x < 0 ? x + 10 : x) + res;
    i--; j--;
  }
  return res.replace(/^0+(?=\d)/, "");
}

// Seleciona exatamente estes clips: [[tipo, track, índice]]
function vb_select(list) {
  try {
    var seq = app.project.activeSequence;
    var groups = { v: seq.videoTracks, a: seq.audioTracks };
    var want = {};
    for (var i = 0; i < list.length; i++) want[list[i].join(":")] = true;
    var kinds = ["v", "a"];
    for (var k = 0; k < kinds.length; k++) {
      var tracks = groups[kinds[k]];
      for (var t = 0; t < tracks.numTracks; t++) {
        var clips = tracks[t].clips;
        for (var c = 0; c < clips.numItems; c++) {
          var on = !!want[kinds[k] + ":" + t + ":" + c];
          if (clips[c].isSelected() !== on) clips[c].setSelected(on, true);
        }
      }
    }
    return "1";
  } catch (e) { return "0"; }
}

// Efeitos do Premiere (para a busca rápida)
function vh_effectList() {
  try {
    app.enableQE();
    return vb_json({ ok: true, v: qe.project.getVideoEffectList(), a: qe.project.getAudioEffectList() });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Aplica um efeito do Premiere (pelo nome) nos clips selecionados do tipo certo.
function vh_applyNative(name, audio) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    app.enableQE();
    var fx = audio ? qe.project.getAudioEffectByName(name) : qe.project.getVideoEffectByName(name);
    if (!fx) return vb_json({ ok: false, error: "Efeito não encontrado: " + name });
    var qs = qe.project.getActiveSequence();
    var tracks = audio ? seq.audioTracks : seq.videoTracks;
    var n = 0;
    for (var t = 0; t < tracks.numTracks; t++) {
      var clips = tracks[t].clips, starts = {};
      for (var c = 0; c < clips.numItems; c++) if (clips[c].isSelected()) starts[String(clips[c].start.ticks)] = true;
      var qt = audio ? qs.getAudioTrackAt(t) : qs.getVideoTrackAt(t);
      for (var i = 0; i < qt.numItems; i++) {
        var qi = qt.getItemAt(i);
        if (!qi || qi.type !== "Clip" || !starts[String(qi.start.ticks)]) continue;
        if (audio) qi.addAudioEffect(fx); else qi.addVideoEffect(fx);
        n++;
      }
    }
    if (!n) return vb_json({ ok: false, error: "Selecione na timeline os clips de " + (audio ? "áudio" : "vídeo") + " que vão receber o efeito." });
    return vb_json({ ok: true, clips: n });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Clips que não estavam na assinatura "antes" (ver vb_sig)
function vb_newClips(before) {
  var seq = app.project.activeSequence, had = {}, out = [];
  var parts = String(before || "").split("|");
  for (var i = 0; i < parts.length; i++) had[parts[i]] = (had[parts[i]] || 0) + 1;
  var groups = [["v", seq.videoTracks], ["a", seq.audioTracks]];
  for (var g = 0; g < groups.length; g++)
    for (var t = 0; t < groups[g][1].numTracks; t++) {
      var clips = groups[g][1][t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        var k = groups[g][0] + t + ":" + clips[c].start.ticks + "-" + clips[c].end.ticks;
        if (had[k]) had[k]--; else out.push({ kind: groups[g][0], ti: clips[c], track: t });
      }
    }
  return out;
}

// TAMANHO INTELIGENTE: os clips recém-colados terminam no próximo corte da timeline (tracks de vídeo).
function vb_extendToCut(before) {
  try {
    var seq = app.project.activeSequence;
    var fresh = vb_newClips(before);
    if (!fresh.length) return vb_json({ ok: false, error: "não achei os clips colados" });
    var isNew = {};
    for (var i = 0; i < fresh.length; i++) isNew[fresh[i].kind + fresh[i].track + ":" + fresh[i].ti.start.ticks] = true;
    var cuts = [];
    for (var t = 0; t < seq.videoTracks.numTracks; t++) {
      var clips = seq.videoTracks[t].clips;
      for (var c = 0; c < clips.numItems; c++) {
        if (isNew["v" + t + ":" + clips[c].start.ticks]) continue;
        cuts.push(clips[c].start.seconds, clips[c].end.seconds);
      }
    }
    cuts.sort(function (a, b) { return a - b; });
    var frame = 1 / 30;
    try { frame = Number(seq.timebase) / 254016000000; } catch (e0) {}
    var start = fresh[0].ti.start.seconds;
    for (var f = 1; f < fresh.length; f++) start = Math.min(start, fresh[f].ti.start.seconds);
    var cut = null;
    for (var k = 0; k < cuts.length; k++) if (cuts[k] > start + 2 * frame) { cut = cuts[k]; break; }
    if (cut === null) return vb_json({ ok: false, error: "sem corte depois do playhead" });
    var changed = 0, tooShort = 0;
    for (var j = 0; j < fresh.length; j++) {
      var ti = fresh[j].ti;
      var tm = new Time();
      tm.seconds = cut;
      ti.end = tm;
      if (Math.abs(ti.end.seconds - cut) < frame / 2) changed++; else tooShort++;
    }
    return vb_json({ ok: true, changed: changed, tooShort: tooShort, at: cut });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// ======================================================================
// EDIT: ferramentas rápidas (camada de ajuste, espelhar, transformar, colar imagem, duplicar, desaninhar)
// ======================================================================

function vt_selected(seq) {
  var out = [], groups = [["v", seq.videoTracks], ["a", seq.audioTracks]];
  for (var g = 0; g < groups.length; g++) {
    var tracks = groups[g][1];
    for (var t = 0; t < tracks.numTracks; t++) {
      for (var c = 0; c < tracks[t].clips.numItems; c++) {
        var ti = tracks[t].clips[c];
        if (ti.isSelected()) out.push({ kind: groups[g][0], t: t, c: c, ti: ti });
      }
    }
  }
  return out;
}

// pasta do projeto aberto (onde fica o .prproj)
function vt_projectDir() {
  var p = vh_projectFile();
  if (!p) return vb_json({ ok: false, error: "Salve o projeto primeiro (a imagem vai para a pasta dele)." });
  return vb_json({ ok: true, dir: p.replace(/[\\\/][^\\\/]*$/, ""), name: String(app.project.name || "").replace(/\.prproj$/i, "") });
}

// Efeito de vídeo pelo nome (aceita nomes em português e inglês) nos clips de vídeo selecionados.
function vt_addEffect(names) {
  try {
    app.enableQE();
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var fx = null, used = "";
    var list = vefx_like_list(qe.project.getVideoEffectList());
    for (var n = 0; n < names.length && !fx; n++) {
      var re = new RegExp("^" + names[n] + "$", "i");
      for (var i = 0; i < list.length; i++) if (re.test(list[i])) { fx = qe.project.getVideoEffectByName(list[i]); used = list[i]; break; }
    }
    if (!fx) return vb_json({ ok: false, error: "Efeito não encontrado no Premiere: " + names[0] });
    var qSeq = qe.project.getActiveSequence(), sel = vt_selected(seq), done = 0;
    for (var s = 0; s < sel.length; s++) {
      if (sel[s].kind !== "v") continue;
      var q = vt_findQE(qSeq.getVideoTrackAt(sel[s].t), sel[s].ti);
      if (q) { q.addVideoEffect(fx); done++; }
    }
    if (!done) return vb_json({ ok: false, error: "Selecione um clip de vídeo na timeline." });
    return vb_json({ ok: true, clips: done, name: used });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vefx_like_list(list) {
  var out = [];
  if (!list) return out;
  var n = list.length === undefined ? list.numItems : list.length;
  for (var i = 0; i < n; i++) if (list[i]) out.push(String(list[i]));
  return out;
}

function vt_findQE(qTrack, clip) {
  var target = String(clip.start.ticks);
  for (var i = 0; i < qTrack.numItems; i++) {
    var it = qTrack.getItemAt(i);
    if (it && it.type !== "Empty" && String(it.start.ticks) === target) return it;
  }
  return null;
}

// Item de projeto que é camada de ajuste (o mais recente com esse nome)
function vt_findAdjustment() {
  var found = null;
  function walk(bin) {
    for (var i = 0; i < bin.children.numItems; i++) {
      var it = bin.children[i];
      if (it.type === ProjectItemType.BIN) { walk(it); continue; }
      var adj = false;
      try { adj = it.isAdjustmentLayer && it.isAdjustmentLayer(); } catch (e) {}
      if (!adj && /^(Camada de ajuste|Adjustment Layer)/i.test(it.name) && !it.getMediaPath()) adj = true;
      if (adj) found = it;
    }
  }
  walk(app.project.rootItem);
  return found;
}
function vt_hasAdjustment() { return vb_json({ ok: true, has: !!vt_findAdjustment() }); }

// Coloca a camada de ajuste por cima dos clips selecionados (ou 5 s no playhead), na 1ª track de vídeo livre acima.
function vt_placeAdjustment() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var item = vt_findAdjustment();
    if (!item) return vb_json({ ok: false, error: "noitem" });
    var sel = vt_selected(seq), t0, t1, top = -1;
    if (sel.length) {
      t0 = 1e9; t1 = 0;
      for (var s = 0; s < sel.length; s++) {
        t0 = Math.min(t0, sel[s].ti.start.seconds); t1 = Math.max(t1, sel[s].ti.end.seconds);
        if (sel[s].kind === "v") top = Math.max(top, sel[s].t);
      }
    } else { t0 = seq.getPlayerPosition().seconds; t1 = t0 + 5; }
    var idx = -1;
    for (var t = top + 1; t < 99; t++) {
      if (t >= seq.videoTracks.numTracks) vb_ensureTracks(seq, "v", t + 1);
      if (t >= seq.videoTracks.numTracks) break;
      if (vh_free(seq.videoTracks[t], t0, t1)) { idx = t; break; }
    }
    if (idx < 0) return vb_json({ ok: false, error: "Não achei track de vídeo livre." });
    var track = seq.videoTracks[idx];
    track.overwriteClip(item, t0);
    for (var c = 0; c < track.clips.numItems; c++) {
      var ti = track.clips[c];
      if (Math.abs(ti.start.seconds - t0) < VB_EPS) {
        var tm = new Time(); tm.seconds = t1; ti.end = tm;
        break;
      }
    }
    return vb_json({ ok: true, track: "V" + (idx + 1), dur: t1 - t0 });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Seleção atual para duplicar: início, tracks e a 1ª track livre acima
function vt_dupInfo() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var sel = vt_selected(seq);
    if (!sel.length) return vb_json({ ok: false, error: "Selecione um ou mais clips na timeline." });
    var t0 = 1e9, t1 = 0, lo = { v: 99, a: 99 }, hi = { v: -1, a: -1 };
    for (var s = 0; s < sel.length; s++) {
      var x = sel[s];
      t0 = Math.min(t0, x.ti.start.seconds); t1 = Math.max(t1, x.ti.end.seconds);
      lo[x.kind] = Math.min(lo[x.kind], x.t); hi[x.kind] = Math.max(hi[x.kind], x.t);
    }
    function firstFree(group, kind) {
      if (hi[kind] < 0) return -1;
      var span = hi[kind] - lo[kind];
      for (var t = hi[kind] + 1; t < 99; t++) {
        var ok = true;
        for (var k = t; k <= t + span; k++) {
          if (k >= group.numTracks) vb_ensureTracks(seq, kind, k + 1);
          if (k >= group.numTracks || !vh_free(group[k], t0, t1)) { ok = false; break; }
        }
        if (ok) return t;
      }
      return -1;
    }
    var startTicks = "";
    for (var q = 0; q < sel.length; q++) if (Math.abs(sel[q].ti.start.seconds - t0) < VB_EPS) { startTicks = String(sel[q].ti.start.ticks); break; }
    return vb_json({ ok: true, seq: seq.name, ticks: startTicks, v: firstFree(seq.videoTracks, "v"), a: firstFree(seq.audioTracks, "a") });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Desaninhar, passo 1: abre a sequência aninhada e seleciona tudo dentro dela.
function vt_unnestOpen() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var sel = vt_selected(seq), nest = null;
    for (var s = 0; s < sel.length; s++) {
      var pi = sel[s].ti.projectItem;
      if (pi && pi.isSequence && pi.isSequence()) { nest = sel[s]; break; }
    }
    if (!nest) return vb_json({ ok: false, error: "Selecione um clip aninhado (sequência) na timeline." });
    var inner = null;
    for (var i = 0; i < app.project.sequences.numSequences; i++) {
      var sq = app.project.sequences[i];
      if (sq.projectItem && sq.projectItem.nodeId === nest.ti.projectItem.nodeId) { inner = sq; break; }
    }
    if (!inner) return vb_json({ ok: false, error: "Não achei a sequência desse aninhado." });
    var info = { ok: true, parent: seq.sequenceID, parentName: seq.name, inner: inner.name, start: String(nest.ti.start.ticks),
                 inSec: nest.ti.inPoint.seconds, track: nest.t, kind: nest.kind, nestStart: nest.ti.start.seconds, nestEnd: nest.ti.end.seconds };
    app.project.openSequence(inner.sequenceID);
    var n = 0, groups = [inner.videoTracks, inner.audioTracks];
    for (var g = 0; g < groups.length; g++)
      for (var t = 0; t < groups[g].numTracks; t++)
        for (var c = 0; c < groups[g][t].clips.numItems; c++) { groups[g][t].clips[c].setSelected(true, true); n++; }
    if (!n) return vb_json({ ok: false, error: "A sequência aninhada está vazia." });
    info.count = n;
    return vb_json(info);
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Desaninhar, passo 2: volta para a sequência de cima, tira o aninhado e deixa o playhead no lugar dele.
function vt_unnestBack(info) {
  try {
    var seq = null;
    for (var i = 0; i < app.project.sequences.numSequences; i++)
      if (app.project.sequences[i].sequenceID === info.parent) seq = app.project.sequences[i];
    if (!seq) return vb_json({ ok: false, error: "Sequência de origem sumiu." });
    app.project.openSequence(seq.sequenceID);
    var groups = [["v", seq.videoTracks], ["a", seq.audioTracks]], removed = 0;
    for (var g = 0; g < groups.length; g++) {
      var tracks = groups[g][1];
      for (var t = 0; t < tracks.numTracks; t++)
        for (var c = tracks[t].clips.numItems - 1; c >= 0; c--) {
          var ti = tracks[t].clips[c];
          if (Math.abs(ti.start.seconds - info.nestStart) < VB_EPS && Math.abs(ti.end.seconds - info.nestEnd) < VB_EPS &&
              ti.projectItem && ti.projectItem.isSequence && ti.projectItem.isSequence()) { ti.remove(false, false); removed++; }
        }
    }
    // o conteúdo cola a partir de onde o aninhado começaria sem corte no início
    var tm = new Time(); tm.seconds = Math.max(0, info.nestStart - info.inSec);
    seq.setPlayerPosition(String(tm.ticks));
    return vb_json({ ok: true, seq: seq.name, removed: removed });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Depois de colar o conteúdo desaninhado: corta o que passou do trecho que o aninhado mostrava.
function vt_trimOutside(t0, t1, before) {
  try {
    var seq = app.project.activeSequence, groups = [seq.videoTracks, seq.audioTracks], fixed = 0;
    var had = {};
    var old = String(before || "").split("|");
    for (var o = 0; o < old.length; o++) had[old[o]] = 1;
    for (var g = 0; g < groups.length; g++)
      for (var t = 0; t < groups[g].numTracks; t++)
        for (var c = groups[g][t].clips.numItems - 1; c >= 0; c--) {
          var ti = groups[g][t].clips[c];
          var key = g + ":" + t + ":" + ti.start.ticks + ":" + ti.end.ticks;
          if (had[key]) continue;
          if (ti.end.seconds <= t0 + VB_EPS || ti.start.seconds >= t1 - VB_EPS) { ti.remove(false, false); fixed++; continue; }
          if (ti.start.seconds < t0 - VB_EPS) { var a = new Time(); a.seconds = t0; ti.start = a; fixed++; }
          if (ti.end.seconds > t1 + VB_EPS) { var b = new Time(); b.seconds = t1; ti.end = b; fixed++; }
        }
    return vb_json({ ok: true, fixed: fixed });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vt_keys() {
  var seq = app.project.activeSequence, out = [], groups = [seq.videoTracks, seq.audioTracks];
  for (var g = 0; g < groups.length; g++)
    for (var t = 0; t < groups[g].numTracks; t++)
      for (var c = 0; c < groups[g][t].clips.numItems; c++) {
        var ti = groups[g][t].clips[c];
        out.push(g + ":" + t + ":" + ti.start.ticks + ":" + ti.end.ticks);
      }
  return out.join("|");
}

// ======================================================================
// AUTOCUT: corta silêncios dos clips selecionados
// ======================================================================

// Clips de áudio selecionados (com o arquivo de mídia) e as tracks de vídeo linkadas
function vc_info() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var sel = vt_selected(seq), clips = [], t0 = 1e9, t1 = 0;
    for (var s = 0; s < sel.length; s++) {
      var x = sel[s];
      t0 = Math.min(t0, x.ti.start.seconds); t1 = Math.max(t1, x.ti.end.seconds);
      if (x.kind !== "a") continue;
      var path = "";
      try { path = x.ti.projectItem.getMediaPath(); } catch (e1) {}
      if (!path) continue;
      var speed = 1;
      try { speed = x.ti.getSpeed(); } catch (e2) {}
      clips.push({ track: x.t, start: x.ti.start.seconds, end: x.ti.end.seconds, inPoint: x.ti.inPoint.seconds, path: path, speed: speed });
    }
    if (!clips.length) return vb_json({ ok: false, error: "Selecione na timeline o clip com a voz (o áudio precisa estar selecionado junto)." });
    var tb = seq.timebase ? Number(seq.timebase) : 0;
    return vb_json({ ok: true, seq: seq.name, clips: clips, t0: t0, t1: t1, fps: tb ? 254016000000 / tb : 30 });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// ranges: [[início, fim] em segundos da timeline], do fim para o começo. ripple: junta o que sobra.
// all: corta todas as tracks; senão, só as dos clips selecionados.
function vc_apply(ranges, ripple, all) {
  try {
    app.enableQE();
    var seq = app.project.activeSequence;
    var qSeq = qe.project.getActiveSequence();
    var sel = vt_selected(seq), tracks = { v: {}, a: {} };
    for (var s = 0; s < sel.length; s++) tracks[sel[s].kind][sel[s].t] = 1;
    if (all) {
      for (var i = 0; i < seq.videoTracks.numTracks; i++) tracks.v[i] = 1;
      for (var k = 0; k < seq.audioTracks.numTracks; k++) tracks.a[k] = 1;
    }
    var fps = seq.timebase ? 254016000000 / Number(seq.timebase) : 30;
    var list = [];
    for (var v in tracks.v) list.push([seq.videoTracks[v], qSeq.getVideoTrackAt(Number(v))]);
    for (var a in tracks.a) list.push([seq.audioTracks[a], qSeq.getAudioTrackAt(Number(a))]);
    var before = qe.project.undoStackIndex(), cut = 0;
    for (var r = 0; r < ranges.length; r++) {
      var rs = ranges[r][0], re = ranges[r][1];
      for (var l = 0; l < list.length; l++) {
        if (!list[l][0].clips.numItems) continue;
        list[l][1].razor(vc_tc(re, fps));
        list[l][1].razor(vc_tc(rs, fps));
      }
      for (var m = 0; m < list.length; m++) {
        var tr = list[m][0];
        for (var c = tr.clips.numItems - 1; c >= 0; c--) {
          var ti = tr.clips[c];
          if (ti.start.seconds >= rs - 0.5 / fps && ti.end.seconds <= re + 0.5 / fps) { ti.remove(!!ripple && !all, false); cut++; }
        }
      }
    }
    // em todas as tracks o "juntar" é feito à mão: cada clip anda o tanto que saiu antes dele,
    // para uma track vazia naquele ponto não ficar fora de sincronia com as outras
    if (all && ripple) vc_close(list, ranges, fps);
    return vb_json({ ok: true, cut: cut, ranges: ranges.length, seq: seq.sequenceID, before: before, after: qe.project.undoStackIndex() });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vc_close(list, ranges, fps) {
  var plan = [];
  for (var l = 0; l < list.length; l++) {
    var tr = list[l][0];
    for (var c = 0; c < tr.clips.numItems; c++) {
      var ti = tr.clips[c], start = ti.start.seconds, gone = 0;
      for (var r = 0; r < ranges.length; r++) if (ranges[r][1] <= start + 0.5 / fps) gone += ranges[r][1] - ranges[r][0];
      if (gone > 0) plan.push({ ti: ti, qt: list[l][1], start: start, to: start - gone });
    }
  }
  plan.sort(function (a, b) { return a.start - b.start; });
  // move pelo QE: o move() comum não entra no desfazer do Premiere
  for (var i = 0; i < plan.length; i++) {
    var now = plan[i].ti.start.seconds, d = plan[i].to - now;   // vídeo e áudio ligados podem já ter andado juntos
    if (Math.abs(d) < 0.5 / fps) continue;
    var qt = plan[i].qt;
    for (var k = 0; k < qt.numItems; k++) {
      var it = qt.getItemAt(k);
      if (String(it.type) !== "Empty" && Math.abs(it.start.secs - now) < 0.5 / fps) {
        it.move((d < 0 ? "-" : "") + vc_tc(Math.abs(d), fps));
        break;
      }
    }
  }
}

// volta tudo que o último AutoCut fez (desfazer do próprio Premiere)
function vc_undo(seqId, before, after, force) {
  try {
    app.enableQE();
    var seq = app.project.activeSequence;
    if (!seq || seq.sequenceID !== seqId) return vb_json({ ok: false, error: "Abra a sequência onde o AutoCut foi feito." });
    var now = qe.project.undoStackIndex();
    if (now <= before) return vb_json({ ok: false, error: "O AutoCut já foi desfeito." });
    if (now !== after && !force) return vb_json({ ok: false, changed: true });
    for (var i = 0; i < 20000 && qe.project.undoStackIndex() > before; i++) {
      var last = qe.project.undoStackIndex();
      qe.project.undo();
      if (qe.project.undoStackIndex() >= last) break;
    }
    return vb_json({ ok: true, done: qe.project.undoStackIndex() <= before });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vc_tc(sec, fps) {
  var rf = Math.round(fps), f = Math.round(sec * fps);
  function p(n) { return (n < 10 ? "0" : "") + n; }
  var ff = f % rf, s = Math.floor(f / rf);
  return p(Math.floor(s / 3600)) + ":" + p(Math.floor(s / 60) % 60) + ":" + p(s % 60) + ":" + p(ff);
}

// Congelar quadro: exporta o quadro do playhead como PNG (o Premiere salva sozinho, em segundo plano)
function vt_exportFrame(file) {
  try {
    app.enableQE();
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var q = qe.project.getActiveSequence();
    var tc = q.CTI.timecode;
    q.exportFramePNG(tc, file.replace(/\.png$/i, ""));
    return vb_json({ ok: true, tc: tc });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Coloca uma imagem no playhead (track livre) com a duração pedida
function vt_placeStill(file, secs) {
  var res = eval("(" + vh_placeAtPlayhead(file, ["VE Imagens"], "image") + ")");
  if (!res.ok) return vb_json(res);
  try {
    var seq = app.project.activeSequence, t0 = seq.getPlayerPosition().seconds;
    var track = seq.videoTracks[Number(res.track.slice(1)) - 1];
    for (var c = 0; c < track.clips.numItems; c++) {
      var ti = track.clips[c];
      if (Math.abs(ti.start.seconds - t0) < VB_EPS) { var tm = new Time(); tm.seconds = t0 + secs; ti.end = tm; break; }
    }
  } catch (e) {}
  return vb_json(res);
}

// ======================================================================
// BINDS, modo direto: clips sem efeitos/keyframes são gravados e recolocados pela própria API
// (sem área de transferência: instantâneo, quadro e track exatos)
// ======================================================================
var VD_TPS = 254016000000;
var VD_AUDIO_EXT = /\.(wav|mp3|aif|aiff|m4a|aac|flac|ogg)$/i;
var VD_STILL_EXT = /\.(png|jpe?g|tiff?|psd|gif|bmp|webp)$/i;
var VD_INTRINSIC = /^(AE\.ADBE Opacity|AE\.ADBE Motion|Internal (Channel )?Volume)/;

// dados de um clip, ou uma string com o motivo de não dar para recriar pela API
function vd_clip(seq, kind, t, c) {
  var tracks = kind === "v" ? seq.videoTracks : seq.audioTracks;
  var x = tracks[t].clips[c];
  var item = x.projectItem;
  if (!item) return "gráfico/título";
  if (item.isSequence && item.isSequence()) return "aninhado";
  var path = "";
  try { path = item.getMediaPath(); } catch (e1) {}
  if (!path) return "item sem arquivo";
  try { if (x.getSpeed() !== 1) return "velocidade alterada"; } catch (e2) {}
  try { if (x.isAdjustmentLayer && x.isAdjustmentLayer()) return "camada de ajuste"; } catch (e3) {}
  var trs = tracks[t].transitions;
  for (var r = 0; trs && r < trs.numItems; r++) {
    if (trs[r].start.seconds < x.end.seconds - 0.001 && trs[r].end.seconds > x.start.seconds + 0.001) return "tem transição";
  }
  var values = [];
  for (var k = 0; k < x.components.numItems; k++) {
    var m = x.components[k];
    if (!VD_INTRINSIC.test(m.matchName)) return "tem efeito";
    for (var i = 0; i < m.properties.numItems; i++) {
      var p = m.properties[i];
      var varying = false;
      try { varying = p.isTimeVarying(); } catch (e4) {}
      if (varying) return "tem keyframes";
      if (!p.displayName || String(p.displayName).replace(/\s/g, "") === "") continue;
      var v;
      try { v = p.getValue(); } catch (e5) { continue; }
      var ok = typeof v === "number" || typeof v === "boolean" || (v && typeof v === "object" && typeof v[0] === "number");
      if (ok) values.push({ c: m.matchName, i: i, v: v });
    }
  }
  return { kind: kind, track: t, start: x.start.seconds, end: x.end.seconds, inPoint: x.inPoint.seconds, path: path, name: x.name, values: values };
}

// list: [["v",track,clip],...] ou null = seleção atual
function vd_capture(list) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    if (!list) {
      list = [];
      var sel = vt_selected(seq);
      for (var s = 0; s < sel.length; s++) list.push([sel[s].kind, sel[s].t, sel[s].c]);
    }
    if (!list.length) return vb_json({ ok: false, error: "Selecione um ou mais clips na timeline." });
    var items = [], t0 = 1e12, lo = { v: null, a: null };
    for (var n = 0; n < list.length; n++) {
      var d = vd_clip(seq, list[n][0], list[n][1], list[n][2]);
      if (typeof d === "string") return vb_json({ ok: true, direct: null, why: d });
      items.push(d);
      t0 = Math.min(t0, d.start);
      if (lo[d.kind] === null || d.track < lo[d.kind]) lo[d.kind] = d.track;
    }
    // vídeo com áudio entra junto: cada áudio precisa ser um arquivo de áudio ou o par de um vídeo
    function pairOf(a) {
      for (var q = 0; q < items.length; q++) {
        var v = items[q];
        if (v.kind === "v" && v.path === a.path && Math.abs(v.start - a.start) < 0.001 && Math.abs(v.inPoint - a.inPoint) < 0.001 && !v.pair) return v;
      }
      return null;
    }
    var out = [];
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      if (it.kind !== "a" || VD_AUDIO_EXT.test(it.path)) continue;
      var vp = pairOf(it);
      if (!vp) return vb_json({ ok: true, direct: null, why: "áudio separado de um vídeo" });
      vp.pair = it;
      it.used = true;
    }
    for (var w = 0; w < items.length; w++) {
      var g = items[w];
      if (g.used) continue;
      if (g.kind === "v" && !g.pair && !VD_STILL_EXT.test(g.path)) return vb_json({ ok: true, direct: null, why: "vídeo separado do áudio" });
      out.push({
        kind: g.kind, track: g.track - lo[g.kind], offset: g.start - t0, dur: g.end - g.start, inPoint: g.inPoint,
        path: g.path, name: g.name, values: g.values,
        audio: g.pair ? { track: g.pair.track - lo.a, values: g.pair.values } : null
      });
    }
    return vb_json({ ok: true, direct: { items: out }, origin: { v: lo.v === null ? -1 : lo.v, a: lo.a === null ? -1 : lo.a } });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vd_time(sec) { var tm = new Time(); tm.seconds = sec; return tm; }

function vd_setValues(clip, values) {
  for (var i = 0; i < values.length; i++) {
    var val = values[i];
    for (var k = 0; k < clip.components.numItems; k++) {
      var m = clip.components[k];
      if (m.matchName !== val.c) continue;
      var p = m.properties[val.i];
      try {
        var cur = p.getValue();
        if (String(cur) !== String(val.v)) p.setValue(val.v, true);
      } catch (e) {}
      break;
    }
  }
}

function vd_at(track, sec) {
  for (var c = 0; c < track.clips.numItems; c++) if (Math.abs(track.clips[c].start.seconds - sec) < VB_EPS) return track.clips[c];
  return null;
}

// Coloca o bind no playhead (ou em "ticks"), nas tracks base v/a
function vd_place(data, v, a, insert, ticks) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var t0 = ticks ? Number(ticks) / VD_TPS : seq.getPlayerPosition().seconds;
    var baseV = v < 0 ? 0 : v, baseA = a < 0 ? 0 : a;
    var items = data.items, placed = 0;
    // no modo inserir, do último para o primeiro não funciona bem: insere em ordem de início
    var order = items.slice().sort(function (x, y) { return x.offset - y.offset; });
    for (var i = 0; i < order.length; i++) {
      var it = order[i];
      var pi = vh_findByPath(app.project.rootItem, it.path);
      if (!pi) {
        if (!new File(it.path).exists) return vb_json({ ok: false, error: "Arquivo não encontrado: " + it.path });
        app.project.importFiles([it.path], true, vh_bin(["VE Binds"]), false);
        pi = vh_findByPath(app.project.rootItem, it.path);
      }
      if (!pi) return vb_json({ ok: false, error: "O Premiere não importou " + it.path });
      var isAudio = it.kind === "a";
      var vi = isAudio ? baseV : baseV + it.track;
      var ai = isAudio ? baseA + it.track : (it.audio ? baseA + it.audio.track : baseA);
      vb_ensureTracks(seq, "v", vi + 1);
      vb_ensureTracks(seq, "a", ai + 1);
      var oldIn = null, oldOut = null;
      try { oldIn = pi.getInPoint().seconds; oldOut = pi.getOutPoint().seconds; } catch (e0) {}
      pi.setInPoint(it.inPoint, 4);
      pi.setOutPoint(it.inPoint + it.dur, 4);
      var at = t0 + it.offset;
      if (insert) seq.insertClip(pi, vd_time(at), vi, ai);
      else seq.overwriteClip(pi, vd_time(at), vi, ai);
      try { if (oldIn !== null) { pi.setInPoint(oldIn, 4); pi.setOutPoint(oldOut, 4); } } catch (e1) {}
      var targets = [];
      if (isAudio) targets.push([seq.audioTracks[ai], it.values]);
      else {
        targets.push([seq.videoTracks[vi], it.values]);
        if (it.audio) targets.push([seq.audioTracks[ai], it.audio.values]);
      }
      for (var t = 0; t < targets.length; t++) {
        var clip = vd_at(targets[t][0], at);
        if (!clip) return vb_json({ ok: false, error: "Não consegui colocar " + it.name + " (track travada?)." });
        if (Math.abs(clip.end.seconds - (at + it.dur)) > 0.0005) clip.end = vd_time(at + it.dur);
        vd_setValues(clip, targets[t][1]);
        placed++;
      }
    }
    return vb_json({ ok: true, placed: placed, seq: seq.name });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// índices [["v",track,clip],...] dos clips que surgiram depois de "before"
function vb_newList(before) {
  var neu = vb_newClips(before), seq = app.project.activeSequence, out = [];
  for (var i = 0; i < neu.length; i++) {
    var tracks = neu[i].kind === "v" ? seq.videoTracks : seq.audioTracks;
    var clips = tracks[neu[i].track].clips;
    for (var c = 0; c < clips.numItems; c++) if (clips[c].start.ticks === neu[i].ti.start.ticks) { out.push([neu[i].kind, neu[i].track, c]); break; }
  }
  return vb_json(out);
}

// ======================================================================
// CURVAS: entre os keyframes dos clips selecionados, desenha a curva quadro a quadro
// (a API não tem alças bezier, então a curva vira keyframes lineares)
// ======================================================================
function vk_numeric(v) { return typeof v === "number" || (v && typeof v === "object" && typeof v[0] === "number" && v.length <= 3); }

function vk_each(fn) {
  var seq = app.project.activeSequence, groups = [seq.videoTracks, seq.audioTracks];
  for (var g = 0; g < 2; g++)
    for (var t = 0; t < groups[g].numTracks; t++)
      for (var c = 0; c < groups[g][t].clips.numItems; c++) {
        var x = groups[g][t].clips[c];
        if (x.isSelected()) fn(seq, x, g + ":" + t + ":" + x.start.ticks);
      }
}

// propriedades animadas (2 ou mais keyframes) dos clips selecionados
function vk_info() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var out = [], n = 0;
    vk_each(function (s, x, key) {
      n++;
      for (var k = 0; k < x.components.numItems; k++) {
        var m = x.components[k];
        for (var i = 0; i < m.properties.numItems; i++) {
          var p = m.properties[i];
          try {
            if (!p.isTimeVarying()) continue;
            var keys = p.getKeys();
            if (!keys || keys.length < 2) continue;
            var list = [];
            for (var q = 0; q < keys.length; q++) {
              var v = p.getValueAtKey(keys[q]);
              if (!vk_numeric(v)) { list = null; break; }
              list.push({ t: keys[q].seconds, v: v });
            }
            if (list) out.push({ clip: key, comp: k, match: m.matchName, prop: i, name: m.displayName + " › " + p.displayName, clipName: x.name, keys: list });
          } catch (e) {}
        }
      }
    });
    var fps = seq.timebase ? 254016000000 / Number(seq.timebase) : 30;
    return vb_json({ ok: true, clips: n, fps: fps, seq: seq.sequenceID, props: out });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// jobs: [{clip, comp, prop, remove:[t...], keys:[{t,v}]}]
function vk_apply(jobs) {
  try {
    var done = 0, byKey = {};
    vk_each(function (s, x, key) { byKey[key] = x; });
    for (var j = 0; j < jobs.length; j++) {
      var job = jobs[j], x = byKey[job.clip];
      if (!x) continue;
      var p = x.components[job.comp].properties[job.prop];
      for (var r = 0; r < job.remove.length; r++) p.removeKey(job.remove[r]);
      for (var i = 0; i < job.keys.length; i++) {
        var k = job.keys[i];
        if (k.add) p.addKey(k.t);
        p.setValueAtKey(k.t, k.v, true);
        try { p.setInterpolationTypeAtKey(k.t, 0, true); } catch (e) {}
      }
      done++;
    }
    return vb_json({ ok: true, done: done });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Onde colar: track base livre no trecho [playhead, playhead + dur].
// Áudio: a primeira livre a partir de A1. Vídeo: logo acima do que já existe ali, para não ficar escondido.
function vb_freeBase(lay, dur) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var t0 = seq.getPlayerPosition().seconds, t1 = t0 + Math.max(dur, 0.04), eps = 0.001;
    function busy(track) {
      try { if (track.isLocked()) return true; } catch (e0) {}
      for (var c = 0; c < track.clips.numItems; c++)
        if (track.clips[c].start.seconds < t1 - eps && track.clips[c].end.seconds > t0 + eps) return true;
      return false;
    }
    var top = -1, i;
    for (i = 0; i < seq.videoTracks.numTracks; i++) if (busy(seq.videoTracks[i])) top = i;
    var v = -1, a = -1, audio = [];
    for (i = 0; i < lay.length; i++) {
      if (lay[i].kind === "v") v = Math.max(v, 0, top + 1 - lay[i].track);
      else audio.push(lay[i].track);
    }
    for (var b = 0; audio.length && a < 0; b++) {
      var free = true;
      for (i = 0; i < audio.length; i++) {
        var n = b + audio[i];
        if (n < seq.audioTracks.numTracks && busy(seq.audioTracks[n])) free = false;
      }
      if (free) a = b;
    }
    return vb_json({ ok: true, v: v, a: a });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// ======================================================================
// TOOLS: beats, bounce e textos animados
// ======================================================================
var VQ_BEAT = "VE beat";

function vq_seqInfo() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var tb = seq.timebase ? Number(seq.timebase) : 0;
    return vb_json({ ok: true, w: Number(seq.frameSizeHorizontal), h: Number(seq.frameSizeVertical), fps: tb ? 254016000000 / tb : 30 });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// As batidas vão no próprio clip (marcadores do item do projeto, em tempo da mídia),
// então andam junto quando o clip é movido. O mesmo arquivo em outro lugar mostra as mesmas marcas.
function vq_musicItem() {
  var seq = app.project.activeSequence;
  if (!seq) return null;
  var sel = vt_selected(seq);
  for (var s = 0; s < sel.length; s++) {
    if (sel[s].kind !== "a") continue;
    try { if (sel[s].ti.projectItem.getMediaPath()) return sel[s].ti.projectItem; } catch (e) {}
  }
  return null;
}

// apaga só os marcadores criados aqui (nome "VE beat"); os seus ficam. to <= 0: o clip inteiro
function vq_removeBeats(item, from, to) {
  var markers = item.getMarkers(), list = [], m = markers.getFirstMarker();
  while (m) {
    if (m.name === VQ_BEAT && (to <= 0 || (m.start.seconds >= from - 0.02 && m.start.seconds <= to + 0.02))) list.push(m);
    m = markers.getNextMarker(m);
  }
  for (var i = 0; i < list.length; i++) markers.deleteMarker(list[i]);
  return list.length;
}

function vq_clearBeats() {
  try {
    var item = vq_musicItem();
    if (!item) return vb_json({ ok: false, error: "Selecione a música na timeline." });
    return vb_json({ ok: true, removed: vq_removeBeats(item, 0, 0) });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// times: segundos da mídia; [from, to]: trecho analisado, cujas marcas antigas são trocadas
function vq_addBeats(times, from, to) {
  try {
    var item = vq_musicItem();
    if (!item) return vb_json({ ok: false, error: "Selecione a música na timeline." });
    vq_removeBeats(item, from, to);
    var markers = item.getMarkers();
    for (var i = 0; i < times.length; i++) {
      var m = markers.createMarker(times[i]);
      m.name = VQ_BEAT;
      try { m.setColorByIndex(6); } catch (e1) {}
    }
    return vb_json({ ok: true, added: times.length });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vq_motion(clip) {
  for (var k = 0; k < clip.components.numItems; k++)
    if (clip.components[k].matchName === "AE.ADBE Motion") return clip.components[k];
  return null;
}

// samples: [[quadro, multiplicadorDeEscala, dx, dy], ...]; prop: 0 = posição, 1 = escala
function vq_bounce(samples, prop, edge) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var sel = vt_selected(seq), done = [], skipped = 0;
    var frame = seq.timebase ? Number(seq.timebase) / 254016000000 : 1 / 30;
    var total = samples[samples.length - 1][0];
    for (var s = 0; s < sel.length; s++) {
      if (sel[s].kind !== "v") continue;
      var x = sel[s].ti, motion = vq_motion(x);
      if (!motion) continue;
      var p = motion.properties[prop];
      if (p.isTimeVarying()) { skipped++; continue; }
      var base = p.getValue();
      p.setTimeVarying(true);
      var t0 = x.inPoint.seconds, t1 = x.outPoint.seconds - frame;
      for (var i = 0; i < samples.length; i++) {
        var f = samples[i][0];
        var t = edge === "out" ? t1 - f * frame : t0 + f * frame;
        if (t < t0 - 0.001 || t > t1 + 0.001 || f > total) continue;
        var v = prop === 1 ? base * samples[i][1] : [base[0] + samples[i][2], base[1] + samples[i][3]];
        p.addKey(t);
        p.setValueAtKey(t, v, true);
        try { p.setInterpolationTypeAtKey(t, 0, true); } catch (e1) {}
      }
      done.push({ track: sel[s].t, ticks: x.start.ticks, prop: prop, base: base });
    }
    if (!done.length) return vb_json({ ok: false, error: skipped ? "Esse clip já tem animação nessa propriedade." : "Selecione um clip de vídeo na timeline." });
    return vb_json({ ok: true, clips: done, skipped: skipped });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

function vq_unbounce(list) {
  try {
    var seq = app.project.activeSequence, n = 0;
    for (var i = 0; i < list.length; i++) {
      var tr = seq.videoTracks[list[i].track];
      for (var c = 0; c < tr.clips.numItems; c++) {
        if (tr.clips[c].start.ticks !== list[i].ticks) continue;
        var p = vq_motion(tr.clips[c]).properties[list[i].prop];
        p.setTimeVarying(false);
        p.setValue(list[i].base, true);
        n++;
      }
    }
    return vb_json({ ok: true, clips: n });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// Coloca um modelo (.mogrt) do VE_HUB no playhead, acima do que já existe, e preenche os campos.
// set: {"Nome do campo": valor}. Texto: string; fonte: {font: "Nome-PS"}; cor: [r,g,b] 0..255
function vq_str(s) {
  return '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\r") + '"';
}
function vq_addMogrt(file, dur, set) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    if (!new File(file).exists) return vb_json({ ok: false, error: "Modelo não encontrado: " + file });
    var t0 = seq.getPlayerPosition();
    var o = eval("(" + vb_freeBase([{ kind: "v", track: 0 }], dur) + ")");
    vb_ensureTracks(seq, "v", o.v + 1);
    var clip = seq.importMGT(file, t0.ticks, o.v, 0);
    if (!clip) return vb_json({ ok: false, error: "O Premiere não conseguiu colocar o modelo." });
    var end = new Time(); end.seconds = t0.seconds + dur;
    clip.end = end;
    var comp = clip.getMGTComponent(), missing = [];
    for (var name in set) {
      var p = null;
      for (var i = 0; i < comp.properties.numItems; i++)
        if (comp.properties[i].displayName === name) p = comp.properties[i];
      if (!p) { missing.push(name); continue; }
      var v = set[name];
      try {
        if (v && typeof v === "object" && v.color) p.setColorValue(255, v.color[0], v.color[1], v.color[2], true);
        else if (v && typeof v === "object" && (v.text !== undefined || v.font)) {
          var raw = String(p.getValue());
          // libera fonte e tamanho no Properties
          raw = raw.replace(/"(capPropFontEdit|capPropFontSizeEdit|capPropFontFauxStyleEdit)"\s*:\s*false/g, '"$1":true');
          if (v.text !== undefined) raw = raw.replace(/"fontTextRunLength"\s*:\s*\[[^\]]*\]/, '"fontTextRunLength":[' + String(v.text).length + ']').replace(/"textEditValue"\s*:\s*"(\\.|[^"\\])*"/, function () { return '"textEditValue":' + vq_str(v.text); });
          if (v.font) raw = raw.replace(/"fontEditValue"\s*:\s*\[[^\]]*\]/, function () { return '"fontEditValue":[' + vq_str(v.font) + ']'; });
          p.setValue(raw, true);
        } else p.setValue(v, true);
      } catch (e1) { missing.push(name); }
    }
    return vb_json({ ok: true, track: "V" + (o.v + 1), missing: missing.join(", ") });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// importa o SRT e cria uma faixa de legendas a partir do segundo "start" da sequência
function vq_addCaptions(file, start) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var bin = vh_bin(["VE Legendas"]);
    if (!app.project.importFiles([file], true, bin, false)) return vb_json({ ok: false, error: "O Premiere não importou o SRT." });
    var name = new File(file).displayName, item = null;
    name = decodeURI(name);
    for (var i = bin.children.numItems - 1; i >= 0; i--)
      if (bin.children[i].name === name) { item = bin.children[i]; break; }
    if (!item) return vb_json({ ok: false, error: "Não achei o SRT importado." });
    if (!seq.createCaptionTrack(item, start)) return vb_json({ ok: false, error: "O Premiere não criou a faixa. O SRT está na pasta VE Legendas: arraste para a timeline." });
    return vb_json({ ok: true });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
