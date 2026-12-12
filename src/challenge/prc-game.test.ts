import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createPrcChallenge, repeatedPair } from './prc-game';
import fixtures from '../../python/fixtures/vectors.json';

function deterministicBelow(): (upper: number) => number {
  let value = 0;
  return (upper) => (value++ * 17 + 3) % upper;
}

function deterministicWord(): () => number {
  let value = 1;
  return () => Math.imul(value++, 0x9e3779b1) >>> 0;
}

async function view(mode: 'weak-key' | 'normal-key', bit: 0 | 1) {
  const game = createPrcChallenge(mode, {
    randomBit: () => bit,
    randomBelow: deterministicBelow(),
    randomWord: deterministicWord(),
  });
  return await game.oracles.challenge(null) as unknown as {
    mode: string;
    eta: number;
    G: string[];
    z: Uint8Array;
    sample: Uint8Array;
  };
}

describe('Pseudorandom Code Challenge contract', () => {
  it('reproduces the shared browser and native-Python fixtures', async () => {
    for (const fixture of fixtures) {
      let state = fixture.seed >>> 0;
      const next = (): number => {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        return state;
      };
      const game = createPrcChallenge(fixture.mode as 'weak-key' | 'normal-key', {
        randomBit: () => fixture.bit as 0 | 1,
        randomWord: next,
        randomBelow: (upper) => next() % upper,
      });
      const value = await game.oracles.challenge(null) as unknown as {
        G: string[];
        z: Uint8Array;
        sample: Uint8Array;
      };
      expect({
        row_sha256: createHash('sha256').update(value.G.join(''), 'ascii').digest('hex'),
        z_hex: Buffer.from(value.z).toString('hex'),
        sample_hex: Buffer.from(value.sample).toString('hex'),
        pair: repeatedPair(value.G),
      }, fixture.name).toEqual(fixture.expected);
    }
  });

  it('conditions weak mode on one public repeated row and normal mode on none', async () => {
    expect(repeatedPair((await view('weak-key', 0)).G)).not.toBeNull();
    expect(repeatedPair((await view('normal-key', 0)).G)).toBeNull();
  });

  it('rejects a sampled row collision before constructing a normal key', async () => {
    const prefix = [1, 2, 1, 2];
    let next = 3;
    const game = createPrcChallenge('normal-key', {
      randomBit: () => 0,
      randomBelow: deterministicBelow(),
      randomWord: () => prefix.shift() ?? next++,
    });
    const sample = await game.oracles.challenge(null) as unknown as { G: string[] };
    expect(repeatedPair(sample.G)).toBeNull();
  });

  it('returns only copied public material with the declared widths', async () => {
    const sample = await view('weak-key', 0);
    expect(Object.keys(sample).sort()).toEqual(['G', 'eta', 'mode', 'sample', 'z']);
    expect(sample.G).toHaveLength(128);
    expect(sample.G.every((row) => /^[0-9a-f]{16}$/.test(row))).toBe(true);
    expect(sample.z).toHaveLength(128);
    expect(sample.sample).toHaveLength(128);
  });

  it('uses fresh sampled material for independent games', async () => {
    const first = await view('weak-key', 0);
    const secondGame = createPrcChallenge('weak-key', { randomBit: () => 0 });
    const second = await secondGame.oracles.challenge(null) as unknown as { G: string[]; sample: Uint8Array };
    expect(second.G).not.toEqual(first.G);
    expect(Array.from(second.sample)).not.toEqual(Array.from(first.sample));
  });

  it('validates query budget and return type fail-closed', async () => {
    const malformed = createPrcChallenge('normal-key');
    await expect(malformed.oracles.challenge(0)).rejects.toThrow(/challenge\(None\)/);
    await expect(malformed.oracles.challenge(null)).rejects.toThrow(/challenge\(None\)/);
    const repeated = createPrcChallenge('normal-key');
    await repeated.oracles.challenge(null);
    await expect(repeated.oracles.challenge(null)).rejects.toThrow(/one challenge/);
    for (const answer of [true, false, -1, 2, '0', null]) {
      expect(() => createPrcChallenge('normal-key').parseResult(answer)).toThrow(/integer 0 or 1/);
    }
  });

  it('rejects unknown modes and hidden worlds before exposing a view', () => {
    expect(() => createPrcChallenge('other' as 'weak-key')).toThrow(/Unknown PRC Challenge mode/);
    expect(() => createPrcChallenge('weak-key', { randomBit: () => 2 as 0 })).toThrow(/hidden world/);
  });

  it('keeps oracle failure sticky and closes the capability after finish', async () => {
    const failed = createPrcChallenge('normal-key');
    const first = await failed.oracles.challenge(0).catch((cause) => cause as Error);
    const second = await failed.oracles.challenge(null).catch((cause) => cause as Error);
    expect(second).toBe(first);

    const closed = createPrcChallenge('normal-key', { randomBit: () => 0 });
    await closed.oracles.challenge(null);
    closed.finish(0);
    await expect(closed.oracles.challenge(null)).rejects.toThrow(/already closed/);
  });

  it('samples the default hidden world as one fair bit from randomBelow(2)', () => {
    const bounds: number[] = [];
    const game = createPrcChallenge('normal-key', {
      randomBelow: (upper) => {
        bounds.push(upper);
        return bounds.length === 1 ? 1 : 0;
      },
      randomWord: deterministicWord(),
    });
    expect(bounds[0]).toBe(2);
    expect(game.finish(1)).toMatchObject({ won: true, title: 'Correct sample world' });
  });

  it('checker and rendered title agree for correct and incorrect answers', async () => {
    const correct = await createPrcChallenge('weak-key', { randomBit: () => 1 }).finish(1);
    expect(correct).toMatchObject({ won: true, title: 'Correct sample world' });
    const wrong = await createPrcChallenge('weak-key', { randomBit: () => 0 }).finish(1);
    expect(wrong).toMatchObject({ won: false, title: 'Incorrect sample world' });
  });
});
