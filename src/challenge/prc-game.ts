import type { StudentGame, StudentQuery, WireValue } from 'crypto-lab-hidden-bit/experiments';
import { getBit, setBit, wordsFor } from '../prc/bits.js';
import { encodeWith } from '../prc/code.js';
import type { PublicKey } from '../prc/keygen.js';

/**
 * The Challenge game: one public generator G, one public mask z, one sample.
 *
 * G is SQUARE here (64 rows, 64 columns) and has full rank before the weak
 * mode copies one row onto another. That is deliberate. With more rows than
 * columns (the earlier 128 x 64 version) a codeword lies in a small subspace,
 * and plain information-set decoding, which never looks for a repeated row,
 * told the two worlds apart in about 90% of games on the page. With a square
 * G of full rank, G u is a uniform 64-bit string, so in normal mode a
 * codeword is exactly a uniform string and no program can beat 1/2. In weak
 * mode the only relation left among the rows is the repeated pair, so the
 * repeated-row comparison (success 0.7025 at eta = 0.05) is the best any
 * program can do. The codeword itself comes from the lab's own encoder,
 * `encodeWith` (G u + z + e).
 */
export const CHALLENGE_N = 64;
export const CHALLENGE_G = 64;
export const CHALLENGE_ETA = 0.05;
const WORDS_PER_ROW = wordsFor(CHALLENGE_G);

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
  return `${(left >>> 0).toString(16).padStart(8, '0')}${(right >>> 0).toString(16).padStart(8, '0')}`;
}

/** Rank over F2 of `rows` 64-bit rows, each stored as two 32-bit words (left, right). */
export function rankF2(words: Uint32Array, rows: number): number {
  const left = Array.from({ length: rows }, (_, row) => words[2 * row]! >>> 0);
  const right = Array.from({ length: rows }, (_, row) => words[2 * row + 1]! >>> 0);
  let rank = 0;
  for (let column = 0; column < 64 && rank < rows; column++) {
    const half = column < 32 ? left : right;
    const mask = 1 << (column & 31);
    let pivot = rank;
    while (pivot < rows && (half[pivot]! & mask) === 0) pivot++;
    if (pivot === rows) continue;
    [left[pivot], left[rank]] = [left[rank]!, left[pivot]!];
    [right[pivot], right[rank]] = [right[rank]!, right[pivot]!];
    for (let row = 0; row < rows; row++) {
      if (row !== rank && (half[row]! & mask) !== 0) {
        left[row] = (left[row]! ^ left[rank]!) >>> 0;
        right[row] = (right[row]! ^ right[rank]!) >>> 0;
      }
    }
    rank++;
  }
  return rank;
}

function freshRows(mode: PrcChallengeMode, word: RandomWord, below: RandomBelow): {
  labels: string[];
  words: Uint32Array;
} {
  let words: Uint32Array;
  do {
    words = new Uint32Array(CHALLENGE_N * WORDS_PER_ROW);
    for (let index = 0; index < words.length; index++) words[index] = word() >>> 0;
  } while (rankF2(words, CHALLENGE_N) !== CHALLENGE_N);
  if (mode === 'weak-key') {
    const first = below(CHALLENGE_N);
    const rawSecond = below(CHALLENGE_N - 1);
    const second = rawSecond >= first ? rawSecond + 1 : rawSecond;
    words[2 * second] = words[2 * first]!;
    words[2 * second + 1] = words[2 * first + 1]!;
  }
  const labels: string[] = [];
  for (let row = 0; row < CHALLENGE_N; row++) labels.push(rowLabel(words[2 * row]!, words[2 * row + 1]!));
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
  const packedZ = new Uint32Array(wordsFor(CHALLENGE_N));
  for (let index = 0; index < CHALLENGE_N; index++) {
    z[index] = below(2);
    if (z[index] === 1) setBit(packedZ, index);
  }
  const sample = new Uint8Array(CHALLENGE_N);
  if (bit === 0) {
    const seed = Uint32Array.of(word() >>> 0, word() >>> 0);
    const noise = new Uint32Array(wordsFor(CHALLENGE_N));
    for (let index = 0; index < CHALLENGE_N; index++) {
      if (below(20) === 0) setBit(noise, index);
    }
    const key: PublicKey = { n: CHALLENGE_N, g: CHALLENGE_G, G: words, wordsPerRow: WORDS_PER_ROW, z: packedZ };
    const codeword = encodeWith(key, seed, noise);
    for (let index = 0; index < CHALLENGE_N; index++) sample[index] = getBit(codeword, index);
  } else {
    for (let index = 0; index < CHALLENGE_N; index++) sample[index] = below(2);
  }
  return { mode, eta: CHALLENGE_ETA, G: labels, z, sample };
}

function readGuess(raw: unknown): 0 | 1 {
  if (raw === 0 || raw === 1) return raw;
  throw new TypeError('adversary(oracle) must return the integer 0 or 1.');
}

const WORLD_NAMES = ['a noisy codeword (world 0)', 'a random string (world 1)'] as const;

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
          input: 'None',
          output: `mode, eta, the ${CHALLENGE_N} rows of G, the mask z and one ${CHALLENGE_N}-bit sample`,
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
        detail: `You answered ${guess}. The sample was ${WORLD_NAMES[bit]}.`,
        queries: transcript.map((entry) => ({ ...entry })),
        distinguishing: { bit, guess },
        record: { mode, eta: CHALLENGE_ETA, rows: CHALLENGE_N, columns: CHALLENGE_G },
      };
    },
    dispose: () => { closed = true; },
  };
}
