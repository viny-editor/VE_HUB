// Serviço invisível: abre junto com o Premiere, mesmo com o Hub fechado.
// 1) Conta o tempo por projeto (core/timer.js). Parado, só espera um pedido da aba TEMPO.
(function () {
  'use strict';
  if (typeof require !== 'function' || !window.__adobe_cep__ || !window.VETimer) return;
  try {
    var fs = require('fs'), path = require('path'), os = require('os'), win = process.platform === 'win32';
    var dir = win ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'VE_HUB') : path.join(os.homedir(), 'Library', 'Application Support', 'VE_HUB');
    fs.mkdirSync(dir, { recursive: true });
    window.VETimer.engine({ fs: fs, path: path, dir: dir, session: true, sample: window.VETimer.sampler({ cp: require('child_process'), mac: !win, now: Date.now,
      evalScript: function (code, cb) { window.__adobe_cep__.evalScript(code, cb); } }) });
  } catch (e) { console.warn('tempo:', e); }
})();

// 2) Liga o gráfico nativo quando o Premiere abre (botão ao lado do funil do Effect Controls, F9 e
// curvas no botão direito), sem precisar abrir o Hub. A janela deste serviço não aparece.
(function () {
  'use strict';
  if (typeof require !== 'function' || !window.__adobe_cep__) return;
  var fs = require('fs'), path = require('path');
  var win = process.platform === 'win32', here = decodeURIComponent(location.pathname).replace(/^\/([A-Za-z]:)/, '$1');   // no Windows vem como /C:/...
  var lib = path.join(path.dirname(here), '..', 'bin', win ? 'VECurvas_w16.dll' : 'VECurvas_37.bundle');
  if (!fs.existsSync(lib)) return;
  var code = '(function(){try{if(!$.global.veCurvasService)$.global.veCurvasService=new ExternalObject("lib:"+' +
    JSON.stringify(path.resolve(lib)) + ');return String($.global.veCurvasService.natStart())}catch(e){return "erro "+e}})()';
  var tries = 0;
  // o Premiere pode ainda estar abrindo: tenta de novo por até um minuto
  function start() {
    window.__adobe_cep__.evalScript(code, function (r) {
      // versão do Premiere não suportada: não adianta insistir
      if (r !== 'ok' && !/suportada/.test(r) && ++tries < 20) setTimeout(start, 3000);
      else if (r !== 'ok') console.warn('gráfico nativo:', r);
    });
  }
  start();
})();
