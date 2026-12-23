import {
  withReadingNotes,
  type ReadingData,
  type ReadingPaper,
  type StudentExerciseCard,
} from 'crypto-lab-hidden-bit/experiments';
import readingList from './reading.json';

/** One record of src/reading.json, the page's Further reading list. scripts/reading-sync.mjs
 * writes that list into index.html and README.md (npm run reading:write). */
export interface ReadingRecord {
  readonly label: string;
  readonly citation: string;
  readonly doi: string | null;
  readonly catalogId: string;
  readonly checkedUtc: string;
  readonly officialSource?: string;
  readonly linkLabel?: string;
  readonly noDoiReason?: string;
  readonly note: string;
}

export const READING_LIST: readonly ReadingRecord[] = readingList;

/** The two sources the Challenge card cites, by DOI or official address, with the short names
 * its links show. */
const ATTACK = 'https://eprint.iacr.org/2025/2283';
const PRC = '10.1007/978-3-031-68391-6_10';
const SHORT_NAMES: Readonly<Record<string, string>> = {
  [ATTACK]: 'Wang et al. (2025)',
  [PRC]: 'Christ and Gunn (2024)',
};

function paperFromList(key: string): ReadingPaper {
  const record = READING_LIST.find((entry) => (entry.doi ?? entry.officialSource) === key);
  if (!record) throw new Error(`The Challenge cites ${key}, which is not in src/reading.json.`);
  return {
    ...(record.doi ? { doi: record.doi } : { url: record.officialSource }),
    cite: record.citation.replace(/\.$/, ''),
    short: SHORT_NAMES[key]!,
    library: record.catalogId,
    checkedUtc: record.checkedUtc,
  };
}

/** The Challenge card's own sentences. The same sentences close those sources' notes in
 * src/reading.json; src/reading.test.ts holds the two together. */
export const CARD_NOTES = {
  challenge: [
    { paper: ATTACK, why: 'Attack-II, the attack of tab 5, compares the bits at two equal rows of the public matrix G, as the worked Python program does.' },
    { paper: PRC, why: 'Construction 2 encodes as x = G·u ⊕ z ⊕ e, which is how the Challenge makes its noisy codewords.' },
  ],
} as const;

const CARD_READING: ReadingData = {
  papers: Object.fromEntries(Object.keys(SHORT_NAMES).map((key) => [key, paperFromList(key)])),
  exhibits: CARD_NOTES,
  labels: {},
};

export function withReading(id: keyof typeof CARD_NOTES, card: StudentExerciseCard): StudentExerciseCard {
  return withReadingNotes(CARD_READING, id, card);
}
