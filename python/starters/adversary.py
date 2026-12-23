def adversary(oracle) -> int:
    # One call per game. view is a dict:
    #   view["G"]       64 rows of G, each 16 hex digits
    #   view["z"]       the mask z: 64 bytes, each 0 or 1
    #   view["sample"]  the sample x: 64 bytes, each 0 or 1
    #   view["mode"], view["eta"]  exercise name, 0.05
    view = oracle.challenge(None)
    print(view["G"][:2], view["sample"][:8])
    # TODO: return 0 if you think x is a noisy codeword,
    #       or 1 if you think x is a random string.
    return 0
