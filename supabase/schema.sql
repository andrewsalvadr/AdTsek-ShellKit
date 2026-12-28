-- The tables of AdTsek-ShellKit. Paste this file into Supabase → SQL Editor and run it once.
--
-- Only your server can use these tables, with the secret key. Nobody can read them from a browser:
-- Row Level Security is on, there are no rules that let visitors in, and their access is removed too.

-- One row for each person who came to your website.
create table public.leads (
  id text primary key check (id ~ '^LEAD-[A-Z0-9]{6}$'),
  campaign_id text,
  ad_id text,
  created_at timestamptz not null default now()
);

-- One row for each payment. The payment's own ID is the key, so it can't be saved twice.
create table public.payments (
  id text primary key,
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  paid_at timestamptz not null,
  lead_id text references public.leads (id),
  ad_id text,
  -- Why the payment was or wasn't matched to an ad (src/engine/attribution.ts).
  attribution text not null,
  created_at timestamptz not null default now(),
  check ((attribution = 'matched') = (ad_id is not null))
);
create index payments_paid_at on public.payments (paid_at, id);

-- One row for each refund. Only refunds with the status "succeeded" count.
create table public.refunds (
  id text primary key,
  payment_id text not null references public.payments (id),
  amount_cents bigint not null check (amount_cents >= 0),
  status text not null,
  created_at timestamptz not null default now()
);
create index refunds_payment on public.refunds (payment_id);

-- What each ad cost on each day. Meta can correct a day later, so a new value replaces the old one.
create table public.ad_spend (
  ad_id text not null,
  day date not null,
  ad_name text not null,
  campaign_id text not null,
  campaign_name text not null,
  spend_cents bigint not null check (spend_cents >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  primary key (ad_id, day)
);
create index ad_spend_day on public.ad_spend (day, ad_id);

-- Each payment with its finished refunds added up. The report reads this.
create view public.payment_totals with (security_invoker = true) as
select
  p.id,
  p.ad_id,
  p.amount_cents,
  p.currency,
  p.paid_at,
  least(
    p.amount_cents,
    coalesce((select sum(r.amount_cents) from public.refunds r where r.payment_id = p.id and r.status = 'succeeded'), 0)
  )::bigint as refunded_cents
from public.payments p;

-- Lock the tables: nothing for visitors (anon) or signed-in users (authenticated).
alter table public.leads enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.ad_spend enable row level security;

revoke all on public.leads, public.payments, public.refunds, public.ad_spend, public.payment_totals from anon, authenticated;

-- Your server may read, add and change rows. It never needs to delete them.
revoke all on public.leads, public.payments, public.refunds, public.ad_spend, public.payment_totals from service_role;
grant select, insert, update on public.leads, public.payments, public.refunds, public.ad_spend to service_role;
grant select on public.payment_totals to service_role;
