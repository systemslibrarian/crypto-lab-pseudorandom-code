def adversary(oracle) -> int:
    view = oracle.challenge(None)
    # TODO: use only the public G rows, z mask, and sample bits.
    _ = view["G"], view["z"], view["sample"]
    return 0
