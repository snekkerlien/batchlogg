/** A paragraph, a list, or a table with a heading row. */
export type LegalBlock = string | { list: string[] } | { table: string[][] };
export type LegalSection = { title: string; blocks: LegalBlock[] };
export type LegalText = { updated: string; sections: LegalSection[] };
