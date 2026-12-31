/* ORGANIZAR (na aba WATCH): manda o que está solto no projeto para as pastas padrão do Viny
 * (Sfx, Trilha Sonora, Sequências, Nest, Renders, Assets, Outros). Aqui ficam só as regras;
 * a tela está em watch.js, e a leitura e o movimento em host.jsx (vo_*).
 *
 * Só mexe em: itens soltos na raiz (ou soltos junto das pastas padrão), sequências usadas como nest,
 * e música dentro de Sfx (ou o contrário) quando o caminho do arquivo não deixa dúvida.
 * O que está em outras pastas foi separado de propósito e fica onde está.
 */
(function (root) {
  'use strict';
  // nomes aceitos de cada pasta: minúsculos, sem acento e sem número na frente
  var NAMES = {
    nest: ['nest', 'nests', 'nested', 'nested sequences', 'aninhadas', 'sequencias aninhadas'],
    seq: ['sequencias', 'sequencia', 'sequences', 'sequence', 'timelines', 'seqs'],
    sfx: ['sfx', 'sfxs', 'efeitos sonoros', 'sound effects', 'sons'],
    music: ['trilha sonora', 'trilha', 'trilhas', 'musica', 'musicas', 'music', 'soundtrack', 'songs'],
    renders: ['renders', 'render', 'exports', 'export', 'motions', 'motion'],
    assets: ['assets', 'asset', 'imagens', 'images'],
    others: ['outros', 'outro', 'others', 'other', 'diversos', 'misc']
  };
  // se faltar no projeto: nome e cor (as mesmas do "Organizador Premiere" dele)
  var MAKE = { nest: ['Nest', 2], seq: ['Sequências', 8], sfx: ['Sfx', 0], music: ['Trilha Sonora', 14], renders: ['Renders', 6], assets: ['Assets', 0], others: ['Outros', 15] };
  var MAKE_EN = { nest: ['Nest', 2], seq: ['Sequences', 8], sfx: ['Sfx', 0], music: ['Music', 14], renders: ['Renders', 6], assets: ['Assets', 0], others: ['Others', 15] };

  var AUDIO = /\.(wav|mp3|aiff?|m4a|aac|flac|ogg)$/i, IMAGE = /\.(png|jpe?g|gif|psd|ai|tiff?|bmp|webp|heic|exr|tga|svg|mogrt)$/i, VIDEO = /\.(mp4|mov|m4v|mxf|avi|mkv|webm|mts|m2ts|mpg|mpeg|wmv)$/i;
  var NESTED = /^(nested sequence|sequencia aninhada|nest)\b/;

  function plain(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function has(text, words) { return new RegExp('(^|[^a-z])(' + words + ')([^a-z]|$)').test(text); }

  // sfx, music, voice ou '' (sem certeza). sure: o caminho ou o nome dizem com todas as letras
  function audio(it) {
    var parts = plain(it.path).split(/[\\/]/), file = parts.pop() || plain(it.name), dirs = parts.slice(-4).join('/');
    if (has(dirs, 'sfx|sound effects?|efeitos? sonoros?|foley') || has(file, 'sfx|sound effects?|whoosh|swoosh|woosh|riser|impacto?')) return { is: 'sfx', sure: true };
    // Epidemic: efeito é "123_Categoria, Sub, Detalhe"; música é "ES_123_Título - Artista"
    if (/ - epidemic sound\.\w+$/.test(file) || (/^(es_)?\d{4,}_[^,]+, /.test(file) && !/ - [^,]+$/.test(file))) return { is: 'sfx', sure: true };
    if (has(dirs, 'music|musicas?|trilhas?|trilha sonora|soundtracks?|songs?')) return { is: 'music', sure: true };
    if (/^es_.+ - /.test(file)) return { is: 'music', sure: true };
    if (has(dirs + '/' + file, 'raw.?mic|mic|voz|vo|vos|voice|voiceover|narracao|narration|locucao|brutos?|raw')) return { is: 'voice', sure: true };
    if (it.sec > 0 && it.sec < 25) return { is: 'sfx', sure: false };
    if (it.sec >= 60 && it.sec <= 480) return { is: 'music', sure: false };
    return { is: '', sure: false };
  }

  // pasta padrão de um item, ou '' para deixar onde está
  // fresh: acabou de nascer (automático). Aí uma sequência já usada na timeline aberta é nest, com qualquer nome
  function rule(it, fresh) {
    if (it.kind === 'seq') {
      if (it.multicam) return '';
      var named = NESTED.test(plain(it.name));                                     // "Nested Sequence 01": nest mesmo sem uso
      if (it.where === 'loose') return it.used || named ? 'nest' : 'seq';
      if (it.where === 'seq') return it.used || named ? 'nest' : '';
      if (it.where === 'other') return it.used && (fresh || named) ? 'nest' : '';
      return '';
    }
    var a = AUDIO.test(it.path) ? audio(it) : null;
    if (it.where === 'sfx' || it.where === 'music') return a && a.sure && (a.is === 'sfx' || a.is === 'music') && a.is !== it.where ? a.is : '';
    if (it.where !== 'loose') return '';
    if (a) return a.is === 'voice' ? '' : a.is;
    if (!/[\\/]/.test(it.path)) return 'others';                                   // camada de ajuste, cor, legenda: não têm arquivo
    if (IMAGE.test(it.path)) return 'assets';
    if (/\.(srt|vtt|xml|txt)$/i.test(it.path)) return 'others';
    if (VIDEO.test(it.path)) {
      var dirs = plain(it.path).split(/[\\/]/).slice(0, -1).slice(-5).join('/');
      if (has(dirs, 'brutos?|raw|gravacoes|footage|yt downloads')) return '';
      if (has(dirs, 'exports?|renders?|entregas?|motions?|motion.mov')) return 'renders';
      if (has(dirs, 'assets?|texturas?|overlays?|transic(ao|oes)|templates?|packs?')) return 'assets';
    }
    return '';
  }

  function keyOf(it) { return it.kind + '|' + it.name + '|' + it.path; }
  // only: ids novos (automático). moved: o que o Hub já levou (chave -> {to, id, s}); se não está mais lá,
  // foi ele quem tirou, e o Hub não insiste. Outro item com o mesmo nome (id diferente) conta como novo.
  function refused(it, moved, session) {
    var m = moved && moved[keyOf(it)];
    return !!m && m.to !== it.where && !(m.s === session && m.id !== it.id);
  }
  function plan(scan, o) {
    o = o || {};
    var out = { moves: [], left: [] };
    scan.items.forEach(function (it) {
      if (o.only && !o.only[it.id]) return;
      var to = rule(it, !!o.only), bin = to && scan.bins[to];
      if (to && !(bin && bin.id === it.bin) && (o.only || !refused(it, o.moved, scan.session))) out.moves.push({ id: it.id, name: it.name, key: keyOf(it), from: it.bin, fromName: it.binName, where: it.where, to: to });
      else if (it.where === 'loose') out.left.push(it);
    });
    return out;
  }

  var api = { NAMES: NAMES, MAKE: MAKE, MAKE_EN: MAKE_EN, audio: audio, rule: rule, plan: plan, keyOf: keyOf };
  if (typeof module === 'object' && module.exports && !root.document) module.exports = api;
  else root.VEOrganize = api;
})(typeof window === 'object' ? window : globalThis);
