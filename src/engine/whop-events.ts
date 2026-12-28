import { z } from 'zod';

/**
 * Reads the messages Whop sends about payments and refunds.
 * Only the fields we use are listed here. Everything else, such as customer details, is dropped.
 */

// Whop sends amounts as a number or as text: 10.43 or "10.43".
const amount = z.union([z.number().nonnegative(), z.string().regex(/^\d+(\.\d+)?$/).transform(Number)]);
const currency = z.string().length(3).toUpperCase();
const moment = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'must be a date and time');

const envelopeSchema = z.object({ id: z.string().min(1), type: z.string().min(1), data: z.unknown() });

const paymentSchema = z.object({
  id: z.string().min(1),
  total: amount,
  currency,
  paid_at: moment.nullish(),
  created_at: moment,
  metadata: z.record(z.string(), z.unknown()).nullish(),
});

const refundSchema = z.object({
  id: z.string().min(1),
  amount,
  currency,
  status: z.string(),
  created_at: moment,
  payment: z.object({ id: z.string().min(1) }),
});

export type WhopPayment = z.infer<typeof paymentSchema>;
export type WhopRefund = z.infer<typeof refundSchema>;

export type WhopEvent =
  | { kind: 'payment'; payment: WhopPayment }
  | { kind: 'refund'; refund: WhopRefund }
  | { kind: 'not_used'; type: string }
  | { kind: 'invalid'; problem: string };

/** Describes the first problem in a message, for example "data.total: Invalid input". */
function describeProblem(error: z.ZodError, prefix = ''): string {
  const issue = error.issues[0];
  return issue ? `${prefix}${issue.path.join('.')}: ${issue.message}` : 'unknown problem';
}

/** Turns the text Whop sent into a payment, a refund, "not used" or "invalid". It never throws. */
export function readWhopEvent(body: string): WhopEvent {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { kind: 'invalid', problem: 'the body is not JSON' };
  }
  const envelope = envelopeSchema.safeParse(json);
  if (!envelope.success) return { kind: 'invalid', problem: describeProblem(envelope.error) };
  const { type, data } = envelope.data;

  if (type === 'payment.succeeded') {
    const payment = paymentSchema.safeParse(data);
    return payment.success ? { kind: 'payment', payment: payment.data } : { kind: 'invalid', problem: describeProblem(payment.error, 'data.') };
  }
  if (type === 'refund.created' || type === 'refund.updated') {
    const refund = refundSchema.safeParse(data);
    return refund.success ? { kind: 'refund', refund: refund.data } : { kind: 'invalid', problem: describeProblem(refund.error, 'data.') };
  }
  return { kind: 'not_used', type };
}
