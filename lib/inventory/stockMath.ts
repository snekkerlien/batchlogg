export type StockResult = { amount: number; isSum: boolean };

/**
 * Reads what is written in the stock field. "25" is the new amount, "10+15" is added up, and
 * "+15" or "-5" changes what is in stock now. Returns null when it can't be read.
 */
export function readStock(written: string, inStock: number): StockResult | null {
  const text = written.replaceAll(",", ".").replace(/[−–]/g, "-").trim();
  const number = "(?:\\d+(?:\\.\\d*)?|\\.\\d+)";
  if (!new RegExp(`^(?:[+-]\\s*)?${number}(?:\\s*[+-]\\s*${number})*$`).test(text)) return null;
  const parts = text.replace(/\s+/g, "").match(new RegExp(`[+-]?${number}`, "g")) ?? [];
  const startsWithSign = /^[+-]/.test(text);
  const amount = parts.reduce((sum, part) => sum + Number(part), startsWithSign ? inStock : 0);
  return { amount: Math.round(amount * 1000) / 1000, isSum: startsWithSign || parts.length > 1 };
}
