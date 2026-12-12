import type { StudentGame, StudentQuery, WireValue } from 'crypto-lab-hidden-bit/experiments';

export const CHALLENGE_N = 128;
export const CHALLENGE_G = 64;
export const CHALLENGE_ETA = 0.05;

export type PrcChallengeMode = 'weak-key' | 'normal-key';

export interface PrcChallengeView {
  readonly mode: PrcChallengeMode;
  readonly eta: number;
  readonly G: readonly string[];
  readonly z: Uint8Array;
  readonly sample: Uint8Array;
}

type RandomBelow = (upper: number) => number;
type RandomWord = () => number;

function defaultWord(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

function defaultBelow(upper: number): number {
  if (!Number.isSafeInteger(upper) || upper < 1 || upper > 0x1_0000_0000) {
    throw new RangeError('randomBelow needs an integer upper bound from 1 through 2^32.');
  }
  const limit = Math.floor(0x1_0000_0000 / upper) * upper;
  for (;;) {
    const value = defaultWord();
    if (value < limit) return value % upper;
  }
}

function rowLabel(left: number, right: number): string {
  return `${left.toString(16).padStart(8, '0')}${right.toString(16).padStart(8, '0')}`;
}

function parity32(value: number): 0 | 1 {
  let word = value >>> 0;
  word ^= word >>> 16;
  word ^= word >>> 8;
  word ^= word >>> 4;
  return ((0x6996 >>> (word & 0xf)) & 1) as 0 | 1;
}

function freshRows(mode: PrcChallengeMode, word: RandomWord, below: RandomBelow): {
  labels: string[];
  words: Uint32Array;
} {
  const labels: string[] = [];
  const words = new Uint32Array(CHALLENGE_N * 2);
  const seen = new Set<string>();
  for (let row = 0; row < CHALLENGE_N; row++) {
    for (;;) {
      const left = word() >>> 0;
      const right = word() >>> 0;
      const label = rowLabel(left, right);
      if (seen.has(label)) continue;
      seen.add(label);
      labels.push(label);
      words[2 * row] = left;
      words[2 * row + 1] = right;
      break;
    }
  }
  if (mode === 'weak-key') {
    const first = below(CHALLENGE_N);
    const rawSecond = below(CHALLENGE_N - 1);
    const second = rawSecond >= first ? rawSecond + 1 : rawSecond;
    labels[second] = labels[first]!;
    words[2 * second] = words[2 * first]!;
    words[2 * second + 1] = words[2 * first + 1]!;
  }
  return { labels, words };
}

export function repeatedPair(rows: readonly string[]): readonly [number, number] | null {
  const seen = new Map<string, number>();
  for (let index = 0; index < rows.length; index++) {
    const prior = seen.get(rows[index]!);
    if (prior !== undefined) return [prior, index];
    seen.set(rows[index]!, index);
  }
  return null;
}

function freshView(
  mode: PrcChallengeMode,
  bit: 0 | 1,
  word: RandomWord,
  below: RandomBelow,
): PrcChallengeView {
  if (mode !== 'weak-key' && mode !== 'normal-key') throw new TypeError('Unknown PRC Challenge mode.');
  if (bit !== 0 && bit !== 1) throw new TypeError('The hidden world must be 0 or 1.');
  const { labels, words } = freshRows(mode, word, below);
  const z = new Uint8Array(CHALLENGE_N);
  for (let index = 0; index < CHALLENGE_N; index++) z[index] = below(2);
  const sample = new Uint8Array(CHALLENGE_N);
  if (bit === 0) {
    const seedLeft = word() >>> 0;
    const seedRight = word() >>> 0;
    for (let index = 0; index < CHALLENGE_N; index++) {
      const encoded = parity32(words[2 * index]! & seedLeft) ^ parity32(words[2 * index + 1]! & seedRight);
      const noise = below(20) === 0 ? 1 : 0;
      sample[index] = encoded ^ z[index]! ^ noise;
    }
  } else {
    for (let index = 0; index < CHALLENGE_N; index++) sample[index] = below(2);
  }
  return { mode, eta: CHALLENGE_ETA, G: labels, z, sample };
}

function readGuess(raw: unknown): 0 | 1 {
  if (raw === 0 || raw === 1) return raw;
  throw new TypeError('adversary(oracle) must return the integer 0 or 1.');
}

export function createPrcChallenge(
  mode: PrcChallengeMode,
  options: {
    readonly randomBit?: () => 0 | 1;
    readonly randomWord?: RandomWord;
    readonly randomBelow?: RandomBelow;
  } = {},
): StudentGame<0 | 1> {
  const below = options.randomBelow ?? defaultBelow;
  const bit = (options.randomBit ?? (() => below(2) as 0 | 1))();
  const view = freshView(mode, bit, options.randomWord ?? defaultWord, below);
  const transcript: StudentQuery[] = [];
  let queried = false;
  let closed = false;
  let failure: Error | undefined;

  const fail = (cause: unknown): never => {
    failure ??= cause instanceof Error ? cause : new Error('The oracle failed.');
    throw failure;
  };
  const checkOpen = (): void => {
    if (failure) throw failure;
    if (closed) throw new Error('This game is already closed.');
  };

  return {
    oracles: Object.freeze({
      challenge: async (argument: unknown) => {
        checkOpen();
        if (argument !== null) return fail(new TypeError('Call challenge(None).'));
        if (queried) return fail(new Error('This game allows one challenge(None) call.'));
        queried = true;
        transcript.push({
          method: 'challenge',
          input: 'no input',
          output: 'mode, eta, copied public G rows and mask z, and one 128-bit sample',
        });
        return structuredClone(view) as unknown as WireValue;
      },
    }),
    parseResult: readGuess,
    finish: (answer: 0 | 1) => {
      checkOpen();
      const guess = readGuess(answer);
      closed = true;
      return {
        won: guess === bit,
        title: guess === bit ? 'Correct sample world' : 'Incorrect sample world',
        detail: `Your guess was ${guess}; the hidden sample world was ${bit}.`,
        queries: transcript.map((entry) => ({ ...entry })),
        distinguishing: { bit, guess },
        record: { mode, eta: CHALLENGE_ETA, rows: CHALLENGE_N },
      };
    },
    dispose: () => { closed = true; },
  };
}
