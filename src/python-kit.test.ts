import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PYTHON_STARTER, REPEATED_ROW_SOLUTION } from './student-challenge';
import { CHALLENGE_ETA, CHALLENGE_G, CHALLENGE_N } from './challenge/prc-game';

const kit = resolve('python');
const read = (path: string): string => readFileSync(resolve(kit, path), 'utf8');

// The kit needs Python 3.10 or newer and nothing else. Without it the last test is skipped.
const python = spawnSync('python3', ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'], { encoding: 'utf8' });
const pythonReady = !python.error && python.status === 0;

describe('take-home Python kit', () => {
  it('ships the same starter and worked program as the page', () => {
    expect(read('starters/adversary.py')).toBe(PYTHON_STARTER);
    expect(read('solutions/repeated_row.py')).toBe(REPEATED_ROW_SOLUTION);
  });

  it('plays the same game with the same words as the page', () => {
    const game = read('labkit/game.py');
    const page = readFileSync(resolve('src/challenge/prc-game.ts'), 'utf8');
    expect(game).toContain(`N = ${CHALLENGE_N} `);
    expect(game).toContain(`G_COLUMNS = ${CHALLENGE_G} `);
    expect(game).toContain(`ETA = ${CHALLENGE_ETA} `);
    for (const words of [
      'Unknown PRC Challenge mode.',
      'The hidden world must be 0 or 1.',
      'Call challenge(None).',
      'This game allows one challenge(None) call.',
      'This game is already closed.',
      'adversary(oracle) must return the integer 0 or 1.',
      'Correct sample world',
      'Incorrect sample world',
      'a noisy codeword (world 0)',
      'a random string (world 1)',
    ]) {
      expect(game, words).toContain(words);
      expect(page, words).toContain(words);
    }
  });

  it('uses the helper file that the page loads', () => {
    const page = readFileSync(resolve('node_modules/crypto-lab-hidden-bit/python/labkit/helpers.py'), 'utf8');
    expect(read('labkit/helpers.py')).toBe(page);
  });

  it.skipIf(!pythonReady)('passes its own tests (python -m unittest)', () => {
    const run = spawnSync('python3', ['-m', 'unittest', 'discover', '-s', 'tests'], {
      cwd: kit, encoding: 'utf8', timeout: 240_000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    console.log(`python kit:\n${run.stderr.trim().split('\n').slice(-3).join('\n')}`);
    expect(run.status, run.stderr.slice(-3000)).toBe(0);
  }, 300_000);
});
