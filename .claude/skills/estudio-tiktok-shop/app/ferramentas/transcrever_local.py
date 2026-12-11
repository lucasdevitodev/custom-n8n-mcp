# Transcrição no próprio computador com faster-whisper (sem custo). Imprime JSON na última linha.
# Uso: python transcrever_local.py audio.mp3
import json, sys

def main():
    from faster_whisper import WhisperModel
    modelo = WhisperModel("small", device="cpu", compute_type="int8")
    segs, _ = modelo.transcribe(sys.argv[1], language="pt", word_timestamps=True, vad_filter=True)
    palavras, texto = [], []
    for s in segs:
        texto.append(s.text.strip())
        for w in (s.words or []):
            palavras.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)})
    print(json.dumps({"words": palavras, "text": " ".join(texto)}, ensure_ascii=False))

if __name__ == "__main__":
    main()
