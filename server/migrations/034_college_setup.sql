-- =====================================================================
-- PlanetU College, Phase 2: what a college runs, streams, subject groups and seats
--
-- ADDITIVE ONLY: four new, optional columns on courses and one new table. No existing row is changed,
-- renamed or deleted; every existing class keeps working exactly as before (the new columns stay empty).
--
-- A Pune junior college runs streams (Science, Commerce, Arts) for standards XI and XII, often in an aided
-- (grant-in-aid) section and an unaided (self-financed) section side by side, each with its own seats.
-- Inside a stream the student picks a subject group (for example Maths and Biology, or a bifocal such as
-- Computer Science), and the popular groups have their own seat limit per section.
--
--   courses.level    'junior' (XI, XII) or 'degree' (FY, SY, TY ...), empty for an older class
--   courses.stream   Science, Commerce, Arts, or a degree programme such as B.Com
--   courses.section  'aided' or 'unaided', empty when the college does not split
--   courses.seats    the intake for this class across its divisions, empty when not tracked
--   subject_groups   the groups a student of that class can choose, with an optional seat limit and extra fee
-- =====================================================================
alter table courses add column level text check (level in ('junior', 'degree'));
alter table courses add column stream text check (length(stream) <= 60);
alter table courses add column section text check (section in ('aided', 'unaided'));
alter table courses add column seats int check (seats between 0 and 5000);

create table subject_groups (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null default app_tenant() references tenants (id) on delete cascade,
  course_id   uuid not null,
  name        text not null check (length(name) between 1 and 80),
  subjects    text[] not null default '{}',
  kind        text not null default 'general' check (kind in ('general', 'bifocal', 'self_financed')),
  seats       int check (seats between 0 and 5000),
  extra_fee   numeric(10, 2) not null default 0 check (extra_fee >= 0),
  sort        int not null default 0,
  created_at  timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, course_id) references courses (tenant_id, id) on delete cascade
);
create unique index subject_groups_name_uq on subject_groups (tenant_id, course_id, lower(name));
create index subject_groups_course_ix on subject_groups (tenant_id, course_id, sort);

alter table subject_groups enable row level security;
alter table subject_groups force row level security;
create policy tenant_isolation on subject_groups
  using (tenant_id = (select app_tenant())) with check (tenant_id = (select app_tenant()));
