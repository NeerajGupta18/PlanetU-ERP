-- =====================================================================
-- PlanetU College, Phase 4: category fee rules, the government's share, receipt cancellations
--
-- ADDITIVE ONLY: one new column with a safe default and three new tables. No existing row is changed.
--
-- In Maharashtra a student's category decides part of the fee. Under the government's freeship and
-- scholarship schemes (applied for on MahaDBT) the tuition of an eligible student is paid to the college by
-- the government, so the student must not be asked for it, but the college still has to track it until the
-- money arrives. Colleges also give their own concessions (staff ward, sibling, merit).
--
--   students.category          the student's category (copied from the admission form at enrolment)
--   fee_category_rules         "category X: Y% of fee heads matching Z, paid by the government or let off by the college"
--   fee_government_shares      what the government is expected to pay for each student, and when it was received
--   cancelled_receipts         the register of cancelled receipts: the receipt as it was, who cancelled it, why,
--                              and any refund. The payment itself is removed, so it stops counting everywhere.
-- =====================================================================
alter table students add column category text not null default '' check (length(category) <= 20);

create table fee_category_rules (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null default app_tenant() references tenants (id) on delete cascade,
  category    text not null check (length(category) between 1 and 20),
  head        text not null default '' check (length(head) <= 60),        -- part of the fee head's name, '' = every head
  percent     numeric(5, 2) not null check (percent > 0 and percent <= 100),
  payer       text not null check (payer in ('government', 'college')),
  scheme      text not null default '' check (length(scheme) <= 80),      -- for example "Post-matric freeship (MahaDBT)"
  created_at  timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index fee_category_rules_uq on fee_category_rules (tenant_id, lower(category), lower(head));

create table fee_government_shares (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null default app_tenant() references tenants (id) on delete cascade,
  student_id   uuid not null,
  fee_item_id  uuid,
  label        text not null,
  amount       numeric(12, 2) not null check (amount > 0),
  scheme       text not null default '',
  status       text not null default 'expected' check (status in ('expected', 'received')),
  received_at  timestamptz,
  reference    text not null default '',
  created_at   timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, fee_item_id) references student_fee_items (tenant_id, id) on delete set null (fee_item_id)
);
create index fee_government_shares_student_ix on fee_government_shares (tenant_id, student_id);
create index fee_government_shares_status_ix on fee_government_shares (tenant_id, status);

create table cancelled_receipts (
  id               uuid primary key,                -- the id the payment had
  tenant_id        uuid not null default app_tenant() references tenants (id) on delete cascade,
  student_id       uuid not null,
  receipt_no       text not null,
  amount           numeric(12, 2) not null,
  method           text not null,
  reference        text not null default '',
  paid_at          timestamptz not null,
  received_by      uuid,
  allocations      jsonb not null default '[]',     -- [{ feeItemId, label, amount }] as they were
  reason           text not null check (length(reason) between 3 and 300),
  refund_method    text not null default '' check (refund_method in ('', 'cash', 'cheque', 'bank_transfer', 'upi')),
  refund_reference text not null default '' check (length(refund_reference) <= 120),
  cancelled_by     uuid,
  cancelled_at     timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, receipt_no),
  foreign key (tenant_id, student_id) references students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, cancelled_by) references users (tenant_id, id) on delete set null (cancelled_by)
);
create index cancelled_receipts_at_ix on cancelled_receipts (tenant_id, cancelled_at desc);

do $$
declare t text;
begin
  foreach t in array array['fee_category_rules', 'fee_government_shares', 'cancelled_receipts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = (select app_tenant())) with check (tenant_id = (select app_tenant()))', t);
  end loop;
end $$;
