// Gera os modelos (.mogrt) do VE_HUB no After Effects, em ../mogrt. Rodar com o After aberto e sem projeto.
(function () {
  var here = new File($.fileName).parent.parent;
  var out = new Folder(here.fsName + "/mogrt");
  var log = [];
  function save() { var f = new File(here.fsName + "/mogrt/_log.txt"); f.open("w"); f.write(log.join("\n")); f.close(); }
  if (app.project && (app.project.file || app.project.numItems > 0)) { log.push("ERRO ha um projeto aberto"); save(); return; }
  app.newProject();
  try { app.beginSuppressDialogs(); } catch (e0) {}

  // a Montserrat Black estática (a variável vira "Thin" no modelo)
  var FONT = "Montserrat-Black", FONTOBJ = null;
  try {
    var all = app.fonts.getFontsByPostScriptName(FONT) || [];
    for (var f = 0; f < all.length; f++) {
      log.push("  fonte candidata " + all[f].postScriptName + " " + all[f].location);
      if (!FONTOBJ && String(all[f].location).indexOf("Variable") < 0) FONTOBJ = all[f];
    }
  } catch (e) { log.push("  app.fonts: " + e); }

  function text(comp, name, str, size) {
    var l = comp.layers.addText(str);
    l.name = name;
    var p = l.property("ADBE Text Properties").property("ADBE Text Document");
    var d = p.value;
    d.resetCharStyle();
    if (FONTOBJ) d.fontObject = FONTOBJ; else d.font = FONT;
    d.fontSize = size;
    d.applyFill = true; d.fillColor = [1, 1, 1];
    d.applyStroke = true; d.strokeColor = [0, 0, 0]; d.strokeWidth = 14; d.strokeOverFill = false;
    d.justification = ParagraphJustification.CENTER_JUSTIFY;
    p.setValue(d);
    // preenchimento sempre por cima do contorno, senão uma letra cobre a outra
    l.property("ADBE Text Properties").property("ADBE Text More Options").property("ADBE Text Render Order").setValue(2);
    return l;
  }
  function control(l, match, name, value) {
    var fx = l.property("ADBE Effect Parade").addProperty(match);
    fx.name = name;
    l.property("ADBE Effect Parade").property(name).property(1).setValue(value);
  }
  function ctl(l, name) { return l.property("ADBE Effect Parade").property(name).property(1); }
  function tf(l, m) { return l.property("ADBE Transform Group").property(m); }
  function animator(l) {
    var list = l.property("ADBE Text Properties").property("ADBE Text Animators");
    list.addProperty("ADBE Text Animator");
    return list.numProperties;
  }
  function anim(l, i) { return l.property("ADBE Text Properties").property("ADBE Text Animators").property(i); }
  function animProp(l, i, match) {
    anim(l, i).property("ADBE Text Animator Properties").addProperty(match);
    return anim(l, i).property("ADBE Text Animator Properties").property(match);
  }
  // cor, contorno, sombra, tamanho e posição, iguais em todos
  function style(comp, l) {
    l.property("ADBE Transform Group").property("ADBE Position").setValue([960, 540]);
    tf(l, "ADBE Anchor Point").expression = "var r = thisLayer.sourceRectAtTime(thisComp.duration/2, false); [r.left + r.width/2, r.top + r.height/2]";
    control(l, "ADBE Slider Control", "Tamanho", 50);   // 50 = normal; o Premiere limita o controle a 100
    control(l, "ADBE Color Control", "Cor", [1, 1, 1, 1]);
    control(l, "ADBE Color Control", "Cor do contorno", [0, 0, 0, 1]);
    control(l, "ADBE Slider Control", "Contorno", 14);
    control(l, "ADBE Checkbox Control", "Sombra", 1);
    var i = animator(l);
    animProp(l, i, "ADBE Text Fill Color").expression = "thisLayer.effect('Cor')(1)";
    animProp(l, i, "ADBE Text Stroke Color").expression = "thisLayer.effect('Cor do contorno')(1)";
    animProp(l, i, "ADBE Text Stroke Width").expression = "thisLayer.effect('Contorno')(1)";
    animProp(l, i, "ADBE Text Stroke Opacity").expression = "thisLayer.effect('Contorno')(1) > 0 ? 100 : 0";
    l.property("ADBE Effect Parade").addProperty("ADBE Drop Shadow");
    var sh = l.property("ADBE Effect Parade").property("ADBE Drop Shadow");
    sh.property("ADBE Drop Shadow-0004").setValue(12);
    sh.property("ADBE Drop Shadow-0005").setValue(30);
    sh.property("ADBE Drop Shadow-0002").expression = "thisLayer.effect('Sombra')(1) * 140";
    tf(l, "ADBE Scale").expression = "var s = (thisLayer.effect('Tamanho')(1) * 2 * Math.min(1, 1760 / Math.max(1, thisLayer.sourceRectAtTime(thisComp.duration/2, false).width))); [s, s]";
    tf(l, "ADBE Opacity").expression = "var d = thisComp.duration; linear(time, d - 0.3, d, 100, 0)";
  }
  function selector(l, i, basedOn, expr) {
    anim(l, i).property("ADBE Text Selectors").addProperty("ADBE Text Expressible Selector");
    var s = anim(l, i).property("ADBE Text Selectors").property(1);
    s.property("ADBE Text Range Type2").setValue(basedOn);
    anim(l, i).property("ADBE Text Selectors").property(1).property("ADBE Text Expressible Amount").expression = expr;
  }
  function byWord(l) { l.property("ADBE Text Properties").property("ADBE Text More Options").property("ADBE Text Anchor Point Option").setValue(2); }
  function expose(comp, prop, name) {
    if (!prop.addToMotionGraphicsTemplateAs(comp, name)) log.push("  nao expos " + name);
  }
  function exposeStyle(comp, l) {
    expose(comp, ctl(l, "Tamanho"), "Tamanho");
    expose(comp, tf(l, "ADBE Position"), "Posição");
    expose(comp, ctl(l, "Cor"), "Cor");
    expose(comp, ctl(l, "Cor do contorno"), "Cor do contorno");
    expose(comp, ctl(l, "Contorno"), "Contorno");
    expose(comp, ctl(l, "Sombra"), "Sombra");
  }
  function srcText(l) { return l.property("ADBE Text Properties").property("ADBE Text Document"); }
  function region(comp, t, dur) {
    var m = new MarkerValue("");
    m.duration = dur; m.protectedRegion = true;
    comp.markerProperty.setValueAtTime(t, m);
  }
  function finish(comp, name, intro) {
    region(comp, 0, intro);
    region(comp, comp.duration - 0.4, 0.4);
    comp.motionGraphicsTemplateName = name;
    app.project.save(new File(Folder.temp.fsName + "/ve_mogrt.aep"));
    var ok = comp.exportAsMotionGraphicsTemplate(true, out.fsName);
    log.push(name + (ok ? " OK" : " FALHOU"));
    save();
  }

  var EASE = "function cl(v){return Math.min(1,Math.max(0,v));} function back(u){u=cl(u); return 1+2.9*Math.pow(u-1,3)+1.9*Math.pow(u-1,2);} ";
  var WORDS = [
    ["VE Texto Subir", "rise"], ["VE Texto Pop por palavra", "wpop"], ["VE Texto Pop out", "pop"],
    ["VE Texto Maquina de escrever", "type"], ["VE Texto Uma por vez", "one"],
    ["VE Texto Flicker", "flicker"]
  ];
  for (var w = 0; w < WORDS.length; w++) {
    var name = WORDS[w][0], kind = WORDS[w][1];
    if ($.global.veOnly && name !== $.global.veOnly) continue;
    try {
      var comp = app.project.items.addComp(name, 1920, 1080, 1, 4, 60);
      var l = text(comp, "Texto", "SEU TEXTO AQUI", 120);
      style(comp, l);
      if (kind === "rise" || kind === "wpop") {
        control(l, "ADBE Slider Control", "Intervalo", 0.1);
        byWord(l);
        var i = animator(l);
        if (kind === "rise") {
          animProp(l, i, "ADBE Text Position 3D").setValue([0, 90, 0]);
          animProp(l, i, "ADBE Text Opacity").setValue(0);
          selector(l, i, 3, EASE + "var u = cl((time - (textIndex-1)*effect('Intervalo')(1)) / 0.4); 100 * Math.pow(1-u, 3)");
        } else {
          animProp(l, i, "ADBE Text Scale 3D").setValue([0, 0, 100]);
          selector(l, i, 3, EASE + "var u = (time - (textIndex-1)*effect('Intervalo')(1)) / 0.3; 100 * (1 - back(u))");
          var j = animator(l);
          animProp(l, j, "ADBE Text Opacity").setValue(0);
          selector(l, j, 3, "(time >= (textIndex-1)*effect('Intervalo')(1)) ? 0 : 100");
        }
      }
      if (kind === "type") {
        control(l, "ADBE Slider Control", "Intervalo", 0.05);
        var k = animator(l);
        animProp(l, k, "ADBE Text Opacity").setValue(0);
        selector(l, k, 1, "(time >= textIndex*effect('Intervalo')(1)) ? 0 : 100");
      }
      if (kind === "pop") {
        tf(l, "ADBE Scale").expression = EASE + "var d = thisComp.duration, g = back(time/0.35); if (d - time < 0.3) { var u = cl(1 - (d-time)/0.3); g = Math.max(0, 1 - (2.9*u*u*u - 1.9*u*u)); } var s = (thisLayer.effect('Tamanho')(1) * 2 * Math.min(1, 1760 / Math.max(1, thisLayer.sourceRectAtTime(thisComp.duration/2, false).width))) * Math.max(0, g); [s, s]";
      }
      if (kind === "flicker") {
        // cada letra entra numa hora sorteada, pisca na cor de destaque e assenta na cor final (12 passos por segundo)
        control(l, "ADBE Color Control", "Cor do flicker", [1, 0.14, 0.12, 1]);
        control(l, "ADBE Slider Control", "Duracao do flicker", 10);
        tf(l, "ADBE Opacity").expression = "100";
        var SEED = "var T = effect('Duracao do flicker')(1) / 10; var t = Math.floor(time * 12 + 0.001) / 12; seedRandom(textIndex, true); var st = random(0, 0.75) * T, len = random(0.15, 0.6) * T, u = t - st; ";
        var hide = animator(l);
        animProp(l, hide, "ADBE Text Opacity").setValue(0);
        selector(l, hide, 1, SEED + "seedRandom(textIndex * 997 + Math.round(t * 12), true); (u < 0 || (u < len && random() < 0.3)) ? 100 : 0");
        var tint = animator(l);
        animProp(l, tint, "ADBE Text Fill Color").expression = "thisLayer.effect('Cor do flicker')(1)";
        selector(l, tint, 1, SEED + "(u < len) ? 100 : (u < len + 0.09 ? 60 : 0)");
      }
      var source = l;
      if (kind === "one") {
        control(l, "ADBE Slider Control", "Intervalo", 0.35);
        source = text(comp, "Texto base", "SEU TEXTO AQUI", 120);
        source.enabled = false;
        srcText(l).expression = "var src = thisComp.layer('Texto base').text.sourceText; var w = String(src).split(/\\s+/); var n = Math.min(w.length-1, Math.floor(time / thisLayer.effect('Intervalo')(1))); src.style.setText(w[n])";
        tf(l, "ADBE Scale").expression = EASE + "var st = thisLayer.effect('Intervalo')(1); var n = String(thisComp.layer('Texto base').text.sourceText).split(/\\s+/).length; var i = Math.min(n-1, Math.floor(time/st)); var s = (thisLayer.effect('Tamanho')(1) * 2 * Math.min(1, 1760 / Math.max(1, thisLayer.sourceRectAtTime(thisComp.duration/2, false).width))) * (0.6 + 0.4*back((time - i*st)/0.16)); [s, s]";
      }
      expose(comp, srcText(source), "Texto");
      if (kind !== "pop" && kind !== "flicker") expose(comp, ctl(l, "Intervalo"), "Intervalo (s)");
      if (kind === "flicker") {
        expose(comp, ctl(l, "Cor do flicker"), "Cor do flicker");
        expose(comp, ctl(l, "Duracao do flicker"), "Duração do flicker (10 = 1x)");
      }
      exposeStyle(comp, l);
      finish(comp, name, 1.8);
    } catch (e) { log.push(name + " ERRO linha " + e.line + ": " + e.toString()); save(); }
  }

  if (!$.global.veOnly) try {
    var c = app.project.items.addComp("VE Contador", 1920, 1080, 1, 6, 60);
    var after = text(c, "Depois", " ", 150); after.enabled = false;
    var before = text(c, "Antes", "$", 150); before.enabled = false;
    // De e Até são texto: controles deslizantes param em 100 no Premiere
    var from = text(c, "De", "0", 150); from.enabled = false;
    var to = text(c, "Ate", "1000", 150); to.enabled = false;
    var num = text(c, "Numero", "1000", 150);
    style(c, num);
    control(num, "ADBE Slider Control", "Tempo", 2);
    control(num, "ADBE Slider Control", "Casas", 0);
    control(num, "ADBE Checkbox Control", "Milhar", 1);
    control(num, "ADBE Checkbox Control", "BR", 0);
    srcText(num).expression = [
      "var fx = thisLayer.effect;",
      "var br = fx('BR')(1).value == 1;",
      "function ler(n) { var s = String(thisComp.layer(n).text.sourceText).replace(/[^0-9.,-]/g, ''); s = br ? s.replace(/[.]/g, '').replace(',', '.') : s.replace(/,/g, ''); var x = parseFloat(s); return isNaN(x) ? 0 : x; }",
      "var a = ler('De'), b = ler('Ate');",
      "var dec = Math.round(Math.min(3, Math.max(0, fx('Casas')(1).value)));",
      "var T = Math.min(3, Math.max(0.2, fx('Tempo')(1).value));",
      "var u = Math.min(1, Math.max(0, time / T));",
      "var v = a + (b - a) * (1 - Math.pow(1 - u, 3));",
      "var p = Math.abs(v).toFixed(dec).split('.');",
      "if (fx('Milhar')(1).value == 1) p[0] = p[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, br ? '.' : ',');",
      "var pre = String(thisComp.layer('Antes').text.sourceText), pos = String(thisComp.layer('Depois').text.sourceText);",
      "var str = (v < 0 && +p.join('') !== 0 ? '-' : '') + (pre == ' ' ? '' : pre) + p.join(br ? ',' : '.') + (pos == ' ' ? '' : pos);",
      "text.sourceText.style.setText(str)"
    ].join("\n");
    expose(c, srcText(from), "De");
    expose(c, srcText(to), "Até");
    expose(c, ctl(num, "Tempo"), "Tempo da contagem (s)");
    expose(c, srcText(before), "Antes do número");
    expose(c, srcText(after), "Depois do número");
    expose(c, ctl(num, "Casas"), "Casas decimais");
    expose(c, ctl(num, "Milhar"), "Separador de milhar");
    expose(c, ctl(num, "BR"), "Formato 1.000,00");
    expose(c, srcText(num), "Fonte (o texto aqui não muda)");
    exposeStyle(c, num);
    finish(c, "VE Contador", 3.0);
  } catch (e) { log.push("VE Contador ERRO linha " + e.line + ": " + e.toString()); save(); }
  try { log.push("fonte usada " + srcText(num).value.font); } catch (e) {}
  try { app.endSuppressDialogs(false); } catch (e9) {}
  log.push("FIM");
  save();
  app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
})();
