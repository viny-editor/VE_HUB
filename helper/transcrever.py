"""Transcreve um WAV no próprio computador e grava as palavras com tempo em JSON.
Mac (Apple Silicon): mlx-whisper · Windows/outros: faster-whisper. Modelo: whisper large-v3-turbo.
uso: python transcrever.py audio.wav saida.json [idioma|auto]"""
import json, sys

wav, out, lang = sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'auto'
lang = None if lang == 'auto' else lang
try:
    import mlx_whisper
except ImportError:
    mlx_whisper = None

if mlx_whisper:
    r = mlx_whisper.transcribe(wav, path_or_hf_repo='mlx-community/whisper-large-v3-turbo',
                               word_timestamps=True, condition_on_previous_text=False, language=lang)
    language = r.get('language')
    found = [(w['word'], w['start'], w['end']) for s in r['segments'] for w in s.get('words', [])]
else:
    from faster_whisper import WhisperModel
    model = WhisperModel('large-v3-turbo', device='cpu', compute_type='int8')
    segments, info = model.transcribe(wav, language=lang, word_timestamps=True, condition_on_previous_text=False)
    language = info.language
    found = [(w.word, w.start, w.end) for s in segments for w in s.words]

words = [[t.strip(), round(float(a), 3), round(float(b), 3)] for t, a, b in found if t.strip()]
with open(out, 'w', encoding='utf-8') as f:
    json.dump({'language': language, 'words': words}, f, ensure_ascii=False)
