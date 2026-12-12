# Pseudorandom Code Challenge contract

## Objective and result

The student distinguishes one sample from two fair-prior worlds. World 0 is a noisy public-generator
codeword and world 1 is a uniform 128-bit string. Python supplies
`def adversary(oracle) -> int:` and returns exactly integer `0` or `1`; booleans and all other values
fail closed. The checker wins exactly when the returned integer equals the hidden world bit.

## Oracle

`oracle.challenge(None)` may be called once. It returns a dictionary containing the mode string,
`eta = 0.05`, 128 public 64-bit generator rows as fixed-width hexadecimal strings, the public
128-bit mask `z`, and the 128-bit sample. It never returns the hidden bit, seed, secret parity-check
matrix, noise, or random state. A non-`None` argument, a second query, a wrong return type, an
exception, or a timeout fails the trial. Oracle failure is sticky.

## Sampling

Every trial samples a fresh fair hidden bit, public generator, public mask, codeword seed, codeword
noise, and uniform sample as applicable. Weak mode conditions the public generator on exactly one
repeated row. Normal mode conditions it on no repeated rows. Every Run is a fresh independent
experiment with an immutable run identifier and input snapshot.

## Prediction and controls

For a repeated public row, the two unmasked noisy-codeword bits agree unless exactly one independent
Bernoulli(0.05) error occurs:

`q = (1 - eta)^2 + eta^2 = 0.905`.

The equality classifier is correct with probability `q` in world 0 and `1/2` in world 1, so its
fair-prior success is `(q + 1/2) / 2 = 0.7025`. Signed distinguishing advantage is
`2 * success - 1 = 0.405`. The normal-key named program has no repeated pair, returns the constant
bit 0, and therefore has exact fair-prior success 0.5 and signed advantage 0. The panel reports the
run's successes, success rate, Wilson 95% interval, and the interval transformed to signed advantage.

## Source basis and scope

- CL8325, [doi:10.1007/978-3-031-68391-6_10](https://doi.org/10.1007/978-3-031-68391-6_10):
  Construction 2 and the public-key PRC security game.
- CL5114, [official ePrint 2025/2283](https://eprint.iacr.org/2025/2283): Attack II's public repeated-row
  distinguisher and concrete parameter discussion.

This Challenge isolates the repeated-row signal in a 128-bit teaching game. It does not measure the
full browser exhibit's key distribution, prove a statement about every PRC, or reproduce the paper's
model experiments.
