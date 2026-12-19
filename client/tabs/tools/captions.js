/* Legendas automáticas: palavras transcritas -> blocos -> SRT. */
(function (root) {
  'use strict';
  function stamp(t) {
    var ms = Math.max(0, Math.round(t * 1000));
    function p(n, w) { return ('00' + n).slice(-w); }
    return p(Math.floor(ms / 3600000), 2) + ':' + p(Math.floor(ms / 60000) % 60, 2) + ':' + p(Math.floor(ms / 1000) % 60, 2) + ',' + p(ms % 1000, 3);
  }
  // words: [[texto, início, fim]] em tempo do trecho; o: {max, upper, plain, speed}
  function group(words, o) {
    var cues = [], cur = null, speed = o.speed || 1;
    words.forEach(function (w) {
      var a = w[1] / speed, b = w[2] / speed;
      if (cur && (cur.n >= o.max || a - cur.end > 0.6 || /[.!?…]["”)]?$/.test(cur.last))) cur = null;
      if (!cur) cues.push(cur = { start: a, end: b, n: 0, words: [] });
      cur.words.push(w[0]); cur.last = w[0]; cur.n++; cur.end = Math.max(b, cur.start + 0.17);
    });
    cues.forEach(function (c, i) {
      var next = cues[i + 1];
      if (next && (c.end > next.start || next.start - c.end < 0.25)) c.end = next.start;
      var t = c.words.join(' ');
      if (o.plain) t = t.replace(/[.,!?;:…"“”]+(?=\s|$)/g, '').replace(/(^|\s)["“]/g, '$1');
      c.text = o.upper ? t.toUpperCase() : t;
    });
    return cues.filter(function (c) { return c.text && c.end > c.start; });
  }
  function srt(cues) {
    return cues.map(function (c, i) { return (i + 1) + '\n' + stamp(c.start) + ' --> ' + stamp(c.end) + '\n' + c.text + '\n'; }).join('\n');
  }
  var api = { group: group, srt: srt };
  root.VECaptions = api;
  if (typeof module !== 'undefined') module.exports = api;
})(this);
