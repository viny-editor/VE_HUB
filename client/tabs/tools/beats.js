/* Detector de batida: fluxo espectral + tempo por autocorrelação + rastreio por programação dinâmica.
 * Entrada: áudio mono em Float32. Saída: { bpm, beats: [{t, s}] } em segundos do trecho. */
(function (root) {
  'use strict';
  var N = 1024, HOP = 256;

  function fft(re, im) {
    var n = re.length, i, j = 0, k, t;
    for (i = 1; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (var len = 2; len <= n; len <<= 1) {
      var ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        var cr = 1, ci = 0;
        for (k = 0; k < len / 2; k++) {
          var a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }

  function onsets(x) {
    var n = Math.max(0, Math.floor((x.length - N) / HOP) + 1), out = new Float64Array(n), prev = new Float64Array(N / 2);
    var win = new Float64Array(N), re = new Float64Array(N), im = new Float64Array(N), i, f;
    for (i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    for (f = 0; f < n; f++) {
      for (i = 0; i < N; i++) { re[i] = x[f * HOP + i] * win[i]; im[i] = 0; }
      fft(re, im);
      var sum = 0;
      for (i = 1; i < N / 2; i++) {
        var m = Math.log(1 + 100 * Math.sqrt(re[i] * re[i] + im[i] * im[i]));
        if (f && m > prev[i]) sum += m - prev[i];
        prev[i] = m;
      }
      out[f] = sum;
    }
    // tira a média local e normaliza
    var acc = new Float64Array(n + 1), W = 40, env = new Float64Array(n), sq = 0;
    for (f = 0; f < n; f++) acc[f + 1] = acc[f] + out[f];
    for (f = 0; f < n; f++) {
      var lo = Math.max(0, f - W), hi = Math.min(n, f + W);
      env[f] = Math.max(0, out[f] - (acc[hi] - acc[lo]) / (hi - lo));
      sq += env[f] * env[f];
    }
    var std = Math.sqrt(sq / Math.max(1, n)) || 1;
    for (f = 0; f < n; f++) env[f] /= std;
    return env;
  }

  function detect(x, sr) {
    var env = onsets(x), n = env.length, fps = sr / HOP, i, lag;
    var minLag = Math.round(fps * 60 / 200), maxLag = Math.round(fps * 60 / 60), best = 0, period = 0, ac = [];
    if (n < maxLag * 3) return { bpm: 0, beats: [] };
    for (lag = minLag - 1; lag <= maxLag + 1; lag++) {
      var s = 0;
      for (i = lag; i < n; i++) s += env[i] * env[i - lag];
      s /= n - lag;
      var oct = Math.log(60 * fps / lag / 120) / Math.LN2;
      ac[lag] = s * Math.exp(-0.5 * oct * oct / 0.81);
      if (lag >= minLag && lag <= maxLag && ac[lag] > best) { best = ac[lag]; period = lag; }
    }
    if (!period) return { bpm: 0, beats: [] };
    var a = ac[period - 1] || 0, c = ac[period + 1] || 0, d = a - 2 * best + c;
    var exact = period + (d ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0);

    var score = new Float64Array(n), back = new Int32Array(n);
    for (i = 0; i < n; i++) {
      var top = 0, from = -1;
      for (var j = i - Math.round(exact * 2); j <= i - Math.round(exact / 2); j++) {
        if (j < 0) continue;
        var dev = Math.log((i - j) / exact), v = score[j] - 100 * dev * dev;
        if (from < 0 || v > top) { top = v; from = j; }
      }
      score[i] = env[i] + (from < 0 ? 0 : Math.max(0, top));
      back[i] = from >= 0 && top > 0 ? from : -1;
    }
    var end = n - 1;
    for (i = Math.max(0, n - Math.round(exact)); i < n; i++) if (score[i] > score[end]) end = i;
    var beats = [];
    for (i = end; i >= 0; i = back[i]) {
      var peak = 0;
      for (var k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) peak = Math.max(peak, env[k]);
      // o ataque aparece quando entra na janela: o ponto real fica perto de 3/4 dela
      beats.push({ t: (i * HOP + N * 0.7) / sr, s: peak });
    }
    beats.reverse();
    // sem batida no começo ou no fim (silêncio): fora
    while (beats.length && beats[0].s < 0.3) beats.shift();
    while (beats.length && beats[beats.length - 1].s < 0.3) beats.pop();
    return { bpm: 60 * fps / exact, beats: beats };
  }

  // de N em N, começando na fase mais forte
  function every(beats, step) {
    if (step <= 1) return beats;
    var phase = 0, best = -1;
    for (var p = 0; p < step; p++) {
      var s = 0;
      for (var i = p; i < beats.length; i += step) s += beats[i].s;
      if (s > best) { best = s; phase = p; }
    }
    return beats.filter(function (b, i) { return i % step === phase; });
  }

  var api = { detect: detect, every: every };
  if (typeof module !== 'undefined' && module.exports && typeof window === 'undefined') module.exports = api;
  else root.VEBeats = api;
})(typeof window !== 'undefined' ? window : this);
