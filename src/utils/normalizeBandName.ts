// Normalises a band name for the Cmd+K search: deletes apostrophes, folds
// diacritics (so a query "ubertreib" matches "Uebertreibhaus"), lowercases,
// turns punctuation/symbols into spaces (so "!Band!" -> "band"), and collapses
// whitespace. Matching a band across events uses the SQL `normalize_band_name`
// instead (the `normalizedName` columns), which also drops spaces and and/und/n.
export function normalizeBandName(name: string): string {
  return name
    .replace(/['’‘´`ʼ]/g, '') // apostrophes join, like in SQL: "Mo´fazz" -> "mofazz"
    .normalize('NFD') // split base char + combining diacritics
    .replace(/[\u0300-\u036f]/g, '') // strip combining marks (accents)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ') // punctuation/symbols -> space
    .trim()
    .replace(/\s+/g, ' ');
}
