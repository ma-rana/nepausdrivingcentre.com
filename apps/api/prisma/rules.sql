-- Rules Prisma cannot describe. Append this file to the FIRST migration
-- (`prisma migrate dev --create-only`, paste, then apply). Tested by apps/api/test/db-rules.test.ts.
--
-- A NEW school table in a later migration needs its own copy of section 2 for that table.
-- The test "every school table is protected" fails if you forget.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. ROLES -----------------------------------------------------------------------------------------
-- Created once per server as a superuser, with passwords (docs/OPERATIONS.md). NOLOGIN here is only
-- a safe default for tests and new machines.
--   lms_app       school requests. Row-level security always applies.
--   lms_platform  Top Solves and school admin portals. Has NO access to student, booking or money tables.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lms_app') THEN CREATE ROLE lms_app NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lms_platform') THEN CREATE ROLE lms_platform NOLOGIN; END IF;
END $$;

GRANT USAGE ON SCHEMA public TO lms_app, lms_platform;

-- 2. EACH SCHOOL SEES ONLY ITSELF ------------------------------------------------------------------
-- The API runs every request in a transaction that starts with:
--   SELECT set_config('app.school_id', '<school id from the login token>', true);
-- With no school set, current_school() is NULL and every table looks empty.
CREATE FUNCTION current_school() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.school_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name = 'school_id' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY one_school ON %I TO lms_app
                    USING (school_id = current_school()) WITH CHECK (school_id = current_school())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO lms_app', t);
  END LOOP;
END $$;

ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools FORCE ROW LEVEL SECURITY;
CREATE POLICY one_school ON schools TO lms_app USING (id = current_school());
GRANT SELECT ON schools, plans TO lms_app;

-- Only Top Solves sets these; a school may read its own.
REVOKE INSERT, UPDATE, DELETE ON school_limits, school_features, platform_invoices FROM lms_app;
REVOKE ALL ON admin_schools FROM lms_app;

-- Stripe events are recorded in the same transaction that adds the credits.
GRANT SELECT, INSERT ON webhook_events TO lms_app;

-- Attempt counters hold only hashes, so they need no school.
GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limits TO lms_app;

-- 3. PLATFORM ROLE ---------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['schools','school_limits','school_features','checklist_items','admin_schools',
                           'support_access','security_events','platform_invoices','audit_log'] LOOP
    EXECUTE format('CREATE POLICY platform ON %I TO lms_platform USING (true) WITH CHECK (true)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO lms_platform', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON plans, platform_admins TO lms_platform;

-- Locking an account needs an account's id, school and status: never its name, email or phone.
CREATE POLICY platform_select ON users FOR SELECT TO lms_platform USING (true);
CREATE POLICY platform_update ON users FOR UPDATE TO lms_platform USING (true) WITH CHECK (true);
GRANT SELECT (id, school_id, role, status), UPDATE (status, updated_at) ON users TO lms_platform;
CREATE POLICY platform_select ON refresh_tokens FOR SELECT TO lms_platform USING (true);
CREATE POLICY platform_update ON refresh_tokens FOR UPDATE TO lms_platform USING (true) WITH CHECK (true);
GRANT SELECT (id, school_id, user_id, revoked_at), UPDATE (revoked_at, updated_at) ON refresh_tokens TO lms_platform;

-- 4. NO DOUBLE BOOKINGS ----------------------------------------------------------------------------
-- The travel gap is inside blocked_from/blocked_to. '[)' lets one block start when another ends.
-- Statuses match OCCUPYING in packages/shared/src/state.ts.
ALTER TABLE bookings
  ADD CONSTRAINT booking_instructor_free EXCLUDE USING gist
    (instructor_id WITH =, tstzrange(blocked_from, blocked_to, '[)') WITH &&)
    WHERE (status IN ('HELD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')),
  ADD CONSTRAINT booking_resource_free EXCLUDE USING gist
    (resource_id WITH =, tstzrange(blocked_from, blocked_to, '[)') WITH &&)
    WHERE (status IN ('HELD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')),
  ADD CONSTRAINT booking_student_free EXCLUDE USING gist
    (student_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
    WHERE (status IN ('HELD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')),
  ADD CONSTRAINT booking_times CHECK
    (blocked_from <= starts_at AND starts_at < ends_at AND ends_at <= blocked_to AND minutes >= 0),
  ADD CONSTRAINT booking_hold CHECK
    ((status = 'HELD') = (held_until IS NOT NULL AND hold_reason IS NOT NULL));

-- 5. LISTS THAT ONLY GROW --------------------------------------------------------------------------
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['credit_entries','refunds','invoices','audit_log','security_events',
                           'policy_acceptances'] LOOP
    EXECUTE format('CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION refuse_change()', t);
    EXECUTE format('REVOKE UPDATE, DELETE ON %I FROM lms_app, lms_platform', t);
  END LOOP;
END $$;

-- 6. VALUES THAT MUST MAKE SENSE -------------------------------------------------------------------
ALTER TABLE credit_entries
  ADD CONSTRAINT credit_not_zero CHECK (minutes <> 0),
  ADD CONSTRAINT credit_note CHECK (reason <> 'ADJUSTMENT' OR length(trim(coalesce(note, ''))) > 0);
ALTER TABLE skill_ratings ADD CONSTRAINT rating_1_to_4 CHECK (rating BETWEEN 1 AND 4);
ALTER TABLE products ADD CONSTRAINT product_values CHECK
  (price_cents >= 0 AND ((type = 'PACKAGE' AND minutes > 0) OR (type <> 'PACKAGE' AND minutes IS NULL)));
ALTER TABLE payments ADD CONSTRAINT payment_positive CHECK (amount_cents > 0);
ALTER TABLE refunds ADD CONSTRAINT refund_positive CHECK (amount_cents > 0);
ALTER TABLE time_off
  ADD CONSTRAINT time_off_one_target CHECK (num_nonnulls(instructor_id, resource_id) = 1),
  ADD CONSTRAINT time_off_order CHECK (starts_at < ends_at);
ALTER TABLE instructor_hours ADD CONSTRAINT hours_valid CHECK
  (weekday BETWEEN 1 AND 7 AND start_time ~ '^([01]\d|2[0-3]):[0-5]\d$'
   AND end_time ~ '^([01]\d|2[0-3]):[0-5]\d$' AND start_time < end_time);
