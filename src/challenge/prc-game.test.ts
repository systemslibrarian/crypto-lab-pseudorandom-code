import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { CHALLENGE_ETA, CHALLENGE_G, CHALLENGE_N, createPrcChallenge, repeatedPair } from './prc-game';
import fixtures from '../../python/fixtures/vectors.json';

type View = { mode: string; eta: number; G: string[]; z: Uint8Array; sample: Uint8Array };
type Mode = 'weak-key' | 'normal-key';

/** Rank over F2 of hexadecimal rows, by an XOR basis on BigInt (independent of the game's word code). */
function rank(rows: readonly string[]): number {
  const basis = new Map<number, bigint>();
  for (const row of rows) {
    let value = BigInt(`0x${row}`);
    while (value !== 0n) {
      const top = value.toString(2).length - 1;
      const pivot = basis.get(top);
      if (pivot === undefined) { basis.set(top, value); break; }
      value ^= pivot;
    }
  }
  return basis.size;
}

function parity(value: bigint): number {
  let bits = 0;
  for (let rest = value; rest !== 0n; rest &= rest - 1n) bits ^= 1;
  return bits;
}

/** Repeatable draws (SHA-256 of a counter) that remember every call, in order. */
function recorder(seed: number) {
  const calls: { kind: 'word' | 'below'; upper?: number; value: number }[] = [];
  const draw = (): number => createHash('sha256').update(`${seed}/${calls.length}`).digest().readUInt32BE(0);
  return {
    calls,
    randomWord: (): number => {
      const value = draw();
      calls.push({ kind: 'word', value });
      return value;
    },
    randomBelow: (upper: number): number => {
      const value = draw() % upper;
      calls.push({ kind: 'below', upper, value });
      return value;
    },
  };
}

async function view(mode: Mode, bit: 0 | 1, seed = 1): Promise<View> {
  const game = createPrcChallenge(mode, { randomBit: () => bit, ...recorder(seed) });
  return await game.oracles.challenge(null) as unknown as View;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('Pseudorandom Code Challenge contract', () => {
  it('states a square 64 x 64 G and eta 0.05', () => {
    expect([CHALLENGE_N, CHALLENGE_G, CHALLENGE_ETA]).toEqual([64, 64, 0.05]);
  });

  it('reproduces the independently computed fixtures shared with the Python kit', async () => {
    expect(fixtures.computed_with).toMatch(/independent/);
    for (const fixture of fixtures.cases) {
      let draws = 0;
      const next = (): number => createHash('sha256').update(`${fixture.seed}:${draws++}`, 'ascii').digest().readUInt32BE(0);
      const game = createPrcChallenge(fixture.mode as Mode, {
        randomBit: () => fixture.bit as 0 | 1,
        randomWord: next,
        randomBelow: (upper) => Math.floor((next() * upper) / 2 ** 32),
      });
      const value = await game.oracles.challenge(null) as unknown as View;
      expect({
        row_sha256: createHash('sha256').update(value.G.join(''), 'ascii').digest('hex'),
        z_hex: Buffer.from(value.z).toString('hex'),
        sample_hex: Buffer.from(value.sample).toString('hex'),
        pair: repeatedPair(value.G),
        rank: rank(value.G),
        draws,
      }, fixture.name).toEqual(fixture.expected);
    }
  });

  it('gives the normal key 64 independent rows and the weak key exactly one repeated row', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const normal = (await view('normal-key', 0, seed)).G;
      expect(rank(normal)).toBe(64);
      expect(repeatedPair(normal)).toBeNull();
      const weak = (await view('weak-key', 0, seed)).G;
      const pair = repeatedPair(weak);
      expect(pair).not.toBeNull();
      expect(new Set(weak).size).toBe(63);
      expect(rank(weak)).toBe(63);
    }
  });

  it('draws G again when its rows are not independent', async () => {
    const source = recorder(7);
    let words = 0;
    const game = createPrcChallenge('normal-key', {
      randomBit: () => 1,
      randomBelow: source.randomBelow,
      // The first draw of G has a zero row, so its rank is 63.
      randomWord: () => (words++ < 2 ? 0 : source.randomWord()),
    });
    const value = await game.oracles.challenge(null) as unknown as View;
    expect(rank(value.G)).toBe(64);
    expect(value.G).not.toContain('0000000000000000');
    expect(words % 128).toBe(0);
    expect(words).toBeGreaterThanOrEqual(256);
  });

  it('makes world 0 as G u + z + e with the drawn seed and one-in-twenty noise', async () => {
    for (const mode of ['weak-key', 'normal-key'] as const) {
      for (let seed = 1; seed <= 8; seed++) {
        const source = recorder(seed);
        const game = createPrcChallenge(mode, { randomBit: () => 0, ...source });
        const value = await game.oracles.challenge(null) as unknown as View;
        const words = source.calls.filter((call) => call.kind === 'word').map((call) => call.value);
        const u = (BigInt(words.at(-2)!) << 32n) | BigInt(words.at(-1)!);
        const noise = source.calls.filter((call) => call.upper === 20).map((call) => (call.value === 0 ? 1 : 0));
        expect(noise).toHaveLength(64);
        const expected = value.G.map((row, index) => parity(BigInt(`0x${row}`) & u) ^ value.z[index]! ^ noise[index]!);
        expect(Array.from(value.sample), `${mode} ${seed}`).toEqual(expected);
      }
    }
  });

  it('makes world 1 from fresh random bits, unrelated to G, u or noise', async () => {
    const source = recorder(3);
    const game = createPrcChallenge('weak-key', { randomBit: () => 1, ...source });
    const value = await game.oracles.challenge(null) as unknown as View;
    const bits = source.calls.filter((call) => call.upper === 2).map((call) => call.value);
    expect(bits).toHaveLength(128);
    expect(Array.from(value.z)).toEqual(bits.slice(0, 64));
    expect(Array.from(value.sample)).toEqual(bits.slice(64));
    expect(source.calls.some((call) => call.upper === 20)).toBe(false);
  });

  it('returns only copied public material with the declared widths', async () => {
    const sample = await view('weak-key', 0);
    expect(Object.keys(sample).sort()).toEqual(['G', 'eta', 'mode', 'sample', 'z']);
    expect(sample.mode).toBe('weak-key');
    expect(sample.eta).toBe(0.05);
    expect(sample.G).toHaveLength(64);
    expect(sample.G.every((row) => /^[0-9a-f]{16}$/.test(row))).toBe(true);
    expect(sample.z).toHaveLength(64);
    expect(sample.sample).toHaveLength(64);
    expect([...sample.z, ...sample.sample].every((bit) => bit === 0 || bit === 1)).toBe(true);
  });

  it('uses fresh crypto randomness for every game', async () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    const games = Array.from({ length: 40 }, () => createPrcChallenge('weak-key'));
    expect(spy).toHaveBeenCalled();
    const views = await Promise.all(games.map(async (game) => await game.oracles.challenge(null) as unknown as View));
    expect(new Set(views.map((value) => value.G.join(''))).size).toBe(40);
    expect(new Set(views.map((value) => Buffer.from(value.z).toString('hex'))).size).toBe(40);
    expect(new Set(views.map((value) => Buffer.from(value.sample).toString('hex'))).size).toBe(40);
    const bits = new Set(games.map((game) => (game.finish(0) as { distinguishing: { bit: number } }).distinguishing.bit));
    expect(bits).toEqual(new Set([0, 1])); // fails with chance 2^-39
  });

  it('samples the default hidden world as one fair bit from randomBelow(2)', () => {
    const source = recorder(9);
    const bounds: number[] = [];
    const game = createPrcChallenge('normal-key', {
      randomBelow: (upper) => {
        bounds.push(upper);
        return bounds.length === 1 ? 1 : source.randomBelow(upper);
      },
      randomWord: source.randomWord,
    });
    expect(bounds[0]).toBe(2);
    expect(game.finish(1)).toMatchObject({ won: true, title: 'Correct sample world' });
  });

  it('wins exactly when the answer names the hidden world', async () => {
    for (const bit of [0, 1] as const) {
      for (const guess of [0, 1] as const) {
        const game = createPrcChallenge('weak-key', { randomBit: () => bit, ...recorder(bit + 1) });
        await game.oracles.challenge(null);
        const outcome = await game.finish(guess);
        expect(outcome.won).toBe(guess === bit);
        expect(outcome.distinguishing).toEqual({ bit, guess });
      }
    }
  });

  it('writes the result and the record in plain words', async () => {
    const won = createPrcChallenge('weak-key', { randomBit: () => 1, ...recorder(1) });
    await won.oracles.challenge(null);
    const correct = await won.finish(1);
    expect(correct).toMatchObject({
      won: true,
      title: 'Correct sample world',
      detail: 'You answered 1. The sample was a random string (world 1).',
      record: { mode: 'weak-key', eta: 0.05, rows: 64, columns: 64 },
    });
    expect(correct.queries).toEqual([{
      method: 'challenge',
      input: 'None',
      output: 'mode, eta, the 64 rows of G, the mask z and one 64-bit sample',
    }]);
    const wrong = await createPrcChallenge('weak-key', { randomBit: () => 0, ...recorder(2) }).finish(1);
    expect(wrong).toMatchObject({
      won: false,
      title: 'Incorrect sample world',
      detail: 'You answered 1. The sample was a noisy codeword (world 0).',
    });
  });

  it('allows one challenge(None) call and keeps the first failure', async () => {
    for (const argument of [0, false, [], [null, null], 'None', new Uint8Array(0)]) {
      const game = createPrcChallenge('normal-key', recorder(1));
      const first = await game.oracles.challenge(argument as never).then(() => null, (cause: unknown) => cause as Error);
      expect(first?.message).toBe('Call challenge(None).');
      const second = await game.oracles.challenge(null).catch((cause) => cause as Error);
      expect(second).toBe(first);
      expect(() => game.finish(0)).toThrow('Call challenge(None).');
    }
    const repeated = createPrcChallenge('normal-key', recorder(2));
    await repeated.oracles.challenge(null);
    await expect(repeated.oracles.challenge(null)).rejects.toThrow('This game allows one challenge(None) call.');
    expect(() => repeated.finish(0)).toThrow(/one challenge/);
  });

  it('closes the game after finish', async () => {
    const closed = createPrcChallenge('normal-key', { randomBit: () => 0, ...recorder(4) });
    await closed.oracles.challenge(null);
    closed.finish(0);
    await expect(closed.oracles.challenge(null)).rejects.toThrow(/already closed/);
    expect(() => closed.finish(0)).toThrow(/already closed/);
  });

  it('accepts only the numbers 0 and 1 as an answer', () => {
    const game = createPrcChallenge('normal-key', recorder(5));
    expect(game.parseResult(0)).toBe(0);
    expect(game.parseResult(1)).toBe(1);
    for (const answer of [true, false, -1, 2, '0', null, undefined, 0.5, [1], 1n]) {
      expect(() => game.parseResult(answer)).toThrow(/integer 0 or 1/);
    }
  });

  it('rejects unknown modes and hidden worlds before exposing a view', () => {
    expect(() => createPrcChallenge('other' as 'weak-key', recorder(6))).toThrow(/Unknown PRC Challenge mode/);
    expect(() => createPrcChallenge('weak-key', { randomBit: () => 2 as 0, ...recorder(6) })).toThrow(/hidden world/);
  });
});
