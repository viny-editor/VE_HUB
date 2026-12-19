// Gera o modelo "VE Escala" (linha pontilhada com bordas + medida) em ../mogrt. After aberto e sem projeto.
(function () {
  var here = new File($.fileName).parent.parent;
  var out = new Folder(here.fsName + "/mogrt");
  var log = [];
  function save() { var f = new File(out.fsName + "/_log.txt"); f.open("w"); f.write(log.join("\n")); f.close(); }
  if (app.project && (app.project.file || app.project.numItems > 0)) { log.push("ERRO ha um projeto aberto"); save(); return; }
  app.newProject();
  try { app.beginSuppressDialogs(); } catch (e0) {}
  try {
    var comp = app.project.items.addComp("VE Escala", 1920, 1080, 1, 5, 60);

    var txt = comp.layers.addText("2,5 METROS");
    txt.name = "Texto";
    var sp = txt.property("ADBE Text Properties").property("ADBE Text Document");
    var d = sp.value;
    d.resetCharStyle();
    var font = null;
    try { font = app.fonts.getFontsByPostScriptName("Bangers-Regular")[0]; } catch (e1) {}
    if (font) d.fontObject = font; else d.font = "Bangers-Regular";
    d.fontSize = 110; d.applyFill = true; d.fillColor = [1, 1, 1]; d.applyStroke = false;
    d.justification = ParagraphJustification.CENTER_JUSTIFY;
    sp.setValue(d);

    var line = comp.layers.addShape();
    line.name = "Linha";
    line.property("ADBE Transform Group").property("ADBE Position").setValue([960, 540]);
    function fx() { return line.property("ADBE Effect Parade"); }
    function control(match, name, value) {
      fx().addProperty(match).name = name;
      fx().property(name).property(1).setValue(value);
    }
    control("ADBE Slider Control", "Tamanho da linha", 46);
    control("ADBE Slider Control", "Espessura", 17);
    control("ADBE Slider Control", "Traco", 50);
    control("ADBE Slider Control", "Espaco", 19);
    control("ADBE Slider Control", "Largura das bordas", 74);
    control("ADBE Color Control", "Cor", [1, 1, 1, 1]);
    control("ADBE Slider Control", "Tamanho do texto", 50);
    control("ADBE Angle Control", "Rotacao do texto", 0);
    control("ADBE Checkbox Control", "Sombra", 0);

    var VARS = "var fx = thisLayer.effect; var h = fx('Tamanho da linha')(1) * 10; var e = fx('Espessura')(1); ";
    var EASE = "function cl(v){return Math.min(1,Math.max(0,v));} function back(u){u=cl(u); return 1+2.9*Math.pow(u-1,3)+1.9*Math.pow(u-1,2);} ";
    function root() { return line.property("ADBE Root Vectors Group"); }
    function group(name) { root().addProperty("ADBE Vector Group").name = name; }
    function items(name) { return root().property(name).property("ADBE Vectors Group"); }
    function add(name, match) { items(name).addProperty(match); return items(name).property(items(name).numProperties); }
    var COLOR = "thisLayer.effect('Cor')(1)";

    group("Tracejado");
    add("Tracejado", "ADBE Vector Shape - Group").property("ADBE Vector Shape").expression =
      VARS + "var g = e/2 + fx('Espaco')(1); createPath([[0, -h + g], [0, h - g]], [], [], false)";
    add("Tracejado", "ADBE Vector Filter - Trim").property("ADBE Vector Trim End").expression =
      "var u = Math.min(1, Math.max(0, (time - 0.15) / 0.8)); 100 * (1 - Math.pow(1 - u, 3))";
    add("Tracejado", "ADBE Vector Graphic - Stroke");
    function stroke() { var it = items("Tracejado"); return it.property(it.numProperties); }
    stroke().property("ADBE Vector Stroke Color").expression = COLOR;
    stroke().property("ADBE Vector Stroke Width").expression = "thisLayer.effect('Espessura')(1)";
    stroke().property("ADBE Vector Stroke Dashes").addProperty("ADBE Vector Stroke Dash 1");
    stroke().property("ADBE Vector Stroke Dashes").addProperty("ADBE Vector Stroke Gap 1");
    stroke().property("ADBE Vector Stroke Dashes").property("ADBE Vector Stroke Dash 1").expression = "Math.max(1, thisLayer.effect('Traco')(1))";
    stroke().property("ADBE Vector Stroke Dashes").property("ADBE Vector Stroke Gap 1").expression = "thisLayer.effect('Espaco')(1)";

    function cap(name, sign, delay) {
      group(name);
      var rect = add(name, "ADBE Vector Shape - Rect");
      rect.property("ADBE Vector Rect Size").expression = VARS + "[fx('Largura das bordas')(1), e * 1.15]";
      add(name, "ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").expression = COLOR;
      var t = root().property(name).property("ADBE Vector Transform Group");
      t.property("ADBE Vector Position").expression = VARS + "[0, " + sign + " * h]";
      t.property("ADBE Vector Scale").expression = EASE + "var s = 100 * Math.max(0, back((time - " + delay + ") / 0.3)); [s, s]";
    }
    cap("Borda de cima", -1, 0);
    cap("Borda de baixo", 1, 0.85);

    var FADE = "var d = thisComp.duration; linear(time, d - 0.3, d, 100, 0)";
    line.property("ADBE Transform Group").property("ADBE Opacity").expression = FADE;
    function shadow(layer) {
      layer.property("ADBE Effect Parade").addProperty("ADBE Drop Shadow");
      var sh = layer.property("ADBE Effect Parade").property("ADBE Drop Shadow");
      sh.property("ADBE Drop Shadow-0004").setValue(10);
      sh.property("ADBE Drop Shadow-0005").setValue(25);
      sh.property("ADBE Drop Shadow-0002").expression = "thisComp.layer('Linha').effect('Sombra')(1) * 160";
    }
    shadow(line);

    var L = "var L = thisComp.layer('Linha'); ";
    var tg = txt.property("ADBE Transform Group");
    tg.property("ADBE Anchor Point").expression = "var r = thisLayer.sourceRectAtTime(thisComp.duration/2, false); [r.left + r.width/2, r.top + r.height/2]";
    // o texto tem posição própria: mover ou girar a linha não mexe nele
    txt.property("ADBE Effect Parade").addProperty("ADBE Point Control").name = "Posicao do texto";
    function textPoint() { return txt.property("ADBE Effect Parade").property("Posicao do texto").property(1); }
    textPoint().setValue([1265, 540]);
    tg.property("ADBE Position").expression = "thisLayer.effect('Posicao do texto')(1)";
    tg.property("ADBE Rotate Z").expression = L + "L.effect('Rotacao do texto')(1)";
    tg.property("ADBE Scale").expression = L + EASE + "var s = L.effect('Tamanho do texto')(1) * 2 * Math.max(0, back((time - 0.9) / 0.4)); [s, s]";
    tg.property("ADBE Opacity").expression = "var d = thisComp.duration; time < 0.9 ? 0 : linear(time, d - 0.3, d, 100, 0)";
    txt.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator");
    var anim = txt.property("ADBE Text Properties").property("ADBE Text Animators").property(1);
    anim.property("ADBE Text Animator Properties").addProperty("ADBE Text Fill Color");
    txt.property("ADBE Text Properties").property("ADBE Text Animators").property(1).property("ADBE Text Animator Properties").property("ADBE Text Fill Color").expression = "thisComp.layer('Linha').effect('Cor')(1)";
    shadow(txt);

    function expose(prop, name) { if (!prop.addToMotionGraphicsTemplateAs(comp, name)) log.push("  nao expos " + name); }
    function ctl(n) { return fx().property(n).property(1); }
    function T(m) { return line.property("ADBE Transform Group").property(m); }
    expose(txt.property("ADBE Text Properties").property("ADBE Text Document"), "Texto");
    expose(ctl("Tamanho da linha"), "Tamanho da linha");
    expose(T("ADBE Position"), "Posição da linha");
    expose(T("ADBE Rotate Z"), "Rotação da linha");
    expose(textPoint(), "Posição do texto");
    expose(ctl("Tamanho do texto"), "Tamanho do texto");
    expose(ctl("Rotacao do texto"), "Rotação do texto");
    expose(ctl("Cor"), "Cor");
    expose(ctl("Espessura"), "Espessura");
    expose(ctl("Traco"), "Comprimento do traço");
    expose(ctl("Espaco"), "Espaço entre traços");
    expose(ctl("Largura das bordas"), "Largura das bordas");
    expose(ctl("Sombra"), "Sombra");

    function region(t, dur) { var m = new MarkerValue(""); m.duration = dur; m.protectedRegion = true; comp.markerProperty.setValueAtTime(t, m); }
    region(0, 1.4);
    region(comp.duration - 0.4, 0.4);
    comp.motionGraphicsTemplateName = "VE Escala";
    app.project.save(new File(Folder.temp.fsName + "/ve_escala.aep"));
    log.push("VE Escala " + (comp.exportAsMotionGraphicsTemplate(true, out.fsName) ? "OK" : "FALHOU"));
  } catch (e) { log.push("ERRO linha " + e.line + ": " + e.toString()); }
  try { app.endSuppressDialogs(false); } catch (e9) {}
  save();
  app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
})();
