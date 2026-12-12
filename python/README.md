# Pseudorandom Code Challenge kit

This dependency-free Python 3.11+ kit mirrors the browser's conditioned
public-key distinguishing experiment.

```bash
python run_game.py solutions/repeated_row.py --mode weak-key --trials 1000
python run_game.py solutions/normal_baseline.py --mode normal-key --trials 1000
python -m unittest discover -s tests
```

Write `def adversary(oracle) -> int:` and call `oracle.challenge(None)` exactly
once. It returns `mode`, `eta`, 128 public generator rows `G`, the public mask
`z`, and one 128-bit `sample`. Return integer `0` for the noisy-codeword world
or `1` for the uniform-string world. No secret parity matrix, seed, hidden bit,
or random state crosses the boundary.

Weak mode conditions the fresh key on exactly one repeated row. At eta 0.05,
the unmasked pair agrees with probability 0.905 for a codeword and 0.5 for a
uniform string, so the equality classifier has exact success 0.7025. Normal
mode conditions the key on no repeated rows; the same named program falls back
to a constant fair-bit baseline with exact success 0.5.
