/** Canonical HadithTable column order from https://sunnah.com/HadithTable.sql.gz */
export const HADITH_TABLE_COLUMNS = [
  'collection',
  'bookNumber',
  'babID',
  'englishBabNumber',
  'arabicBabNumber',
  'hadithNumber',
  'ourHadithNumber',
  'arabicURN',
  'arabicBabName',
  'arabicText',
  'arabicgrade1',
  'englishURN',
  'englishBabName',
  'englishText',
  'englishgrade1',
  'last_updated',
  'xrefs',
] as const;

export type HadithTableColumn = (typeof HADITH_TABLE_COLUMNS)[number];

export type HadithTableRow = Record<HadithTableColumn, string | number | null>;

export const INTEGER_COLUMNS = new Set<HadithTableColumn>([
  'ourHadithNumber',
  'arabicURN',
  'englishURN',
]);

/** Classic Open Passage reader collections used by the linked_reader matcher. */
export const OP_READER_COLLECTIONS = [
  'bukhari',
  'muslim',
  'abudawud',
  'tirmidhi',
  'nasai',
  'ibnmajah',
  'malik',
  'nawawi',
  'qudsi',
] as const;
