"""Loudness traces and compact copies of recorded audio.

The review page draws a recording from its loudness and replays short parts of
it, so both have to be stored with the report instead of being recomputed from
the full audio in the browser.
"""
import io

import numpy as np

from config import SAMPLE_RATE

# Must match PEAKS_PER_SEC in frontend/src/app/utils/emotionEngine.ts.
PEAKS_PER_SEC = 4
BLOCK = SAMPLE_RATE // PEAKS_PER_SEC


def loudness(samples: np.ndarray) -> list[int]:
    """RMS of each quarter second, 0 to 100, for float audio in [-1, 1].

    The square root lifts quiet speech, which would otherwise draw as a flat
    line next to a single loud laugh.
    """
    samples = np.asarray(samples, dtype=np.float32)
    count = len(samples) // BLOCK
    if count == 0:
        return []
    rms = np.sqrt(np.mean(samples[: count * BLOCK].reshape(count, BLOCK) ** 2, axis=1))
    return np.clip(np.sqrt(rms / 0.35) * 100, 0, 100).astype(int).tolist()


class LevelMeter:
    """`loudness` for PCM16 that arrives in pieces of any size."""

    def __init__(self) -> None:
        self._rest = b""
        self.peaks: list[int] = []

    def feed(self, pcm: bytes) -> None:
        data = self._rest + pcm
        usable = len(data) // (BLOCK * 2) * (BLOCK * 2)
        self._rest = data[usable:]
        if usable:
            self.peaks += loudness(np.frombuffer(data[:usable], dtype="<i2") / 32768.0)


def pcm16_to_mp3(pcm: bytes) -> bytes:
    """Speech-quality mono MP3, about a tenth of the size of the raw stream."""
    from pydub import AudioSegment

    audio = AudioSegment(data=pcm, sample_width=2, frame_rate=SAMPLE_RATE, channels=1)
    out = io.BytesIO()
    audio.export(out, format="mp3", bitrate="48k")
    return out.getvalue()
