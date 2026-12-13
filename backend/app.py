import os
import tempfile
from pathlib import Path
from typing import Optional

import torch
import whisperx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from whisperx.utils import get_writer

app = FastAPI(title="WhisperX SRT API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SUPPORTED_LANGUAGES = {"pt", "en", "es"}
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
COMPUTE_TYPE = "float16" if DEVICE == "cuda" else "int8"

_MODEL_CACHE = {}
_ALIGN_CACHE = {}


def get_whisper_model(model_name: str):
    if model_name not in _MODEL_CACHE:
        _MODEL_CACHE[model_name] = whisperx.load_model(
            model_name, DEVICE, compute_type=COMPUTE_TYPE
        )
    return _MODEL_CACHE[model_name]


def get_align_model(language_code: str):
    if language_code not in _ALIGN_CACHE:
        model_a, metadata = whisperx.load_align_model(
            language_code=language_code, device=DEVICE
        )
        _ALIGN_CACHE[language_code] = (model_a, metadata)
    return _ALIGN_CACHE[language_code]


def refine_srt_with_gemini(srt_text: str, language: str) -> str:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return srt_text

    try:
        from google import genai

        client = genai.Client(api_key=api_key)
        prompt = (
            f"Revise apenas a ortografia, acentuação e pontuação deste arquivo .SRT no idioma '{language}'. "
            "MANTENHA exatamente os mesmos números de bloco, os mesmos timestamps (HH:MM:SS,mmm --> HH:MM:SS,mmm) "
            "e eventuais tags <u>...</u> sem alterar a ordem ou fundir blocos. Retorne apenas o .SRT final.\n\n"
            f"{srt_text}"
        )
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        cleaned = (response.text or "").strip()
        if "-->" in cleaned:
            return cleaned + "\n"
    except Exception:
        pass
    return srt_text


@app.get("/health")
def health():
    return {
        "ok": True,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "supported_languages": sorted(SUPPORTED_LANGUAGES),
    }


@app.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form("pt"),
    model: str = Form("large-v3"),
    highlight_words: str = Form("false"),
    max_line_width: int = Form(42),
    refine_with_gemini: str = Form("false"),
):
    lang = language.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(
            status_code=400,
            detail=f"Idioma '{lang}' não suportado. Use: pt, en, es.",
        )

    use_highlight = highlight_words.strip().lower() in {"1", "true", "yes", "sim"}
    use_gemini = refine_with_gemini.strip().lower() in {"1", "true", "yes", "sim"}
    suffix = Path(file.filename or "audio.mp3").suffix or ".mp3"

    with tempfile.TemporaryDirectory() as tmpdir:
        input_path = os.path.join(tmpdir, f"input{suffix}")
        with open(input_path, "wb") as f:
            f.write(await file.read())

        audio = whisperx.load_audio(input_path)
        asr_model = get_whisper_model(model)
        result = asr_model.transcribe(audio, batch_size=16 if DEVICE == "cuda" else 4, language=lang)

        align_model, metadata = get_align_model(lang)
        aligned = whisperx.align(
            result["segments"],
            align_model,
            metadata,
            audio,
            DEVICE,
            return_char_alignments=False,
        )
        aligned["language"] = lang

        writer = get_writer("srt", tmpdir)
        writer_args = {
            "highlight_words": use_highlight,
            "max_line_width": max(20, min(84, max_line_width)),
            "max_line_count": 2,
        }
        writer(aligned, input_path, writer_args)

        srt_path = os.path.join(tmpdir, "input.srt")
        with open(srt_path, "r", encoding="utf-8") as sf:
            srt_text = sf.read()

        if use_gemini:
            srt_text = refine_srt_with_gemini(srt_text, lang)

        return {"srt": srt_text, "language": lang, "model": model}
