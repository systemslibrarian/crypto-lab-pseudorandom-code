import { expect, test, type Page } from '@playwright/test';
import { scan } from './gate';
import { assertThisLab } from './identity';

// The page's worked program (src/student-challenge.ts), copied here as a student would paste it.
const REPEATED_ROW_SOLUTION = `def adversary(oracle) -> int:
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

// Generic decoding (information-set decoding), which never looks for a repeated row. On the
// earlier 128 x 64 game it won 89 and 94 of 100 games on this page. With the square G of full
// rank every sample decodes, so it answers 0 every time and stays at chance.
const GENERIC_DECODER = `import random

def adversary(oracle) -> int:
    view = oracle.challenge(None)
    rows = [int(row, 16) for row in view["G"]]
    y = [s ^ z for s, z in zip(view["sample"], view["z"])]
    aug = [(rows[i] << 1) | y[i] for i in range(len(rows))]
    order = list(range(len(rows)))
    for _ in range(200):
        random.shuffle(order)
        basis = {}
        for i in order:
            v = aug[i]
            for p, b in basis.items():
                if (v >> (p + 1)) & 1:
                    v ^= b
            if v >> 1 == 0:
                continue
            p = (v >> 1).bit_length() - 1
            for q in list(basis):
                if (basis[q] >> (p + 1)) & 1:
                    basis[q] ^= v
            basis[p] = v
        s = sum(1 << p for p, b in basis.items() if b & 1)
        weight = sum((bin(rows[i] & s).count("1") & 1) ^ y[i] for i in range(len(rows)))
        if weight <= 12:
            return 0
    return 1
`;

async function enter(page: Page): Promise<void> {
  await assertThisLab(page, '#challenge');
  await expect(page.locator('#student-code')).toBeVisible();
}

async function select(page: Page, id: 'weak-key' | 'normal-key'): Promise<void> {
  await page.locator('#student-exercise').selectOption(id);
  await expect(page.locator('#student-exercise')).toHaveValue(id);
}

async function runBatch(page: Page, trials: number): Promise<number> {
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
  await expect(page.locator('#student-completed')).toHaveText(String(trials));
  return Number(await page.locator('#student-wins').textContent());
}

test.describe.serial('shared Python Challenge', () => {
  test.describe.configure({ timeout: 240_000 });

  test('uses the standard entry, anchors, control order and immutable runtime pins', async ({ page }) => {
    const pythonRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/pyodide/')) pythonRequests.push(request.url());
    });
    await assertThisLab(page, '.');
    const callout = page.locator('.challenge-callout');
    await expect(callout).toHaveText('🎯 Challenge — write your own attack in Python and measure it →');
    await expect(page.locator('.cl-hero + .challenge-callout')).toHaveCount(1);
    await callout.locator('a').click();
    await expect(page).toHaveURL(/#challenge$/);
    for (const anchor of ['student-adversary', 'attack-challenge', 'challenge']) {
      await page.goto(`#${anchor}`);
      await expect(page).toHaveURL(/#challenge$/);
      await expect(page.locator('#student-code')).toBeVisible();
    }
    await expect(page.locator('#challenge h2')).toHaveText('Challenge');
    await expect(page.locator('.challenge-kind')).toHaveText('Distinguish');
    await expect(page.locator('.challenge-level')).toHaveText('Advanced');
    await expect(page.locator('#challenge')).toHaveAttribute('data-runner-release', '2026.12.10.1');
    await expect(page.locator('#challenge')).toHaveAttribute('data-pyodide-version', '314.0.8');
    await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
    await expect(page.locator('#student-code')).toHaveValue(/^def adversary\(oracle\) -> int:/);
    expect(
      await page.locator('[data-challenge-part]').evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLElement).dataset.challengePart),
      ),
    ).toEqual(['title', 'goal', 'intro', 'reference', 'editor', 'execution', 'results', 'solution', 'share', 'kit']);
    await expect(page.locator('#student-python-kit a')).toHaveAttribute('href', 'pseudorandom-code-python-kit.zip');
    expect(pythonRequests).toEqual([]);
  });

  test('repeated-row attack matches its advantage and the same program stays at chance on the normal key', async ({ page }) => {
    await enter(page);
    await select(page, 'weak-key');
    await page.locator('#student-code').fill(REPEATED_ROW_SOLUTION);
    // 200 games at success 0.7025: mean 140.5, standard deviation 6.5.
    const weakWins = await runBatch(page, 200);
    expect(weakWins).toBeGreaterThanOrEqual(115);
    expect(weakWins).toBeLessThanOrEqual(166);

    // The control: the same program on keys with no repeated row. Mean 100, deviation 7.1;
    // the bounds of the first version of this test (3.5 deviations).
    await select(page, 'normal-key');
    await page.locator('#student-code').fill(REPEATED_ROW_SOLUTION);
    const normalWins = await runBatch(page, 200);
    expect(normalWins).toBeGreaterThanOrEqual(75);
    expect(normalWins).toBeLessThanOrEqual(125);
  });

  test('generic decoding without the repeated row stays at chance on both keys', async ({ page }) => {
    await enter(page);
    await page.locator('#student-code').fill(GENERIC_DECODER);
    for (const id of ['normal-key', 'weak-key'] as const) {
      await select(page, id);
      // 40 games at success 0.5: mean 20, standard deviation 3.2. The old game gave about 37.
      const wins = await runBatch(page, 40);
      expect(wins, id).toBeGreaterThanOrEqual(8);
      expect(wins, id).toBeLessThanOrEqual(32);
    }
  });

  test('True and False count as 1 and 0, as in the Python kit', async ({ page }) => {
    await enter(page);
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    oracle.challenge(None)\n    return True\n');
    await runBatch(page, 10);
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete');
  });

  test('edits retire results, no-op events preserve them, reruns are fresh, and duplicate runs are ignored', async ({ page }) => {
    await enter(page);
    await page.locator('#student-code').fill(REPEATED_ROW_SOLUTION);
    await page.locator('#student-trials').fill('10');
    await page.locator('#student-run').click();
    await page.locator('#student-run').dispatchEvent('click');
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
    const first = await page.locator('#student-state').getAttribute('data-run-id');
    await expect(page.locator('#student-batches-attempted')).toHaveText('1');
    await page.locator('#student-code').dispatchEvent('input');
    await page.locator('#student-trials').dispatchEvent('input');
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete');
    await expect(page.locator('#student-state')).toHaveAttribute('data-run-id', first!);
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 180_000 });
    const second = await page.locator('#student-state').getAttribute('data-run-id');
    expect(second).not.toBe(first);
    await expect(page.locator('#student-batches-attempted')).toHaveText('2');
    await page.locator('#student-code').fill(GENERIC_DECODER);
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
    await expect(page.locator('#student-state')).toContainText('Run again');
  });

  test('wrong return, invalid oracle call, exception and timeout fail closed, then recover', async ({ page }) => {
    await enter(page);
    for (const [source, message] of [
      ['def adversary(oracle) -> int:\n    return 2\n', 'must return the number 0 or 1'],
      ['def adversary(oracle) -> int:\n    oracle.challenge(0)\n    return 0\n', 'challenge(None)'],
      ['def adversary(oracle) -> int:\n    oracle.challenge(None)\n    oracle.challenge(None)\n    return 0\n', 'one challenge'],
      ['def adversary(oracle) -> int:\n    oracle.challenge()\n    return 0\n', 'Call challenge(None).'],
      ['def adversary(oracle) -> int:\n    try:\n        oracle.challenge(0)\n    except Exception:\n        pass\n    oracle.challenge(None)\n    return 0\n', 'Call challenge(None).'],
      ["def adversary(oracle) -> int:\n    raise ValueError('student boom')\n", 'student boom'],
    ] as const) {
      await page.locator('#student-code').fill(source);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
      await expect(page.locator('#student-state')).toContainText(message);
    }
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    while True:\n        pass\n');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
    await expect(page.locator('#student-state')).toContainText('time limit');
    await page.locator('#student-code').fill(REPEATED_ROW_SOLUTION);
    const wins = await runBatch(page, 20);
    expect(wins).toBeGreaterThanOrEqual(5);
  });

  test('runtime-load failure names the cause and kit, sharing keeps code in the fragment without autorun', async ({ page, context }) => {
    await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
    await enter(page);
    await page.locator('#student-code').fill(REPEATED_ROW_SOLUTION);
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 60_000 });
    await expect(page.locator('#student-state')).toContainText('Python could not be loaded');
    await expect(page.locator('#student-python-fallback a')).toHaveAttribute('href', 'pseudorandom-code-python-kit.zip');
    await page.unroute('**/pyodide/**');

    await page.locator('#student-share').click();
    const link = await page.locator('#student-share-link').inputValue();
    expect(new URL(link).hash.startsWith('#share=')).toBe(true);
    const second = await context.newPage();
    const requests: string[] = [];
    second.on('request', (request) => requests.push(request.url()));
    await second.goto(link);
    await expect(second.locator('#student-code')).toHaveValue(REPEATED_ROW_SOLUTION);
    await expect(second.locator('#student-share-status')).toContainText('It has not been run');
    await expect(second.locator('#student-attempted')).toHaveText('0');
    expect(requests.some((request) => request.includes('share='))).toBe(false);
    expect(requests.some((request) => request.includes('/pyodide/'))).toBe(false);

    await page.locator('#student-code').fill(`# ${'x'.repeat(9000)}\ndef adversary(oracle) -> int:\n    return 0\n`);
    await page.locator('#student-share').click();
    await expect(page.locator('#student-share-status')).toContainText('too long to share as a link');
  });

  test('complete and error states pass the production accessibility gate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await enter(page);
    await page.locator('#student-code').fill(REPEATED_ROW_SOLUTION);
    await runBatch(page, 20);
    await page.evaluate(() => window.scrollTo(0, 0));
    await scan(page, 'Challenge complete');
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 2\n');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 180_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await scan(page, 'Challenge error');
  });
});
