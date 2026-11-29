-- Sprint 36 (Phase 10): the Universal Coding Engine of the AI Development Studio (spec Part 29, 31).
-- A coding task gives one AI (the coder) a job in one workspace. The coder can only read, search
-- and change files of that workspace; it never commits, pushes or runs anything. In "dual" mode a
-- second AI (the reviewer) checks the change and can send it back once or twice. Every step is
-- logged, so another AI can take over the work with the context and progress kept.

CREATE TABLE dev.tasks (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  workspace_id    uuid NOT NULL REFERENCES dev.workspaces(id),
  instruction     text NOT NULL CHECK (length(instruction) BETWEEN 1 AND 8000),
  mode            text NOT NULL CHECK (mode IN ('single', 'dual')),
  -- {providerId, model}
  coder           jsonb NOT NULL,
  reviewer        jsonb,
  failover        boolean NOT NULL DEFAULT false,
  continue_from   uuid REFERENCES dev.tasks(id),
  status          text NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  stage           text NOT NULL DEFAULT '' CHECK (length(stage) <= 300),
  summary         text CHECK (length(summary) <= 8000),
  -- {verdict: 'approve' | 'changes', notes}
  review          jsonb,
  rounds          integer NOT NULL DEFAULT 1 CHECK (rounds BETWEEN 1 AND 3),
  steps_taken     integer NOT NULL DEFAULT 0 CHECK (steps_taken >= 0),
  max_steps       integer NOT NULL CHECK (max_steps BETWEEN 1 AND 100),
  max_cost_usd    numeric(10, 4) NOT NULL CHECK (max_cost_usd > 0 AND max_cost_usd <= 50),
  cost_usd        numeric(14, 6) NOT NULL DEFAULT 0,
  error_code      text CHECK (length(error_code) <= 100),
  created_by      uuid NOT NULL REFERENCES identity.users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  started_at      timestamptz,
  finished_at     timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((mode = 'dual') = (reviewer IS NOT NULL))
);
CREATE INDEX dev_tasks_workspace ON dev.tasks (tenant_id, workspace_id, created_at DESC);
-- Only one AI works in a workspace at a time: AIs working in parallel need their own workspaces.
CREATE UNIQUE INDEX dev_tasks_one_active ON dev.tasks (workspace_id) WHERE status IN ('queued', 'running');

-- What the AIs did, step by step (insert only).
CREATE TABLE dev.task_steps (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES identity.tenants(id),
  task_id         uuid NOT NULL REFERENCES dev.tasks(id),
  seq             integer NOT NULL CHECK (seq >= 1),
  role            text NOT NULL CHECK (role IN ('coder', 'reviewer')),
  provider_id     uuid,
  model           text,
  action          text NOT NULL CHECK (action IN ('tree', 'read', 'search', 'write', 'edit', 'delete', 'finish', 'review', 'invalid', 'error')),
  path            text CHECK (length(path) <= 1000),
  thought         text CHECK (length(thought) <= 4000),
  -- The AI's reply as sent (file contents cut), and what MARIS answered.
  raw             text CHECK (length(raw) <= 40000),
  observation     text CHECK (length(observation) <= 40000),
  ok              boolean NOT NULL,
  cost_usd        numeric(14, 6),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, seq)
);

ALTER TABLE ai.provider_calls ADD COLUMN dev_task_id uuid REFERENCES dev.tasks(id);

ALTER TABLE dev.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY tasks_access ON dev.tasks
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

ALTER TABLE dev.task_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE dev.task_steps FORCE ROW LEVEL SECURITY;
CREATE POLICY task_steps_access ON dev.task_steps
  USING (tenant_id = maris_ctx.tenant_id())
  WITH CHECK (tenant_id = maris_ctx.tenant_id());

GRANT SELECT, INSERT, UPDATE ON dev.tasks TO maris_app;
GRANT SELECT, INSERT ON dev.task_steps TO maris_app;
