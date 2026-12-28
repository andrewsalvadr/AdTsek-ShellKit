import type { SpendSource, Store } from '../adapters/types.ts';
import { lastFullDays } from '../engine/dates.ts';

/** Meta can correct older days, and a computer can be off for a day. So each run reads a full week again. */
const DAYS_TO_READ = 7;

/** Step 3, every morning: copy what each ad cost into the database. */
export async function syncSpend(
  input: { now: Date; currency: string; timeZone: string },
  source: SpendSource,
  store: Store,
): Promise<{ firstDay: string; lastDay: string; rows: number }> {
  const { firstDay, lastDay } = lastFullDays(input.now, DAYS_TO_READ, input.timeZone);
  const rows = await source.fetchSpend(firstDay, lastDay);

  // Dollars of spend against pesos of sales would give a wrong result, so stop here instead.
  const other = rows.find((row) => row.currency !== input.currency);
  if (other) throw new Error(`The ad account uses ${other.currency}, but CURRENCY is ${input.currency}`);

  await store.saveSpend(rows);
  return { firstDay, lastDay, rows: rows.length };
}
