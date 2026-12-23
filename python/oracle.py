"""The games of the Pseudorandom Code Challenge: the page's two exercises."""

from labkit.game import EXERCISES, PRCGame, fixture_view


def create_game(mode="weak-key", **options):
    """A fresh game. mode is "weak-key" (one repeated row of G) or "normal-key" (no repeated row)."""
    return PRCGame(mode, **options)


__all__ = ["EXERCISES", "create_game", "fixture_view"]
