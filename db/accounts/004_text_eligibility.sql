-- CR-920 / N180: state-driven paid JevBench text checkout gate. Reserve/Release publishes one row per eligibility readback;
-- checkout reads the LATEST row by published_at and opens paid text only while it is fresh, unexpired and has headroom.
-- No row, an old row, 'no_eligible_draw' or any read error keeps paid text closed (fail closed). Append-only: rows are
-- never updated or deleted, so the history of what checkout could see stays auditable.
-- Idempotent; the runtime copy is TEXT_ELIGIBILITY_SCHEMA_SQL in lib/accounts-schema.mjs (test/priority-evaluation.test.mjs keeps them identical).
-- Applied by psql before deploy; the app re-applies it only on the paid-text gate path (never in the shared accountsDb() boot),
-- so a failure here closes paid text and nothing else.
DO $$
DECLARE schema_lock_acquired boolean := false;
BEGIN
  FOR lock_attempt IN 1..300 LOOP
    IF pg_try_advisory_xact_lock(hashtext('bh_accounts_priority_eval_schema')) THEN
      schema_lock_acquired := true;
      EXIT;
    END IF;
    PERFORM pg_sleep(0.1);
  END LOOP;
  IF NOT schema_lock_acquired THEN
    RAISE EXCEPTION 'Timed out waiting for accounts schema initialization' USING ERRCODE = '55P03';
  END IF;
  PERFORM set_config('lock_timeout', '2s', true);
END $$;

CREATE TABLE IF NOT EXISTS fastlane_text_eligibility (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  published_at timestamptz NOT NULL,
  source_entry text NOT NULL,
  route_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('eligible', 'no_eligible_draw')),
  eligible_complete_orders integer NOT NULL CHECK (eligible_complete_orders >= 0),
  valid_until timestamptz NOT NULL,
  readback_sha256 char(64) NOT NULL CHECK (readback_sha256 ~ '^[a-f0-9]{64}$'),
  -- Reviewed offer fields (id, comparisonDate or mode, closesAt) that textCheckoutOffer() validates; null when closed.
  offer jsonb CHECK (offer IS NULL OR jsonb_typeof(offer) = 'object')
);
CREATE INDEX IF NOT EXISTS fastlane_text_eligibility_published_idx ON fastlane_text_eligibility (published_at DESC, id DESC);
CREATE OR REPLACE FUNCTION fastlane_text_eligibility_append_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'fastlane_text_eligibility is append-only' USING ERRCODE = '55000';
END
$fn$;
-- Created once; no DROP on re-apply, so an app boot never takes an exclusive lock on a table checkout is reading.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'fastlane_text_eligibility_no_change'
                 AND tgrelid = 'fastlane_text_eligibility'::regclass) THEN
    CREATE TRIGGER fastlane_text_eligibility_no_change BEFORE UPDATE OR DELETE OR TRUNCATE ON fastlane_text_eligibility
      FOR EACH STATEMENT EXECUTE FUNCTION fastlane_text_eligibility_append_only();
  END IF;
END $$;
