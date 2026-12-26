import json
import os
import random
import time
from collections import Counter
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles

import report_routes
import storage
from auth import get_current_user
from config import (
    ALLOWED_ORIGINS,
    DEVICE,
    DISABLE_AUTH,
    FUSION_MODEL_CHECKPOINT,
    UPLOAD_WINDOW_SECONDS,
    USE_MOCK_MODEL,
)
from models import audio_utils, emotion_model, stt
from models.speaker_diarization import OnlineSpeakerDiarizer
from recording import loudness
from storage import save_session_report, upload_audio_file
from websocket_handler import handle_audio_session, run_blocking, shutdown_executor

# Uploads larger than this are rejected before being read into memory.
# Mirrors the "Max 50 MB" the upload UI advertises.
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_SUBJECT_SAMPLE_BYTES = 10 * 1024 * 1024

# Long recordings often open with silence, small talk or a hold tone, so look
# this far in before deciding a file holds no speech.
SPEECH_SEARCH_SECS = 120

# Used only when the upstream quotes API is unreachable — kept short and
# generic rather than duplicating the frontend's full quote list, since
# this only fires in a rare "everything is degraded" case.
FALLBACK_QUOTES = [
    {"text": "Take a moment to reflect on how you're feeling.", "author": "Emphona"},
    {"text": "Understanding your emotions is the first step to understanding yourself.", "author": "Emphona"},
]

# --- Quote of the day ---
# Fetched server-side (not from the browser) specifically to sidestep the
# upstream API's inconsistent CORS support — some clients report it working,
# some report it blocked, depending on origin. Calling it from the backend
# avoids that question entirely. Cached once per calendar day and shared
# across every signed-in user, so a busy dashboard doesn't turn into one
# outbound request per page load.
QUOTE_API_URL = "https://zenquotes.io/api/random"

_quote_cache: dict = {"quote": None, "date": None}


def _normalise_quote(value: dict | None) -> dict:
    fallback = random.choice(FALLBACK_QUOTES)
    if not isinstance(value, dict):
        return fallback
    text = value.get("text") or value.get("q")
    author = value.get("author") or value.get("a")
    if not isinstance(text, str) or not text.strip() or not isinstance(author, str) or not author.strip():
        return fallback
    return {"text": text.strip(), "author": author.strip()}

async def _fetch_quote_from_api() -> dict:
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(QUOTE_API_URL)
        resp.raise_for_status()
        data = resp.json()
        # ZenQuotes wraps a single result in a one-item array: [{"q": ..., "a": ...}]
        return _normalise_quote(data[0] if data else None)
    return None

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Loads Whisper + the trained fusion checkpoint once, at process startup."""
    checkpoint_exists = os.path.exists(FUSION_MODEL_CHECKPOINT)

    if USE_MOCK_MODEL:
        emotion_model.enable_mock_mode()
        stt.enable_mock_mode()
        print(
            "\n[startup] *** MOCK MODE (USE_MOCK_MODEL=true) ***\n"
            "           Predictions and transcripts are randomised placeholders.\n"
            "           Responses are tagged \"mock\": true and the UI badges them.\n"
            "           Place the trained fusion checkpoint at "
            f"{FUSION_MODEL_CHECKPOINT} and set USE_MOCK_MODEL=false\n"
            "           to serve real results.\n"
        )
    elif not checkpoint_exists:
        raise RuntimeError(
            f"Fusion checkpoint not found at {FUSION_MODEL_CHECKPOINT}. "
            "Set FUSION_MODEL_CHECKPOINT to the real checkpoint or explicitly "
            "set USE_MOCK_MODEL=true for development."
        )
    else:
        stt.load_model()
        emotion_model.load_model(FUSION_MODEL_CHECKPOINT, device=DEVICE)
        print(f"[startup] fusion model loaded from {FUSION_MODEL_CHECKPOINT}")

    if DISABLE_AUTH and os.getenv("ENV", "development") == "production":
        raise RuntimeError("DISABLE_AUTH=true is not allowed when ENV=production")

    if not storage.is_enabled():
        print(
            "[startup] Supabase not configured — predictions work, but reports "
            "will not be saved or listed."
        )

    try:
        yield
    finally:
        shutdown_executor()


app = FastAPI(title="Emotion Monitoring API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health():
    """
    The frontend polls this to drive the model status indicators, so it
    reports exactly which subsystems are live rather than just "ok".
    """
    return {
        "status": "ok",
        "model_loaded": emotion_model.is_loaded(),
        "mock_mode": emotion_model.is_mock(),
        "auth_disabled": DISABLE_AUTH,
        "persistence_enabled": storage.is_enabled(),
        "labels": emotion_model.LABEL_NAMES,
        "audio_model": emotion_model.AUDIO_MODEL_NAME,
        "text_model": emotion_model.TEXT_MODEL_NAME,
    }


@app.get("/api/quote")
async def quote():
    """
    One quote per calendar day (server time), shared by every user, backed
    by a free public API with a local fallback if it's unreachable or rate
    limits us. Deliberately unauthenticated — it's the same for everyone on
    a given day, so there's nothing user-specific to protect.
    """
    today = time.strftime("%Y-%m-%d")
    if _quote_cache["date"] != today or _quote_cache["quote"] is None:
        try:
            _quote_cache["quote"] = await _fetch_quote_from_api()
        except Exception as e:
            print(f"[warn] quote API unreachable, using fallback: {e}")
            _quote_cache["quote"] = random.choice(FALLBACK_QUOTES)
        _quote_cache["date"] = today

    return _quote_cache["quote"]

async def _opens_with_speech(waveform) -> bool:
    step = 10 * audio_utils.SAMPLE_RATE
    limit = min(len(waveform), SPEECH_SEARCH_SECS * audio_utils.SAMPLE_RATE)
    for start in range(0, limit, step):
        if await run_blocking(stt.has_speech, waveform[start:start + step].cpu().numpy()):
            return True
    return False


async def _enroll_subject(subject_sample: UploadFile | None) -> OnlineSpeakerDiarizer | None:
    """Learn the subject's voice so each window can be attributed to them."""
    if subject_sample is None:
        return None
    sample_bytes = await subject_sample.read(MAX_SUBJECT_SAMPLE_BYTES + 1)
    if len(sample_bytes) > MAX_SUBJECT_SAMPLE_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Subject sample exceeds the {MAX_SUBJECT_SAMPLE_BYTES // (1024 * 1024)}MB limit",
        )
    if not sample_bytes:
        return None

    # The browser's MediaRecorder emits WebM/Opus, so the declared extension
    # has to be honoured: decoding it as "wav" makes ffmpeg fail on every real
    # recording from the UI.
    sample_ext = Path(subject_sample.filename or "").suffix.lstrip(".").lower()
    if not sample_ext:
        sample_ext = (subject_sample.content_type or "").rsplit("/", 1)[-1]
        # A codec parameter is not a container (e.g. "webm;codecs=opus").
        sample_ext = sample_ext.split(";")[0]
    sample_ext = sample_ext or "webm"
    try:
        subject_wave = await run_blocking(
            audio_utils.bytes_to_full_waveform,
            await run_blocking(audio_utils.to_wav_pcm16, sample_bytes, sample_ext),
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not decode the subject sample ({e})")
    try:
        diarizer = OnlineSpeakerDiarizer(1, force_enrollment=True)
        await run_blocking(diarizer.prepare)
        await run_blocking(diarizer.enroll, 0, subject_wave)
        return diarizer
    except ValueError as e:
        # Enrollment is a user mistake (too short / silent), not a crash.
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Speaker recognition unavailable ({e})")


async def _prepare_upload(file: UploadFile, subject_sample: UploadFile | None):
    """Everything that can reject a file, done before any analysis starts."""
    raw_bytes = await file.read(MAX_UPLOAD_BYTES + 1)

    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {MAX_UPLOAD_BYTES // (1024 * 1024)}MB limit",
        )

    ext = (file.filename or "").rsplit(".", 1)[-1].lower() or "wav"

    try:
        wav_bytes = await run_blocking(audio_utils.to_wav_pcm16, raw_bytes, ext)
        waveform = await run_blocking(audio_utils.bytes_to_full_waveform, wav_bytes)
    except Exception as e:
        # Almost always an unreadable/unsupported file, or ffmpeg missing. The
        # raw ffmpeg output is for the log, not for the person uploading.
        print(f"[warn] could not decode upload ({ext}): {e}")
        raise HTTPException(
            status_code=400,
            detail="That file couldn't be read as audio. It may be damaged, or not really an audio file.",
        )

    # Reject silent uploads before loading speaker profiles or processing a
    # potentially long recording window by window.
    if not await _opens_with_speech(waveform):
        raise HTTPException(
            status_code=400,
            detail=(
                "No voices were detected in the first two minutes. "
                "Please upload a recording with speech near the beginning."
            ),
        )

    diarizer = await _enroll_subject(subject_sample)

    # A subject sample means several people are in the file, so use shorter
    # windows (a single 8s window often straddles two speakers) and keep them
    # unpadded so the speaker embedding isn't diluted by trailing silence.
    if diarizer:
        windows = audio_utils.split_into_windows(
            waveform,
            window_samples=int(UPLOAD_WINDOW_SECONDS * audio_utils.SAMPLE_RATE),
            pad=False,
        )
    else:
        windows = audio_utils.split_into_windows(waveform)
    if not windows:
        raise HTTPException(status_code=400, detail="Audio file contains no samples")
    return raw_bytes, waveform, diarizer, windows


async def _analyse_windows(windows, diarizer):
    """Yield (utterance, emotion or None) for each window, in order.

    Every window produces a transcript, so the conversation stays complete, but
    only the subject's windows are given an emotion.
    """
    for start_secs, end_secs, window in windows:
        window_wav = await run_blocking(audio_utils.waveform_to_wav_bytes, window)
        transcript = await run_blocking(stt.transcribe, window_wav)

        if diarizer is None:
            is_subject, similarity = True, None
        else:
            is_subject, similarity = await run_blocking(diarizer.is_subject, window)

        emotion = None
        if is_subject and transcript.strip():
            # Emotion2Vec was trained on ordinary decoded waveforms. Preserve
            # the original loudness/prosody instead of compressing, peak-
            # normalizing, and high-pass filtering the emotion input.
            emotion = await run_blocking(
                emotion_model.predict, audio_utils.pad_or_truncate(window), transcript
            )

        yield {
            "start": round(start_secs, 2),
            "end": round(end_secs, 2),
            "transcript": transcript,
            "isSubject": is_subject,
            "matchScore": round(similarity, 3) if similarity is not None else None,
        }, emotion


def _build_result(utterances, segments, waveform, diarizer, subject_name) -> dict:
    # Majority vote across the subject's windows only, same convention as the
    # live path's _summarise(): Counter.most_common(1) lets the first-seen label
    # win ties. Stored so the UI can show the same dominant emotion as the DB
    # instead of re-deriving it with its own tie-break.
    counts = Counter(s["emotion"]["top_label"] for s in segments)
    total = len(segments)
    return {
        "transcript": " ".join(u["transcript"] for u in utterances if u["transcript"]).strip(),
        # A file where the subject never appears has no headline to report;
        # saying so is more useful than reporting another person's emotion.
        "emotion": (
            max(segments, key=lambda s: s["emotion"]["confidence"])["emotion"] if segments else None
        ),
        "segments": segments,
        "utterances": utterances,
        "summary": {
            "dominant_label": counts.most_common(1)[0][0] if counts else None,
            "label_distribution": {k: v / total for k, v in counts.items()} if total else {},
            "average_confidence": (
                sum(s["emotion"]["confidence"] for s in segments) / total if total else 0.0
            ),
            "utterances": len(utterances),
            "analysed_utterances": total,
        },
        "duration_secs": round(waveform.shape[0] / audio_utils.SAMPLE_RATE, 2),
        "peaks": loudness(waveform.cpu().numpy()),
        "subject_speaker": "Speaker 1" if diarizer else None,
        "subject_name": (subject_name or "").strip()[:60] or None,
        "speaker_count": 1,
    }


def _persist_upload(user_id: str, file: UploadFile, raw_bytes: bytes, result: dict) -> str | None:
    """Best effort: a storage outage shouldn't cost the user the analysis."""
    try:
        filename = Path(file.filename or "upload.wav").name
        audio_path = upload_audio_file(
            user_id, filename, raw_bytes, file.content_type or "application/octet-stream"
        )
        saved = save_session_report(
            user_id, {**result, "type": "upload", "filename": filename, "audio_path": audio_path}
        )
        return saved.get("id")
    except Exception as e:
        print(f"[warn] failed to persist upload report: {e}")
        return None


async def _run_upload(file, subject_name, user_id, prepared):
    """Analyse a prepared file, yielding progress and then the final result."""
    raw_bytes, waveform, diarizer, windows = prepared
    yield {
        "type": "start",
        "duration_secs": round(waveform.shape[0] / audio_utils.SAMPLE_RATE, 2),
        "windows": len(windows),
        "peaks": loudness(waveform.cpu().numpy()),
    }
    utterances, segments = [], []
    async for utterance, emotion in _analyse_windows(windows, diarizer):
        utterances.append(utterance)
        if emotion:
            segments.append(
                {k: utterance[k] for k in ("start", "end", "transcript")} | {"emotion": emotion}
            )
        yield {"type": "window", "utterance": utterance, "emotion": emotion}

    result = _build_result(utterances, segments, waveform, diarizer, subject_name)
    report_id = await run_blocking(_persist_upload, user_id, file, raw_bytes, result)
    yield {"type": "done", "result": {**result, "report_id": report_id}}


@app.post("/api/analyze-file")
async def analyze_file(
    file: UploadFile,
    subject_sample: UploadFile | None = File(None),
    subject_name: str | None = Form(None),
    user: dict = Depends(get_current_user),
):
    """
    Non-live path: upload a full audio file, get a timeline of emotion results.

    The model takes a fixed 8-second input, so anything longer is split into
    consecutive windows and each is predicted separately — otherwise a long
    recording would be truncated to its first 8 seconds and reported as if it
    described the whole file. `emotion` carries the highest-confidence window
    so callers wanting a single headline result still have one.

    When `subject_sample` is supplied (a short recording of the one person the
    user cares about), every window is matched against that voice profile and
    only the subject's windows are given an emotion. Without a sample the file
    is treated as a single speaker, which keeps older clients working.
    """
    prepared = await _prepare_upload(file, subject_sample)
    async for event in _run_upload(file, subject_name, user["sub"], prepared):
        if event["type"] == "done":
            return event["result"]


@app.post("/api/analyze-file/stream")
async def analyze_file_stream(
    file: UploadFile,
    subject_sample: UploadFile | None = File(None),
    subject_name: str | None = Form(None),
    user: dict = Depends(get_current_user),
):
    """
    The same analysis, sent as one JSON object per line while it runs.

    An hour of audio takes minutes, which is longer than the host will hold a
    silent request open. Problems with the file itself are still ordinary HTTP
    errors, because they are found before the first line is sent.
    """
    prepared = await _prepare_upload(file, subject_sample)

    async def lines():
        try:
            async for event in _run_upload(file, subject_name, user["sub"], prepared):
                yield json.dumps(event) + "\n"
        except Exception as e:
            print(f"[error] streamed analysis failed: {e}")
            yield json.dumps({"type": "error", "message": str(e)}) + "\n"

    return StreamingResponse(
        lines(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


app.include_router(report_routes.router)


@app.websocket("/ws/live-session")
async def live_session(websocket: WebSocket):
    await handle_audio_session(websocket)


# --- Serve React's production build as static files ---
# Only present after `pnpm build` has been run and dist/ copied here.
# In dev, Vite serves the frontend and proxies /api + /ws to this process
# (see vite.config.ts), so this mount is a no-op locally.
FRONTEND_BUILD_DIR = os.getenv("FRONTEND_BUILD_DIR", "frontend/build")
if os.path.isdir(FRONTEND_BUILD_DIR):
    app.mount("/", StaticFiles(directory=FRONTEND_BUILD_DIR, html=True), name="static")
