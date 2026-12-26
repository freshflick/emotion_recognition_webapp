"""Run from backend/: python -m unittest test_audio_pieces."""
import unittest

import numpy as np
import torch

from config import MAX_AUDIO_SAMPLES, SAMPLE_RATE
from models.audio_utils import pad_or_truncate, split_at_pauses
from models.emotion_model import MIN_AUDIO_SAMPLES, _without_padding


def speech(seconds: float) -> torch.Tensor:
    return 0.2 * torch.sin(torch.arange(int(seconds * SAMPLE_RATE)) * 0.09)


class SplitAtPausesTests(unittest.TestCase):
    def test_cuts_in_the_pause_not_on_the_clock(self):
        pause = torch.zeros(int(0.6 * SAMPLE_RATE))
        audio = torch.cat([speech(6), pause, speech(6), pause, speech(3)])
        cuts = [end for _, end, _ in split_at_pauses(audio)][:-1]
        self.assertEqual(len(cuts), 2)
        self.assertTrue(6.0 <= cuts[0] <= 6.6, cuts)
        self.assertTrue(12.6 <= cuts[1] <= 13.2, cuts)

    def test_nothing_lost_repeated_or_too_long(self):
        for seconds in (0.4, 7.99, 8.0, 8.3, 16.5, 61.234):
            audio = torch.randn(int(seconds * SAMPLE_RATE)) * 0.1
            for limit in (MAX_AUDIO_SAMPLES, 4 * SAMPLE_RATE):
                pieces = split_at_pauses(audio, limit)
                self.assertTrue(torch.equal(torch.cat([p for _, _, p in pieces]), audio))
                self.assertLessEqual(max(p.shape[0] for _, _, p in pieces), limit)
                self.assertGreaterEqual(pieces[-1][2].shape[0], min(audio.shape[0], SAMPLE_RATE))

    def test_empty(self):
        self.assertEqual(split_at_pauses(torch.zeros(0)), [])


class PaddingTests(unittest.TestCase):
    def test_only_the_padding_goes(self):
        clip = speech(3)
        clip[-1] = 0.1
        padded = pad_or_truncate(clip).numpy()
        np.testing.assert_array_equal(_without_padding(padded), clip.numpy())

    def test_never_shorter_than_the_model_needs(self):
        self.assertEqual(_without_padding(np.zeros(MAX_AUDIO_SAMPLES, np.float32)).shape[0], MIN_AUDIO_SAMPLES)


if __name__ == "__main__":
    unittest.main()
