-- =====================================================================
-- PlanetU College, Phase 3: admission routes, CAP allotments and subject groups
--
-- ADDITIVE ONLY: new columns with safe defaults. No existing row is changed: every existing application
-- becomes route 'direct' with no group, which is exactly how it worked before.
--
-- A Maharashtra junior college admits students by several routes: seats allotted by the state's central
-- online process (CAP), and the college's own quota seats (in-house, management, minority). A CAP student
-- arrives with an allotment reference from the government portal. Inside a class the student lists subject
-- groups in order of choice; the office allots one by merit within each group's seats.
--
--   applications.route           'direct' (the college's own form), 'cap', 'in_house', 'management', 'minority'
--   applications.cap_ref         the allotment or application number from the government portal, if any
--   applications.group_prefs     the student's subject groups in order of choice (ids of subject_groups)
--   applications.subject_group_id  the group allotted by the office
--   students.subject_group_id    the group the student studies, carried over at enrolment
-- =====================================================================
alter table applications
  add column route text not null default 'direct' check (route in ('direct', 'cap', 'in_house', 'management', 'minority')),
  add column cap_ref text not null default '' check (length(cap_ref) <= 40),
  add column group_prefs uuid[] not null default '{}' check (cardinality(group_prefs) <= 6),
  add column subject_group_id uuid;
alter table applications add constraint applications_group_fk
  foreign key (tenant_id, subject_group_id) references subject_groups (tenant_id, id) on delete set null (subject_group_id);
create unique index applications_cap_ref_uq on applications (tenant_id, lower(cap_ref)) where cap_ref <> '';
create index applications_group_ix on applications (tenant_id, subject_group_id) where subject_group_id is not null;

alter table students add column subject_group_id uuid;
alter table students add constraint students_group_fk
  foreign key (tenant_id, subject_group_id) references subject_groups (tenant_id, id) on delete set null (subject_group_id);
