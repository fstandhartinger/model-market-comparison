// CR-5.2: the runtime copy of db/accounts/001_init.sql (the standalone build does not ship the .sql
// file). test/account-sync.test.mjs asserts both stay identical.
export const ACCOUNTS_SCHEMA_SQL = `-- CR-5.2: Benchmark Heaven accounts. Kept in its own database (ACCOUNTS_DATABASE_URL), apart from the
-- optional dataset database (DATABASE_URL). CR-5.5: only the Google account id, email, name and
-- avatar URL are stored about a person, plus their saved presets and settings.
-- Serialize concurrent process initialization with a bounded wait, then bound DDL locks.
-- Runtime sends this migration as one query; the installer uses --single-transaction.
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

CREATE TABLE IF NOT EXISTS bh_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub text NOT NULL UNIQUE,
  email text NOT NULL,
  name text,
  image text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bh_user_data (
  user_id uuid PRIMARY KEY REFERENCES bh_users(id) ON DELETE CASCADE,
  presets jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bh_priority_evaluation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL CHECK (length(email) <= 254),
  model_name text NOT NULL CHECK (length(model_name) BETWEEN 1 AND 120),
  model_link text NOT NULL DEFAULT '',
  code_link text NOT NULL DEFAULT '',
  access_type text NOT NULL CHECK (access_type IN ('open_weights', 'api_endpoint')),
  access_instructions text NOT NULL CHECK (length(access_instructions) BETWEEN 4 AND 800),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1200),
  benchmarks text[] NOT NULL CHECK (
    cardinality(benchmarks) BETWEEN 1 AND 2
    AND benchmarks <@ ARRAY['jevbench', 'imagejevbench']::text[]
  ),
  visibility text NOT NULL CHECK (visibility IN ('public', 'private')),
  pricing_tier text NOT NULL CHECK (pricing_tier IN ('api_or_small_open', 'large_open_gpu')),
  unit_amount integer NOT NULL CHECK (unit_amount IN (4900, 9900)),
  quantity smallint NOT NULL CHECK (quantity BETWEEN 1 AND 2),
  base_amount integer NOT NULL CHECK (base_amount = unit_amount * quantity),
  currency text NOT NULL DEFAULT 'usd' CHECK (currency = 'usd'),
  stripe_mode text NOT NULL CHECK (stripe_mode IN ('test', 'live')),
  checkout_session_id text UNIQUE,
  checkout_url text,
  payment_intent_id text UNIQUE,
  amount_total integer CHECK (amount_total IS NULL OR amount_total >= base_amount),
  status text NOT NULL DEFAULT 'checkout_pending' CHECK (status IN (
    'checkout_pending', 'checkout_failed', 'paid', 'review_passed', 'refund_due',
    'refund_pending', 'refunded', 'completed', 'expired'
  )),
  review_passed_at timestamptz,
  result_delivered_at timestamptz,
  refund_id text UNIQUE,
  refund_idempotency_key text,
  refund_attempts integer NOT NULL DEFAULT 0 CHECK (refund_attempts >= 0),
  refund_status text,
  refunded_at timestamptz,
  notification_status text NOT NULL DEFAULT 'not_due' CHECK (notification_status IN ('not_due', 'pending', 'sending', 'sent')),
  notification_attempts integer NOT NULL DEFAULT 0 CHECK (notification_attempts >= 0),
  last_notification_attempt_at timestamptz
);
CREATE INDEX IF NOT EXISTS bh_priority_eval_due_refund_idx
  ON bh_priority_evaluation_requests (review_passed_at)
  WHERE status = 'review_passed' AND result_delivered_at IS NULL;
CREATE INDEX IF NOT EXISTS bh_priority_eval_notification_idx
  ON bh_priority_evaluation_requests (created_at)
  WHERE status = 'paid' AND notification_status = 'pending';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS ranked_checkout_offer jsonb;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS checkout_expired_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS checkout_dispatch_started_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS review_basis text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS result_url text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_reason text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_attention_notified_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_attention_notified_state text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_attempt_seq integer NOT NULL DEFAULT 0;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS pickup_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS pickup_job_dir text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS pickup_owner text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS pickup_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS last_pickup_attempt_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS board_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS confirmation_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS review_email_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS delivery_email_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refusal_email_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS customer_hold_started_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS customer_hold_reason text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS sla_paused_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS sla_24h_alerted_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS sla_36h_alerted_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS evaluation_status text NOT NULL DEFAULT 'pending';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS release_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS release_job_dir text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS synthetic_test boolean NOT NULL DEFAULT false;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS mail_last_checked_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS evaluation_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS release_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS sla_24h_alert_claimed_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS sla_36h_alert_claimed_at timestamptz;
-- CR-276 (Florian, 3 Oct 2026): every fast-lane refund needs his recorded approval; fixable
-- source-review failures become change requests that the customer can resubmit.
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_decision text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_decided_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS refund_decision_ref text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS change_request_email_status text NOT NULL DEFAULT 'not_due';
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS resubmission_count integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS bh_priority_eval_customer_mail_events (
  gmail_message_id text PRIMARY KEY,
  gmail_thread_id text,
  request_id uuid NOT NULL REFERENCES bh_priority_evaluation_requests(id) ON DELETE CASCADE,
  sender_email text NOT NULL,
  subject text NOT NULL,
  received_at timestamptz NOT NULL,
  summary text NOT NULL,
  body_file text NOT NULL,
  notification_status text NOT NULL DEFAULT 'pending' CHECK (notification_status IN ('pending','sending','sent','failed')),
  board_status text NOT NULL DEFAULT 'pending' CHECK (board_status IN ('pending','sending','sent','failed')),
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bh_priority_eval_customer_mail_pending_idx
  ON bh_priority_eval_customer_mail_events (received_at)
  WHERE notification_status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS bh_priority_eval_customer_mail_sending_idx
  ON bh_priority_eval_customer_mail_events (updated_at)
  WHERE notification_status='sending' OR board_status='sending';
CREATE TABLE IF NOT EXISTS bh_priority_eval_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  request_id uuid REFERENCES bh_priority_evaluation_requests(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

UPDATE bh_priority_evaluation_requests SET refund_attempt_seq=GREATEST(refund_attempts,refund_attention_notified_attempts,CASE WHEN refund_id IS NOT NULL OR refund_idempotency_key IS NOT NULL THEN 1 ELSE 0 END)
WHERE refund_attempt_seq < GREATEST(refund_attempts,refund_attention_notified_attempts,CASE WHEN refund_id IS NOT NULL OR refund_idempotency_key IS NOT NULL THEN 1 ELSE 0 END);

-- Exact approved transactional envelopes; the trusted host stages, shared sender claims.
CREATE TABLE IF NOT EXISTS bh_priority_eval_transactional_mail (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES bh_priority_evaluation_requests(id),
  template_key text NOT NULL CHECK (template_key IN ('payment_confirmation_v1','review_passed_v1','result_private_v1','result_public_v1')),
  recipient text NOT NULL, subject text NOT NULL,
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[a-f0-9]{64}$'),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','sending','sent','uncertain')),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  claimed_at timestamptz, sent_at timestamptz,
  UNIQUE (request_id,template_key)
);

-- One reviewed customer-only envelope for Strands Decider v2 E2B.
ALTER TABLE bh_priority_eval_transactional_mail
  ADD COLUMN IF NOT EXISTS artifact_sha256 text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'bh_priority_eval_transactional_mail'::regclass
      AND conname = 'bh_priority_eval_mail_envelope_check'
  ) THEN
    ALTER TABLE bh_priority_eval_transactional_mail
      DROP CONSTRAINT IF EXISTS bh_priority_eval_transactional_mail_template_key_check,
      DROP CONSTRAINT IF EXISTS bh_priority_eval_mail_decisor_v163_template_scope_check,
      ADD CONSTRAINT bh_priority_eval_mail_envelope_check CHECK (
        (template_key IN ('payment_confirmation_v1','review_passed_v1','result_private_v1','result_public_v1')
          AND artifact_sha256 IS NULL)
        OR
        (template_key = 'decisor_result_public_v163_correction'
          AND request_id = '3687485f-5a51-4964-bd9a-73973f3494d7'
          AND artifact_sha256 IS NULL)
        OR
        (template_key = 'result_0616c39d_customer_only_v1'
          AND request_id = '0616c39d-e505-4365-b9e8-db157fc67539'
          AND artifact_sha256 IS NOT NULL
          AND artifact_sha256 ~ '^[a-f0-9]{64}$'
          AND expires_at <= TIMESTAMPTZ '2026-11-22 19:53:27+00')
      );
  END IF;
END $$;
`;

// CR-251: the runtime copy of db/accounts/002_model_submissions.sql (the public /submit page). Run after ACCOUNTS_SCHEMA_SQL.
export const MODEL_SUBMISSIONS_SCHEMA_SQL = `-- CR-251: public /submit page. One row per model submission (regular queue or fast lane). Idempotent; the runtime
-- copy is MODEL_SUBMISSIONS_SCHEMA_SQL in lib/accounts-schema.mjs (test/cr-251-model-submission.test.mjs keeps them identical).
-- The API key is stored only as RSA-OAEP/AES-GCM ciphertext (lib/submission-crypto.mjs); it is deleted after the evaluation.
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

CREATE TABLE IF NOT EXISTS bh_model_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  model_name text,
  github_url text,
  huggingface_url text,
  api_url text,
  description text,
  contact_email text NOT NULL,
  contact_x text,
  benchmarks text[] NOT NULL,
  followup_benchmark text,
  followup_key text,
  followup_name text,
  followup_rank int,
  api_key_ciphertext text,
  api_key_present boolean NOT NULL DEFAULT false,
  api_key_deleted_at timestamptz,
  fast_lane boolean NOT NULL DEFAULT false,
  priority_request_id uuid REFERENCES bh_priority_evaluation_requests(id),
  status text NOT NULL DEFAULT 'queued',
  queued_at timestamptz,
  ip_hash text NOT NULL,
  stripe_mode text,
  intake_synced_at timestamptz,
  confirmation_status text NOT NULL DEFAULT 'pending',
  confirmation_attempts int NOT NULL DEFAULT 0,
  admin_note text
);
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS followup_benchmark text;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS followup_key text;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS followup_name text;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS followup_rank int;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS api_key_ciphertext text;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS api_key_present boolean NOT NULL DEFAULT false;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS api_key_deleted_at timestamptz;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS fast_lane boolean NOT NULL DEFAULT false;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS priority_request_id uuid REFERENCES bh_priority_evaluation_requests(id);
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS queued_at timestamptz;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS stripe_mode text;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS intake_synced_at timestamptz;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS confirmation_status text NOT NULL DEFAULT 'pending';
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS confirmation_attempts int NOT NULL DEFAULT 0;
ALTER TABLE bh_model_submissions ADD COLUMN IF NOT EXISTS admin_note text;
-- status: awaiting_payment | queued | in_evaluation | evaluated | rejected | spam | withdrawn
-- confirmation_status: pending | sent | failed | skipped
CREATE INDEX IF NOT EXISTS bh_model_submissions_status_queued_idx ON bh_model_submissions (status, queued_at);
CREATE INDEX IF NOT EXISTS bh_model_submissions_ip_idx ON bh_model_submissions (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS bh_model_submissions_created_idx ON bh_model_submissions (created_at);
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS model_submission_id uuid;
`;
export const INTAKE_REVIEW_SCHEMA_SQL = `-- Fast-lane SLA (Nov 2026): pre-payment intake check. Orders that fail the automatic check (unsupported runtime, private
-- endpoint, over the GPU cap) are stored as 'awaiting_review' WITHOUT a Stripe session; an agent approves them and the customer
-- pays through /api/priority-evaluation/pay/<id>?token=... . The 48-hour clock still starts at paid_at only.
-- Idempotent; the runtime copy is INTAKE_REVIEW_SCHEMA_SQL in lib/accounts-schema.mjs (test/priority-intake.test.mjs keeps them identical).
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

ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS intake_check jsonb;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS intake_approved_at timestamptz;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS intake_approved_by text;
ALTER TABLE bh_priority_evaluation_requests ADD COLUMN IF NOT EXISTS pay_token_hash text;
-- Only the constraint on a database that does not know the new statuses yet is replaced (no table rewrite on later boots).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'bh_priority_evaluation_requests'::regclass
      AND conname = 'bh_priority_evaluation_requests_status_check'
      AND pg_get_constraintdef(oid) LIKE '%awaiting_review%'
  ) THEN
    ALTER TABLE bh_priority_evaluation_requests DROP CONSTRAINT IF EXISTS bh_priority_evaluation_requests_status_check;
    ALTER TABLE bh_priority_evaluation_requests ADD CONSTRAINT bh_priority_evaluation_requests_status_check CHECK (status IN (
      'checkout_pending', 'checkout_failed', 'paid', 'review_passed', 'refund_due',
      'refund_pending', 'refunded', 'completed', 'expired', 'awaiting_review', 'intake_declined'
    ));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS bh_priority_eval_awaiting_review_idx
  ON bh_priority_evaluation_requests (created_at) WHERE status = 'awaiting_review';
CREATE INDEX IF NOT EXISTS bh_priority_eval_email_created_idx
  ON bh_priority_evaluation_requests (lower(email), created_at);
`;
// CR-920 / N180: the runtime copy of db/accounts/004_text_eligibility.sql. Run only by the text gate loader, after accountsDb().
export const TEXT_ELIGIBILITY_SCHEMA_SQL = `-- CR-920 / N180: state-driven paid JevBench text checkout gate. Reserve/Release publishes one row per eligibility readback;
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
`;
