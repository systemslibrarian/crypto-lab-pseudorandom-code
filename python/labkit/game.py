"""The Pseudorandom Code Challenge game, written again in plain Python.

The same game as the page: a fresh public matrix G (64 rows of 64 bits), a fresh
public mask z, and one 64-bit sample that is either a noisy codeword G u + z + e
(world 0) or a random string (world 1). The same rules, limits and messages.

G is square and has full rank. In weak mode one row is then copied onto
another, so the repeated pair is the only relation among the rows.
"""

import hashlib
import secrets

N = 64                # rows of G = bits in z and in the sample
G_COLUMNS = 64        # columns of G = bits in the seed u
ETA = 0.05            # noise rate: each sample bit flips with probability 1/20
EXERCISES = ("weak-key", "normal-key")

UNKNOWN_MODE = "Unknown PRC Challenge mode."
BAD_WORLD = "The hidden world must be 0 or 1."
CALL_WITH_NONE = "Call challenge(None)."
ONE_CALL = "This game allows one challenge(None) call."
CLOSED = "This game is already closed."
ANSWER = "adversary(oracle) must return the integer 0 or 1."
TITLES = {True: "Correct sample world", False: "Incorrect sample world"}
WORLD_NAMES = ("a noisy codeword (world 0)", "a random string (world 1)")


class GameError(Exception):
    """A broken game rule. The game ends and is not counted as a win or a loss."""


class SystemRandom:
    """Secret randomness from the operating system, as the page uses crypto.getRandomValues."""

    def randbelow(self, upper):
        return secrets.randbelow(upper)

    def randbits(self, width):
        return secrets.randbits(width)


class FixtureRandom:
    """Fixed draws for python/fixtures/vectors.json only, the same in the page's unit test.

    Draw j is the first 4 bytes (big-endian) of SHA-256 of the text "<seed>:<j>".
    """

    def __init__(self, seed):
        self.seed = seed
        self.draws = 0

    def _next(self):
        digest = hashlib.sha256(f"{self.seed}:{self.draws}".encode("ascii")).digest()
        self.draws += 1
        return int.from_bytes(digest[:4], "big")

    def randbelow(self, upper):
        return (self._next() * upper) >> 32

    def randbits(self, width):
        if width != 64:
            raise ValueError("FixtureRandom makes only 64-bit rows and seeds.")
        left = self._next()
        return (left << 32) | self._next()


def rank(rows):
    """Rank over F2 of a list of rows given as integers."""
    basis = {}
    for row in rows:
        value = row
        while value:
            top = value.bit_length() - 1
            if top not in basis:
                basis[top] = value
                break
            value ^= basis[top]
    return len(basis)


def _fresh_rows(mode, rng):
    while True:
        rows = [rng.randbits(G_COLUMNS) for _ in range(N)]
        if rank(rows) == N:
            break
    if mode == "weak-key":
        first = rng.randbelow(N)
        raw_second = rng.randbelow(N - 1)
        second = raw_second + 1 if raw_second >= first else raw_second
        rows[second] = rows[first]
    return rows


def _parity(value):
    return bin(value).count("1") & 1


def _fresh_view(mode, bit, rng):
    if mode not in EXERCISES:
        raise GameError(UNKNOWN_MODE)
    if type(bit) is not int or bit not in (0, 1):
        raise GameError(BAD_WORLD)
    rows = _fresh_rows(mode, rng)
    mask = bytes(rng.randbelow(2) for _ in range(N))
    if bit == 0:
        seed = rng.randbits(G_COLUMNS)
        sample = bytes(
            _parity(row & seed) ^ mask[index] ^ int(rng.randbelow(20) == 0)
            for index, row in enumerate(rows)
        )
    else:
        sample = bytes(rng.randbelow(2) for _ in range(N))
    return {"mode": mode, "eta": ETA, "G": [f"{row:016x}" for row in rows], "z": mask, "sample": sample}


class Outcome:
    """The result of one finished game, with the same words as the page."""

    def __init__(self, bit, guess, queries):
        self.bit = bit
        self.guess = guess
        self.won = guess == bit
        self.title = TITLES[self.won]
        self.detail = f"You answered {guess}. The sample was {WORLD_NAMES[bit]}."
        self.queries = queries


class PRCGame:
    """One fresh game. Only `challenge` is for your program; run_game.py keeps the rest away from it."""

    def __init__(self, mode="weak-key", bit=None, rng=None):
        self._rng = rng or SystemRandom()
        self._bit = self._rng.randbelow(2) if bit is None else bit
        self._view = _fresh_view(mode, self._bit, self._rng)
        self._queries = []
        self._closed = False
        self._failure = None

    def _fail(self, message):
        if self._failure is None:
            self._failure = GameError(message)
        raise self._failure

    def _check_open(self):
        if self._failure is not None:
            raise self._failure
        if self._closed:
            raise GameError(CLOSED)

    def challenge(self, argument):
        """Return the public matrix G, the mask z and the sample. Call it once, with None."""
        self._check_open()
        if argument is not None:
            self._fail(CALL_WITH_NONE)
        if self._queries:
            self._fail(ONE_CALL)
        self._queries.append({
            "method": "challenge",
            "input": "None",
            "output": f"mode, eta, the {N} rows of G, the mask z and one {N}-bit sample",
        })
        return {
            "mode": self._view["mode"],
            "eta": self._view["eta"],
            "G": list(self._view["G"]),
            "z": bytes(self._view["z"]),
            "sample": bytes(self._view["sample"]),
        }

    def finish(self, answer):
        self._check_open()
        if type(answer) is not int or answer not in (0, 1):
            self._fail(ANSWER)
        self._closed = True
        return Outcome(self._bit, answer, [dict(query) for query in self._queries])


def fixture_view(case):
    """The public values of one fixture case, in the form python/fixtures/vectors.json records them."""
    rng = FixtureRandom(case["seed"])
    view = _fresh_view(case["mode"], case["bit"], rng)
    seen = {}
    pair = None
    for index, row in enumerate(view["G"]):
        if row in seen:
            pair = [seen[row], index]
            break
        seen[row] = index
    return {
        "row_sha256": hashlib.sha256("".join(view["G"]).encode("ascii")).hexdigest(),
        "z_hex": view["z"].hex(),
        "sample_hex": view["sample"].hex(),
        "pair": pair,
        "rank": rank(int(row, 16) for row in view["G"]),
        "draws": rng.draws,
    }
