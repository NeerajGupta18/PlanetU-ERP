-- Phase 6: ID cards for students and staff. ADDITIVE ONLY: one new table and two new columns on employees.
--
-- id_cards is the card register: every card ever printed for a person, with a number, a version and the reason it was
-- issued (first card, lost, damaged, details changed). Reissuing a card cancels the old one, so its QR code stops
-- showing as valid. Staff get a photo and a blood group for their card.

alter table employees add column if not exists photo_file_id uuid;
alter table employees add column if not exists blood_group text not null default '' check (length(blood_group) <= 5);
alter table employees
  add constraint employees_photo_fk foreign key (tenant_id, photo_file_id) references files (tenant_id, id) on delete set null (photo_file_id);

create table id_cards (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null default app_tenant() references tenants (id) on delete cascade,
  holder_type    text not null check (holder_type in ('student', 'employee')),
  student_id     uuid,
  employee_id    uuid,
  version        int not null default 1 check (version >= 1),
  card_no        text not null,
  token          text not null default replace(gen_random_uuid()::text, '-', ''),
  reason         text not null default 'first' check (reason in ('first', 'lost', 'damaged', 'details_changed', 'other')),
  note           text not null default '' check (length(note) <= 200),
  fee            numeric(10, 2) not null default 0 check (fee >= 0),
  fee_item_id    uuid,
  valid_till     date,
  issued_by      uuid,
  issued_at      timestamptz not null default now(),
  revoked_at     timestamptz,
  revoked_reason text not null default '',
  unique (tenant_id, id),
  unique (token),
  unique (tenant_id, card_no),
  check ((holder_type = 'student' and student_id is not null and employee_id is null)
      or (holder_type = 'employee' and employee_id is not null and student_id is null)),
  foreign key (tenant_id, student_id) references students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, employee_id) references employees (tenant_id, id) on delete cascade,
  foreign key (tenant_id, fee_item_id) references student_fee_items (tenant_id, id) on delete set null (fee_item_id)
);
-- At most one card in use per person
create unique index id_cards_live_student_uq on id_cards (tenant_id, student_id) where revoked_at is null and student_id is not null;
create unique index id_cards_live_employee_uq on id_cards (tenant_id, employee_id) where revoked_at is null and employee_id is not null;
create index id_cards_issued_ix on id_cards (tenant_id, issued_at desc);

alter table id_cards enable row level security;
alter table id_cards force row level security;
create policy tenant_isolation on id_cards using (tenant_id = (select app_tenant())) with check (tenant_id = (select app_tenant()));
