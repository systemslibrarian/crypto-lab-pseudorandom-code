# Pseudorandom Code Challenge contract

## Objective and result

The student tells one sample from two worlds with a fair prior. World 0 is a noisy codeword
`x = G·u ⊕ z ⊕ e`; world 1 is 64 uniform bits. Python supplies `def adversary(oracle) -> int:`
and returns `0` (codeword) or `1` (random string). As in every Python Challenge of the shared
runner, `True` and `False` arrive as 1 and 0; every other value ends the run with "attack(oracle)
must return the number 0 or 1." A game is won exactly when the answer equals the hidden world bit.

## Oracle

`oracle.challenge(None)` may be called once. It returns a dictionary with the exercise name
`mode`, `eta = 0.05`, the 64 public rows of `G` as 16-digit hexadecimal strings, the public mask
`z` and the sample, both as 64 bytes of value 0 or 1. It never returns the hidden bit, the seed
`u`, the noise `e` or any random state. An argument other than `None` (no argument arrives as an
empty list), a second call, a wrong answer type, an exception, or more than 4 seconds ends the
run. The first broken rule is final, even when the program catches the error.

## Sampling

Every game draws, with `crypto.getRandomValues` on the page and `secrets` in the kit, a fresh
fair hidden bit and a fresh `G` of 64 rows and 64 columns, drawn again until its rows are linearly
independent (rank 64 over F2). On the weak key one row is then copied onto another, chosen
uniformly, so exactly two rows are equal and the other 63 stay independent. Then a fresh mask
`z`. In world 0, a fresh seed `u` and noise `e` with each bit set with probability 1/20; the
codeword is computed by the lab's own `encodeWith` (`src/prc/code.ts`). In world 1, 64 fresh
uniform bits.

## Prediction and controls

Normal key: `G` is invertible, so `G·u` is uniform on all 64-bit strings, and `x` has exactly the
distribution of a uniform string whatever `G` and `z` are. Every program, including the worked
one, has success exactly 0.5.

Weak key: `G·u` is uniform on the strings whose bits at the repeated pair `(i, j)` agree. So all
bits of `x ⊕ z` other than the pair are independent uniform bits in both worlds, and the only
evidence is `d = (x ⊕ z)_i ⊕ (x ⊕ z)_j = e_i ⊕ e_j`. In world 0, `Pr[d = 0] = (1 − η)² + η² =
0.905`; in world 1 it is 0.5. Answering 0 exactly when `d = 0` is the best test, with success
`(0.905 + 0.5) / 2 = 0.7025` and signed advantage `2 × 0.7025 − 1 = 0.405`.

Controls: the worked program on the normal key (0.5); the same comparison on rows 0 and 1, which
are equal only when they are the repeated pair (0.5); generic information-set decoding, which
decodes every sample on these square keys and so answers 0 every time (0.5). The page reports the
run's successes, success rate, Wilson 95% interval, and that interval moved to signed advantage.

## Why `G` is square

The first version used `G` with 128 rows and 64 columns. A codeword then lies in a 64-dimensional
subspace of a 128-bit space, and plain information-set decoding, which never looks for a repeated
row, won 89 of 100 games on the weak key and 94 of 100 on the normal key on the page, at about
1.2 seconds per game. A square `G` with independent rows leaves no such subspace: the repeated row
is the only structure a program can use. The lab's real keys (thousands of rows, 64 columns) are
not like this, and tab 5 says why a real key with no repeated row is still not shown to be safe.

## Source basis and scope

- CL8325, [doi:10.1007/978-3-031-68391-6_10](https://doi.org/10.1007/978-3-031-68391-6_10):
  Construction 2 (encoding `G·u ⊕ z ⊕ e`). Title, authors, year and pages confirmed through
  OpenAlex; the text itself could not be opened from this machine.
- CL5114, [official ePrint 2025/2283](https://eprint.iacr.org/2025/2283): its abstract page
  confirms three attacks on LDPC-PRC undetectability and robustness. The PDF could not be opened
  from this machine, so no section is cited here.

This Challenge isolates the repeated-row signal in a 64 × 64 teaching game. It does not measure
the lab's full key distribution, prove a statement about every PRC, or reproduce the paper's
model experiments.
