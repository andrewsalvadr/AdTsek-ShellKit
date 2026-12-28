import type { Store } from '../adapters/types.ts';
import { addDays, dayInZone, lastFullDays } from '../engine/dates.ts';
import { toMessage, writeReport, type Message } from '../engine/messages.ts';
import { calculateMetrics, type Metrics } from '../engine/metrics.ts';

export interface ReportSettings {
  businessName: string;
  currency: string;
  timeZone: string;
  emailFrom: string;
  emailTo: string | null;
}

/** Step 4, every morning: calculate the results of the last full days and write the report. */
export async function buildReport(
  input: { days: number; now: Date },
  settings: ReportSettings,
  store: Store,
): Promise<{ message: Message; metrics: Metrics }> {
  const { currency, timeZone } = settings;
  const { firstDay, lastDay } = lastFullDays(input.now, input.days, timeZone);

  // The database works in UTC. Read one day extra on both sides, then keep the days on the business's own clock.
  const nearby = await store.listPayments(`${addDays(firstDay, -1)}T00:00:00Z`, `${addDays(lastDay, 2)}T00:00:00Z`);
  const payments = nearby.filter((payment) => {
    const day = dayInZone(new Date(payment.paidAt), timeZone);
    return day >= firstDay && day <= lastDay;
  });
  const spend = await store.listSpend(firstDay, lastDay);

  // Different currencies can't be added together.
  const counted = payments.filter((payment) => payment.currency === currency);
  const metrics = calculateMetrics(
    spend.filter((row) => row.currency === currency),
    counted,
  );
  const text = writeReport({
    businessName: settings.businessName,
    firstDay,
    lastDay,
    currency,
    metrics,
    skippedPayments: payments.length - counted.length,
  });
  return { message: toMessage(text, { from: settings.emailFrom, to: settings.emailTo }), metrics };
}
