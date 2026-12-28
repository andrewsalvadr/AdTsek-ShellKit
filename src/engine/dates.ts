/** Days are written as YYYY-MM-DD, so they sort and compare correctly as plain text. */

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The calendar day at this moment in one time zone. Late evening in New York is already tomorrow in Manila. */
export function dayInZone(moment: Date, timeZone: string): string {
  return moment.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** Moves a day forward, or back with a negative number: addDays("2027-01-01", -1) is "2026-12-31". */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The last full days before today. Today is left out because it isn't finished yet. */
export function lastFullDays(now: Date, count: number, timeZone: string): { firstDay: string; lastDay: string } {
  const today = dayInZone(now, timeZone);
  return { firstDay: addDays(today, -count), lastDay: addDays(today, -1) };
}
