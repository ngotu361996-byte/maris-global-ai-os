-- Sprint 37 (Phase 10): Test Center and Error Center of the AI Development Studio (spec Part 28, 29).
-- A test run takes a snapshot of a workspace (a Git tree object, uncommitted changes included,
-- ignored files such as node_modules and .env left out) and sends it to a Code Runner worker as a
-- job of kind dev.test. The worker runs the repository's set-up and test commands in throw-away
-- Docker containers; MARIS never runs a repository's code itself. Errors are read from the output.

-- How to test a repository: image, set-up command, steps, services. Null: not set up yet.
ALTER TABLE dev.repositories ADD COLUMN test_profile jsonb;

-- The AI may run the tests during a coding task (its creator could run them when it started).
ALTER TABLE dev.tasks ADD COLUMN can_test boolean NOT NULL DEFAULT false;
ALTER TABLE dev.task_steps DROP CONSTRAINT task_steps_action_check;
ALTER TABLE dev.task_steps ADD CONSTRAINT task_steps_action_check
  CHECK (action IN ('tree', 'read', 'search', 'write', 'edit', 'delete', 'test', 'finish', 'review', 'invalid', 'error'));

CREATE TABLE dev.test_runs (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  workspace_id    uuid NOT NULL REFERENCES dev.workspaces(id),
  -- Started by an AI coding task, or by a person (null).
  task_id         uuid REFERENCES dev.tasks(id),
  head_commit     text NOT NULL CHECK (head_commit ~ '^[0-9a-f]{40,64}$'),
  tree_sha        text NOT NULL CHECK (tree_sha ~ '^[0-9a-f]{40,64}$'),
  profile         jsonb NOT NULL,
  worker_job_id   uuid REFERENCES infra.worker_jobs(id),
  status          text NOT NULL CHECK (status IN ('queued', 'running', 'passed', 'failed', 'error', 'cancelled')),
  -- [{name, phase, exitCode, timedOut, skipped, durationMs, output, truncated}]
  steps           jsonb NOT NULL DEFAULT '[]',
  -- [{step, kind, file, line, column, code, message}]
  errors          jsonb NOT NULL DEFAULT '[]',
  error_count     integer NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  note            text CHECK (length(note) <= 1000),
  duration_ms     integer,
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dev_test_runs_workspace ON dev.test_runs (tenant_id, workspace_id, created_at DESC);
CREATE INDEX dev_test_runs_job ON dev.test_runs (worker_job_id);

ALTER TABLE dev.test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.test_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY test_runs_access ON dev.test_runs
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE ON dev.test_runs TO maris_app;
