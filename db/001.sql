BEGIN;
CREATE SCHEMA IF NOT EXISTS vmh;
REVOKE ALL ON SCHEMA vmh FROM PUBLIC;
CREATE TABLE IF NOT EXISTS vmh.accounts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
 password_hash text NOT NULL, role text NOT NULL DEFAULT 'citizen' CHECK(role IN ('citizen','collector','bbmp')),
 enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vmh.sessions(
 digest text PRIMARY KEY, account uuid NOT NULL REFERENCES vmh.accounts ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS vmh.limits(
 bucket text PRIMARY KEY, hits integer NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS vmh.dispatch(
 id integer PRIMARY KEY CHECK(id=1), snapshot jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vmh.jobs(
 id text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES vmh.accounts, kind text NOT NULL CHECK(kind IN ('signal','report')),
 item jsonb NOT NULL, proof jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS by_resident ON vmh.jobs(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS by_status ON vmh.jobs((item->>'status'));
CREATE TABLE IF NOT EXISTS vmh.assets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES vmh.accounts,
 content bytea NOT NULL, job_id text REFERENCES vmh.jobs, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assets_by_job ON vmh.assets(job_id);
CREATE TABLE IF NOT EXISTS vmh.actions(
 seq bigserial PRIMARY KEY, actor uuid NOT NULL REFERENCES vmh.accounts, key text NOT NULL,
 operation text NOT NULL, job_id text, receipt jsonb, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(actor,key)
);
CREATE INDEX IF NOT EXISTS actions_by_job ON vmh.actions(job_id);
COMMIT;
