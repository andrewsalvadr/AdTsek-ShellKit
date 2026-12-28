/**
 * Money is kept in whole cents everywhere (60 dollars = 6000).
 * Adding decimals drifts in JavaScript: 0.1 + 0.2 is not exactly 0.3.
 */

/** Turns an amount such as 60, 10.43 or "57.14" into whole cents. */
export function toCents(amount: number | string): number {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`Not a valid amount: ${amount}`);
  return Math.round(value * 100);
}

/** Writes cents for people to read: 6000 becomes "$60" and 5714 becomes "$57.14". */
export function formatMoney(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
