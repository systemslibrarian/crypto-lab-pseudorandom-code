# Pseudorandom Code Challenge: the Python kit

The same game as the Challenge tab of the page, on your own computer. You need
Python 3.10 or newer and nothing else.

## Start here

```bash
python run_game.py starters/adversary.py
python run_game.py solutions/repeated_row.py --trials 200
python run_game.py solutions/repeated_row.py --mode normal-key --trials 200
python -m unittest discover -s tests
```

`starters/adversary.py` is the page's starter. Copy it, write your idea where it
says `# TODO`, and run it. `solutions/repeated_row.py` is the page's worked
program; open it only after you have tried.

## The game

In every game a hidden fair coin picks a world:

- **world 0, noisy codeword:** the sample is x = G·u ⊕ z ⊕ e. Here u is a random
  64-bit seed and e is noise: each of the 64 bits flips with probability
  η = 0.05 (1 in 20).
- **world 1, random string:** the sample is 64 random bits, made without G or z.

G is a public matrix with 64 rows and 64 columns. Its rows are linearly
independent. Every game makes a new G, a new mask z, a new hidden world and,
in world 0, a new seed and new noise.

There are two exercises, as on the page:

- `--mode weak-key` (the default) is **"Weak key: one repeated row"**: after
  G is made, one row is copied onto another, so exactly two rows are equal.
- `--mode normal-key` is **"Normal key: no repeated row"**: no two rows are
  equal, and no row is a sum of other rows.

## Your program

Write `def adversary(oracle) -> int:`. Call `oracle.challenge(None)` once. It
returns a dict:

| key | value |
|---|---|
| `"G"` | a list of 64 rows, each a 16-digit hex string (64 bits) |
| `"z"` | the mask z: 64 bytes, each 0 or 1 |
| `"sample"` | the sample x: 64 bytes, each 0 or 1 |
| `"mode"` | `"weak-key"` or `"normal-key"` |
| `"eta"` | `0.05` |

Return `0` if you think the sample is a noisy codeword, or `1` if you think it
is a random string. `True` and `False` count as 1 and 0, as on the page.

## The rules

These are the page's rules, and the kit checks them the same way:

- One call to `challenge(None)` per game. A second call, or an argument other
  than `None`, ends the game.
- An answer other than 0 or 1, an error in your program, or more than
  4 seconds for one game ends the game.
- The first broken rule ends the game and the whole batch, even when your
  program catches the error. A broken rule is never counted as a loss.
- Your program runs in a separate Python process, as the page runs it in a
  separate worker. `oracle` has the method `challenge` and nothing else: the
  hidden world, the seed and the noise stay in the other process.
- The helpers of the page are in scope: `hex`, `xor`, `blocks`, `concat`,
  `equal`, `complement`, `fill`.

## The results

`run_game.py` prints the page's numbers: wins, success rate, signed advantage
(2 × success rate − 1) with its 95% Wilson interval, how often you answered 0
and 1 in each world, and the gap between those rates.

Work out your prediction before you run. If rows i and j of G are equal, how
often are bits i and j of x ⊕ z equal in world 0, and in world 1? What success
rate do you get on each key?

## What is in the kit

| file | what it is |
|---|---|
| `run_game.py` | runs your program against fresh games and prints the results |
| `oracle.py` | the two exercises, `create_game(mode)` |
| `labkit/game.py` | the game itself: G, z, the sample and the rules |
| `labkit/helpers.py` | the byte helpers of the page (the same file the page loads) |
| `starters/adversary.py` | the starter |
| `solutions/repeated_row.py` | the worked program |
| `fixtures/vectors.json` | fixed games, computed independently, that the page's tests and the kit's tests both reproduce |
| `tests/test_kit.py` | the kit's own tests |
