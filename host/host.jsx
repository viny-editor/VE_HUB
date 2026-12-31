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

// Escala (Movimento) dos clips de vídeo selecionados, em %
function vh_zoom(pct) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    app.enableQE();
    var sel = vt_selected(seq), n = 0, keyed = 0, old = [];
    for (var i = 0; i < sel.length; i++) {
      if (sel[i].kind !== "v") continue;
      var cs = sel[i].ti.components;
      for (var c = 0; c < cs.numItems; c++) {
        if (cs[c].matchName !== "AE.ADBE Motion") continue;
        var sc = cs[c].properties[1];               // 0 = Posição, 1 = Escala
        if (sc.isTimeVarying()) keyed++; else { old.push({ t: sel[i].t, s: String(sel[i].ti.start.ticks), v: sc.getValue(), n: pct }); sc.setValue(pct, true); n++; }
        break;
      }
    }
    if (!n) return vb_json({ ok: false, error: keyed ? "A escala desse clip tem keyframes: não mexi." : "Selecione na timeline os clips de vídeo." });
    return vb_json({ ok: true, clips: n, keyed: keyed, id: seq.sequenceID, old: old });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
// O Premiere não põe o setValue da escala no Cmd+Z: o painel guarda os valores antigos e devolve por aqui.
// Só mexe em clip que continua no mesmo lugar e com a escala que o zoom deixou.
function vh_zoomBack(id, old) {
  try {
    var seq = app.project.activeSequence, n = 0;
    if (!seq || seq.sequenceID !== id) return vb_json({ ok: false, error: "Abra a sequência onde o zoom foi feito." });
    for (var i = 0; i < old.length; i++) {
      var tr = seq.videoTracks[old[i].t], cl = tr ? tr.clips : { numItems: 0 };
      for (var k = 0; k < cl.numItems; k++) {
        if (String(cl[k].start.ticks) !== old[i].s) continue;
        for (var c = 0; c < cl[k].components.numItems; c++) {
          if (cl[k].components[c].matchName !== "AE.ADBE Motion") continue;
          var sc = cl[k].components[c].properties[1];
          if (!sc.isTimeVarying() && Math.abs(sc.getValue() - old[i].n) < 0.01) { sc.setValue(old[i].v, true); n++; }
          break;
        }
        break;
      }
    }
    return vb_json(n ? { ok: true, clips: n } : { ok: false, error: "Os clips mudaram depois do zoom: não mexi em nada." });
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

// Clips de áudio da voz no trecho pedido: "sel" (selecionados), "io" (entre In e Out) ou "seq" (tudo).
// Fora do "sel", a track da voz é a do clip selecionado; sem seleção, a primeira track de áudio com clips.
function vc_info(where) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    where = where || "sel";
    var sel = vt_selected(seq), tracks = { v: {}, a: {} }, clips = [], t0 = 1e9, t1 = 0, voice = -1, s, c;
    for (s = 0; s < sel.length; s++) {
      tracks[sel[s].kind][sel[s].t] = 1;
      if (sel[s].kind === "a" && (voice < 0 || sel[s].t < voice)) voice = sel[s].t;
    }
    if (where === "sel") {
      for (s = 0; s < sel.length; s++) { t0 = Math.min(t0, sel[s].ti.start.seconds); t1 = Math.max(t1, sel[s].ti.end.seconds); }
    } else {
      for (var a = 0; voice < 0 && a < seq.audioTracks.numTracks; a++) if (seq.audioTracks[a].clips.numItems) voice = a;
      if (voice >= 0) tracks.a[voice] = 1;
      t0 = 0; t1 = Number(seq.end) / 254016000000;
      if (where === "io") {
        var i0 = Number(seq.getInPoint()), i1 = Number(seq.getOutPoint());
        if (!(i1 > 0) || i1 <= Math.max(0, i0)) return vb_json({ ok: false, error: "Marque o In (I) e o Out (O) na timeline." });
        t0 = Math.max(0, i0); t1 = i1;
      }
    }
    if (voice < 0) return vb_json({ ok: false, error: "Selecione na timeline o clip com a voz (o áudio precisa estar selecionado junto)." });
    var list = seq.audioTracks[voice].clips;
    for (c = 0; c < list.numItems; c++) {
      var ti = list[c], path = "", speed = 1;
      if (where === "sel" ? !ti.isSelected() : (ti.end.seconds <= t0 || ti.start.seconds >= t1)) continue;
      try { path = ti.projectItem.getMediaPath(); } catch (e1) {}
      if (!path) continue;
      try { speed = ti.getSpeed(); } catch (e2) {}
      if (!(speed > 0)) continue;
      var st = Math.max(t0, ti.start.seconds), en = Math.min(t1, ti.end.seconds);
      clips.push({ track: voice, start: st, end: en, inPoint: ti.inPoint.seconds + (st - ti.start.seconds) * speed, path: path, speed: speed });
    }
    if (!clips.length) return vb_json({ ok: false, error: "Não achei áudio de arquivo na track A" + (voice + 1) + " (sequência aninhada não dá para analisar)." });
    var tb = seq.timebase ? Number(seq.timebase) : 0, tv = [], ta = [], k;
    for (k in tracks.v) tv.push(Number(k));
    for (k in tracks.a) ta.push(Number(k));
    return vb_json({ ok: true, seq: seq.name, id: seq.sequenceID, sig: vc_sig(seq), voice: voice, picked: sel.length, tracks: { v: tv, a: ta }, clips: clips, t0: t0, t1: t1, fps: tb ? 254016000000 / tb : 30 });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// assinatura das posições dos clips: se mudar entre ANALISAR e CORTAR, os cortes cairiam no lugar errado
function vc_sig(seq) {
  var out = [], groups = [seq.videoTracks, seq.audioTracks];
  for (var g = 0; g < 2; g++)
    for (var t = 0; t < groups[g].numTracks; t++) {
      var cs = groups[g][t].clips, sum = 0;
      for (var c = 0; c < cs.numItems; c++) sum += (c + 1) * cs[c].start.seconds + cs[c].end.seconds;
      out.push(cs.numItems + "/" + sum.toFixed(2));
    }
  return out.join("|");
}

// Duplica a sequência ativa e abre a cópia (a original não é tocada)
function vc_copy(id, name) {
  try {
    var seq = app.project.activeSequence, had = {}, names = {}, i, n = 2, base = name;
    if (!seq || seq.sequenceID !== id) return vb_json({ ok: false, error: "Abra a sequência que foi analisada." });
    for (i = 0; i < app.project.sequences.numSequences; i++) { had[app.project.sequences[i].sequenceID] = 1; names["_" + app.project.sequences[i].name] = 1; }
    while (names["_" + name]) name = base + " " + n++;
    seq.clone();
    var neu = null;
    for (i = 0; i < app.project.sequences.numSequences; i++) if (!had[app.project.sequences[i].sequenceID]) neu = app.project.sequences[i];
    if (!neu) return vb_json({ ok: false, error: "O Premiere não duplicou a sequência. Nada foi cortado." });
    neu.name = name;
    app.project.openSequence(neu.sequenceID);
    app.project.activeSequence = neu;
    return vb_json({ ok: true, id: neu.sequenceID, name: neu.name });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// ranges: [[início, fim] em segundos da timeline], do fim para o começo. ripple: junta o que sobra.
// all: corta todas as tracks; senão, só as dos clips selecionados.
// opt: {id, sig, tracks:{v,a}} vindos do vc_info; só corta se a sequência aberta ainda for aquela.
function vc_apply(ranges, ripple, all, opt) {
  try {
    app.enableQE();
    var seq = app.project.activeSequence;
    var qSeq = qe.project.getActiveSequence();
    if (!seq || !qSeq || seq.sequenceID !== opt.id || String(qSeq.name) !== String(seq.name))
      return vb_json({ ok: false, error: "A sequência aberta mudou. Nada foi cortado: abra a sequência certa e analise de novo." });
    if (vc_sig(seq) !== opt.sig) return vb_json({ ok: false, error: "A timeline mudou depois da análise. Nada foi cortado: clique em ANALISAR de novo." });
    var tracks = { v: {}, a: {} }, s;
    for (s = 0; s < opt.tracks.v.length; s++) tracks.v[opt.tracks.v[s]] = 1;
    for (s = 0; s < opt.tracks.a.length; s++) tracks.a[opt.tracks.a[s]] = 1;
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
      var twice = vp_motions(x);
      var calculated = twice.length > 1 ? twice[twice.length - 1] : -1;      // o Motion do parenting
      for (var k = 0; k < x.components.numItems; k++) {
        if (k === calculated) continue;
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
              list.push({ t: keys[q].seconds, ticks: keys[q].ticks, v: v });
            }
            // `now`: o cursor da timeline no tempo dos keyframes (vale para velocidade 100%)
            var now = s.getPlayerPosition().seconds - x.start.seconds + x.inPoint.seconds;
            if (list) out.push({ clip: key, comp: k, match: m.matchName, prop: i, name: m.displayName + " › " + p.displayName, clipName: x.name, keys: list, now: now, offset: x.start.seconds - x.inPoint.seconds });
          } catch (e) {}
        }
      }
    });
    var fps = seq.timebase ? 254016000000 / Number(seq.timebase) : 30;
    return vb_json({ ok: true, clips: n, fps: fps, seq: seq.sequenceID, width: seq.frameSizeHorizontal, height: seq.frameSizeVertical, props: out });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// ---------- curva nativa ----------
// A biblioteca (bin/VECurvas_*.bundle no Mac, .dll no Windows) grava o ease bezier dos keyframes e tudo vira um único desfazer.
function vk_lib(file) {
  if (!$.veCurvasLib || $.veCurvasFile !== file) {
    $.veCurvasLib = new ExternalObject("lib:" + file);
    $.veCurvasFile = file;
  }
  return $.veCurvasLib;
}
function vk_native_check(file) {
  try {
    var r = vk_lib(file).check();
    return vb_json({ ok: r === "ok", error: r });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
// gráfico sobre o Effect Controls, modo antigo (só Mac): cmd = show | poll | hide | where
function vk_overlay(file, cmd, arg) {
  try {
    var lib = vk_lib(file);
    var r; // if/else: o ExtendScript avalia ternário encadeado na ordem errada
    if (cmd === "show") r = lib.ovShow(arg);
    else if (cmd === "poll") r = lib.ovPoll();
    else if (cmd === "hide") r = lib.ovHide();
    else r = lib.ovWhere();
    return vb_json({ ok: true, r: r });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
// gráfico no modo direto: cmd = start | stop | graph ("1" abre, "0" fecha, "" só diz) | status
function vk_curves(file, cmd, arg) {
  try {
    var lib = vk_lib(file);
    var r;
    if (cmd === "start") r = lib.natStart();
    else if (cmd === "stop") r = lib.natStop();
    else if (cmd === "graph") r = lib.natGraph(arg);
    else r = lib.natStatus();
    return vb_json({ ok: true, r: r });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
// marcação do tracker sobre o Program Monitor (só Mac): cmd = show | poll | hide | where
function vk_monitor(file, cmd, arg) {
  try {
    var lib = vk_lib(file);
    var r; // if/else: o ExtendScript avalia ternário encadeado na ordem errada
    if (cmd === "show") r = lib.mkShow(arg);
    else if (cmd === "poll") r = lib.mkPoll();
    else if (cmd === "hide") r = lib.mkHide();
    else r = lib.mkWhere();
    return vb_json({ ok: true, r: r });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
// keyframes de um parâmetro para o gráfico: {clip, comp, prop, ticks: []}
// cada linha de `keys`: [x, y, modo, velEntrada, infEntrada, velSaída, infSaída, caminho/reta]
function vk_keys(file, job) {
  try {
    var lib = vk_lib(file), byKey = {};
    vk_each(function (s, x, key) { byKey[key] = x; });
    var x = byKey[job.clip];
    if (!x) return vb_json({ ok: false, error: "A seleção mudou." });
    var p = x.components[job.comp].properties[job.prop];
    var r = lib.inspect(job.ticks.join(" "));
    if (r !== "armado") return vb_json({ ok: false, error: r });
    p.getValueAtKey(p.getKeys()[0]);
    r = lib.inspected();
    var lines = r.split("\n");
    if (lines[0] !== "point" && lines[0] !== "scalar") return vb_json({ ok: false, error: r });
    var keys = [];
    for (var i = 1; i < lines.length; i++) {
      var n = lines[i].split(" ");
      for (var j = 0; j < n.length; j++) n[j] = Number(n[j]);
      keys.push(n);
    }
    return vb_json({ ok: true, point: lines[0] === "point", keys: keys });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}

// jobs: [{clip, comp, prop, plan}] — o formato do plano está em tabs/curves/native.js
function vk_native(file, name, jobs) {
  var lib = null;
  try {
    lib = vk_lib(file);
    var byKey = {};
    vk_each(function (s, x, key) { byKey[key] = x; });
    var r = lib.begin(name);
    if (r !== "ok") return vb_json({ ok: false, error: r });
    for (var j = 0; j < jobs.length; j++) {
      var x = byKey[jobs[j].clip];
      if (!x) throw new Error("A seleção mudou. Clique em Atualizar.");
      var p = x.components[jobs[j].comp].properties[jobs[j].prop];
      r = lib.stage(jobs[j].plan);
      if (r !== "armado") throw new Error(r);
      p.getValueAtKey(p.getKeys()[0]);   // é nesta chamada que a biblioteca alcança o parâmetro
      r = lib.staged();
      if (r !== "ok") throw new Error(r);
    }
    r = lib.commit();
    if (r.indexOf("ok") !== 0) throw new Error(r);
    return vb_json({ ok: true, done: jobs.length });
  } catch (e) {
    if (lib) { try { lib.cancel(); } catch (e2) {} }
    return vb_json({ ok: false, error: String(e.message || e) });
  }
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
    if (!done.length) return vb_json({ ok: false, error: skipped ? "Esse clip já tem animação nessa propriedade. Para quicar entre os keyframes, use Quicar na aba CURVAS." : "Selecione um clip de vídeo na timeline." });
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

// ---------- efeito direto (client/core/fxdirect.js) ----------
// Recria os efeitos guardados nos clips de vídeo selecionados. O Premiere põe o efeito novo em cima dos
// outros (logo depois de Opacidade e Movimento), por isso a lista entra de trás para a frente.
// Cada valor é lido de volta; se algo não bater, tira tudo e o painel usa a colagem.
function vf_top(ti) {
  var i = 0;
  while (i < ti.components.numItems && /^AE\.ADBE (Motion|Opacity|Time Remapping)$/.test(ti.components[i].matchName)) i++;
  return i;
}
function vf_near(a, b) { return Math.abs(a - b) <= 1e-4 + Math.abs(b) * 1e-5; }
function vf_same(p, v) {
  if (v.c) { var c = p.getColorValue(); return !!c && c[0] === v.c[0] && c[1] === v.c[1] && c[2] === v.c[2] && c[3] === v.c[3]; }
  var x = p.getValue();
  if (v.p) return !!x && vf_near(x[0], v.p[0]) && vf_near(x[1], v.p[1]);
  if (v.b !== undefined) return !!x === v.b;
  return typeof x === "number" ? vf_near(x, v.n) : Number(x) === v.n;
}
function vf_put(p, v) {
  if (v.c) p.setColorValue(v.c[0], v.c[1], v.c[2], v.c[3], false);
  else p.setValue(v.p ? v.p : (v.b !== undefined ? v.b : v.n), false);  // parênteses: o ExtendScript lê ? : encadeado ao contrário
}
function vf_keys(p, v, plan, anchor, ti) {
  var inP = Number(ti.inPoint.ticks), dur = Number(vh_subTicks(ti.end.ticks, ti.start.ticks));
  if (inP > 9e15) throw "timecode muito alto";
  if (ti.getSpeed && (Math.abs(ti.getSpeed() - 1) > 1e-6 || ti.isSpeedReversed())) throw "clip com velocidade mudada";
  p.setTimeVarying(true);
  var want = [];
  for (var i = 0; i < v.k.length; i++) {
    var rel = Number(v.k[i].t) - plan.inPt;
    if (anchor === "end") rel += dur - plan.dur; else if (anchor === "fit") rel = rel * dur / plan.dur;
    var t = new Time();
    t.ticks = String(Math.round(inP + rel));
    p.addKey(t);
    p.setValueAtKey(t, v.k[i].v, false);
    p.setInterpolationTypeAtKey(t, v.k[i].h ? 4 : 0, false);
    want.push(Number(t.ticks));
  }
  // tira o keyframe que o Premiere cria sozinho ao ligar a animação
  var ks = p.getKeys() || [], n = 0;
  for (var a = ks.length - 1; a >= 0; a--) {
    for (var b = 0; b < want.length; b++) if (Math.abs(Number(ks[a].ticks) - want[b]) < 1e9) break;
    if (b === want.length) p.removeKey(ks[a]);
  }
  ks = p.getKeys() || [];
  if (ks.length !== v.k.length) throw "keyframes";
  for (n = 0; n < ks.length; n++) if (!vf_near(Number(p.getValueAtKey(ks[n])), Number(v.k[n].v))) throw "valor de keyframe";
}
// tira os efeitos anotados em list: [{ t: track, s: início, m: [matchNames de cima para baixo], below: componentes abaixo }]
function vf_take(seq, list) {
  app.enableQE();
  var qs = qe.project.getActiveSequence(), left = 0;
  for (var i = 0; i < list.length; i++) {
    var L = list[i], tr = seq.videoTracks[L.t], ti = null;
    for (var c = 0; tr && c < tr.clips.numItems; c++) if (String(tr.clips[c].start.ticks) === L.s) ti = tr.clips[c];
    var q = ti ? vt_findQE(qs.getVideoTrackAt(L.t), ti) : null;
    var at = ti ? ti.components.numItems - L.below - L.m.length : -1, ok = !!q && at >= vf_top(ti) && q.numComponents === ti.components.numItems;
    for (var k = 0; ok && k < L.m.length; k++) if (ti.components[at + k].matchName !== L.m[k]) ok = false;
    if (!ok) { left++; continue; }
    for (k = L.m.length - 1; k >= 0; k--) q.getComponentAt(at + k).remove();
  }
  return left;
}
function vf_remove(id, list) {
  try {
    var seq = app.project.activeSequence;
    if (!seq || seq.sequenceID !== id) return vb_json({ ok: false, error: "Abra a sequência onde o efeito foi aplicado." });
    var left = vf_take(seq, list);
    if (left) return vb_json({ ok: false, error: left + " clip(s) mudou de lugar ou de efeitos: tire o efeito no Effect Controls." });
    return vb_json({ ok: true });
  } catch (e) { return vb_json({ ok: false, error: String(e) }); }
}
function vf_direct(plan, anchor) {
  var added = [], seq = null, where = "";
  try {
    seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, stop: true, error: "Abra uma sequência na timeline." });
    app.enableQE();
    var sel = vt_selected(seq), qs = qe.project.getActiveSequence(), fx = [], i, j;
    var todo = [];
    for (i = 0; i < sel.length; i++) if (sel[i].kind === "v") todo.push(sel[i]);
    if (!todo.length) return vb_json({ ok: false, stop: true, error: "Selecione na timeline os clips de vídeo que vão receber o efeito." });
    for (i = 0; i < plan.fx.length; i++) {
      fx[i] = qe.project.getVideoEffectByName(plan.fx[i].n);
      if (!fx[i]) throw "efeito não encontrado: " + plan.fx[i].n;
    }
    for (i = 0; i < todo.length; i++) {
      var ti = todo[i].ti, q = vt_findQE(qs.getVideoTrackAt(todo[i].t), ti), top = vf_top(ti);
      if (!q || q.numComponents !== ti.components.numItems) throw "clip";
      var rec = { t: todo[i].t, s: String(ti.start.ticks), m: [], below: ti.components.numItems - top };
      added.push(rec);
      for (j = plan.fx.length - 1; j >= 0; j--) {
        var F = plan.fx[j], n = ti.components.numItems;
        q.addVideoEffect(fx[j]);
        if (ti.components.numItems !== n + 1) throw "o efeito não entrou";
        var k = ti.components[top];
        rec.m.unshift(k.matchName);
        if (k.matchName !== F.m) throw "outro efeito com o mesmo nome";
        if (k.properties.numItems !== F.count) throw "versão diferente do efeito";
        for (var x = 0; x < F.ps.length; x++) {
          var v = F.ps[x], p = k.properties[v.i];
          where = " (" + F.n + " " + v.i + ")";
          if (v.k) { vf_keys(p, v, plan, anchor, ti); continue; }
          if (vf_same(p, v)) continue;
          vf_put(p, v);
          if (!vf_same(p, v)) throw "controle " + (p.displayName || v.i);
        }
      }
    }
    return vb_json({ ok: true, clips: todo.length, seq: seq.name, id: seq.sequenceID, added: added });
  } catch (e) {
    var left = 0;
    try { left = vf_take(seq, added); } catch (e2) { left = 1; }
    // se não deu para limpar, colar por cima duplicaria o efeito
    return vb_json({ ok: false, stop: !!left, error: String(e) + where + (left ? " · confira os efeitos do clip" : "") });
  }
}

// ======================================================================
// PARENT (vp_): o clipe filho segue Position, Scale e Rotation do pai.
// O filho ganha um segundo efeito Motion, calculado: o Premiere desenha só o último Motion, e o
// primeiro continua guardando os ajustes do próprio filho. Adicionar o efeito é um passo de
// desfazer (Cmd+Z desfaz o vínculo); o que o script grava dentro dele não entra no histórico,
// então atualizar o filho não atrapalha o desfazer.
// ======================================================================
var VP_MOTION = "AE.ADBE Motion";
// parâmetros do Motion pela posição (o nome muda com o idioma do Premiere)
var VP_POS = 0, VP_SCALE = 1, VP_WIDTH = 2, VP_UNIFORM = 3, VP_ROT = 4;
var VP_COPY = [5, 6, 7, 8, 9, 10];      // âncora, anti-flicker e corte: iguais aos do filho

function vp_time(ticks) { var t = new Time(); t.ticks = String(Math.round(ticks)); return t; }

function vp_motions(clip) {
  var out = [];
  for (var i = 0; i < clip.components.numItems; i++) if (clip.components[i].matchName === VP_MOTION) out.push(i);
  return out;
}
function vp_first(clip) { return clip.components[vp_motions(clip)[0]]; }
function vp_last(clip) { var m = vp_motions(clip); return clip.components[m[m.length - 1]]; }

function vp_clips(seq) {
  var out = [];
  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var clips = seq.videoTracks[t].clips;
    for (var c = 0; c < clips.numItems; c++) out.push({ clip: clips[c], track: t });
  }
  return out;
}
function vp_media(clip) { try { return clip.projectItem ? String(clip.projectItem.getMediaPath()) : ""; } catch (e) { return ""; } }
function vp_info(x) {
  var c = x.clip;
  return { id: String(c.nodeId), name: String(c.name), track: x.track, start: c.start.seconds, end: c.end.seconds, inPoint: c.inPoint.seconds, media: vp_media(c) };
}

// onde a fonte do clipe cairia no zero: igual nos pedaços de um mesmo corte
function vp_offset(clip) { return clip.start.seconds - clip.inPoint.seconds; }

// o pai e os pedaços que o corte criou dele (mesma trilha, mídia e nome; encostados ou no mesmo alinhamento)
function vp_family(all, p, childId) {
  var media = vp_media(p.clip), name = String(p.clip.name), same = [], i;
  for (i = 0; i < all.length; i++) {
    var x = all[i];
    if (x.track === p.track && String(x.clip.name) === name && vp_media(x.clip) === media &&
        String(x.clip.nodeId) !== childId && vp_motions(x.clip).length) same.push(x.clip);
  }
  same.sort(function (a, b) { return a.start.seconds - b.start.seconds; });
  var at = 0;
  for (i = 0; i < same.length; i++) if (String(same[i].nodeId) === String(p.clip.nodeId)) at = i;
  var from = at, to = at;
  while (from > 0 && Math.abs(same[from].start.seconds - same[from - 1].end.seconds) < 0.001) from--;
  while (to < same.length - 1 && Math.abs(same[to + 1].start.seconds - same[to].end.seconds) < 0.001) to++;
  var out = [];
  for (i = 0; i < same.length; i++)
    if ((i >= from && i <= to) || Math.abs(vp_offset(same[i]) - vp_offset(p.clip)) < 0.001) out.push(same[i]);
  return out;
}

// acha o clipe de um vínculo: pelo nodeId; senão (projeto reaberto) pelo nome, mídia e ponto de entrada.
// loose (só o pai): aceita outro pedaço do mesmo corte, se o que estava vinculado foi apagado
function vp_find(all, ref, needTwo, loose) {
  var i, x, best = null, score = 1e18;
  for (i = 0; i < all.length; i++) if (String(all[i].clip.nodeId) === ref.id && String(all[i].clip.name) === ref.name) return all[i];
  for (i = 0; i < all.length; i++) {
    x = all[i];
    if (String(x.clip.name) !== ref.name || Math.abs(x.clip.inPoint.seconds - ref.inPoint) > 0.001 || vp_media(x.clip) !== ref.media) continue;
    if (needTwo && vp_motions(x.clip).length < 2) continue;
    var d = Math.abs(x.clip.start.seconds - ref.start) + Math.abs(x.track - ref.track);
    if (d < score) { score = d; best = x; }
  }
  if (best || !loose) return best;
  for (i = 0; i < all.length; i++) {
    x = all[i];
    if (x.track === ref.track && String(x.clip.name) === ref.name && vp_media(x.clip) === ref.media &&
        Math.abs(vp_offset(x.clip) - (ref.start - ref.inPoint)) < 0.001) return x;
  }
  return null;
}

function vp_at(prop, ticks) { return prop.isTimeVarying() ? prop.getValueAtTime(vp_time(ticks)) : prop.getValue(); }
// o instante `seqTicks` da sequência no tempo dos keyframes do clipe
function vp_local(clip, seqTicks) { return Number(clip.inPoint.ticks) + (seqTicks - Number(clip.start.ticks)); }
function vp_scaleOf(motion, ticks) {
  var h = Number(vp_at(motion.properties[VP_SCALE], ticks));
  if (motion.properties[VP_UNIFORM].getValue()) return h;
  return Math.sqrt(Math.abs(h * Number(vp_at(motion.properties[VP_WIDTH], ticks))));
}
function vp_normalSpeed(clip) { return Math.abs(Number(clip.getSpeed()) - 1) < 0.0001 && !Number(clip.isSpeedReversed()); }

function vp_same(a, b, tol) {
  if (a instanceof Array) return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;
  return Math.abs(a - b) <= tol;
}
// quais quadros viram keyframe
function vp_keep(values, tol, path) {
  var n = values.length, keep = [0], i;
  if (path) {
    // Posição: quadro a quadro enquanto anda (o caminho entre keyframes criados por script faz curva);
    // um trecho parado fica só com os dois keyframes de cada ponta
    for (i = 1; i < n - 1; i++) {
      var still = vp_same(values[i], values[i - 1], tol) && vp_same(values[i], values[i + 1], tol) &&
        (i < 2 || vp_same(values[i], values[i - 2], tol)) && (i > n - 3 || vp_same(values[i], values[i + 2], tol));
      if (!still) keep.push(i);
    }
  } else {
    // escala e rotação: a reta entre dois keyframes é exata, então só onde a inclinação muda
    var from = 0, lo = -1e300, hi = 1e300;
    for (i = 1; i < n; i++) {
      var slope = (values[i] - values[from]) / (i - from);
      if (slope < lo || slope > hi) {
        from = i - 1;
        keep.push(from);
        lo = -1e300; hi = 1e300;
        slope = values[i] - values[from];
      }
      var room = tol / (i - from);
      if (slope - room > lo) lo = slope - room;
      if (slope + room < hi) hi = slope + room;
    }
  }
  if (n > 1) keep.push(n - 1);
  return keep;
}
// grava a curva calculada num parâmetro: valor fixo quando não muda, keyframes quando muda
function vp_write(prop, times, values, tol, path) {
  var i, fixed = true;
  for (i = 1; i < values.length; i++) if (!vp_same(values[i], values[0], tol)) { fixed = false; break; }
  if (prop.isTimeVarying()) prop.setTimeVarying(false);
  if (fixed) { prop.setValue(values[0], true); return; }
  prop.setTimeVarying(true);
  var keep = vp_keep(values, tol, path);
  for (i = 0; i < keep.length; i++) {
    var t = vp_time(times[keep[i]]);
    prop.addKey(t);
    prop.setValueAtKey(t, values[keep[i]], i === keep.length - 1);
    prop.setInterpolationTypeAtKey(t, 0, false);
  }
}

function vp_reader(prop) {
  if (!prop.isTimeVarying()) { var value = prop.getValue(); return function () { return value; }; }
  return function (ticks) { return prop.getValueAtTime(vp_time(ticks)); };
}

// âncora, anti-flicker e corte do segundo Motion: os mesmos do primeiro
function vp_copy(own, out, times) {
  for (var i = 0; i < VP_COPY.length; i++) {
    var from = own.properties[VP_COPY[i]], to = out.properties[VP_COPY[i]];
    if (!from.isTimeVarying()) {
      if (to.isTimeVarying()) to.setTimeVarying(false);
      to.setValue(from.getValue(), false);
      continue;
    }
    var list = [];
    for (var j = 0; j < times.length; j++) list.push(from.getValueAtTime(vp_time(times[j])));
    vp_write(to, times, list, 0.00001, list[0] instanceof Array);
  }
}

// transform do filho = movimento do pai desde o vínculo aplicado sobre o movimento do próprio filho.
// parents: os pedaços do pai em ordem; em cada quadro vale o que está por baixo (ou o anterior)
function vp_bake(seq, child, parents, ref) {
  var W = Number(seq.frameSizeHorizontal), H = Number(seq.frameSizeVertical), tb = Number(seq.timebase);
  var own = vp_first(child), out = vp_last(child);
  var reads = [], n, pm;
  for (n = 0; n < parents.length; n++) {
    pm = vp_last(parents[n]);
    var even = pm.properties[VP_UNIFORM].getValue();
    reads.push({
      from: Number(parents[n].start.ticks), inPoint: Number(parents[n].inPoint.ticks),
      pos: vp_reader(pm.properties[VP_POS]), high: vp_reader(pm.properties[VP_SCALE]),
      wide: even ? null : vp_reader(pm.properties[VP_WIDTH]), rot: vp_reader(pm.properties[VP_ROT])
    });
  }
  var ownPos = vp_reader(own.properties[VP_POS]), ownHigh = vp_reader(own.properties[VP_SCALE]),
      ownWide = vp_reader(own.properties[VP_WIDTH]), ownRot = vp_reader(own.properties[VP_ROT]);
  var start = Number(child.start.ticks), frames = Math.round((Number(child.end.ticks) - start) / tb);
  if (frames > 36000) throw new Error("O clipe filho é longo demais (mais de 20 minutos).");
  var uniform = own.properties[VP_UNIFORM].getValue();
  var times = [], pos = [], high = [], wide = [], rot = [], i, j, q = 0;
  for (i = 0; i <= frames; i++) {
    var at = start + i * tb, ck = vp_local(child, at);
    while (q < reads.length - 1 && at >= reads[q + 1].from) q++;
    var P = reads[q], pk = P.inPoint + (at - P.from);
    var pp = P.pos(pk), cp = ownPos(ck), ph = Number(P.high(pk));
    var k = (P.wide ? Math.sqrt(Math.abs(ph * Number(P.wide(pk)))) : ph) / ref.s;
    var turn = Number(P.rot(pk)) - ref.r, a = turn * Math.PI / 180;
    var dx = cp[0] * W - ref.x, dy = cp[1] * H - ref.y;
    times.push(ck);
    pos.push([(pp[0] * W + k * (Math.cos(a) * dx - Math.sin(a) * dy)) / W, (pp[1] * H + k * (Math.sin(a) * dx + Math.cos(a) * dy)) / H]);
    high.push(k * Number(ownHigh(ck)));
    if (!uniform) wide.push(k * Number(ownWide(ck)));
    rot.push(Number(ownRot(ck)) + turn);
  }
  out.properties[VP_UNIFORM].setValue(uniform, false);
  vp_copy(own, out, times);
  vp_write(out.properties[VP_SCALE], times, high, 0.01, false);
  if (!uniform) vp_write(out.properties[VP_WIDTH], times, wide, 0.01, false);
  vp_write(out.properties[VP_ROT], times, rot, 0.01, false);
  vp_write(out.properties[VP_POS], times, pos, 0.00002, true);      // por último: atualiza o Program
}

function vp_round(v) {
  if (v instanceof Array) return Math.round(v[0] * 1e5) + "," + Math.round(v[1] * 1e5);
  return typeof v === "number" ? String(Math.round(v * 1000)) : String(v);
}
// o que um parâmetro vale: keyframes e três pontos entre cada par (pega mudança só de ease).
// Keyframes a um quadro um do outro não têm meio do caminho para conferir
function vp_propSig(p, frame) {
  if (!p.isTimeVarying()) return "=" + vp_round(p.getValue());
  var k = p.getKeys(), s = "~" + k.length, i, q;
  for (i = 0; i < k.length; i++) {
    s += ";" + k[i].ticks + ":" + vp_round(p.getValueAtKey(k[i]));
    if (!i) continue;
    var a = Number(k[i - 1].ticks), d = Number(k[i].ticks) - a;
    if (d <= frame * 1.5) continue;
    for (q = 1; q < 4; q++) s += "," + vp_round(p.getValueAtTime(vp_time(a + d * q / 4)));
  }
  return s;
}
function vp_hash(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h * 33) + s.charCodeAt(i)) % 4294967291;
  return String(h) + "." + s.length;
}
// tudo de que o resultado depende
function vp_inputs(seq, child, parents) {
  var own = vp_first(child), tb = Number(seq.timebase), s = [seq.frameSizeHorizontal, seq.frameSizeVertical, seq.timebase], i, n;
  s.push(child.start.ticks, child.end.ticks, child.inPoint.ticks);
  for (i = 0; i < 11; i++) s.push(vp_propSig(own.properties[i], tb));
  for (n = 0; n < parents.length; n++) {
    var pm = vp_last(parents[n]);
    s.push(parents[n].start.ticks, parents[n].inPoint.ticks);
    for (i = 0; i < 5; i++) s.push(vp_propSig(pm.properties[i], tb));
  }
  return vp_hash(s.join("|"));
}
// o que está gravado no segundo Motion (amostra): se mudou por fora, recalcula
function vp_output(child) {
  var out = vp_last(child), a = Number(child.inPoint.ticks), d = Number(child.end.ticks) - Number(child.start.ticks), s = [], i, q;
  var ids = [VP_POS, VP_SCALE, VP_ROT];
  for (i = 0; i < ids.length; i++) {
    var p = out.properties[ids[i]];
    if (!p.isTimeVarying()) { s.push("=" + vp_round(p.getValue())); continue; }
    s.push(p.getKeys().length);
    for (q = 0; q <= 4; q++) s.push(vp_round(p.getValueAtTime(vp_time(a + Math.floor(d * q / 4)))));
  }
  return vp_hash(s.join("|"));
}

// muda a cada edição do usuário (e ao trocar de sequência): o painel só confere tudo quando muda
function vp_stamp() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: true, stamp: "" });
    app.enableQE();
    return vb_json({ ok: true, stamp: String(seq.sequenceID) + ":" + qe.project.undoStackIndex() });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// seleção e clipes que podem ser pai (os que cruzam com ela no tempo)
function vp_pick() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var all = vp_clips(seq), sel = [], others = [], i, j;
    for (i = 0; i < all.length; i++) if (all[i].clip.isSelected() && vp_motions(all[i].clip).length) sel.push(vp_info(all[i]));
    for (i = 0; i < all.length && sel.length; i++) {
      var c = all[i].clip;
      if (!vp_motions(c).length || others.length >= 40) continue;
      for (j = 0; j < sel.length; j++)
        if (c.start.seconds < sel[j].end - 0.001 && c.end.seconds > sel[j].start + 0.001) { others.push(vp_info(all[i])); break; }
    }
    return vb_json({ ok: true, seq: String(seq.sequenceID), name: String(seq.name), selected: sel, clips: others });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// vincula os filhos ao pai; o quadro de referência é o do playhead (se cair nos dois) ou o começo do filho
function vp_link(seqId, childIds, parentId) {
  var done = [];
  try {
    var seq = app.project.activeSequence;
    if (!seq || String(seq.sequenceID) !== seqId) return vb_json({ ok: false, error: "A sequência mudou. Tente de novo." });
    app.enableQE();
    var qs = qe.project.getActiveSequence(), all = vp_clips(seq), tb = Number(seq.timebase), i, j;
    var byId = {};
    for (i = 0; i < all.length; i++) byId[String(all[i].clip.nodeId)] = all[i];
    var p = byId[parentId];
    if (!p || !vp_motions(p.clip).length) return vb_json({ ok: false, error: "Não achei o clipe pai." });
    if (!vp_normalSpeed(p.clip)) return vb_json({ ok: false, error: "O pai está com velocidade alterada: ainda não dá para seguir." });
    for (i = 0; i < childIds.length; i++) {
      var x = byId[childIds[i]];
      if (!x || childIds[i] === parentId) continue;
      var child = x.clip;
      if (!vp_motions(child).length) continue;
      if (!vp_normalSpeed(child)) return vb_json({ ok: false, links: done, error: '"' + child.name + '" está com velocidade alterada: ainda não dá.' });
      var cs = Number(child.start.ticks), ce = Number(child.end.ticks), ps = Number(p.clip.start.ticks), pe = Number(p.clip.end.ticks);
      var at = Number(seq.getPlayerPosition().ticks);
      if (at < cs || at >= ce || at < ps || at >= pe) at = Math.min(Math.max(cs, ps), pe - tb);
      var W = Number(seq.frameSizeHorizontal), H = Number(seq.frameSizeVertical), pm = vp_last(p.clip), pk = vp_local(p.clip, at);
      var pp = vp_at(pm.properties[VP_POS], pk);
      var ref = { x: pp[0] * W, y: pp[1] * H, s: vp_scaleOf(pm, pk) || 100, r: Number(vp_at(pm.properties[VP_ROT], pk)) };
      if (vp_motions(child).length < 2) {
        var qt = qs.getVideoTrackAt(x.track), qc = null;
        for (j = 0; j < qt.numItems; j++) {
          var it = qt.getItemAt(j);
          if (it && it.type === "Clip" && String(it.start.ticks) === String(child.start.ticks)) { qc = it; break; }
        }
        if (!qc) return vb_json({ ok: false, links: done, error: "Não achei o clipe na timeline: " + child.name });
        qc.addVideoEffect(qe.project.getVideoEffectByName(vp_first(child).displayName));
        if (vp_motions(child).length < 2) return vb_json({ ok: false, links: done, error: "O Premiere não aceitou o segundo Motion em " + child.name + "." });
      }
      var family = vp_family(all, p, String(child.nodeId));
      vp_bake(seq, child, family, ref);
      done.push({ seq: seqId, child: vp_info(x), parent: vp_info(p), ref: ref, sig: vp_inputs(seq, child, family), out: vp_output(child) });
    }
    return vb_json({ ok: true, links: done });
  } catch (e) { return vb_json({ ok: false, links: done, error: String(e.message || e) }); }
}

// confere cada vínculo da sequência ativa e recalcula o que mudou (ou tudo, com force).
// records: na ordem pai → filho; state: ok | sem-motion (desfeito) | sem-filho | sem-pai | solto | erro
function vp_sync(records, force) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: true, seq: "", links: [] });
    var seqId = String(seq.sequenceID), all = null, out = [], claimed = {}, alive = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i], res = { key: r.key };
      if (r.seq !== seqId) continue;
      if (!all) all = vp_clips(seq);
      var c = vp_find(all, r.child, true) || vp_find(all, r.child, false);
      var p = vp_find(all, r.parent, false, true);
      if (!c) { res.state = "sem-filho"; out.push(res); continue; }
      claimed[String(c.clip.nodeId)] = true;
      if (!r.off) alive.push({ key: r.key, c: c });
      res.child = vp_info(c);
      if (p) res.parent = vp_info(p);
      if (vp_motions(c.clip).length < 2) { res.state = "sem-motion"; out.push(res); continue; }
      if (!p) { res.state = "sem-pai"; out.push(res); continue; }
      try {
        var now = vp_output(c.clip);
        // desvinculado: só volta a valer se o efeito for o mesmo que gravamos (desfazer do desvincular)
        if (r.off && now !== r.out) { res.state = "solto"; out.push(res); continue; }
        var family = vp_family(all, p, String(c.clip.nodeId));
        var sig = vp_inputs(seq, c.clip, family);
        if (!vp_normalSpeed(c.clip) || !vp_normalSpeed(p.clip)) throw new Error("velocidade alterada");
        if (force || sig !== r.sig || now !== r.out) {
          vp_bake(seq, c.clip, family, r.ref);
          now = vp_output(c.clip);
          res.baked = true;
        }
        res.state = "ok"; res.sig = sig; res.out = now;
      } catch (e2) { res.state = "erro"; res.error = String(e2.message || e2); }
      out.push(res);
    }
    // filho cortado: a outra metade leva o segundo Motion e precisa seguir o mesmo pai
    var born = [];
    for (i = 0; i < alive.length; i++) {
      var kid = alive[i].c;
      for (var j = 0; j < all.length; j++) {
        var y = all[j];
        if (y.track !== kid.track || claimed[String(y.clip.nodeId)] || String(y.clip.name) !== String(kid.clip.name)) continue;
        if (Math.abs(vp_offset(y.clip) - vp_offset(kid.clip)) > 0.001 || vp_media(y.clip) !== vp_media(kid.clip)) continue;
        if (vp_motions(y.clip).length < 2) continue;
        claimed[String(y.clip.nodeId)] = true;
        born.push({ from: alive[i].key, child: vp_info(y) });
      }
    }
    return vb_json({ ok: true, seq: seqId, links: out, born: born });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// tira o segundo Motion: o filho volta ao próprio movimento (um passo de desfazer)
function vp_unlink(seqId, childId) {
  try {
    var seq = app.project.activeSequence;
    if (!seq || String(seq.sequenceID) !== seqId) return vb_json({ ok: false, error: "A sequência mudou. Tente de novo." });
    app.enableQE();
    var all = vp_clips(seq);
    for (var i = 0; i < all.length; i++) {
      var clip = all[i].clip;
      if (String(clip.nodeId) !== childId) continue;
      var m = vp_motions(clip);
      if (m.length < 2) return vb_json({ ok: true });
      var qt = qe.project.getActiveSequence().getVideoTrackAt(all[i].track);
      for (var j = 0; j < qt.numItems; j++) {
        var it = qt.getItemAt(j);
        if (!it || it.type !== "Clip" || String(it.start.ticks) !== String(clip.start.ticks)) continue;
        var out = vp_output(clip);
        it.getComponentAt(m[m.length - 1]).remove();
        if (vp_motions(clip).length >= m.length) return vb_json({ ok: false, error: "O Premiere não removeu o efeito." });
        return vb_json({ ok: true, out: out });
      }
    }
    return vb_json({ ok: false, error: "Não achei o clipe na timeline." });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// ======================================================================
// TRACK (vr_): o painel rastreia o vídeo original (ve-track) e faz as contas; aqui ficam a leitura
// dos clipes e a gravação. Gravar = um segundo Motion, como no Parent: Cmd+Z tira.
// ======================================================================
var VR_NULL = "VE null";

function vr_stillName(path) { return /\.(png|jpe?g|tiff?|psd|gif|bmp|ai|svg|webp|heic|exr|tga|dpx)$/i.test(path); }
function vr_info(x) {
  var c = x.clip;
  return { id: String(c.nodeId), name: String(c.name), track: x.track, start: Number(c.start.ticks), end: Number(c.end.ticks), inPoint: Number(c.inPoint.ticks), media: vp_media(c) };
}
function vr_find(all, ref) {
  var i, c, other = null;
  for (i = 0; i < all.length; i++) {
    c = all[i].clip;
    if (String(c.name) !== ref.name) continue;
    if (String(c.nodeId) === ref.id) return all[i];
    if (all[i].track === ref.track && Number(c.start.ticks) === ref.start) other = all[i];
  }
  return other;
}
function vr_active(seqId) {
  var seq = app.project.activeSequence;
  return seq && String(seq.sequenceID) === seqId ? seq : null;
}
var VR_OTHER = "Este rastreio é de outra sequência. Abra aquela sequência ou rastreie de novo.";

// o Motion quadro a quadro: [x, y, escala, largura, rotação, âncora x, âncora y]
function vr_motion(clip, motion, from, count, tb) {
  var even = motion.properties[VP_UNIFORM].getValue();
  var pos = vp_reader(motion.properties[VP_POS]), high = vp_reader(motion.properties[VP_SCALE]),
      wide = even ? null : vp_reader(motion.properties[VP_WIDTH]), rot = vp_reader(motion.properties[VP_ROT]),
      anchor = vp_reader(motion.properties[5]), out = [];
  for (var i = 0; i < count; i++) {
    var k = vp_local(clip, from + i * tb), p = pos(k), h = Number(high(k)), a = anchor(k);
    out.push([p[0], p[1], h, wide ? Number(wide(k)) : h, Number(rot(k)), a[0], a[1]]);
  }
  return out;
}
function vr_frames(clip, tb) { return Math.round((Number(clip.end.ticks) - Number(clip.start.ticks)) / tb); }

// "Scale to Frame Size" encaixa a imagem sem mudar o Scale do Motion; só o QE conta
function vr_toFrame(x) {
  try {
    app.enableQE();
    var qt = qe.project.getActiveSequence().getVideoTrackAt(x.track);
    for (var j = 0; j < qt.numItems; j++) {
      var it = qt.getItemAt(j);
      if (it && it.type === "Clip" && String(it.start.ticks) === String(x.clip.start.ticks)) return !!it.scaleToFrameSize;
    }
  } catch (e) {}
  return false;
}

// o vídeo debaixo do playhead: o selecionado, senão o de cima
function vr_grab() {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    var tb = Number(seq.timebase), at = Math.floor(Number(seq.getPlayerPosition().ticks) / tb + 0.001) * tb;
    var all = vp_clips(seq), top = null, sel = null, i, c, media;
    for (i = 0; i < all.length; i++) {
      c = all[i].clip;
      if (at < Number(c.start.ticks) || at >= Number(c.end.ticks) || !vp_motions(c).length || c.disabled) continue;
      media = vp_media(c);
      if (!media || vr_stillName(media)) continue;
      if (!top || all[i].track > top.track) top = all[i];
      if (c.isSelected() && (!sel || all[i].track > sel.track)) sel = all[i];
    }
    var x = sel || top;
    if (!x) return vb_json({ ok: false, error: "Pare o playhead em cima de um vídeo (não vale imagem, título nem sequência aninhada)." });
    if (!vp_normalSpeed(x.clip)) return vb_json({ ok: false, error: '"' + x.clip.name + '" está com velocidade alterada ou invertida: ainda não dá para rastrear.' });
    return vb_json({ ok: true, seq: String(seq.sequenceID), W: Number(seq.frameSizeHorizontal), H: Number(seq.frameSizeVertical), tb: tb, at: at, clip: vr_info(x) });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// o Motion do clipe rastreado em todos os quadros: o próprio (1º) e o que aparece (último)
function vr_sample(seqId, ref) {
  try {
    var seq = vr_active(seqId);
    if (!seq) return vb_json({ ok: false, error: VR_OTHER });
    var x = vr_find(vp_clips(seq), ref);
    if (!x) return vb_json({ ok: false, error: "O clipe rastreado saiu do lugar ou foi apagado. Rastreie de novo." });
    var tb = Number(seq.timebase), c = x.clip, start = Number(c.start.ticks), count = vr_frames(c, tb), two = vp_motions(c).length > 1;
    if (count > 36000) return vb_json({ ok: false, error: "O clipe é longo demais (mais de 20 minutos)." });
    var own = vr_motion(c, vp_first(c), start, count, tb);
    return vb_json({ ok: true, clip: vr_info(x), count: count, own: own, shown: two ? vr_motion(c, vp_last(c), start, count, tb) : null,
      second: two ? vp_output(c) : "", toFrame: vr_toFrame(x) });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// marcação no Program Monitor: o quadro do clipe sob o playhead e o Motion que o desenha ali
function vr_at(seqId, ref, wantFit) {
  try {
    var seq = vr_active(seqId);
    if (!seq) return vb_json({ ok: false, error: VR_OTHER });
    var x = vr_find(vp_clips(seq), ref);
    if (!x) return vb_json({ ok: false, error: "O clipe rastreado saiu do lugar ou foi apagado." });
    var tb = Number(seq.timebase), c = x.clip, start = Number(c.start.ticks), end = Number(c.end.ticks);
    var at = Math.floor(Number(seq.getPlayerPosition().ticks) / tb + 0.001) * tb, inside = at >= start && at < end;
    var out = { ok: true, k: Math.round((at - start) / tb), inside: inside, count: vr_frames(c, tb), inPoint: Number(c.inPoint.ticks),
      motion: inside ? vr_motion(c, vp_last(c), at, 1, tb)[0] : null };
    if (wantFit) out.toFrame = vr_toFrame(x);
    return vb_json(out);
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// leva o playhead a um instante da sequência (só se ela ainda for a ativa)
function vr_seek(seqId, ticks) {
  try {
    var seq = vr_active(seqId);
    if (!seq) return vb_json({ ok: false, error: VR_OTHER });
    seq.setPlayerPosition(String(Math.round(ticks)));
    return vb_json({ ok: true });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// os clipes selecionados que cruzam o trecho rastreado [a, b), com o movimento próprio deles
function vr_targets(seqId, trackedId, a, b) {
  try {
    var seq = vr_active(seqId);
    if (!seq) return vb_json({ ok: false, error: VR_OTHER });
    var all = vp_clips(seq), tb = Number(seq.timebase), out = [], own = false, i, c;
    for (i = 0; i < all.length; i++) {
      c = all[i].clip;
      if (!c.isSelected() || !vp_motions(c).length) continue;
      if (String(c.nodeId) === trackedId) { own = true; continue; }
      if (Number(c.start.ticks) >= b || Number(c.end.ticks) <= a) continue;
      var count = vr_frames(c, tb);
      if (count > 36000) return vb_json({ ok: false, error: '"' + c.name + '" é longo demais (mais de 20 minutos).' });
      var info = vr_info(all[i]);
      info.count = count;
      info.own = vr_motion(c, vp_first(c), Number(c.start.ticks), count, tb);
      info.second = vp_motions(c).length > 1 ? vp_output(c) : "";
      out.push(info);
    }
    if (!out.length) return vb_json({ ok: false, error: own ? "Selecione o clipe que vai seguir. Para firmar o próprio vídeo rastreado, use Travar ou Suavizar." :
      "Selecione na timeline o clipe que vai seguir, num trecho que cruze o rastreado." });
    return vb_json({ ok: true, clips: out });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// grava os valores (um [x, y, escala, largura, rotação] por quadro) em cada clipe.
// Cria o segundo Motion; reaproveita o que já é nosso (ours[i] = assinatura gravada); o de outra
// origem não é tocado. first: clipe null, grava no próprio Motion
function vr_write(seqId, items, ours, first) {
  var done = [];
  try {
    var seq = vr_active(seqId);
    if (!seq) return vb_json({ ok: false, error: VR_OTHER });
    app.enableQE();
    var qs = qe.project.getActiveSequence(), all = vp_clips(seq), tb = Number(seq.timebase), i, j, n, list = [];
    for (n = 0; n < items.length; n++) {
      var x = vr_find(all, items[n]);
      if (!x) return vb_json({ ok: false, error: "Não achei o clipe " + items[n].name + " na timeline." });
      if (vr_frames(x.clip, tb) !== items[n].values.length) return vb_json({ ok: false, error: '"' + items[n].name + '" mudou de tamanho. Clique de novo.' });
      if (!vp_normalSpeed(x.clip)) return vb_json({ ok: false, error: '"' + items[n].name + '" está com velocidade alterada: ainda não dá.' });
      if (!first && vp_motions(x.clip).length > 1) {
        var mine = false, sig = vp_output(x.clip);
        for (i = 0; i < ours.length; i++) if (ours[i] === sig) mine = true;
        if (!mine) return vb_json({ ok: false, error: '"' + items[n].name + '" já tem um segundo Motion (do Parent ou feito à mão). Tire antes e clique de novo.' });
      }
      list.push(x);
    }
    for (n = 0; n < items.length; n++) {
      var clip = list[n].clip, values = items[n].values;
      if (!first && vp_motions(clip).length < 2) {
        var qt = qs.getVideoTrackAt(list[n].track), qc = null;
        for (j = 0; j < qt.numItems; j++) {
          var it = qt.getItemAt(j);
          if (it && it.type === "Clip" && String(it.start.ticks) === String(clip.start.ticks)) { qc = it; break; }
        }
        if (!qc) return vb_json({ ok: false, done: done, error: "Não achei o clipe na timeline: " + clip.name });
        qc.addVideoEffect(qe.project.getVideoEffectByName(vp_first(clip).displayName));
        if (vp_motions(clip).length < 2) return vb_json({ ok: false, done: done, error: "O Premiere não aceitou o segundo Motion em " + clip.name + "." });
      }
      var own = vp_first(clip), out = first ? own : vp_last(clip), times = [], pos = [], high = [], wide = [], rot = [], even = true;
      var start = Number(clip.start.ticks);
      for (i = 0; i < values.length; i++) {
        var v = values[i];
        times.push(vp_local(clip, start + i * tb));
        pos.push([v[0], v[1]]); high.push(v[2]); wide.push(v[3]); rot.push(v[4]);
        if (Math.abs(v[2] - v[3]) > 0.005) even = false;
      }
      if (!first) vp_copy(own, out, times);
      out.properties[VP_UNIFORM].setValue(even, false);
      vp_write(out.properties[VP_SCALE], times, high, 0.01, false);
      if (!even) vp_write(out.properties[VP_WIDTH], times, wide, 0.01, false);
      vp_write(out.properties[VP_ROT], times, rot, 0.01, false);
      vp_write(out.properties[VP_POS], times, pos, 0.00002, true);
      done.push({ id: String(clip.nodeId), name: String(clip.name), out: first ? "" : vp_output(clip) });
    }
    return vb_json({ ok: true, done: done });
  } catch (e) { return vb_json({ ok: false, done: done, error: String(e.message || e) }); }
}

// um clipe vazio (Transparent Video) na primeira trilha livre acima do rastreado, no trecho [a, b)
function vr_null(seqId, above, a, b) {
  try {
    var seq = vr_active(seqId);
    if (!seq) return vb_json({ ok: false, error: VR_OTHER });
    app.enableQE();
    var root = app.project.rootItem, item = null, had = {}, i;
    for (i = 0; i < root.children.numItems; i++) {
      had[root.children[i].nodeId] = 1;
      if (String(root.children[i].name) === VR_NULL) item = root.children[i];
    }
    if (!item) {
      qe.project.newTransparentVideo(Number(seq.frameSizeHorizontal), Number(seq.frameSizeVertical), Number(seq.timebase), 1, 1);
      for (i = 0; i < root.children.numItems; i++) if (!had[root.children[i].nodeId]) item = root.children[i];
      if (!item) return vb_json({ ok: false, error: "O Premiere não criou o clipe vazio. Crie um em File > New > Transparent Video, selecione-o e use Seguir." });
      item.name = VR_NULL;
    }
    var t0 = a / 254016000000, t1 = b / 254016000000, free = -1, t;
    for (t = above + 1; t < 99; t++) {
      if (t >= seq.videoTracks.numTracks) vb_ensureTracks(seq, "v", t + 1);
      if (t >= seq.videoTracks.numTracks) break;
      if (vh_free(seq.videoTracks[t], t0, t1)) { free = t; break; }
    }
    if (free < 0) return vb_json({ ok: false, error: "Não achei trilha de vídeo livre acima do clipe." });
    var track = seq.videoTracks[free], made = null;
    track.overwriteClip(item, vp_time(a));
    for (i = 0; i < track.clips.numItems; i++) if (Math.abs(Number(track.clips[i].start.ticks) - a) < 1000) made = track.clips[i];
    if (!made) return vb_json({ ok: false, error: "O Premiere não pôs o clipe vazio na timeline." });
    made.end = vp_time(b);
    var all = vp_clips(seq), info = null;
    for (i = 0; i < all.length; i++) {
      var c = all[i].clip;
      if (c.isSelected()) c.setSelected(false, false);
      if (all[i].track === free && Number(c.start.ticks) === Number(made.start.ticks)) info = vr_info(all[i]);
    }
    made.setSelected(true, true);
    info.count = vr_frames(made, Number(seq.timebase));
    return vb_json({ ok: true, clip: info });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// tira o segundo Motion dos clipes selecionados (um passo de desfazer por clipe)
function vr_remove(seqId) {
  try {
    var seq = app.project.activeSequence;
    if (!seq) return vb_json({ ok: false, error: "Abra uma sequência na timeline." });
    app.enableQE();
    var all = vp_clips(seq), names = [];
    for (var i = 0; i < all.length; i++) {
      var clip = all[i].clip, m = vp_motions(clip);
      if (!clip.isSelected() || m.length < 2) continue;
      var qt = qe.project.getActiveSequence().getVideoTrackAt(all[i].track);
      for (var j = 0; j < qt.numItems; j++) {
        var it = qt.getItemAt(j);
        if (!it || it.type !== "Clip" || String(it.start.ticks) !== String(clip.start.ticks)) continue;
        it.getComponentAt(m[m.length - 1]).remove();
        if (vp_motions(clip).length < m.length) names.push(String(clip.name));
        break;
      }
    }
    if (!names.length) return vb_json({ ok: false, error: "Selecione o clipe que tem o segundo Motion." });
    return vb_json({ ok: true, names: names });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// ======================================================================
// ORGANIZAR (aba WATCH, prefixo vo_): lê o que está solto no projeto e move para as pastas padrão.
// Aqui só leitura e movimento; quem decide o destino é client/tabs/watch/organize.js.
// ======================================================================
function vo_isBin(x) { return x.type === ProjectItemType.BIN; }
function vo_isSeq(x) { try { return !!x.isSequence(); } catch (e) { return false; } }
function vo_plain(s) {
  s = String(s).toLowerCase();
  var from = "áàâãäéèêëíìîïóòôõöúùûüçñ", to = "aaaaaeeeeiiiiooooouuuucn", out = "";
  for (var i = 0; i < s.length; i++) { var k = from.indexOf(s.charAt(i)); out += k < 0 ? s.charAt(i) : to.charAt(k); }
  return out.replace(/^[\s\d_.\-]+|[\s_.\-]+$/g, "");
}

// as pastas padrão ficam todas dentro da mesma pasta: a raiz ou, por exemplo, "Organizador Premiere.prproj"
function vo_home(names) {
  var best = { n: 0, bin: null, map: {} }, top = null;
  function look(bin, depth) {
    var map = {}, n = 0, subs = [];
    for (var i = 0; i < bin.children.numItems; i++) {
      var x = bin.children[i];
      if (!vo_isBin(x)) continue;
      subs.push(x);
      var nm = vo_plain(x.name);
      for (var key in names) {
        if (map[key]) continue;
        for (var j = 0; j < names[key].length; j++) if (names[key][j] === nm) { map[key] = x; n++; break; }
      }
    }
    if (!top) top = { n: n, bin: bin, map: map };
    if (n > best.n) best = { n: n, bin: bin, map: map };
    if (depth < 2) for (i = 0; i < subs.length; i++) look(subs[i], depth + 1);
  }
  look(app.project.rootItem, 0);
  return best.n >= 2 ? best : { n: 0, bin: top.bin, map: top.map };   // sem padrão: as pastas nascem na raiz
}

// sequências usadas dentro de outra (nest). only: confere só na sequência aberta
function vo_used(only) {
  var ids = {}, used = {}, list = [], P = app.project, i;
  for (i = 0; i < P.sequences.numSequences; i++) {
    try { ids[String(P.sequences[i].projectItem.nodeId)] = true; } catch (e) { /* sem item no projeto */ }
    if (!only) list.push(P.sequences[i]);
  }
  if (only && P.activeSequence) list.push(P.activeSequence);
  for (i = 0; i < list.length; i++) {
    var groups = [list[i].videoTracks, list[i].audioTracks];
    for (var g = 0; g < 2; g++) for (var t = 0; t < groups[g].numTracks; t++) {
      var clips = groups[g][t].clips, m = clips.numItems;
      for (var c = 0; c < m; c++) {
        var id = "";
        try { id = String(clips[c].projectItem.nodeId); } catch (e2) { continue; }
        if (ids[id]) used[id] = true;
      }
    }
  }
  return used;
}

// barato: muda quando entra ou sai uma sequência, ou algo na raiz e nas pastas de primeiro nível
function vo_stamp() {
  try {
    var P = app.project, top = P.rootItem.children, n = "";
    for (var i = 0; i < top.numItems; i++) n += "." + (vo_isBin(top[i]) ? top[i].children.numItems : "i");
    return vb_json({ ok: true, path: vh_projectPath(), stamp: P.sequences.numSequences + n });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}
// os ids dos itens mudam cada vez que o Premiere abre: isto diz se ainda é a mesma abertura
function vo_session() { if (!$.global.vo_born) $.global.vo_born = String(new Date().getTime()); return $.global.vo_born; }

// quick: usada pelo automático; só confere nest na sequência aberta
function vo_scan(names, quick) {
  try {
    if (!app.project) return vb_json({ ok: false, error: "Abra um projeto no Premiere." });
    var home = vo_home(names), items = [], all = [], seen = {}, used = vo_used(quick), bins = {}, key, i;
    function add(x, bin, where) {
      var id = String(x.nodeId);
      if (seen[id]) return;
      seen[id] = true;
      var it = { id: id, name: String(x.name), bin: String(bin.nodeId), binName: String(bin.name), where: where, kind: "media", path: "", sec: 0 };
      if (vo_isSeq(x)) { it.kind = "seq"; it.used = !!used[id]; try { it.multicam = !!x.isMulticamClip(); } catch (e) { /* versões antigas */ } }
      else {
        try { it.path = String(x.getMediaPath() || "").replace(/^\\\\\?\\/, ""); } catch (e2) { /* sem arquivo */ }
        if (/\.(wav|mp3|aiff?|m4a|aac|flac|ogg)$/i.test(it.path)) try { it.sec = Number(x.getOutPoint(2).seconds) - Number(x.getInPoint(2).seconds); } catch (e3) { it.sec = 0; }
      }
      items.push(it);
    }
    function loose(bin, where) { for (var j = 0; j < bin.children.numItems; j++) { var x = bin.children[j]; if (!vo_isBin(x)) add(x, bin, where); } }
    for (key in home.map) bins[key] = { id: String(home.map[key].nodeId), name: String(home.map[key].name) };
    loose(app.project.rootItem, "loose");
    if (String(home.bin.nodeId) !== String(app.project.rootItem.nodeId)) loose(home.bin, "loose");
    for (key in home.map) loose(home.map[key], key);
    // nests que nasceram dentro de outra pasta (o Premiere cria ao lado da sequência aberta)
    (function deep(bin) {
      for (var j = 0; j < bin.children.numItems; j++) {
        var x = bin.children[j];
        if (vo_isBin(x)) { deep(x); continue; }
        if (quick) all.push(String(x.nodeId));
        if (!seen[String(x.nodeId)] && vo_isSeq(x)) add(x, bin, "other");
      }
    })(app.project.rootItem);
    return vb_json({ ok: true, path: vh_projectPath(), session: vo_session(), home: home.n, bins: bins, items: items, all: all });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// apaga as pastas que o próprio Organizar criou, e só se continuarem vazias
function vo_drop(path, ids) {
  try {
    if (vh_projectPath() !== path) return vb_json({ ok: false, error: "O projeto aberto mudou. Leia de novo." });
    var n = 0, want = "," + ids.join(",") + ",";
    (function walk(bin, depth) {
      for (var i = bin.children.numItems - 1; i >= 0; i--) {
        var x = bin.children[i];
        if (!vo_isBin(x)) continue;
        if (want.indexOf("," + x.nodeId + ",") >= 0) { if (x.children.numItems === 0) { x.deleteBin(); n++; } }
        else if (depth < 2) walk(x, depth + 1);
      }
    })(app.project.rootItem, 0);
    return vb_json({ ok: true, dropped: n });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}

// moves: [{id, to}] com to = pasta padrão ("nest") ou "#id" de uma pasta (desfazer)
// make: {nest: ["Nest", cor], ...} para criar a pasta que faltar
function vo_move(path, moves, names, make) {
  try {
    if (vh_projectPath() !== path) return vb_json({ ok: false, error: "O projeto aberto mudou. Leia de novo." });
    var all = {}, home = vo_home(names), done = [], failed = [], made = [];
    (function walk(bin) {
      all[String(bin.nodeId)] = { item: bin, up: bin };
      for (var i = 0; i < bin.children.numItems; i++) {
        var x = bin.children[i];
        all[String(x.nodeId)] = { item: x, up: bin };
        if (vo_isBin(x)) { walk(x); all[String(x.nodeId)].up = bin; }
      }
    })(app.project.rootItem);
    function target(to) {
      if (to.charAt(0) === "#") return all[to.slice(1)] ? all[to.slice(1)].item : null;
      if (!home.map[to] && make && make[to]) {
        home.map[to] = home.bin.createBin(make[to][0]);
        try { home.map[to].setColorLabel(make[to][1]); } catch (e) { /* cor é só enfeite */ }
        made.push(String(home.map[to].nodeId));
      }
      return home.map[to] || null;
    }
    for (var m = 0; m < moves.length; m++) {
      var it = all[moves[m].id], bin = target(moves[m].to), ok = false;
      if (it && bin) {
        var from = String(it.up.nodeId);
        try { it.item.moveBin(bin); } catch (e2) { /* conferido abaixo */ }
        for (var c = 0; c < bin.children.numItems; c++) if (String(bin.children[c].nodeId) === moves[m].id) { ok = true; break; }
        if (ok) done.push({ id: moves[m].id, from: from });
      }
      if (!ok) failed.push(moves[m].id);
    }
    return vb_json({ ok: true, done: done, failed: failed, made: made });
  } catch (e) { return vb_json({ ok: false, error: String(e.message || e) }); }
}
