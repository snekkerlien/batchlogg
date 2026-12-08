export function formatStripeAmount(amount: number, currency: string, locale?: string) {
  const currencyCode = currency.toUpperCase();
  const formatter = new Intl.NumberFormat(locale, { style: "currency", currency: currencyCode });
  const digits = currencyCode === "ISK" || currencyCode === "UGX"
    ? 2
    : formatter.resolvedOptions().maximumFractionDigits;
  if (digits === undefined) throw new Error(`Could not determine currency precision for ${currencyCode}`);
  return formatter.format(amount / 10 ** digits);
}
