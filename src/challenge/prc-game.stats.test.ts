import { describe, expect, it } from 'vitest';
import { createPrcChallenge, type PrcChallengeMode } from './prc-game';

/**
 * Long measurements on fresh crypto-random games. No deliberate mistake owns this file, so
 * each mistake runs only the short contract suite. Every bound is at least 4 standard
 * deviations wide.
 */

type View = { G: string[]; z: Uint8Array; sample: Uint8Array };
type Program = (view: View) => 0 | 1;

/** The worked Python program, line for line. */
const repeatedRow: Program = (view) => {
  const seen = new Map<string, number>();
  for (let j = 0; j < view.G.length; j++) {
    const i = seen.get(view.G[j]!);
    if (i !== undefined) {
      const a = view.sample[i]! ^ view.z[i]!;
      const b = view.sample[j]! ^ view.z[j]!;
      return a === b ? 0 : 1;
    }
    seen.set(view.G[j]!, j);
  }
  return 0;
};

/** The same comparison with the key idea removed: rows 0 and 1 instead of the repeated pair. */
const noIdea: Program = (view) => ((view.sample[0]! ^ view.z[0]!) === (view.sample[1]! ^ view.z[1]!) ? 0 : 1);

async function successRate(program: Program, mode: PrcChallengeMode, games: number): Promise<number> {
  let wins = 0;
  for (let game = 0; game < games; game++) {
    const challenge = createPrcChallenge(mode);
    const view = await challenge.oracles.challenge(null) as unknown as View;
    if ((await challenge.finish(program(view))).won) wins++;
  }
  return wins / games;
}

describe('Pseudorandom Code Challenge results', () => {
  it('the repeated-row program reaches 0.7025 on the weak key', async () => {
    expect(Math.abs(await successRate(repeatedRow, 'weak-key', 2000) - 0.7025)).toBeLessThan(0.045);
  });

  it('the same program stays at 0.5 on the normal key', async () => {
    expect(Math.abs(await successRate(repeatedRow, 'normal-key', 1000) - 0.5)).toBeLessThan(0.065);
  });

  it('comparing two rows that are not the repeated pair stays at 0.5', async () => {
    expect(Math.abs(await successRate(noIdea, 'weak-key', 1000) - 0.5)).toBeLessThan(0.065);
  });
});
