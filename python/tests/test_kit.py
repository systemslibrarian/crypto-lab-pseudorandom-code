"""Tests of the take-home kit: the same game, rules, refusals and results as the page.

Run them with:  python -m unittest discover -s tests
"""

import json
import os
import random
import secrets
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import run_game  # noqa: E402
from labkit import game as kit  # noqa: E402
from labkit.game import GameError, PRCGame, SystemRandom  # noqa: E402
from oracle import EXERCISES, create_game, fixture_view  # noqa: E402

SOLUTION = (ROOT / "solutions" / "repeated_row.py").read_text(encoding="utf-8")
STARTER = (ROOT / "starters" / "adversary.py").read_text(encoding="utf-8")


def load(source):
    namespace = {}
    exec(compile(source, "<program>", "exec"), namespace)
    return namespace["adversary"]


repeated_row = load(SOLUTION)

# The worked program with its key idea removed: it compares rows 0 and 1, which are equal
# only when they happen to be the repeated pair (1 game in 2016).
NO_IDEA = load(
    "def adversary(oracle) -> int:\n"
    "    view = oracle.challenge(None)\n"
    "    a = view['sample'][0] ^ view['z'][0]\n"
    "    b = view['sample'][1] ^ view['z'][1]\n"
    "    return 0 if a == b else 1\n"
)

# Generic decoding (Prange information-set decoding), which never looks for a repeated row.
# On the earlier 128 x 64 game it won about 90% of games on the page in both modes.
DECODER = load(
    "import random\n"
    "def adversary(oracle) -> int:\n"
    "    view = oracle.challenge(None)\n"
    "    rows = [int(row, 16) for row in view['G']]\n"
    "    y = [s ^ z for s, z in zip(view['sample'], view['z'])]\n"
    "    aug = [(rows[i] << 1) | y[i] for i in range(len(rows))]\n"
    "    order = list(range(len(rows)))\n"
    "    for _ in range(200):\n"
    "        random.shuffle(order)\n"
    "        basis = {}\n"
    "        for i in order:\n"
    "            v = aug[i]\n"
    "            for p, b in basis.items():\n"
    "                if (v >> (p + 1)) & 1:\n"
    "                    v ^= b\n"
    "            if v >> 1 == 0:\n"
    "                continue\n"
    "            p = (v >> 1).bit_length() - 1\n"
    "            for q in list(basis):\n"
    "                if (basis[q] >> (p + 1)) & 1:\n"
    "                    basis[q] ^= v\n"
    "            basis[p] = v\n"
    "        s = sum(1 << p for p, b in basis.items() if b & 1)\n"
    "        weight = sum((bin(rows[i] & s).count('1') & 1) ^ y[i] for i in range(len(rows)))\n"
    "        if weight <= 4:\n"
    "            return 0\n"
    "    return 1\n"
)


class Seeded:
    """Repeatable draws from random.Random that remember the order of the calls."""

    def __init__(self, seed):
        self.random = random.Random(seed)
        self.calls = []

    def randbelow(self, upper):
        value = self.random.randrange(upper)
        self.calls.append(("below", upper, value))
        return value

    def randbits(self, width):
        value = self.random.getrandbits(width)
        self.calls.append(("bits", width, value))
        return value


class Only:
    """What run_game.py gives the program: the challenge method and nothing else."""

    def __init__(self, game):
        self.challenge = game.challenge


def rate(adversary, mode, games, seed):
    rng = Seeded(seed)
    wins = 0
    for _ in range(games):
        game = PRCGame(mode, rng=rng)
        wins += game.finish(adversary(Only(game))).won
    return wins / games


def parity(value):
    return bin(value).count("1") & 1


def play(source, game, time_limit=run_game.TIME_LIMIT):
    with run_game.Runner(source, time_limit) as runner:
        return runner.play(game)


def stopped(source, game, time_limit=run_game.TIME_LIMIT):
    try:
        play(source, game, time_limit)
    except run_game.GameStopped as stop:
        return str(stop)
    raise AssertionError("the game should have stopped")


def program(body):
    return "def adversary(oracle) -> int:\n" + "".join(f"    {line}\n" for line in body.splitlines())


class GameRules(unittest.TestCase):
    def test_constants(self):
        self.assertEqual(EXERCISES, ("weak-key", "normal-key"))
        self.assertEqual((kit.N, kit.G_COLUMNS, kit.ETA), (64, 64, 0.05))
        self.assertEqual(run_game.TIME_LIMIT, 4.0)

    def test_fixture(self):
        document = json.loads((ROOT / "fixtures" / "vectors.json").read_text(encoding="utf-8"))
        self.assertIn("independent", document["computed_with"])
        for case in document["cases"]:
            self.assertEqual(fixture_view(case), case["expected"], case["name"])

    def test_view_has_only_public_values_of_the_stated_sizes(self):
        view = PRCGame("weak-key", bit=0, rng=Seeded(1)).challenge(None)
        self.assertEqual(sorted(view), ["G", "eta", "mode", "sample", "z"])
        self.assertEqual((view["mode"], view["eta"]), ("weak-key", 0.05))
        self.assertEqual(len(view["G"]), 64)
        self.assertTrue(all(len(row) == 16 and int(row, 16) >= 0 for row in view["G"]))
        for key in ("z", "sample"):
            self.assertIsInstance(view[key], bytes)
            self.assertEqual(len(view[key]), 64)
            self.assertLessEqual(set(view[key]), {0, 1})

    def test_normal_key_rows_are_independent_and_weak_key_has_exactly_one_repeat(self):
        for seed in range(30):
            normal = [int(row, 16) for row in PRCGame("normal-key", rng=Seeded(seed)).challenge(None)["G"]]
            self.assertEqual(kit.rank(normal), 64)
            weak = [int(row, 16) for row in PRCGame("weak-key", rng=Seeded(seed)).challenge(None)["G"]]
            self.assertEqual(len(set(weak)), 63)
            repeated = [row for row in set(weak) if weak.count(row) == 2]
            self.assertEqual(len(repeated), 1)
            self.assertEqual(kit.rank(sorted(set(weak))), 63)  # the other rows stay independent

    def test_a_dependent_draw_of_g_is_drawn_again(self):
        class Dependent(Seeded):
            """The first 64 row draws contain a zero row, so that G has rank 63."""

            def randbits(self, width):
                value = super().randbits(width)
                return 0 if len(self.calls) == 1 else value

        rng = Dependent(5)
        rows = [int(row, 16) for row in PRCGame("normal-key", bit=1, rng=rng).challenge(None)["G"]]
        self.assertEqual(kit.rank(rows), 64)
        self.assertNotIn(0, rows)
        self.assertGreaterEqual(sum(1 for call in rng.calls if call[0] == "bits"), 128)

    def test_codeword_world_is_g_u_plus_z_plus_noise(self):
        for mode in EXERCISES:
            for seed in range(10):
                rng = Seeded(seed)
                game = PRCGame(mode, bit=0, rng=rng)
                view = game.challenge(None)
                rows = [int(row, 16) for row in view["G"]]
                u = [call for call in rng.calls if call[0] == "bits"][-1][2]
                noise = [int(call[2] == 0) for call in rng.calls if call[:2] == ("below", 20)]
                self.assertEqual(len(noise), 64)
                expected = bytes(parity(row & u) ^ view["z"][i] ^ noise[i] for i, row in enumerate(rows))
                self.assertEqual(view["sample"], expected)

    def test_random_world_is_fresh_bits_unrelated_to_g(self):
        rng = Seeded(3)
        view = PRCGame("weak-key", bit=1, rng=rng).challenge(None)
        draws = [call[2] for call in rng.calls if call[:2] == ("below", 2)]
        self.assertEqual(len(draws), 128)  # 64 for z, then 64 for the sample
        self.assertEqual(list(view["z"]), draws[:64])
        self.assertEqual(list(view["sample"]), draws[64:])
        self.assertFalse(any(call[:2] == ("below", 20) for call in rng.calls))

    def test_noise_rate_is_one_in_twenty(self):
        rng = Seeded(11)
        for _ in range(60):
            PRCGame("normal-key", bit=0, rng=rng)
        flips = [call[2] == 0 for call in rng.calls if call[:2] == ("below", 20)]
        self.assertEqual(len(flips), 60 * 64)
        self.assertLess(abs(sum(flips) / len(flips) - 0.05), 0.015)

    def test_fresh_secret_values_in_every_game(self):
        games = [create_game("weak-key") for _ in range(40)]
        views = [game.challenge(None) for game in games]
        self.assertEqual(len({tuple(view["G"]) for view in views}), 40)
        self.assertEqual(len({view["z"] for view in views}), 40)
        self.assertEqual(len({view["sample"] for view in views}), 40)
        self.assertEqual({game._bit for game in games}, {0, 1})  # fails with chance 2^-39
        self.assertIsInstance(games[0]._rng, SystemRandom)

    def test_default_randomness_comes_from_secrets(self):
        used = []
        saved = secrets.randbits, secrets.randbelow
        secrets.randbits = lambda width: used.append("bits") or saved[0](width)
        secrets.randbelow = lambda upper: used.append("below") or saved[1](upper)
        try:
            PRCGame("weak-key")
        finally:
            secrets.randbits, secrets.randbelow = saved
        self.assertIn("bits", used)
        self.assertIn("below", used)

    def test_win_rule_in_each_world(self):
        for bit in (0, 1):
            for guess in (0, 1):
                game = PRCGame("weak-key", bit=bit, rng=Seeded(bit))
                game.challenge(None)
                outcome = game.finish(guess)
                self.assertEqual(outcome.won, guess == bit)
                self.assertEqual((outcome.bit, outcome.guess), (bit, guess))

    def test_outcome_words_match_the_page(self):
        game = PRCGame("weak-key", bit=1, rng=Seeded(1))
        game.challenge(None)
        won = game.finish(1)
        self.assertEqual(won.title, "Correct sample world")
        self.assertEqual(won.detail, "You answered 1. The sample was a random string (world 1).")
        self.assertEqual(won.queries, [{
            "method": "challenge", "input": "None",
            "output": "mode, eta, the 64 rows of G, the mask z and one 64-bit sample",
        }])
        lost = PRCGame("weak-key", bit=0, rng=Seeded(2)).finish(1)
        self.assertEqual(lost.title, "Incorrect sample world")
        self.assertEqual(lost.detail, "You answered 1. The sample was a noisy codeword (world 0).")

    def test_one_call_with_none_and_a_sticky_failure(self):
        for argument in (0, False, [], [None, None], "None", b""):
            game = PRCGame("normal-key", bit=0, rng=Seeded(1))
            with self.assertRaises(GameError) as caught:
                game.challenge(argument)
            self.assertEqual(str(caught.exception), kit.CALL_WITH_NONE)
            with self.assertRaises(GameError):  # the first broken rule ends the game
                game.challenge(None)
            with self.assertRaises(GameError):
                game.finish(0)
        twice = PRCGame("normal-key", bit=0, rng=Seeded(2))
        twice.challenge(None)
        with self.assertRaisesRegex(GameError, "allows one challenge"):
            twice.challenge(None)
        with self.assertRaisesRegex(GameError, "allows one challenge"):
            twice.finish(0)

    def test_answers_and_closing(self):
        for answer in (True, False, 2, -1, "1", None, 1.0, [1]):
            game = PRCGame("weak-key", bit=1, rng=Seeded(1))
            with self.assertRaises(GameError) as caught:
                game.finish(answer)
            self.assertEqual(str(caught.exception), kit.ANSWER)
        game = PRCGame("weak-key", bit=1, rng=Seeded(1))
        game.finish(1)
        with self.assertRaisesRegex(GameError, "already closed"):
            game.finish(1)
        with self.assertRaisesRegex(GameError, "already closed"):
            game.challenge(None)

    def test_unknown_mode_and_world(self):
        with self.assertRaisesRegex(GameError, "Unknown PRC Challenge mode"):
            PRCGame("other")
        with self.assertRaisesRegex(GameError, "hidden world"):
            PRCGame("weak-key", bit=2)


class Results(unittest.TestCase):
    """Long measurements on seeded games, so each result is the same on every run.

    The worked program keeps the bounds of the first kit: 4000 games within 0.025 of 0.7025 on
    the weak key, and 2000 games within 0.035 of 0.5 on the normal key.
    """

    def test_repeated_row_program_reaches_0_7025_on_the_weak_key(self):
        self.assertLess(abs(rate(repeated_row, "weak-key", 4000, "weak") - 0.7025), 0.025)

    def test_same_program_is_at_chance_on_the_normal_key(self):
        self.assertLess(abs(rate(repeated_row, "normal-key", 2000, "normal") - 0.5), 0.035)

    def test_program_without_the_idea_is_at_chance(self):
        self.assertLess(abs(rate(NO_IDEA, "weak-key", 1000, "no-idea") - 0.5), 0.065)

    def test_generic_decoding_does_not_beat_the_stated_bounds(self):
        self.assertLess(abs(rate(DECODER, "normal-key", 400, "decoder-normal") - 0.5), 0.1)
        self.assertLess(rate(DECODER, "weak-key", 400, "decoder-weak"), 0.7025 + 0.1)


class Runner(unittest.TestCase):
    def test_solution_and_starter_files(self):
        self.assertTrue(play(SOLUTION, PRCGame("weak-key", bit=1, rng=Seeded(1))).guess in (0, 1))
        self.assertEqual(play(SOLUTION, PRCGame("normal-key", bit=1, rng=Seeded(1))).guess, 0)
        self.assertIn("# TODO", STARTER)
        self.assertEqual(play(STARTER, PRCGame("weak-key", bit=1, rng=Seeded(1))).guess, 0)

    def test_the_program_gets_only_challenge(self):
        for body, message in [
            ("return oracle._bit", "The oracle has no method '_bit'. This game offers: challenge."),
            ("return oracle.bit", "The oracle has no method 'bit'. This game offers: challenge."),
            ("return oracle.finish(1)", "The oracle has no method 'finish'. This game offers: challenge."),
            ("oracle._view = {}\nreturn 1", "The oracle is read-only."),
        ]:
            self.assertTrue(stopped(program(body), PRCGame("weak-key", bit=1, rng=Seeded(1))).endswith(message), body)

    def test_the_game_is_not_in_the_program_process(self):
        search = program(
            "import gc, sys\n"
            "for value in gc.get_objects():\n"
            "    if type(value).__name__ == 'PRCGame' or (isinstance(value, dict) and isinstance(value.get('_bit'), int) and isinstance(value.get('_view'), dict)):\n"
            "        raise RuntimeError('found the game')\n"
            "frame = sys._getframe()\n"
            "while frame is not None:\n"
            "    if any(type(v).__name__ == 'PRCGame' for v in frame.f_locals.values()):\n"
            "        raise RuntimeError('found the game')\n"
            "    frame = frame.f_back\n"
            "return 1"
        )
        self.assertTrue(play(search, PRCGame("weak-key", bit=1, rng=Seeded(1))).won)

    def test_the_search_finds_a_game_in_its_own_process(self):
        game = PRCGame("weak-key", bit=1, rng=Seeded(1))
        import gc
        found = any(
            type(value).__name__ == "PRCGame"
            or (isinstance(value, dict) and isinstance(value.get("_bit"), int) and isinstance(value.get("_view"), dict))
            for value in gc.get_objects()
        )
        self.assertTrue(found)
        del game

    def test_true_and_false_count_as_1_and_0_as_on_the_page(self):
        self.assertTrue(play(program("oracle.challenge(None)\nreturn True"), PRCGame("weak-key", bit=1, rng=Seeded(1))).won)
        self.assertTrue(play(program("return False"), PRCGame("weak-key", bit=0, rng=Seeded(1))).won)

    def test_refusals_end_the_game_even_when_caught(self):
        cases = [
            ("try:\n    oracle.challenge(0)\nexcept Exception:\n    pass\noracle.challenge(None)\nreturn 1", "Call challenge(None)."),
            ("oracle.challenge(None)\ntry:\n    oracle.challenge(None)\nexcept Exception:\n    pass\nreturn 1", "This game allows one challenge(None) call."),
            ("oracle.challenge()\nreturn 1", "Call challenge(None)."),
            ("oracle.challenge(None, None)\nreturn 1", "Call challenge(None)."),
            ("try:\n    oracle.challenge(2 ** 60)\nexcept Exception:\n    pass\nreturn 1", "is too large to send"),
            ("return 1.0", "attack(oracle) must return the number 0 or 1."),
            ("return 2", "attack(oracle) must return the number 0 or 1."),
            ("return '1'", "attack(oracle) must return the number 0 or 1."),
            ("return oracle.challenge(None)['sample']", "attack(oracle) must return the number 0 or 1."),
            ("pass", "finished without returning anything"),
            ("raise ValueError('student test failure')", "Line 2: ValueError: student test failure"),
            ("raise SystemExit(0)", "SystemExit"),
        ]
        for number, (body, message) in enumerate(cases):
            bit = number % 2  # each refusal once, in both worlds across the list
            self.assertIn(message, stopped(program(body), PRCGame("weak-key", bit=bit, rng=Seeded(1))), body)

    def test_async_programs_must_await(self):
        awaited = "async def adversary(oracle) -> int:\n    view = await oracle.challenge(None)\n    return 1\n"
        self.assertTrue(play(awaited, PRCGame("weak-key", bit=1, rng=Seeded(1))).won)
        forgot = "async def adversary(oracle) -> int:\n    oracle.challenge(None)\n    return 1\n"
        self.assertIn("Await every oracle.challenge call", stopped(forgot, PRCGame("weak-key", bit=1, rng=Seeded(1))))

    def test_time_limit(self):
        self.assertIn("exceeded its 500 ms time limit", stopped(program("while True:\n    pass"), PRCGame(), time_limit=0.5))

    def test_summary_counts_both_worlds(self):
        def outcome(bit, guess):
            return PRCGame("weak-key", bit=bit, rng=Seeded(bit)).finish(guess)

        lines = run_game.summary("weak-key", [outcome(1, 1), outcome(1, 1), outcome(0, 0), outcome(0, 1)])
        self.assertEqual(lines[0], "weak-key: 3/4 wins, success rate 75.00%")
        self.assertTrue(lines[1].startswith("signed advantage 2 x success - 1 = +0.5000"))
        self.assertIn("bit 1: 2 games, guess 0 in 0, guess 1 in 2", lines)
        self.assertIn("bit 0: 2 games, guess 0 in 1, guess 1 in 1", lines)
        self.assertIn("signed conditional gap P(guess 1 | bit 1) - P(guess 1 | bit 0) = +0.5000", lines)

    def test_run_game_as_a_command(self):
        def command(*arguments):
            return subprocess.run(
                [sys.executable, str(ROOT / "run_game.py"), *arguments],
                capture_output=True, text=True, cwd=tempfile.gettempdir(), timeout=120,
                env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
            )

        solution = str(ROOT / "solutions" / "repeated_row.py")
        result = command(solution, "--trials", "12")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertRegex(result.stdout, r"weak-key: \d+/12 wins, success rate")
        self.assertEqual(result.stdout.count("game "), 12)
        normal = command(solution, "--mode", "normal-key", "--trials", "30")
        self.assertEqual(normal.returncode, 0, normal.stderr)
        self.assertIn("signed conditional gap P(guess 1 | bit 1) - P(guess 1 | bit 0) = +0.0000", normal.stdout)
        with tempfile.TemporaryDirectory() as folder:
            cheat = Path(folder) / "cheat.py"
            cheat.write_text(program("return oracle.bit"), encoding="utf-8")
            refused = command(str(cheat), "--trials", "3")
        self.assertEqual(refused.returncode, 1)
        self.assertIn("game 1 stopped: Line 2: AttributeError: The oracle has no method 'bit'", refused.stdout)
        self.assertIn("never counted as a loss", refused.stdout)
        self.assertNotEqual(command(solution, "--trials", "0").returncode, 0)


if __name__ == "__main__":
    unittest.main()
