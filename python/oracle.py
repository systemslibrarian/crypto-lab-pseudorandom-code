from labkit.game import PRCGame


def create_game(mode="weak-key", **options):
    return PRCGame(mode, **options)


__all__ = ["create_game"]
