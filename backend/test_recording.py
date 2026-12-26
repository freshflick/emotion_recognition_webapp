"""Run from backend/: python -m unittest test_recording."""
import unittest

import numpy as np

from config import SAMPLE_RATE
from recording import LevelMeter, PEAKS_PER_SEC, loudness, pcm16_to_mp3


def tone(seconds: float, level: float) -> np.ndarray:
    t = np.arange(int(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    return (level * np.sin(2 * np.pi * 220 * t)).astype(np.float32)


class RecordingTests(unittest.TestCase):
    def test_one_value_per_quarter_second(self):
        self.assertEqual(len(loudness(tone(3, 0.3))), 3 * PEAKS_PER_SEC)

    def test_silence_is_zero_and_louder_is_higher(self):
        self.assertEqual(set(loudness(np.zeros(SAMPLE_RATE))), {0})
        self.assertGreater(loudness(tone(1, 0.4))[0], loudness(tone(1, 0.05))[0])

    def test_empty_and_too_short(self):
        self.assertEqual(loudness(np.array([])), [])
        self.assertEqual(loudness(np.zeros(100)), [])

    def test_meter_matches_whole_file_whatever_the_piece_size(self):
        pcm = (tone(2.6, 0.3) * 32767).astype("<i2").tobytes()
        meter = LevelMeter()
        for i in range(0, len(pcm), 777):
            meter.feed(pcm[i : i + 777])
        self.assertEqual(meter.peaks, loudness(np.frombuffer(pcm, "<i2") / 32768.0))

    def test_mp3_is_much_smaller(self):
        pcm = (tone(5, 0.3) * 32767).astype("<i2").tobytes()
        mp3 = pcm16_to_mp3(pcm)
        self.assertGreater(len(mp3), 1000)
        self.assertLess(len(mp3), len(pcm) / 3)


if __name__ == "__main__":
    unittest.main()
