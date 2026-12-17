-- Dorisben class identity. Run this yourself, after reading scripts/merge-duplicate-classes.mjs.
-- Do not run the unique index until the node script's dry run reports no duplicate keys left.
-- Nothing here deletes a pupil row.

-- 1. Backup. Keep these tables. They are the way back.
create table if not exists classes_backup_20261207 as select * from classes;
create table if not exists students_class_backup_20261207 as select id, class_id from students;
create table if not exists accounts_class_backup_20261207 as select id, class_id, role, first_name, last_name from accounts;

-- 2. The same identity the app uses: case, spacing, and Kindergarten = KG.
--    Basic and Primary stay different. "Basic 3 - 26/27" is not "Primary 3 -26/27".
--    "Nursery 1-A" stays different from "Nursery 1". A year typed into the name stays part of the key.
create or replace function class_identity_key(raw text) returns text
language sql immutable as $$
  select regexp_replace(
    regexp_replace(
      regexp_replace(lower(btrim(coalesce(raw, ''))), '[-_./]+', ' ', 'g'),
      '\s+', ' ', 'g'
    ),
    '\ykindergarten\y', 'kg', 'g'
  );
$$;

alter table classes add column if not exists class_key text;

create or replace function classes_set_key() returns trigger
language plpgsql as $$
begin
  new.class_key := regexp_replace(class_identity_key(new.class_name), '\yk g\y', 'kg', 'g');
  return new;
end;
$$;

drop trigger if exists classes_set_key_trg on classes;
create trigger classes_set_key_trg
  before insert or update of class_name on classes
  for each row execute function classes_set_key();

update classes set class_name = class_name;

-- 3. Unique index. Run this statement ONLY after
--    node scripts/merge-duplicate-classes.mjs --dry-run
--    says there are no remaining duplicate keys.
-- create unique index if not exists classes_branch_class_key_uidx
--   on classes (coalesce(branch, ''), class_key);
