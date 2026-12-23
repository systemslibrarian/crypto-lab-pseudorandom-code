# Challenge verification evidence

## Review repair, 2026-12-23

### What changed and why

The first version drew `G` with 128 rows and 64 columns. A codeword then lies in a
64-dimensional subspace, and plain information-set decoding (Prange), which never looks for a
repeated row, told the worlds apart on the page: 89 of 100 games on the weak key and 94 of 100 on
the normal key, about 1.2 seconds per game, inside the 4-second limit. In the kit it won 181 of
200 and 179 of 200. So the weak-key exercise could be won without its idea, and the normal key
was not the "no signal" control the page described.

`G` is now square (64 × 64) with linearly independent rows; the weak key copies one row onto
another. On the normal key a codeword is exactly a uniform string; on the weak key the repeated
pair is the only evidence, and 0.7025 is the best possible success rate. The codeword comes from
the lab's own `encodeWith`.

The kit gave the student program the game object itself: `return oracle.bit` won 400 of 400
games on each key, and a `gc` search for the game did the same. The program now runs in a separate
Python process with only `challenge` in reach, a 4-second limit per game, and the page's value
conversions (`True` and `False` count as 1 and 0 on the page, and now in the kit too).

### Measurements after the repair

Kit (`python run_game.py ... --trials 1000`, fresh secrets from `secrets`):

| program | key | wins | success | Wilson 95% interval | prediction |
|---|---|---|---|---|---|
| worked repeated-row program | weak | 723/1000 | 0.723 | 0.694 to 0.750 | 0.7025 |
| worked repeated-row program | normal | 478/1000 | 0.478 | 0.447 to 0.509 | 0.5 |

Page (production build, 100 games each, Chromium): the worked program 68/100 on the weak key and
40/100 on the normal key; the starter 48/100 and 49/100. Programs without the idea, all near
chance: information-set decoding 49 and 48, constant 1 46, random guess 51, weight of `x ⊕ z`
51, agreement of `x` with `z` 38, rows 0 and 1 compared 48, `return True` 55, a program that
reads `import js` globals 44. Returning the sample, or calling `challenge(0)` and catching the
error, ends the run.

### Gates

- Vitest: 13 files, 176 tests, including the kit's 29 Python tests run through
  `src/python-kit.test.ts`.
- Deliberate mistakes: `npm run mutation` on the repair commit killed all 35 entries of
  `scripts/mutations.mjs` (`audits/MUTATION-LEDGER.md`); the 24 Challenge entries (12 to 35)
  are each caught by `src/challenge/prc-game.test.ts`. The bundle hash after restoring equals the
  unmutated one. Deliberate mistakes tried in the kit (no rank
  test, fixed hidden world, no noise, mask left out, no repeated row, an extra key in the reply, a
  second call allowed, `True` refused, a caught refusal forgiven, another time limit): each made a
  kit test fail.
- Fixtures: four cases computed by an independent script written from the contract (bit lists,
  row reduction, SHA-256 draws), reproduced by both test suites.

## Earlier evidence (128 × 64 game, superseded)

Verified locally on 2026-12-12 against base commit
`add5aa796aece1be2890d96e0ba9dac8aa5fe5f2`. The kit measured the worked repeated-row program at
334/500 against exact success 0.7025 and the constant control at 270/500 against 0.5. Production
build, Vitest (11 files, 164 tests), 4 native Python tests, 43 Playwright tests and 29 source
mutations passed then. The pre-Challenge entry set was 80,231 bytes raw / 27,540 bytes gzip; with
the Challenge it was 178,517 bytes raw / 56,165 bytes gzip. No Pyodide asset is fetched before the
first Run. Runtime pins: shared component `2026.12.10.1` at commit
`b70969fc88ded0ca8c983a9d1874f720072fbbd8`, Pyodide `314.0.8`.
