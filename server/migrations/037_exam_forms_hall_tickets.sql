-- Phase 5: exam forms and hall tickets. ADDITIVE ONLY: two new tables and two nullable columns on exam_papers.
--
-- An exam form window is one round of exam forms ("HSC Feb 2027", "SPPU Sem 3 Nov 2026", "Autonomous end-sem").
-- Its mode says who runs the exam:
--   board       the HSC Board runs it. The college collects forms and fees, checks eligibility and exports the list.
--   university  an affiliated university (SPPU) runs it. Same as board; the list goes to the university portal.
--   autonomous  the college runs it (autonomous colleges and internal exams): seat numbers and hall tickets with a QR code.

create table exam_form_windows (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null default app_tenant() references tenants (id) on delete cascade,
  name            text not null check (length(name) between 2 and 120),
  mode            text not null check (mode in ('board', 'university', 'autonomous')),
  course_ids      uuid[] not null default '{}',
  exam_id         uuid,                                  -- an internal exam whose papers and dates go on the hall ticket
  opens_on        date not null,
  closes_on       date not null,
  late_until      date,                                  -- forms after closes_on and up to this date pay the late fee
  fee             numeric(10, 2) not null default 0 check (fee >= 0),
  late_fee        numeric(10, 2) not null default 0 check (late_fee >= 0),
  min_attendance  numeric(5, 2) check (min_attendance between 0 and 100),
  require_no_dues boolean not null default false,        -- other fees must be paid (the exam fee itself does not count)
  seat_prefix     text not null default '' check (length(seat_prefix) <= 12),
  instructions    text not null default '' check (length(instructions) <= 1000),
  status          text not null default 'open' check (status in ('open', 'closed')),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (tenant_id, id),
  check (closes_on >= opens_on),
  check (late_until is null or late_until >= closes_on),
  foreign key (tenant_id, exam_id) references exams (tenant_id, id) on delete set null (exam_id)
);

create table exam_forms (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null default app_tenant() references tenants (id) on delete cascade,
  window_id     uuid not null,
  student_id    uuid not null,
  kind          text not null default 'regular' check (kind in ('regular', 'repeater')),
  subjects      text[] not null default '{}',
  status        text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected')),
  fee_item_id   uuid,                                    -- the exam fee charge in the student's fees
  late          boolean not null default false,
  seat_no       text,
  token         text not null default replace(gen_random_uuid()::text, '-', ''),  -- printed in the hall ticket QR code
  reason        text not null default '' check (length(reason) <= 300),
  filled_by     uuid,                                    -- users.id: the student, or the office filling it for them
  decided_by    uuid,
  decided_at    timestamptz,
  submitted_at  timestamptz not null default now(),
  unique (tenant_id, id),
  unique (window_id, student_id),
  unique (token),
  foreign key (tenant_id, window_id) references exam_form_windows (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id) references students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, fee_item_id) references student_fee_items (tenant_id, id) on delete set null (fee_item_id)
);
create index exam_forms_student_ix on exam_forms (tenant_id, student_id);
create unique index exam_forms_seat_uq on exam_forms (window_id, seat_no) where seat_no is not null;

-- The date and time of a paper, printed on the hall ticket
alter table exam_papers add column if not exists paper_date date;
alter table exam_papers add column if not exists paper_time text check (paper_time is null or length(paper_time) <= 40);

do $$
declare t text;
begin
  foreach t in array array['exam_form_windows', 'exam_forms'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = (select app_tenant())) with check (tenant_id = (select app_tenant()))', t);
  end loop;
end $$;
