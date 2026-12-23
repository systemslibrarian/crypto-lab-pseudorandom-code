def adversary(oracle) -> int:
    view = oracle.challenge(None)
    seen = {}
    for j, row in enumerate(view["G"]):
        if row in seen:
            i = seen[row]
            # Rows i and j of G are equal, so bits i and j
            # of G.u are equal. Remove the mask z: then the
            # two bits differ only if noise flipped one.
            a = view["sample"][i] ^ view["z"][i]
            b = view["sample"][j] ^ view["z"][j]
            return 0 if a == b else 1  # equal: codeword
        seen[row] = j
    return 0  # no repeated row: nothing to test
