import { describe, expect, it } from 'vitest';
import { readingEntries, renderReadingSection } from 'crypto-lab-hidden-bit/experiments';
import { READING_DATA } from './reading';

describe('Further reading data', () => {
  it('pins the three verified source records', () => {
    expect(Object.values(READING_DATA.papers).map((paper) => paper.doi ?? paper.url)).toEqual([
      '10.1007/978-3-031-68391-6_10',
      'https://eprint.iacr.org/2025/2283',
      '10.6028/NIST.SP.800-22r1a',
    ]);
    expect(readingEntries(READING_DATA)).toHaveLength(3);
  });

  it('names only real page or Challenge regions', () => {
    expect(Object.keys(READING_DATA.exhibits)).toEqual(['construction', 'attack', 'randomness', 'challenge']);
  });

  it('renders DOI text matching every DOI href and the official ePrint URL', () => {
    const markup = renderReadingSection(READING_DATA);
    expect(markup).toContain('>doi:10.1007/978-3-031-68391-6_10</a>');
    expect(markup).toContain('>doi:10.6028/NIST.SP.800-22r1a</a>');
    expect(markup).toContain('href="https://eprint.iacr.org/2025/2283"');
  });
});
