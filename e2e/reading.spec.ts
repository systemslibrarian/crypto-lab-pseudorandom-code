import { expect, test } from '@playwright/test';
import { assertThisLab } from './identity';

const expected = [
  ['doi:10.1007/978-3-031-68391-6_10', 'https://doi.org/10.1007/978-3-031-68391-6_10'],
  ['doi:10.1145/3717823.3718309', 'https://doi.org/10.1145/3717823.3718309'],
  ['Official source (no DOI)', 'https://eprint.iacr.org/2025/2283'],
  ['doi:10.1145/3798129.3800916', 'https://doi.org/10.1145/3798129.3800916'],
  ['Official source (no DOI)', 'https://github.com/anthropics/crypto-notes/tree/a9d52cd52f439085d5bcb306a8c318cd258878e9/notes/000138-permuted-codes-conjecture-false'],
  ['doi:10.48550/arxiv.2611.39688', 'https://doi.org/10.48550/arxiv.2611.39688'],
  ['doi:10.6028/NIST.SP.800-22r1a', 'https://doi.org/10.6028/NIST.SP.800-22r1a'],
] as const;

test('Further reading is visible on initial load outside main in pinned order', async ({ page }) => {
  await assertThisLab(page, '.');
  const section = page.locator('#further-reading');
  await expect(section).toBeVisible();
  await expect(section.getByRole('heading', { name: 'Further reading' })).toBeVisible();
  await expect(page.locator('main #further-reading')).toHaveCount(0);
  await expect(section.locator('ul > li')).toHaveCount(expected.length);
  const links = section.locator('a');
  await expect(links).toHaveCount(expected.length);
  for (let index = 0; index < expected.length; index += 1) {
    await expect(links.nth(index)).toHaveText(expected[index]![0]);
    await expect(links.nth(index)).toHaveAttribute('href', expected[index]![1]);
  }
});
