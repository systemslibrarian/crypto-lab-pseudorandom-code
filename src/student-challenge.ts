import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';
import { CHALLENGE_N, createPrcChallenge, type PrcChallengeMode } from './challenge/prc-game';
import { withReading } from './reading';

export const PYTHON_STARTER = `def adversary(oracle) -> int:
    # One call per game. view is a dict:
    #   view["G"]       64 rows of G, each 16 hex digits
    #   view["z"]       the mask z: 64 bytes, each 0 or 1
    #   view["sample"]  the sample x: 64 bytes, each 0 or 1
    #   view["mode"], view["eta"]  exercise name, 0.05
    view = oracle.challenge(None)
    print(view["G"][:2], view["sample"][:8])
    # TODO: return 0 if you think x is a noisy codeword,
    #       or 1 if you think x is a random string.
    return 0
`;

export const REPEATED_ROW_SOLUTION = `def adversary(oracle) -> int:
    view = oracle.challenge(None)
    seen = {}
    for j, row in enumerate(view["G"]):
        if row in seen:
            i = seen[row]
            # Rows i and j of G are equal, so bits i and j
            # of G.u are equal. Remove the mask z: then the
            # two bits differ only if noise flipped one.
            a = view["sample"][i] ^ view["z"][i]
            b = view["sample"][j] ^ view["z"][j]
            return 0 if a == b else 1  # equal: codeword
        seen[row] = j
    return 0  # no repeated row: nothing to test
`;

const pythonApiHint =
  'def adversary(oracle) -> int must return 0 or 1. Call oracle.challenge(None) once. It returns a dict: "G" is a list of 64 rows, each a 16-digit hex string; "z" and "sample" are 64 bytes, each 0 or 1; "mode" is the exercise name and "eta" is 0.05.';

function exercise(mode: PrcChallengeMode): StudentExercise<0 | 1> {
  const weak = mode === 'weak-key';
  return {
    id: mode,
    label: weak ? 'Weak key: one repeated row' : 'Normal key: no repeated row',
    description: weak
      ? 'Two rows of G are equal. Use them to tell a noisy codeword from a random string.'
      : 'No two rows of G are equal. Run your program from the first exercise on this key.',
    inputHint: 'Every game makes a new G, a new mask z and a new hidden world, and in world 0 a new seed u and new noise e.',
    apiHint: 'async function attack(oracle) returns 0 or 1. await oracle.challenge(null) returns G, z, sample, mode and eta.',
    metric: {
      kind: 'distinguishing',
      explanation: 'Success rate is the share of games in which your answer names the right world. Signed advantage is 2 × success rate − 1: 0 means no better than tossing a coin, 1 means always right.',
    },
    card: withReading('challenge', {
      construction: weak
        ? `G has ${CHALLENGE_N} rows and ${CHALLENGE_N} columns. At first its rows are linearly independent: no row is a sum of other rows. Then one row is copied onto another, so exactly two rows are equal.`
        : `G has ${CHALLENGE_N} rows and ${CHALLENGE_N} columns, and its rows are linearly independent: no row equals another, and no row is a sum of other rows.`,
      game: `A hidden fair coin picks the world. World 0: the sample is x = G·u ⊕ z ⊕ e, with a random seed u and noise e that flips each bit with probability η (eta) = 0.05. World 1: the sample is ${CHALLENGE_N} random bits.`,
      budget: 'One call to oracle.challenge(None) per game. A second call, an argument other than None, an answer other than 0 or 1, an error or more than 4 seconds stops the run.',
      predict: weak
        ? 'Rows i and j of G are equal. How often are bits i and j of x ⊕ z equal in world 0, and how often in world 1? What success rate do you get if you answer 0 when they are equal?'
        : 'Here G·u is a uniformly random string, because the rows of G are independent. What success rate can any program reach on this key?',
    }),
    starter: 'async function attack(oracle) {\n  await oracle.challenge(null);\n  return 0;\n}',
    python: { starter: PYTHON_STARTER, apiHint: pythonApiHint },
    worked: {
      source: 'async function attack(oracle) {\n  await oracle.challenge(null);\n  return 0;\n}',
      pythonSource: REPEATED_ROW_SOLUTION,
      title: weak ? 'Compare the two bits at the repeated row' : 'The same program on a key with no repeated row',
      prediction: weak ? 'Success rate 0.7025; signed advantage 0.405.' : 'Success rate 0.5; signed advantage 0.',
      explanation: weak
        ? 'Rows i and j of G are equal, so bits i and j of G·u are always equal. After you remove the mask z, the two bits differ only when the noise flips exactly one of them, which happens with probability 2 × 0.05 × 0.95 = 0.095. So they are equal in 90.5% of codewords and in 50% of random strings, and the success rate is (0.905 + 0.5) / 2 = 0.7025. No program can do better in this game: apart from the repeated row, the rows of G are independent, so the other bits of a codeword are uniformly random. On the normal key, which has no repeated row, the same program gets 0.5.'
        : 'The rows of G are independent, so G·u is a uniformly random 64-bit string, and a codeword x = G·u ⊕ z ⊕ e looks exactly like a random string. The program finds no repeated row and always answers 0, which is right in half of the games. No program can do better on this key. This holds only for the square G of this game: the lab\'s real keys have thousands of rows and 64 columns, and tab 5 explains why a real key with no repeated row is still not shown to be safe.',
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
    goal: 'Write a Python program that tells a noisy codeword from a random string by using a repeated row of the public matrix G.',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    intro: 'Each game gives you the public matrix G, the public mask z and one 64-bit sample. The sample is either a noisy codeword made with G or 64 random bits. In the first exercise two rows of G are equal, as in the weak keys of tab 5. In the second exercise no two rows are equal, and you measure what the same program does there.',
    rules: 'A hidden fair coin picks the world in each game. Call oracle.challenge(None) once: it returns a dict with the keys "G", "z", "sample", "mode" and "eta". Return 0 if you think the sample is a noisy codeword, or 1 if you think it is a random string. The seed, the noise and the hidden world never reach your program.',
    worlds: [
      { label: 'world 0', title: 'Noisy codeword', description: 'x = G·u ⊕ z ⊕ e, with a random seed u, the mask z and noise e that flips each bit with probability 0.05.' },
      { label: 'world 1', title: 'Random string', description: 'x is 64 random bits, made without G or z.' },
    ],
    runtimeHint: 'Your program runs in a separate Python worker. Each game may take at most 4 seconds; then the worker is stopped, and the next Run starts a new one.',
    traceHint: 'The record of the last game shows your call and, after the game, which world it was. It never shows the seed u or the noise e.',
    classroom: {
      steps: [
        'Before you run anything: if rows i and j of G are equal, how often are bits i and j of x ⊕ z equal in world 0, and in world 1?',
        'Run the starter on the weak key and check that it stays near a success rate of 50%.',
        'Write the repeated-row test, run 200 games, and compare the success rate with your prediction.',
        'Run the same program on the normal key and explain why it drops to 50%.',
      ],
      handIn: 'Hand in your program, your two predictions, and the two measured success rates with their intervals.',
    },
    languages: ['python'],
    defaultTrials: 100,
    maxTrials: 200,
    pythonKit: { href: 'pseudorandom-code-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'pseudorandom-code-distinguishing-experiment.json',
  });
}
