import json
import random
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from labkit.game import GameError, PRCGame, fixture_view  # noqa: E402
from solutions.normal_baseline import adversary as normal_baseline  # noqa: E402
from solutions.repeated_row import adversary as repeated_row  # noqa: E402


class SeededRandom:
    def __init__(self, seed):
        self.random = random.Random(seed)

    def randbelow(self, upper):
        return self.random.randrange(upper)

    def randbits(self, width):
        return self.random.getrandbits(width)


class KitTests(unittest.TestCase):
    def test_shared_browser_python_fixtures(self):
        cases = json.loads((ROOT / "fixtures" / "vectors.json").read_text(encoding="utf-8"))
        for case in cases:
            self.assertEqual(fixture_view(case), case["expected"], case["name"])

    def test_contract_budget_and_sticky_failure(self):
        malformed = PRCGame("normal-key", bit=0, rng=SeededRandom(1))
        with self.assertRaisesRegex(GameError, r"challenge\(None\)"):
            malformed.challenge(0)
        with self.assertRaisesRegex(GameError, r"challenge\(None\)"):
            malformed.challenge(None)
        repeated = PRCGame("normal-key", bit=0, rng=SeededRandom(2))
        repeated.challenge(None)
        with self.assertRaisesRegex(GameError, "one challenge"):
            repeated.challenge(None)
        for answer in (True, False, -1, 2, "0", None):
            invalid = PRCGame("normal-key", bit=0, rng=SeededRandom(3))
            with self.assertRaisesRegex(GameError, "integer 0 or 1"):
                invalid.finish(answer)

    def test_weak_key_solution_tracks_exact_target(self):
        rng = SeededRandom("prc/weak")
        trials = 4000
        wins = 0
        for _ in range(trials):
            game = PRCGame("weak-key", rng=rng)
            wins += int(game.finish(repeated_row(game)))
        self.assertLess(abs(wins / trials - 0.7025), 0.025)

    def test_normal_key_baseline_tracks_one_half(self):
        rng = SeededRandom("prc/normal")
        trials = 2000
        wins = 0
        for _ in range(trials):
            game = PRCGame("normal-key", rng=rng)
            wins += int(game.finish(normal_baseline(game)))
        self.assertLess(abs(wins / trials - 0.5), 0.035)


if __name__ == "__main__":
    unittest.main()
