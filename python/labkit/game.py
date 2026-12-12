"""Dependency-free mirror of the Pseudorandom Code Challenge."""

import hashlib
import secrets

N = 128
ETA = 0.05
MODES = ("weak-key", "normal-key")


class GameError(Exception):
    """A fail-closed game-contract violation."""


class SystemRandom:
    def randbelow(self, upper):
        return secrets.randbelow(upper)

    def randbits(self, width):
        return secrets.randbits(width)


class FixtureRandom:
    """Shared deterministic adapter used only by the browser/Python fixture."""

    def __init__(self, seed):
        self.state = seed & 0xFFFFFFFF

    def _next(self):
        self.state = (1664525 * self.state + 1013904223) & 0xFFFFFFFF
        return self.state

    def randbelow(self, upper):
        return self._next() % upper

    def randbits(self, width):
        if width != 64:
            raise ValueError("FixtureRandom supports only 64-bit row and seed draws.")
        return (self._next() << 32) | self._next()


def _fresh_rows(mode, rng):
    rows = []
    seen = set()
    while len(rows) < N:
        row = rng.randbits(64).to_bytes(8, "big").hex()
        if row in seen:
            continue
        seen.add(row)
        rows.append(row)
    if mode == "weak-key":
        first = rng.randbelow(N)
        raw_second = rng.randbelow(N - 1)
        second = raw_second + 1 if raw_second >= first else raw_second
        rows[second] = rows[first]
    return rows


def _fresh_view(mode, bit, rng):
    if mode not in MODES:
        raise GameError("Unknown PRC Challenge mode.")
    if type(bit) is not int or bit not in (0, 1):
        raise GameError("The hidden world must be 0 or 1.")
    rows = _fresh_rows(mode, rng)
    mask = bytes(rng.randbelow(2) for _ in range(N))
    if bit == 0:
        seed = rng.randbits(64)
        sample = bytes(
            ((int(row, 16) & seed).bit_count() & 1) ^ mask[index] ^ int(rng.randbelow(20) == 0)
            for index, row in enumerate(rows)
        )
    else:
        sample = bytes(rng.randbelow(2) for _ in range(N))
    return {"mode": mode, "eta": ETA, "G": list(rows), "z": mask, "sample": sample}


class PRCGame:
    """One fresh fair-bit public-key distinguishing game."""

    def __init__(self, mode="weak-key", bit=None, rng=None):
        self.rng = rng or SystemRandom()
        self.bit = self.rng.randbelow(2) if bit is None else bit
        self._view = _fresh_view(mode, self.bit, self.rng)
        self._queried = False
        self._closed = False
        self._failure = None

    def _fail(self, error):
        if self._failure is None:
            self._failure = error if isinstance(error, GameError) else GameError(str(error))
        raise self._failure

    def _check_open(self):
        if self._failure is not None:
            raise self._failure
        if self._closed:
            raise GameError("This game is already closed.")

    def challenge(self, argument):
        self._check_open()
        if argument is not None:
            self._fail(GameError("Call challenge(None)."))
        if self._queried:
            self._fail(GameError("This game allows one challenge(None) call."))
        self._queried = True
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
            self._fail(GameError("adversary(oracle) must return the integer 0 or 1."))
        self._closed = True
        return answer == self.bit


def fixture_view(case):
    view = _fresh_view(case["mode"], case["bit"], FixtureRandom(case["seed"]))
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
    }
