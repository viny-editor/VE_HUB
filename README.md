# Viny Edits Hub · Viny Edits

Hub de ferramentas para o Adobe Premiere Pro (macOS). Um painel só, com abas, no visual retrô da Viny Edits.

| Aba | O que faz |
|---|---|
| **BINDS** | Salva **clipes** (cola no playhead, nas tracks de origem, ou onde você soltar arrastando para a timeline) e **efeitos** (efeitos, Movimento, Opacidade, Volume e keyframes que você aplica em outros clips). Tem teclas de atalho, busca rápida (⌘K) com os efeitos do Premiere, pastas, combos, desfazer e exportar/importar. |
| **DOWNLOAD** | Cola o link do YouTube e o plugin baixa sozinho, com o `yt-dlp` (vídeo 1080p/720p/máx ou áudio WAV/MP3, inteiro ou só um trecho). Quando termina, importa no projeto em `YT Downloads ▸ Vídeos / SFX / B-roll` e, se quiser, já coloca no playhead. |
| **ASSETS** | Linka suas pastas de SFX e assets e navega por elas dentro do Premiere: ouve o áudio com um clique, busca em todas as subpastas, filtra por áudio / vídeo / imagem e **arrasta direto para a timeline** (ou dá duplo clique para cair no playhead, numa track livre). |
| **Barra de ícones** (fixa embaixo, em todas as abas) | Ferramentas rápidas: camada de ajuste (por cima da seleção), texto, colar imagem do clipboard (o PNG fica em `VE_IMAGENS` na pasta do projeto), congelar quadro, aninhar, desaninhar, duplicar na track de cima, encaixar no quadro, espelhar, Transform, e copiar/colar estilo (no tempo original, ajustado ao clip ou no fim). |
| **WATCH** | Liga uma pasta do Finder ao projeto, vigia as subpastas marcadas e importa o que chegar para bins com o mesmo nome. |
| **TOOLS** | Marcar as batidas no próprio clip da música, bounce (entrada/saída), texto animado e contador de números como modelos `.mogrt` editáveis em Properties (pasta `mogrt/`, gerados por `helper/criar-mogrt.jsx` + `helper/ajustar-mogrt.py`). |
| **CURVAS** | Editor de curva livre em Valor ou Velocidade (pontos, alças e curvas salvas, mais os prontos) aplicado entre os keyframes dos clips selecionados. **Tirar curva** volta aos keyframes originais. |
| **AUTOCUT** | Tira os silêncios do clip de voz selecionado: ANALISAR mostra numa barra o que sai, CORTAR corta e junta (ou deixa o buraco). Volume do silêncio, duração mínima e folga ajustáveis. Precisa do ffmpeg. |

## Uso rápido

**ASSETS**
- **+ PASTA** linka uma pasta. Dá para linkar várias e trocar no seletor. O **×** deslinka, sem apagar nada do disco.
- Um clique seleciona e, se for áudio, toca a prévia. ⌘+clique ou Shift+clique selecionam vários.
- Para levar à timeline, arraste para a timeline ou para o painel Projeto (vão todos os selecionados juntos). O duplo clique, ou o botão ↧, coloca o arquivo no playhead.
- O que vai para o playhead é importado em `VE Assets ▸ <pasta do arquivo>`. Se o arquivo já estiver no projeto, ele é reaproveitado.

**DOWNLOAD**
- Não precisa de nenhum app aberto. Precisa do `yt-dlp`, `ffmpeg` e `deno` no Mac (`brew install yt-dlp ffmpeg deno`). Fechar o painel ou o Premiere interrompe o download.
- **PASTA DO PROJETO** salva ao lado do `.prproj`, em `YT Downloads`. **DOWNLOADS** salva em `~/Downloads`.
- A fila continua andando e importando mesmo com outra aba aberta.

**BINDS**
- O bind cola na próxima track livre no playhead: áudio a partir do A1; vídeo logo acima do que já está naquele trecho. Ao arrastar para a timeline, vale a track onde você soltar.
- Clips sem efeitos nem keyframes (sons, overlays, trechos) são salvos e colocados direto pela API do Premiere: instantâneo, no quadro e na track exatos. Os outros usam o Colar do Premiere, que preserva tudo.
- **+ CLIPE** salva o(s) clipe(s) selecionado(s). Clique no bind: cola no playhead (SOBRESCREVER ou INSERIR). Arraste para a timeline: cola na track e no ponto onde soltar (por trás, o Premiere recebe um marcador `VE_DROP_…` de 1 quadro que é trocado pelo bind).
- **+ EFEITO** salva só os atributos de UM clip (o áudio linkado pode ir junto). Selecione outros clips na timeline e clique no efeito: ele usa o **Colar atributos** do Premiere, então vem tudo, com a curva dos keyframes. No **⋯** do efeito:
  - **AJUSTAR AO TAMANHO DO CLIP**: a animação estica/encolhe para ocupar o clip inteiro;
  - **ANIMAÇÃO NO FIM DO CLIP**: a animação fica grudada no fim (saídas);
  - sem nenhuma: a animação fica no começo, no tempo original.
  Clips de tamanhos diferentes recebem cada um a sua versão ajustada.
  ⚠️ A janela Colar atributos lembra as caixinhas marcadas: deixe **Movimento**, **Opacidade** e **Volume** marcados (o VE_effects pede para desmarcá-los; quem usa os dois precisa escolher).
- **⋯ de cada bind**: renomear, **+ TECLA**, mover para pasta, **ATÉ O PRÓXIMO CORTE** (o clipe colado termina no próximo corte da timeline), **JUNTAR** (combo: efeito nos selecionados + clipe no playhead num clique só) e excluir.
- **Teclas de atalho**: F1–F20, teclado numérico ou combinações com ⌘/⌃/⌥. Funcionam em todo o Premiere (só com ele na frente) enquanto o painel estiver aberto — por um programinha próprio (`bin/vehub-keys`). O rodapé mostra `TECLAS n · ON`.
- **Busca rápida** (⌕ ou ⌘K com o painel em foco, ou uma tecla em ⋯ MENU): procura nos binds e em todos os efeitos do Premiere. Enter usa; ⌘Enter (ou **+ BIND**) transforma um efeito do Premiere em bind, para pôr tecla.
- **Pastas**: + PASTA cria; duplo clique renomeia (nome vazio apaga a pasta, não os binds). Binds novos entram na pasta aberta.
- **DESFAZER** aparece ao lado da mensagem depois de usar um bind.
- **⋯ MENU** (barra BINDS.DB): exportar a pasta aberta (`.vebinds`), importar um pacote, ordem MINHA / MAIS USADOS e tecla da busca rápida.
- Os binds ficam em `~/Library/Application Support/VE_BINDS`, os mesmos do VE_BINDS.

## Instalar

**Opção A: ZXP.** Arraste `VE_HUB-<versão>.zxp` para o [ZXP Installer](https://aescripts.com/learn/zxp-installer/) e reabra o Premiere. O painel fica em **Janela › Extensões › VE_HUB**.

**Opção B: desenvolvimento.**

```bash
defaults write com.adobe.CSXS.11 PlayerDebugMode 1
defaults write com.adobe.CSXS.12 PlayerDebugMode 1
ln -s "$PWD" ~/Library/Application\ Support/Adobe/CEP/extensions/com.vinyedits.vehub
```

Na primeira vez que usar BINDS, o macOS pede permissão: **Ajustes do Sistema › Privacidade e Segurança › Acessibilidade ›** ative o **Adobe Premiere Pro**.

## Criar uma aba nova

1. Copie uma pasta de `client/tabs/`, por exemplo `client/tabs/assets` para `client/tabs/minhaaba/minhaaba.js`.
2. No arquivo, registre a aba:

   ```js
   VE.tab({
     id: 'minhaaba',
     label: 'MINHA ABA',
     html: '<div class="panel tool"><p class="msg" data-r="msg">Oi</p></div>',
     init: function (ui) {
       // ui.r('nome')   → elemento com data-r="nome" desta aba
       // ui.status(msg, 'ok' | 'err' | 'work')
       // ui.badge('3')  → contador ao lado do nome da aba
     }
   });
   ```

3. Adicione a linha `<script src="tabs/minhaaba/minhaaba.js"></script>` em `client/index.html`. A ordem das linhas é a ordem das abas.
4. Se precisar do Premiere, crie a função em `host/host.jsx` e chame `VE.call('minhaFuncao', arg1, arg2)`. Ela devolve o JSON já lido.

Funções do núcleo (`client/core/core.js`):
- `VE.jsx(código)` e `VE.call(fn, ...args)` falam com o Premiere.
- `VE.run(programa, args)` roda um programa do sistema.
- `VE.dataDir(nome)`, `VE.loadJSON` e `VE.saveJSON` guardam dados.
- `VE.askName(...)` abre a caixa de nome.
- `VE.node` dá acesso a `fs`, `path`, `os` e `child_process`.

Um duplo clique na versão (ex.: **v1.19**) recarrega o painel e o ExtendScript, sem reabrir o Premiere.

## Estrutura

```
CSXS/manifest.xml      extensão com.vinyedits.vehub
host/host.jsx          ExtendScript: vb_* (BINDS) e vh_* (importar / colocar no playhead)
bin/clipboard.js       ajudante JXA do BINDS (clipboard, colar, colar atributos, desfazer)
bin/vehub-keys         teclas de atalho globais (compilado de helper/vehub-keys.swift)
helper/                código-fonte do programa de teclas
client/index.html      casca do hub (topo, abas, rodapé)
client/core/           núcleo (core.js) e estilos (style.css, hub.css)
client/tabs/<aba>/     um módulo por aba
build-zxp.sh           gera dist/VE_HUB-<versão>.zxp assinado
```

## Dados

Ficam em `~/Library/Application Support/`:
- `VE_HUB/hub.json`: aba aberta.
- `VE_HUB/assets.json`: pastas linkadas e filtro.
- `VE_HUB/download.json`: fila.
- `VE_BINDS/`: binds.

## Aviso de versão nova

Em `client/core/core.js`, preencha `GITHUB_REPO` (ex.: `'seu-usuario/VE_HUB'`) quando o repositório existir: o rodapé mostra **NOVA vX ↗** quando sair uma Release mais nova.

## Recompilar o programa de teclas

```bash
swiftc -O -target arm64-apple-macos11 helper/vehub-keys.swift -o /tmp/k-arm
swiftc -O -target x86_64-apple-macos13 helper/vehub-keys.swift -o /tmp/k-x86
lipo -create /tmp/k-arm /tmp/k-x86 -output bin/vehub-keys && codesign -s - -f bin/vehub-keys
```

## Gerar o .zxp

```bash
ZXPSIGN=/caminho/ZXPSignCmd ./build-zxp.sh
```

Usa o mesmo certificado Viny Edits do VE_BINDS (`../VE_BINDS-signing`).

## Limitações

- Feito e testado no macOS. O suporte a Windows é experimental (veja abaixo).
- DOWNLOAD precisa do `yt-dlp`, `ffmpeg` e `deno` instalados.

## Legendas (Tools › Legendas)

Transcreve o clip selecionado no próprio computador (Mac com Apple Silicon) e cria a faixa de legendas. Precisa do `ffmpeg` e do `mlx-whisper`, com o modelo `whisper-large-v3-turbo` (≈1,6 GB). Instalação:

```bash
python3 -m venv "$HOME/Library/Application Support/VE_HUB/whisper"
"$HOME/Library/Application Support/VE_HUB/whisper/bin/pip" install mlx-whisper
"$HOME/Library/Application Support/VE_HUB/whisper/bin/python" -c "from huggingface_hub import snapshot_download; snapshot_download('mlx-community/whisper-large-v3-turbo')"
```

Para usar um `mlx-whisper` que já existe, grave `{"python": "/caminho/do/venv/bin/python"}` em `~/Library/Application Support/VE_HUB/captions.json`.

AUTOCUT: corta só as tracks selecionadas ou todas; **DESFAZER AUTOCUT** volta o último corte usando o desfazer do Premiere (só enquanto o painel estiver aberto). Faixas de legenda não são cortadas.

Tools › Escala: linha pontilhada com bordas e medida (`mogrt/VE Escala.mogrt`, gerado por `helper/criar-escala.jsx`).

## Windows (experimental, ainda não testado num PC)

1. Instale os programas: `winget install Gyan.FFmpeg yt-dlp.yt-dlp DenoLand.Deno`
2. Copie a pasta do plugin para `%APPDATA%\Adobe\CEP\extensions\com.vinyedits.vehub` (sem .zxp assinado, ative o `PlayerDebugMode` em `HKCU\Software\Adobe\CSXS.11`).
3. Instale as fontes Inter, Montserrat, Oswald e Bangers.
4. Legendas (opcional, Python 3.10–3.12):
   ```
   py -m venv "%APPDATA%\VE_HUB\whisper"
   "%APPDATA%\VE_HUB\whisper\Scripts\pip" install faster-whisper
   "%APPDATA%\VE_HUB\whisper\Scripts\python" -c "from faster_whisper import WhisperModel; WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')"
   ```

Clipboard, teclas e menus usam `bin/win/*.ps1` (PowerShell, com `ExecutionPolicy Bypass` só no processo do plugin). Use os atalhos padrão do Premiere (Shift+3, Ctrl+C/V, Ctrl+Alt+V).

Roteiro de teste no Windows: salvar e colar um bind (com efeito), tecla de atalho, colar atributos, ícones de camada de ajuste, texto, aninhar e colar imagem, download, AutoCut, legendas.
