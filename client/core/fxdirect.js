/* Efeito direto: lê o efeito guardado (XML do clipboard do Premiere) e monta a lista de valores que o host.jsx
 * recria pela API, sem clipboard e sem a janela Paste Attributes.
 * Na dúvida, devolve { why } e quem chamou usa a colagem de sempre: máscara, curva com alça (bezier),
 * dado interno do efeito (curvas/LUT da Lumetri, plugins) e qualquer campo que não conhecemos não têm como ir pela API. */
(function () {
  'use strict';
  // impressão digital dos dados internos de uma Lumetri sem curva, LUT, look ou roda de cor mexidos
  var E = '63866a15-9327-e4cb-ff31-c9ea0000000e', T = '3c355f83-deb1-a1e5-225c-571c00000010',
    H = 'f146cafe-eab3-19ed-0ee8-de0e00000214', S = 'dc782da7-2ab3-2bea-9cbe-726600000214';
  var PLAIN = { 'AE.ADBE Lumetri': { data: '696a28d1-c569-b942-6236-e3710000008c', 0: E, 4: E, 5: E, 32: E, 33: E,
    36: '6fd80a96-3763-05c0-8975-91180000001c', 44: '49d2fca5-ddd1-a393-0544-f6d80000002c', 53: '261f3840-e8cf-a8cd-fa5e-bac10000082c',
    58: H, 61: H, 64: H, 67: S, 70: S, 79: '0b5436c4-bae0-bb64-a2f6-c8c40000006c', 87: '39a419ab-5a1c-7d5c-3db0-76fc00000034',
    99: '2e2bc4a0-c0c0-3af7-27b5-a326000000cc', 100: T, 119: E, 122: E, 123: T, 124: E, 126: '4abe37c1-2b16-787e-3562-1564000001a2', 128: E, 129: E } };
  var COMP_OK = /^(Component|Node|Properties|Params|Param|ID|DisplayName|InstanceName|PremiereFilterPrivateData|SubComponents|SubComponent|VideoFilterType|MatchName|VideoFilterComponent)$/;
  var PARAM_OK = /^(Node|Properties|Name|ParameterID|StartKeyframe|LowerBound|UpperBound|LowerUIBound|UpperUIBound|DiscontinuousInterpolate|ParameterControlType|IsTimeVarying|Keyframes|CurrentValue|VideoComponentParam|PointComponentParam)$/;

  function no(why) { var e = new Error(why); e.why = why; throw e; }
  function tag(xml, name) { var m = new RegExp('<' + name + '(?: [^>]*)?>([^<]*)').exec(xml); return m ? m[1].trim() : ''; }
  function unesc(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); }
  function known(xml, ok) {
    var m, re = /<([A-Za-z_][\w.]*)/g;
    xml = xml.replace(/<Properties[\s\S]*?<\/Properties>/g, '');
    while ((m = re.exec(xml))) if (!ok.test(m[1])) no('campo ' + m[1]);
  }

  // texto do XML → { b: liga/desliga } | { n: número } | { c: [a, r, g, b] } | { p: [x, y] }
  function value(txt, point) {
    if (point) {
      var xy = txt.split(':').map(Number);
      if (xy.length !== 2 || isNaN(xy[0]) || isNaN(xy[1])) no('ponto');
      return { p: xy };
    }
    if (txt === 'true' || txt === 'false') return { b: txt === 'true' };
    if (!/^-?\d+(\.\d*)?(e[-+]?\d+)?$/i.test(txt)) no('valor ' + txt);
    if (/^\d{17,}$/.test(txt)) {              // cor: 16 bits por canal, o valor de 8 bits fica no byte alto
      var v = BigInt(txt), c = [48n, 32n, 16n, 0n].map(function (s) { return Number((v >> s) & 0xffffn); });
      if (c.some(function (x) { return x & 255; })) no('cor de 16 bits');
      return { c: c.map(function (x) { return x >> 8; }) };
    }
    return { n: Number(txt) };
  }

  function param(o, i, plain) {
    if (o.type === 'ArbVideoComponentParam') {
      var h = /<StartKeyframeValue[^>]*BinaryHash="([^"]+)"/.exec(o.xml);
      if (!plain || !h || plain[i] !== h[1] || /<Keyframes>/.test(o.xml)) no('dado interno do efeito (curvas, LUT...)');
      return null;
    }
    var point = o.type === 'PointComponentParam';
    if (!point && o.type !== 'VideoComponentParam') no('controle ' + o.type);
    known(o.xml, PARAM_OK);
    var start = tag(o.xml, 'StartKeyframe').split(','), keys = tag(o.xml, 'Keyframes');
    if (!keys) return Object.assign({ i: i }, value(start[1], point));
    if (point) no('posição animada');
    return { i: i, k: keys.split(';').filter(Boolean).map(function (k) {
      var f = k.split(',');
      if (f[2] !== '0' && f[2] !== '4') no('keyframe com curva');
      var v = value(f[1], false);
      if (v.c) no('cor animada');
      return { t: f[0], h: f[2] === '4', v: v.b === undefined ? v.n : v.b };
    }) };
  }

  function parse(xml) {
    if (/<AudioFilterComponent /.test(xml)) no('efeito de áudio');
    var objs = {}, m, re = /<(\w+) ObjectID="(\d+)"[\s\S]*?\r?\n\t<\/\1>/g;
    while ((m = re.exec(xml))) objs[m[2]] = { type: m[1], xml: m[0] };
    var items = Object.keys(objs).filter(function (k) { return objs[k].type === 'VideoClipTrackItem'; });
    if (items.length !== 1) no('clip aninhado ou mais de um clip');
    var item = objs[items[0]].xml;
    var chain = objs[(/<Components ObjectRef="(\d+)"/.exec(item) || [])[1]];
    var sub = objs[(/<SubClip ObjectRef="(\d+)"/.exec(item) || [])[1]];
    var clip = sub && objs[(/<Clip ObjectRef="(\d+)"/.exec(sub.xml) || [])[1]];
    if (!chain || !clip) no('estrutura');
    var fx = [];
    (chain.xml.match(/<Component Index="\d+" ObjectRef="\d+"/g) || []).forEach(function (ref) {
      var c = objs[/ObjectRef="(\d+)"/.exec(ref)[1]];
      if (!c) no('estrutura');
      var match = unesc(tag(c.xml, 'MatchName'));
      if (/^AE\.ADBE (Motion|Opacity)$/.test(match)) return;
      if (c.type !== 'VideoFilterComponent') no('componente ' + c.type);
      if (/<SubComponent /.test(c.xml)) no('máscara');
      known(c.xml, COMP_OK);
      var plain = PLAIN[match], data = /<PremiereFilterPrivateData[^>]*BinaryHash="([^"]+)"[^>]*?(?:\/>|>([^<]*))/.exec(c.xml);
      if (data && (plain ? plain.data !== data[1] : data[2] === undefined || data[2].trim().length > 64)) no('dado interno do efeito');
      var refs = c.xml.match(/<Param Index="\d+" ObjectRef="\d+"/g) || [], ps = [];
      refs.forEach(function (r) {
        var a = /Index="(\d+)" ObjectRef="(\d+)"/.exec(r), o = objs[a[2]];
        if (!o) no('estrutura');
        var p = param(o, Number(a[1]), plain);
        if (p) ps.push(p);
      });
      fx.push({ n: unesc(tag(c.xml, 'DisplayName')), m: match, count: refs.length, ps: ps });
    });
    if (!fx.length) no('sem efeito, só movimento');
    var inP = tag(clip.xml, 'InPoint') || '0', s = tag(item, 'Start') || '0', e = tag(item, 'End');
    if (Number(inP) > 9e15) no('timecode muito alto');
    return { fx: fx, inPt: Number(inP), dur: Number(BigInt(e) - BigInt(s)) };
  }

  var memo = {};
  VE.fxPlan = function (dir) {
    var fs = VE.node.fs, path = VE.node.path;
    try {
      var list = JSON.parse(fs.readFileSync(path.join(dir, 'pasteboard.json'), 'utf8')), stamp = '', big = null;
      list.forEach(function (entry) { entry.forEach(function (f) {
        var file = path.join(dir, f.file), st = fs.statSync(file);
        stamp += f.file + st.size + st.mtimeMs;
        if (st.size > 200) big = big ? no('mais de um item') : file;
      }); });
      if (memo[dir] && memo[dir].stamp === stamp) return memo[dir].plan;
      var plan;
      try { plan = big ? parse(fs.readFileSync(big, 'utf8')) : { why: 'vazio' }; }
      catch (e) { plan = { why: e.why || e.message }; }
      memo[dir] = { stamp: stamp, plan: plan };
      return plan;
    } catch (e) { return { why: e.why || e.message }; }
  };
})();
