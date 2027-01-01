-- Exclusive staging schema: no real personal data, no privileges on Sherlock.
BEGIN;
CREATE ROLE blitz_intent_stage_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
CREATE SCHEMA blitz_intent_stage;
REVOKE ALL ON SCHEMA blitz_intent_stage FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA blitz_intent_stage TO blitz_intent_stage_runtime;
CREATE TABLE blitz_intent_stage.requests (
 id uuid PRIMARY KEY,
 invite_hash text NOT NULL UNIQUE CHECK(invite_hash ~ '^[0-9a-f]{64}$'),
 revoke_hash text UNIQUE CHECK(revoke_hash IS NULL OR revoke_hash ~ '^[0-9a-f]{64}$'),
 product text NOT NULL CHECK(length(product) BETWEEN 1 AND 120),
 region text NOT NULL CHECK(length(region) BETWEEN 1 AND 120),
 product_key text NOT NULL CHECK(length(product_key) BETWEEN 1 AND 120),
 region_key text NOT NULL CHECK(length(region_key) BETWEEN 1 AND 120),
 buyer_type text NOT NULL CHECK(buyer_type IN ('pf','pj')),
 state text NOT NULL DEFAULT 'issued' CHECK(state IN ('issued','submitted','revoked')),
 created_at timestamptz NOT NULL,
 invite_until timestamptz NOT NULL,
 requested_at timestamptz,
 consented_at timestamptz,
 revoked_at timestamptz,
 quantity integer CHECK(quantity BETWEEN 1 AND 1000000),
 horizon text CHECK(horizon IN ('immediate','within_7_days','within_30_days','researching','unspecified')),
 contact text CHECK(contact IS NULL OR contact ~ '^[a-zA-Z0-9._+-]+@example[.]test$'),
 synthetic boolean NOT NULL DEFAULT true CHECK(synthetic),
 CHECK(invite_until > created_at AND invite_until <= created_at + interval '24 hours'),
 CHECK((state='issued' AND requested_at IS NULL AND consented_at IS NULL AND contact IS NULL AND revoke_hash IS NULL) OR
       (state='submitted' AND requested_at IS NOT NULL AND consented_at=requested_at AND contact IS NOT NULL AND quantity IS NOT NULL AND horizon IS NOT NULL AND revoke_hash IS NOT NULL AND revoked_at IS NULL) OR
       (state='revoked' AND revoked_at IS NOT NULL AND contact IS NULL AND requested_at IS NOT NULL AND consented_at IS NOT NULL AND revoke_hash IS NOT NULL))
);
ALTER TABLE blitz_intent_stage.requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE blitz_intent_stage.requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON blitz_intent_stage.requests FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT,INSERT,UPDATE ON blitz_intent_stage.requests TO blitz_intent_stage_runtime;
CREATE POLICY intent_stage_select ON blitz_intent_stage.requests FOR SELECT TO blitz_intent_stage_runtime USING(synthetic);
CREATE POLICY intent_stage_insert ON blitz_intent_stage.requests FOR INSERT TO blitz_intent_stage_runtime WITH CHECK(synthetic AND state='issued');
CREATE POLICY intent_stage_update ON blitz_intent_stage.requests FOR UPDATE TO blitz_intent_stage_runtime USING(synthetic) WITH CHECK(synthetic);
CREATE INDEX intent_stage_search ON blitz_intent_stage.requests(buyer_type,product_key,region_key,requested_at DESC) WHERE state='submitted';
COMMIT;
