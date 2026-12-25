import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD_NOTES, READING_LIST, withReading } from './reading';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

/** The exhibits the notes name, with the element id of each on the page. */
const EXHIBIT_IDS: Readonly<Record<string, string>> = {
  'Construction and keys': 'panel-keys',
  'Public-key distinguisher': 'panel-weak',
  'Statistical-test scope': 'panel-randomness',
  Challenge: 'challenge',
};

describe('Further reading data', () => {
  it('pins the seven checked source records', () => {
    expect(READING_LIST.map((record) => record.doi ?? record.officialSource)).toEqual([
      '10.1007/978-3-031-68391-6_10',
      '10.1145/3717823.3718309',
      'https://eprint.iacr.org/2025/2283',
      '10.1145/3798129.3800916',
      'https://github.com/anthropics/crypto-notes/tree/a9d52cd52f439085d5bcb306a8c318cd258878e9/notes/000138-permuted-codes-conjecture-false',
      '10.48550/arxiv.2611.39688',
      '10.6028/NIST.SP.800-22r1a',
    ]);
    expect(READING_LIST).toHaveLength(7);
  });

  it('names only real page or Challenge regions', () => {
    const named = new Set<string>();
    for (const record of READING_LIST) {
      for (const label of record.label.split(', ')) {
        named.add(label);
        expect(record.note).toContain(`${label}: `);
        expect(page).toContain(`id="${EXHIBIT_IDS[label]}"`);
      }
    }
    expect([...named].sort()).toEqual(Object.keys(EXHIBIT_IDS).sort());

    // The Challenge card cites two of the same records, with the sentence that closes each note.
    const card = withReading('challenge', { construction: '', game: '', budget: '', predict: '' });
    CARD_NOTES.challenge.forEach(({ paper, why }, index) => {
      const record = READING_LIST.find((item) => (item.doi ?? item.officialSource) === paper);
      expect(record?.note.endsWith(`Challenge: ${why}`)).toBe(true);
      expect(card.notes?.[index]).toBe(`Read: ${record?.citation} ${why}`);
      expect(card.links?.[index]?.href).toBe(record?.doi ? `https://doi.org/${record.doi}` : record?.officialSource);
    });
    expect(card.notes).toHaveLength(2);
  });

  it('renders DOI text matching every DOI href and the official ePrint URL', () => {
    const markup = page.slice(
      page.indexOf('<!-- BEGIN GENERATED FURTHER READING -->'),
      page.indexOf('<!-- END GENERATED FURTHER READING -->'),
    );
    for (const doi of [
      '10.1007/978-3-031-68391-6_10',
      '10.1145/3717823.3718309',
      '10.1145/3798129.3800916',
      '10.48550/arxiv.2611.39688',
      '10.6028/NIST.SP.800-22r1a',
    ]) {
      expect(markup).toContain(`href="https://doi.org/${doi}"`);
      expect(markup).toContain(`>doi:${doi}</a>`);
    }
    expect(markup).toContain('href="https://eprint.iacr.org/2025/2283"');
  });
});
