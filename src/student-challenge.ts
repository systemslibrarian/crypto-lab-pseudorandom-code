import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';
import { createPrcChallenge, type PrcChallengeMode } from './challenge/prc-game';
import { withReading } from './reading';

export const PYTHON_STARTER = `def adversary(oracle) -> int:
    view = oracle.challenge(None)
    # TODO: use only the public G rows, z mask, and sample bits.
    _ = view["G"], view["z"], view["sample"]
    return 0
`;

export const NORMAL_BASELINE = `def adversary(oracle) -> int:
    oracle.challenge(None)
    return 0
`;

export const REPEATED_ROW_SOLUTION = `def adversary(oracle) -> int:
    view = oracle.challenge(None)
    seen = {}
    for index, row in enumerate(view["G"]):
        if row in seen:
            first = seen[row]
            left = view["sample"][first] ^ view["z"][first]
            right = view["sample"][index] ^ view["z"][index]
            return 0 if left == right else 1
        seen[row] = index
    return 0
`;

const pythonApiHint =
  'def adversary(oracle) -> int returns exactly 0 or 1. oracle.challenge(None) may be called once and returns mode, eta, 128 public G rows as 16-character hexadecimal strings, and z and sample as 128 one-bit bytes.';

function exercise(mode: PrcChallengeMode): StudentExercise<0 | 1> {
  const weak = mode === 'weak-key';
  return {
    id: mode,
    label: weak ? 'Weak key with one repeated row' : 'Normal key with no repeated rows',
    description: weak
      ? 'Distinguish one noisy codeword from one uniform string using a repeated public generator row.'
      : 'Run the same named program when the conditioned public key contains no repeated row.',
    inputHint: 'Every independent trial samples a fresh public key, fair hidden world, mask, codeword seed, and noise.',
    apiHint: 'async function attack(oracle) returns 0 or 1. await oracle.challenge(null) returns only copied public key material and one sample.',
    metric: {
      kind: 'distinguishing',
      explanation: 'Success is the fraction of correct world guesses. Signed advantage is twice that rate minus one, with the Wilson success interval transformed to the same scale.',
    },
    card: withReading('challenge', {
      construction: weak ? 'LDPC-PRC public key conditioned on one repeated row' : 'Public generator conditioned on no repeated rows',
      game: 'A fair hidden bit selects a noisy codeword (world 0) or a uniformly random 128-bit string (world 1).',
      budget: 'One immutable challenge(None) call per game. Invalid calls, wrong return types, exceptions and timeouts fail closed.',
      predict: weak
        ? 'At eta 0.05, one repeated pair gives exact success 0.7025 and signed advantage 0.405 for the equality classifier.'
        : 'The named repeated-row program finds no pair and becomes a constant-bit negative control: exact success 0.5 and signed advantage 0.',
    }),
    starter: 'async function attack(oracle) {\n  await oracle.challenge(null);\n  return 0;\n}',
    python: { starter: PYTHON_STARTER, apiHint: pythonApiHint },
    worked: {
      source: 'async function attack(oracle) {\n  await oracle.challenge(null);\n  return 0;\n}',
      pythonSource: weak ? REPEATED_ROW_SOLUTION : NORMAL_BASELINE,
      title: weak ? 'Compare the masked bits at the repeated public row' : 'Use the fair-bit baseline',
      prediction: weak ? 'Success 0.7025; signed advantage 0.405.' : 'Success 0.5; signed advantage 0.',
      explanation: weak
        ? 'The repeated G rows force the unmasked codeword bits to agree except when exactly one Bernoulli noise bit flips. A uniform sample agrees only half the time.'
        : 'This conditioned key has no repeated row for the named program to test, so its fallback constant guess is correct exactly half the time.',
    },
    createGame: () => createPrcChallenge(mode),
  };
}

export const prcExercises: readonly StudentExercise<0 | 1>[] = [exercise('weak-key'), exercise('normal-key')];

export function mountPrcChallenge(panel: HTMLElement): void {
  mountStudentWorkspace(panel, {
    exercises: prcExercises,
    kind: 'Distinguish',
    level: 'Advanced',
    goal: 'Write a Python distinguisher and measure the public repeated-row signal against a uniform sample.',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    intro: 'You receive one public generator and one bit string, then decide whether the string came from the codeword process or uniform noise. First use a key deliberately conditioned to contain one repeated row. Then run the same idea on a conditioned key with no repeated row to see exactly which public structure carries the signal.',
    rules: 'Each independent game samples a fair hidden world and fresh public material. Call challenge once with None, inspect only public G, z, eta, and sample, and return integer 0 for codeword or 1 for uniform. No secret parity matrix or hidden bit crosses the oracle bridge.',
    worlds: [
      { label: 'world 0', title: 'Noisy PRC codeword', description: 'The public generator, fresh seed, mask and exact Bernoulli noise produce the sample.' },
      { label: 'world 1', title: 'Uniform string', description: 'The sample is an independent uniformly random bit vector of the same length.' },
    ],
    runtimeHint: 'Python runs in a dedicated worker with an external deadline. A timeout terminates that worker; a later Run starts clean.',
    traceHint: 'The transcript records only that copied public material was returned. It never exports the hidden world or codeword seed.',
    languages: ['python'],
    defaultTrials: 100,
    maxTrials: 200,
    pythonKit: { href: 'pseudorandom-code-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'pseudorandom-code-distinguishing-experiment.json',
  });
}
