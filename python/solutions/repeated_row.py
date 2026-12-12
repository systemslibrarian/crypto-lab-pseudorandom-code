def adversary(oracle) -> int:
    view = oracle.challenge(None)
    seen = {}
    for index, row in enumerate(view["G"]):
        if row in seen:
            first = seen[row]
            left = view["sample"][first] ^ view["z"][first]
            right = view["sample"][index] ^ view["z"][index]
            return 0 if left == right else 1
        seen[row] = index
    return 0
