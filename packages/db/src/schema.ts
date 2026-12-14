import {
  bigint,
  boolean,
  customType,
  date,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// Mirrors migrations/*.sql. The SQL files are the source of truth for DDL and RLS.
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const identity = pgSchema('identity');
export const security = pgSchema('security');

export const tenants = identity.table('tenants', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  createdBy: uuid('created_by'),
  deletedAt: ts('deleted_at'),
  version: integer('version').notNull().default(1),
  /** Sample data for a DEMO (migration 0041): every screen shows a DEMO label. */
  isDemo: boolean('is_demo').notNull().default(false),
});

export const users = identity.table('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaTotpSecretEnc: text('mfa_totp_secret_enc'),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: ts('locked_until'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
  version: integer('version').notNull().default(1),
});

export const sessions = identity.table('sessions', {
  id: uuid('id').primaryKey(),
  userId: uuid('user_id').notNull(),
  tokenHash: bytea('token_hash').notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  revokedAt: ts('revoked_at'),
});

export const permissions = identity.table('permissions', {
  key: text('key').primaryKey(),
  description: text('description').notNull(),
});

export const roles = identity.table('roles', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  builtin: boolean('builtin').notNull().default(false),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  version: integer('version').notNull().default(1),
});

export const rolePermissions = identity.table(
  'role_permissions',
  {
    tenantId: uuid('tenant_id').notNull(),
    roleId: uuid('role_id').notNull(),
    permissionKey: text('permission_key').notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionKey] })],
);

export const tenantMembers = identity.table(
  'tenant_members',
  {
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    roleId: uuid('role_id').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    createdBy: uuid('created_by'),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] })],
);

export const auditLogs = security.table('audit_logs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  seq: bigint('seq', { mode: 'number' }).notNull(),
  actorUserId: uuid('actor_user_id'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  ip: text('ip'),
  createdAt: ts('created_at').notNull(),
  prevHash: text('prev_hash').notNull(),
  hash: text('hash').notNull(),
});

export const invitations = identity.table('invitations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  email: text('email').notNull(),
  roleId: uuid('role_id').notNull(),
  tokenHash: bytea('token_hash').notNull(),
  invitedBy: uuid('invited_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  acceptedAt: ts('accepted_at'),
  acceptedBy: uuid('accepted_by'),
  revokedAt: ts('revoked_at'),
});

export const secrets = security.table('secrets', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  ciphertext: text('ciphertext').notNull(),
  keyVersion: integer('key_version').notNull().default(1),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const work = pgSchema('work');

export const outboxEvents = work.table('outbox_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: ts('created_at').notNull().defaultNow(),
  publishedAt: ts('published_at'),
  attempts: integer('attempts').notNull().default(0),
});

export const ai = pgSchema('ai');

// numeric columns come back as strings from postgres.js; the API converts them.
export const aiProviders = ai.table('providers', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  kind: text('kind')
    .$type<'openai' | 'anthropic' | 'gemini' | 'ollama' | 'openai_compatible'>()
    .notNull(),
  baseUrl: text('base_url'),
  secretRef: text('secret_ref'),
  defaultModel: text('default_model').notNull(),
  priority: integer('priority').notNull().default(100),
  enabled: boolean('enabled').notNull().default(true),
  timeoutMs: integer('timeout_ms').notNull().default(60000),
  inputCostPerMtok: numeric('input_cost_per_mtok', { precision: 12, scale: 6 }),
  outputCostPerMtok: numeric('output_cost_per_mtok', { precision: 12, scale: 6 }),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const aiConversations = ai.table('conversations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  userId: uuid('user_id').notNull(),
  title: text('title').notNull(),
  providerId: uuid('provider_id'),
  model: text('model'),
  agentId: uuid('agent_id'),
  projectId: uuid('project_id'),
  mode: text('mode')
    .$type<'chat' | 'research' | 'command' | 'expert' | 'coding' | 'monitor' | 'software'>()
    .notNull()
    .default('chat'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const aiMessages = ai.table('messages', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  userId: uuid('user_id').notNull(),
  conversationId: uuid('conversation_id').notNull(),
  role: text('role').$type<'user' | 'assistant'>().notNull(),
  content: text('content').notNull().default(''),
  status: text('status')
    .$type<'streaming' | 'complete' | 'error' | 'cancelled'>()
    .notNull()
    .default('complete'),
  providerId: uuid('provider_id'),
  model: text('model'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }),
  latencyMs: integer('latency_ms'),
  errorCode: text('error_code'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const aiProviderCalls = ai.table('provider_calls', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  messageId: uuid('message_id'),
  providerId: uuid('provider_id').notNull(),
  model: text('model').notNull(),
  outcome: text('outcome')
    .$type<'ok' | 'error' | 'timeout' | 'circuit_open' | 'cancelled'>()
    .notNull(),
  errorCode: text('error_code'),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }),
  latencyMs: integer('latency_ms'),
  taskId: uuid('task_id'),
  councilId: uuid('council_id'),
  planId: uuid('plan_id'),
  /** A voice-over: the text item that was read aloud. */
  contentItemId: uuid('content_item_id'),
  /** An AI reply suggestion for an inbox conversation. */
  metaThreadId: uuid('meta_thread_id'),
  /** A coding task of the AI Development Studio. */
  devTaskId: uuid('dev_task_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export type AiAccessLevel =
  'read' | 'analyze' | 'plan' | 'prepare' | 'execute' | 'control' | 'develop' | 'deploy';

export const aiAgents = ai.table('agents', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  systemPrompt: text('system_prompt').notNull(),
  evalCriteria: text('eval_criteria'),
  providerId: uuid('provider_id'),
  model: text('model'),
  status: text('status').$type<'active' | 'paused'>().notNull().default('active'),
  templateKey: text('template_key'),
  accessLevel: text('access_level').$type<AiAccessLevel>().notNull().default('prepare'),
  version: integer('version').notNull().default(1),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const aiAgentVersions = ai.table('agent_versions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  agentId: uuid('agent_id').notNull(),
  version: integer('version').notNull(),
  config: jsonb('config').$type<Record<string, unknown>>().notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const aiProjects = ai.table('projects', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const aiMemories = ai.table('memories', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  projectId: uuid('project_id').notNull(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  pinned: boolean('pinned').notNull().default(false),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export type AiTaskStatus =
  'pending' | 'rejected' | 'queued' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled';

export const aiTasks = ai.table('tasks', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  createdBy: uuid('created_by').notNull(),
  title: text('title').notNull(),
  goal: text('goal').notNull(),
  scope: text('scope').notNull(),
  successCriteria: text('success_criteria').notNull(),
  permissions: text('permissions').array().notNull(),
  budgetUsd: numeric('budget_usd', { precision: 12, scale: 4 }).notNull(),
  agentId: uuid('agent_id'),
  projectId: uuid('project_id'),
  conversationId: uuid('conversation_id'),
  planId: uuid('plan_id'),
  stepIndex: integer('step_index'),
  requiredLevel: text('required_level').$type<AiAccessLevel>().notNull().default('prepare'),
  skillId: uuid('skill_id'),
  skillVersion: text('skill_version'),
  skillPrompt: text('skill_prompt'),
  timeoutSec: integer('timeout_sec'),
  workflowRunId: uuid('workflow_run_id'),
  workflowNodeId: text('workflow_node_id'),
  contentItemId: uuid('content_item_id'),
  /** A subtitle translation (Sprint 53): the prompt is sent as it is, the answer parsed back. */
  subtitleId: uuid('subtitle_id'),
  status: text('status').$type<AiTaskStatus>().notNull().default('pending'),
  progress: text('progress'),
  approvedBy: uuid('approved_by'),
  approvedAt: ts('approved_at'),
  decisionNote: text('decision_note'),
  result: text('result'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  attempts: integer('attempts').notNull().default(0),
  errorCode: text('error_code'),
  startedAt: ts('started_at'),
  finishedAt: ts('finished_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const aiBudgets = ai.table('budgets', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  providerId: uuid('provider_id'),
  monthlyUsd: numeric('monthly_usd', { precision: 12, scale: 2 }).notNull(),
  alertedMonth: text('alerted_month'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const aiControls = ai.table('controls', {
  tenantId: uuid('tenant_id').primaryKey(),
  emergencyStop: boolean('emergency_stop').notNull().default(false),
  reason: text('reason'),
  changedBy: uuid('changed_by').notNull(),
  changedAt: ts('changed_at').notNull().defaultNow(),
});

export const MODEL_CAPABILITY_KEYS = [
  'chat',
  'reasoning',
  'coding',
  'long_context',
  'vision',
  'fast',
  'low_cost',
] as const;

export const aiModels = ai.table('models', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  providerId: uuid('provider_id').notNull(),
  model: text('model').notNull(),
  capabilities: text('capabilities').array().notNull(),
  contextWindow: integer('context_window'),
  inputCostPerMtok: numeric('input_cost_per_mtok', { precision: 12, scale: 4 }),
  outputCostPerMtok: numeric('output_cost_per_mtok', { precision: 12, scale: 4 }),
  enabled: boolean('enabled').notNull().default(true),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export type AiCouncilStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export interface AiCouncilMember {
  providerId: string;
  model: string;
}

export const aiCouncils = ai.table('councils', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  createdBy: uuid('created_by').notNull(),
  question: text('question').notNull(),
  members: jsonb('members').$type<AiCouncilMember[]>().notNull(),
  critique: boolean('critique').notNull().default(true),
  maxCostUsd: numeric('max_cost_usd', { precision: 12, scale: 4 }).notNull(),
  projectId: uuid('project_id'),
  status: text('status').$type<AiCouncilStatus>().notNull().default('queued'),
  stage: text('stage'),
  synthesis: text('synthesis'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  errorCode: text('error_code'),
  startedAt: ts('started_at'),
  finishedAt: ts('finished_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const aiCouncilTurns = ai.table('council_turns', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  councilId: uuid('council_id').notNull(),
  stage: text('stage').$type<'answer' | 'critique' | 'synthesis'>().notNull(),
  memberIndex: integer('member_index').notNull(),
  providerId: uuid('provider_id'),
  model: text('model'),
  status: text('status').$type<'complete' | 'error' | 'cancelled'>().notNull(),
  content: text('content').notNull().default(''),
  errorCode: text('error_code'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }),
  latencyMs: integer('latency_ms'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export type AiFileKind = 'image' | 'text' | 'document' | 'video' | 'audio';

export const aiFiles = ai.table('files', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  uploadedBy: uuid('uploaded_by').notNull(),
  name: text('name').notNull(),
  mime: text('mime').notNull(),
  kind: text('kind').$type<AiFileKind>().notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  sha256: text('sha256').notNull(),
  storageKey: text('storage_key').notNull(),
  conversationId: uuid('conversation_id'),
  messageId: uuid('message_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export type AiPlanStatus = 'planning' | 'proposed' | 'accepted' | 'discarded' | 'failed';
export interface AiPlanStep {
  title: string;
  goal: string;
  scope: string;
  successCriteria: string;
  agentId: string | null;
  requiredLevel: AiAccessLevel;
  budgetUsd: number;
  note: string | null;
}

export const aiPlans = ai.table('plans', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  createdBy: uuid('created_by').notNull(),
  goal: text('goal').notNull(),
  projectId: uuid('project_id'),
  budgetUsd: numeric('budget_usd', { precision: 12, scale: 4 }).notNull(),
  status: text('status').$type<AiPlanStatus>().notNull().default('planning'),
  summary: text('summary'),
  steps: jsonb('steps').$type<AiPlanStep[]>().notNull().default([]),
  reportStatus: text('report_status').$type<'running' | 'completed' | 'failed'>(),
  report: text('report'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  errorCode: text('error_code'),
  acceptedBy: uuid('accepted_by'),
  acceptedAt: ts('accepted_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export interface AiSkillField {
  name: string;
  label: string;
  type: 'text' | 'long_text' | 'number' | 'choice';
  required: boolean;
  options?: string[];
  maxLength?: number;
}
export interface AiSkillManifestData {
  inputs: AiSkillField[];
  output: { format: 'markdown' };
  permissions: string[];
  dependencies: string[];
  compatibility: { maris: string };
  examples: { inputs: Record<string, string | number> }[];
}

export const aiSkills = ai.table('skills', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  version: text('version').notNull(),
  description: text('description').notNull(),
  author: text('author').notNull(),
  source: text('source').$type<'template' | 'created' | 'imported'>().notNull(),
  manifest: jsonb('manifest').$type<AiSkillManifestData>().notNull(),
  instructions: text('instructions').notNull(),
  successCriteria: text('success_criteria').notNull(),
  requiredLevel: text('required_level').$type<AiAccessLevel>().notNull().default('prepare'),
  budgetUsd: numeric('budget_usd', { precision: 12, scale: 4 }).notNull(),
  timeoutSec: integer('timeout_sec').notNull().default(120),
  checksum: text('checksum').notNull(),
  status: text('status').$type<'active' | 'paused'>().notNull().default('active'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

/** The workflow graph as stored; its shape is validated by the API (contracts `workflowGraphSchema`). */
export interface WorkGraphData {
  maxSteps: number;
  nodes: ({ id: string; type: string; label: string; next?: string | null } & Record<
    string,
    unknown
  >)[];
}
export type WorkflowRunStatus =
  'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed' | 'cancelled';
export type WorkflowWait =
  | { kind: 'task'; taskId: string }
  | { kind: 'approval' }
  | { kind: 'delay'; until: string }
  | { kind: 'connector'; callId: string };

export const workflowDefinitions = work.table('workflow_definitions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  source: text('source').$type<'template' | 'created' | 'imported' | 'copied'>().notNull(),
  status: text('status').$type<'active' | 'paused'>().notNull().default('active'),
  version: integer('version').notNull().default(1),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const workflowVersions = work.table('workflow_versions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  workflowId: uuid('workflow_id').notNull(),
  version: integer('version').notNull(),
  graph: jsonb('graph').$type<WorkGraphData>().notNull(),
  checksum: text('checksum').notNull(),
  note: text('note'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const workflowRuns = work.table('workflow_runs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  workflowId: uuid('workflow_id').notNull(),
  version: integer('version').notNull(),
  status: text('status').$type<WorkflowRunStatus>().notNull(),
  input: jsonb('input').$type<Record<string, string | number>>().notNull(),
  outputs: jsonb('outputs').$type<Record<string, string>>().notNull().default({}),
  currentNode: text('current_node'),
  wait: jsonb('wait').$type<WorkflowWait | null>(),
  checkpoint: jsonb('checkpoint').$type<{
    nodeId: string | null;
    outputs: Record<string, string>;
  } | null>(),
  stepsTaken: integer('steps_taken').notNull().default(0),
  budgetUsd: numeric('budget_usd', { precision: 12, scale: 4 }).notNull(),
  costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  startedBy: uuid('started_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
});

export const workflowRunSteps = work.table('workflow_run_steps', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  runId: uuid('run_id').notNull(),
  seq: integer('seq').notNull(),
  nodeId: text('node_id').notNull(),
  nodeType: text('node_type').notNull(),
  label: text('label').notNull(),
  status: text('status')
    .$type<'running' | 'waiting' | 'completed' | 'failed' | 'cancelled'>()
    .notNull(),
  input: text('input'),
  output: text('output'),
  taskId: uuid('task_id'),
  costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  startedAt: ts('started_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
});

export const integration = pgSchema('integration');

/** Stored connector parts; their shape is validated by the API (contracts `connectors.ts`). */
export type ConnectorAuthData =
  | { type: 'none' }
  | { type: 'bearer'; secret: string }
  | { type: 'header'; header: string; secret: string }
  | { type: 'query'; param: string; secret: string }
  | { type: 'path'; secret: string };
export interface ConnectorCapabilityData {
  key: string;
  label: string;
  description: string;
  risk: 'read' | 'write';
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  query: Record<string, string>;
  body: string | null;
  inputs: AiSkillManifestData['inputs'];
  outputPath: string | null;
}
export interface ConnectorWebhookData {
  workflowKey: string | null;
  runBudgetUsd: number;
}

export const connectors = integration.table('connectors', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  kind: text('kind').$type<'http' | 'webhook'>().notNull(),
  source: text('source').$type<'template' | 'created' | 'imported'>().notNull(),
  status: text('status').$type<'draft' | 'active' | 'paused'>().notNull().default('draft'),
  baseUrl: text('base_url'),
  auth: jsonb('auth').$type<ConnectorAuthData>().notNull(),
  headers: jsonb('headers').$type<Record<string, string>>().notNull().default({}),
  timeoutSec: integer('timeout_sec').notNull().default(15),
  capabilities: jsonb('capabilities').$type<ConnectorCapabilityData[]>().notNull().default([]),
  webhook: jsonb('webhook').$type<ConnectorWebhookData | null>(),
  webhookTokenHash: text('webhook_token_hash'),
  checksum: text('checksum').notNull(),
  activatedBy: uuid('activated_by'),
  activatedAt: ts('activated_at'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const connectorCalls = integration.table('connector_calls', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  connectorId: uuid('connector_id').notNull(),
  capability: text('capability').notNull(),
  risk: text('risk').$type<'read' | 'write'>().notNull(),
  status: text('status').$type<'pending' | 'ok' | 'failed'>().notNull().default('pending'),
  request: text('request').notNull(),
  httpStatus: integer('http_status'),
  durationMs: integer('duration_ms'),
  output: text('output'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  workflowRunId: uuid('workflow_run_id'),
  calledBy: uuid('called_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
});

export const webhookEvents = integration.table('webhook_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  connectorId: uuid('connector_id').notNull(),
  status: text('status').$type<'accepted' | 'rejected' | 'started'>().notNull(),
  detail: text('detail').notNull(),
  bodyExcerpt: text('body_excerpt').notNull().default(''),
  workflowRunId: uuid('workflow_run_id'),
  receivedAt: ts('received_at').notNull().defaultNow(),
});

export const ext = pgSchema('ext');

export type PluginSignatureStatus = 'trusted' | 'untrusted' | 'unsigned';
export type PluginComponentKind = 'skill' | 'connector' | 'workflow';

/** The installed manifest; its shape is validated by the API (contracts `plugins.ts`). */
export const plugins = ext.table('plugins', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  version: text('version').notNull(),
  description: text('description').notNull().default(''),
  author: text('author').notNull(),
  status: text('status')
    .$type<'installed' | 'active' | 'paused' | 'revoked'>()
    .notNull()
    .default('installed'),
  manifest: jsonb('manifest').$type<Record<string, unknown>>().notNull(),
  checksum: text('checksum').notNull(),
  signatureStatus: text('signature_status').$type<PluginSignatureStatus>().notNull(),
  signerKeyId: text('signer_key_id'),
  installedBy: uuid('installed_by').notNull(),
  activatedBy: uuid('activated_by'),
  activatedAt: ts('activated_at'),
  revokedReason: text('revoked_reason'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const pluginVersions = ext.table('plugin_versions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  pluginId: uuid('plugin_id').notNull(),
  version: text('version').notNull(),
  manifest: jsonb('manifest').$type<Record<string, unknown>>().notNull(),
  checksum: text('checksum').notNull(),
  signatureStatus: text('signature_status').$type<PluginSignatureStatus>().notNull(),
  installedBy: uuid('installed_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const pluginComponents = ext.table('plugin_components', {
  tenantId: uuid('tenant_id').notNull(),
  pluginId: uuid('plugin_id').notNull(),
  kind: text('kind').$type<PluginComponentKind>().notNull(),
  key: text('key').notNull(),
  componentId: uuid('component_id').notNull(),
});

export const trustedPublishers = ext.table('trusted_publishers', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  keyId: text('key_id').notNull(),
  name: text('name').notNull(),
  publicKey: text('public_key').notNull(),
  addedBy: uuid('added_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  revokedAt: ts('revoked_at'),
});

export const infra = pgSchema('infra');

export type DeviceKind =
  | 'server'
  | 'admin_pc'
  | 'staff_pc'
  | 'gpu_worker'
  | 'media_worker'
  | 'local_ai_worker'
  | 'code_runner';
export interface DeviceInfoData {
  hostname?: string;
  os?: string;
  arch?: string;
  cpuModel?: string;
  cpuCores?: number;
  ramTotalMb?: number;
  gpus?: { name: string; memTotalMb: number | null }[];
  agentVersion?: string;
}
export interface GpuSampleData {
  index: number;
  name: string;
  utilPct: number | null;
  memUsedMb: number | null;
  memTotalMb: number | null;
  tempC: number | null;
}

export const devices = infra.table('devices', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  kind: text('kind').$type<DeviceKind>().notNull(),
  status: text('status')
    .$type<'pending' | 'active' | 'paused' | 'revoked'>()
    .notNull()
    .default('pending'),
  pairingHash: text('pairing_hash'),
  pairingExpiresAt: ts('pairing_expires_at'),
  tokenHash: text('token_hash'),
  info: jsonb('info').$type<DeviceInfoData>().notNull().default({}),
  lastSeenAt: ts('last_seen_at'),
  lastIp: text('last_ip'),
  pairedAt: ts('paired_at'),
  maxJobs: integer('max_jobs').notNull().default(1),
  capabilities: text('capabilities').array().notNull().default([]),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export const deviceMetrics = infra.table('device_metrics', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  deviceId: uuid('device_id').notNull(),
  cpuPct: real('cpu_pct'),
  ramUsedMb: integer('ram_used_mb'),
  ramTotalMb: integer('ram_total_mb'),
  diskUsedGb: real('disk_used_gb'),
  diskTotalGb: real('disk_total_gb'),
  gpus: jsonb('gpus').$type<GpuSampleData[]>().notNull().default([]),
  cpuTempC: real('cpu_temp_c'),
  recordedAt: ts('recorded_at').notNull().defaultNow(),
});

export const deviceEvents = infra.table('device_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  deviceId: uuid('device_id').notNull(),
  level: text('level').$type<'info' | 'warning' | 'error'>().notNull(),
  kind: text('kind').notNull(),
  message: text('message').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export type WorkerJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export const workerJobs = infra.table('worker_jobs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
  status: text('status').$type<WorkerJobStatus>().notNull().default('queued'),
  priority: integer('priority').notNull().default(0),
  targetDeviceId: uuid('target_device_id'),
  targetKinds: text('target_kinds').array().$type<DeviceKind[]>().notNull().default([]),
  needGpu: boolean('need_gpu').notNull().default(false),
  minFreeRamMb: integer('min_free_ram_mb').notNull().default(0),
  timeoutSec: integer('timeout_sec').notNull().default(600),
  maxAttempts: integer('max_attempts').notNull().default(3),
  attempts: integer('attempts').notNull().default(0),
  deviceId: uuid('device_id'),
  excludedDeviceIds: uuid('excluded_device_ids').array().notNull().default([]),
  leaseExpiresAt: ts('lease_expires_at'),
  cancelRequested: boolean('cancel_requested').notNull().default(false),
  progress: integer('progress').notNull().default(0),
  progressNote: text('progress_note'),
  result: jsonb('result').$type<unknown>(),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  startedAt: ts('started_at'),
  finishedAt: ts('finished_at'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const workerJobLogs = infra.table('worker_job_logs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  jobId: uuid('job_id').notNull(),
  deviceId: uuid('device_id'),
  level: text('level').$type<'info' | 'warning' | 'error'>().notNull(),
  message: text('message').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------- content (Phase 6, Part 11)

export const content = pgSchema('content');

export const contentFolders = content.table('folders', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  library: text('library').$type<'source' | 'output'>().notNull(),
  name: text('name').notNull(),
  parentId: uuid('parent_id'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

export interface ProductFactsData {
  name: string;
  sku?: string;
  price?: number;
  currency?: string;
  url?: string;
  specs: { key: string; value: string }[];
}

export const contentAssets = content.table('assets', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  folderId: uuid('folder_id'),
  title: text('title').notNull(),
  kind: text('kind')
    .$type<'video' | 'image' | 'audio' | 'document' | 'text' | 'product' | 'reference'>()
    .notNull(),
  description: text('description'),
  body: text('body'),
  product: jsonb('product').$type<ProductFactsData | null>(),
  fileName: text('file_name'),
  mime: text('mime'),
  sizeBytes: bigint('size_bytes', { mode: 'number' }),
  storageKey: text('storage_key'),
  contentSha256: text('content_sha256').notNull(),
  source: text('source').$type<'upload' | 'manual' | 'connector' | 'url'>().notNull(),
  sourceRef: text('source_ref'),
  rightsStatus: text('rights_status')
    .$type<'owned' | 'licensed' | 'permission' | 'unknown' | 'restricted'>()
    .notNull()
    .default('unknown'),
  rightsHolder: text('rights_holder'),
  rightsNote: text('rights_note'),
  rightsExpiresAt: ts('rights_expires_at'),
  verifiedBy: uuid('verified_by'),
  verifiedAt: ts('verified_at'),
  tags: text('tags').array().notNull().default([]),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  archivedAt: ts('archived_at'),
});

export const contentItems = content.table('items', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  folderId: uuid('folder_id'),
  title: text('title').notNull(),
  kind: text('kind').$type<'video' | 'image' | 'text' | 'ad' | 'audio' | 'other'>().notNull(),
  language: text('language').notNull(),
  market: text('market'),
  platform: text('platform').$type<
    | 'facebook'
    | 'instagram'
    | 'tiktok'
    | 'youtube'
    | 'google'
    | 'website'
    | 'shopify'
    | 'email'
    | 'other'
  >(),
  status: text('status')
    .$type<'draft' | 'in_review' | 'approved' | 'rejected' | 'published' | 'archived'>()
    .notNull()
    .default('draft'),
  currentVersion: integer('current_version').notNull().default(0),
  tags: text('tags').array().notNull().default([]),
  reviewNote: text('review_note'),
  submittedBy: uuid('submitted_by'),
  submittedAt: ts('submitted_at'),
  reviewedBy: uuid('reviewed_by'),
  reviewedAt: ts('reviewed_at'),
  publishedUrl: text('published_url'),
  publishedAt: ts('published_at'),
  variantOf: uuid('variant_of'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const contentItemVersions = content.table('item_versions', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  itemId: uuid('item_id').notNull(),
  version: integer('version').notNull(),
  body: text('body'),
  fileName: text('file_name'),
  mime: text('mime'),
  sizeBytes: bigint('size_bytes', { mode: 'number' }),
  sha256: text('sha256'),
  storageKey: text('storage_key'),
  sourceAssetIds: uuid('source_asset_ids').array().notNull().default([]),
  skillId: uuid('skill_id'),
  skillVersion: text('skill_version'),
  workflowRunId: uuid('workflow_run_id'),
  aiTaskId: uuid('ai_task_id'),
  workerJobId: uuid('worker_job_id'),
  /** Read from the file when it was stored; null when unknown. */
  mediaWidth: integer('media_width'),
  mediaHeight: integer('media_height'),
  durationMs: integer('duration_ms'),
  note: text('note'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/** One output image of a media.image worker job (one per job and size). */
export const contentMediaOutputs = content.table('media_outputs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  jobId: uuid('job_id').notNull(),
  preset: text('preset').notNull(),
  itemId: uuid('item_id').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export type EditPlanStatus = 'previewing' | 'ready' | 'approved' | 'done' | 'rejected';

/** Edit plans for an image (Sprint 52): fixed media skills, previewed and approved before running. */
export const contentEditPlans = content.table('edit_plans', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  folderId: uuid('folder_id'),
  title: text('title').notNull(),
  recipe: text('recipe'),
  steps: jsonb('steps').$type<unknown[]>().notNull(),
  format: text('format').$type<'jpeg' | 'webp' | 'png'>().notNull(),
  status: text('status').$type<EditPlanStatus>().notNull(),
  previewJobId: uuid('preview_job_id'),
  previewKey: text('preview_key'),
  previewWidth: integer('preview_width'),
  previewHeight: integer('preview_height'),
  jobId: uuid('job_id'),
  itemId: uuid('item_id'),
  targetDeviceId: uuid('target_device_id'),
  createdBy: uuid('created_by').notNull(),
  decidedBy: uuid('decided_by'),
  decidedAt: ts('decided_at'),
  decisionNote: text('decision_note').notNull().default(''),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export type SubtitleStatus = 'transcribing' | 'translating' | 'ready' | 'failed';
export type SubtitleSource = 'speech' | 'translation' | 'import';
export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

export const contentSubtitles = content.table('subtitles', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  title: text('title').notNull(),
  language: text('language'),
  source: text('source').$type<SubtitleSource>().notNull(),
  fromId: uuid('from_id'),
  status: text('status').$type<SubtitleStatus>().notNull(),
  cues: jsonb('cues').$type<SubtitleCue[]>().notNull().default([]),
  revision: integer('revision').notNull().default(1),
  jobId: uuid('job_id'),
  taskId: uuid('task_id'),
  detectedLanguage: text('detected_language'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  updatedBy: uuid('updated_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** What an AI wrote about the scenes of one analysis (Sprint 59); `scenes` follows their order. */
export const contentSceneNotes = content.table('scene_notes', {
  jobId: uuid('job_id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  scenes: jsonb('scenes').$type<string[]>().notNull(),
  summary: text('summary').notNull(),
  providerId: uuid('provider_id'),
  model: text('model').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export type VisualVerdict = 'same' | 'minor' | 'changed';

/** What an AI found when it compared an image item with its source (Sprint 76). */
export const contentVisualChecks = content.table(
  'visual_checks',
  {
    itemId: uuid('item_id').notNull(),
    version: integer('version').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    sourceAssetId: uuid('source_asset_id').notNull(),
    verdict: text('verdict').$type<VisualVerdict>().notNull(),
    findings: jsonb('findings').$type<{ kind: string; note: string }[]>().notNull(),
    summary: text('summary').notNull(),
    providerId: uuid('provider_id'),
    model: text('model').notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.version] })],
);

export type LocalizationStatus = 'transcribing' | 'translating' | 'dubbing' | 'ready' | 'failed';

/** One run that makes a video ready for another language (Sprint 60): subtitle, then voice. */
export const contentLocalizations = content.table('localizations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  language: text('language').notNull(),
  dub: boolean('dub').notNull(),
  voice: text('voice').notNull(),
  /** How the voice should read (Sprint 89); null is the voice's own way. */
  style: text('style'),
  budgetUsd: numeric('budget_usd', { precision: 10, scale: 4 }).notNull(),
  status: text('status').$type<LocalizationStatus>().notNull(),
  speechSubtitleId: uuid('speech_subtitle_id'),
  subtitleId: uuid('subtitle_id'),
  voiceItemId: uuid('voice_item_id'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** A cloud AI making a short video from an image of the library (Sprint 77). */
export const contentVideoGenerations = content.table('video_generations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  /** The image the video should end on (Sprint 81). */
  endAssetId: uuid('end_asset_id'),
  model: text('model').notNull(),
  resolution: text('resolution').$type<'720p' | '1080p'>().notNull(),
  durationSec: integer('duration_sec').notNull(),
  prompt: text('prompt').notNull(),
  title: text('title'),
  folderId: uuid('folder_id'),
  status: text('status').$type<'submitted' | 'processing' | 'succeeded' | 'failed'>().notNull(),
  providerTask: text('provider_task').notNull(),
  message: text('message'),
  itemId: uuid('item_id'),
  costUsd: numeric('cost_usd', { precision: 10, scale: 4 }),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** One step of a kept plan of the AI Creative Director, as it was shown to the person. */
export interface CreativePlanStepRow {
  tool: string;
  label: string;
  where: string;
  assetId: string;
  assetTitle: string;
  assetKind: 'image' | 'video';
  note: string;
  count: number;
  seconds: number | null;
  costUsd: number | null;
  minutes: number;
  done: boolean;
}

/** A plan the AI Creative Director proposed, kept with the steps a person ticked (Sprint 84). */
export const contentCreativePlans = content.table('creative_plans', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  request: text('request').notNull(),
  folderId: uuid('folder_id'),
  summary: text('summary').notNull(),
  steps: jsonb('steps').$type<CreativePlanStepRow[]>().notNull(),
  totalUsd: numeric('total_usd', { precision: 10, scale: 3 }).notNull(),
  unpriced: integer('unpriced').notNull(),
  totalMinutes: integer('total_minutes').notNull(),
  dropped: integer('dropped').notNull(),
  assets: integer('assets').notNull(),
  model: text('model').notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export type ContentGenerationStatus = 'running' | 'done' | 'failed' | 'cancelled';

export const contentGenerations = content.table('generations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  itemId: uuid('item_id').notNull(),
  taskId: uuid('task_id').notNull(),
  mode: text('mode').$type<'write' | 'variant'>().notNull(),
  fromItemId: uuid('from_item_id'),
  fromVersion: integer('from_version'),
  productAssetIds: uuid('product_asset_ids').array().notNull().default([]),
  sourceAssetIds: uuid('source_asset_ids').array().notNull().default([]),
  brief: text('brief'),
  tone: text('tone'),
  allowedText: text('allowed_text').notNull().default(''),
  status: text('status').$type<ContentGenerationStatus>().notNull().default('running'),
  version: integer('version'),
  warnings: text('warnings').array().notNull().default([]),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
});

// Phase 7 (Sprint 21): Meta Control Center and the API Governor.
export const meta = pgSchema('meta');

export const metaApps = meta.table('apps', {
  tenantId: uuid('tenant_id').primaryKey(),
  appId: text('app_id').notNull(),
  appSecretName: text('app_secret_name').notNull(),
  graphVersion: text('graph_version').notNull(),
  budgets: jsonb('budgets').$type<Record<string, number>>().notNull().default({}),
  webhookVerifyToken: text('webhook_verify_token'),
  webhookLastAt: ts('webhook_last_at'),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const metaConnections = meta.table('connections', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  fbUserId: text('fb_user_id').notNull(),
  fbName: text('fb_name').notNull(),
  tokenSealed: text('token_sealed'),
  tokenExpiresAt: ts('token_expires_at'),
  scopes: text('scopes').array().notNull().default([]),
  declined: text('declined').array().notNull().default([]),
  status: text('status')
    .$type<'active' | 'expired' | 'invalid' | 'removed'>()
    .notNull()
    .default('active'),
  checkError: text('check_error'),
  connectedBy: uuid('connected_by').notNull(),
  connectedAt: ts('connected_at').notNull().defaultNow(),
  checkedAt: ts('checked_at'),
  syncedAt: ts('synced_at'),
  removedAt: ts('removed_at'),
});

export const metaAssets = meta.table('assets', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  connectionId: uuid('connection_id').notNull(),
  kind: text('kind').$type<'page' | 'instagram' | 'ad_account'>().notNull(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  username: text('username'),
  category: text('category'),
  pageId: uuid('page_id'),
  currency: text('currency'),
  timezone: text('timezone'),
  accountStatus: integer('account_status'),
  tasks: text('tasks').array().notNull().default([]),
  tokenSealed: text('token_sealed'),
  enabled: boolean('enabled').notNull().default(false),
  syncedAt: ts('synced_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
  inboxSyncedAt: ts('inbox_synced_at'),
  leadsSyncedAt: ts('leads_synced_at'),
  adsSyncedAt: ts('ads_synced_at'),
  adsStructureAt: ts('ads_structure_at'),
  adsDailyCap: bigint('ads_daily_cap', { mode: 'number' }),
  adsError: text('ads_error'),
});

export const apiCalls = integration.table('api_calls', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  provider: text('provider')
    .$type<'meta' | 'google' | 'tiktok' | 'shopify' | 'poscake'>()
    .notNull(),
  apiGroup: text('api_group').notNull(),
  method: text('method').$type<'GET' | 'POST' | 'PUT' | 'DELETE'>().notNull(),
  path: text('path').notNull(),
  assetId: uuid('asset_id'),
  outcome: text('outcome').$type<'ok' | 'failed' | 'refused'>().notNull(),
  httpStatus: integer('http_status'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  durationMs: integer('duration_ms'),
  usage: jsonb('usage').$type<Record<string, unknown>>(),
  // Sprint 26: Google quota units, and the YouTube channel a call was for.
  units: integer('units').notNull().default(0),
  googleChannelId: uuid('google_channel_id'),
  // Sprint 27: the TikTok account a call was for.
  tiktokAccountId: uuid('tiktok_account_id'),
  // Sprint 28: the Shopify or POSCake store a call was for.
  commerceStoreId: uuid('commerce_store_id'),
  calledBy: uuid('called_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const metaPosts = meta.table('posts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  itemId: uuid('item_id').notNull(),
  version: integer('version').notNull(),
  assetId: uuid('asset_id').notNull(),
  format: text('format')
    .$type<'feed' | 'photo' | 'video' | 'reel' | 'ig_image' | 'ig_reel'>()
    .notNull(),
  caption: text('caption'),
  link: text('link'),
  scheduledAt: ts('scheduled_at').notNull(),
  localDay: text('local_day').notNull(),
  status: text('status')
    .$type<'scheduled' | 'publishing' | 'processing' | 'published' | 'failed' | 'cancelled'>()
    .notNull()
    .default('scheduled'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull(),
  lockedUntil: ts('locked_until'),
  stage: jsonb('stage').$type<Record<string, string | number | boolean>>().notNull().default({}),
  externalId: text('external_id'),
  permalink: text('permalink'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  publishedAt: ts('published_at'),
});

export type MetaChannel = 'messenger' | 'ig_dm' | 'fb_comment' | 'ig_comment';

export const metaThreads = meta.table('threads', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  channel: text('channel').$type<MetaChannel>().notNull(),
  threadKey: text('thread_key').notNull(),
  customerId: text('customer_id').notNull(),
  customerName: text('customer_name'),
  postId: text('post_id'),
  status: text('status').$type<'open' | 'done'>().notNull().default('open'),
  assignedTo: uuid('assigned_to'),
  unread: integer('unread').notNull().default(0),
  snippet: text('snippet').notNull().default(''),
  lastMessageAt: ts('last_message_at').notNull(),
  lastInboundAt: ts('last_inbound_at'),
  aiSuggestion: text('ai_suggestion'),
  aiHandoff: boolean('ai_handoff').notNull().default(false),
  aiReason: text('ai_reason'),
  aiAt: ts('ai_at'),
  contactId: uuid('contact_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const metaMessages = meta.table('messages', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  threadId: uuid('thread_id').notNull(),
  direction: text('direction').$type<'in' | 'out'>().notNull(),
  externalId: text('external_id'),
  clientKey: uuid('client_key'),
  authorName: text('author_name'),
  body: text('body').notNull().default(''),
  attachments: jsonb('attachments')
    .$type<{ type: string; url: string | null }[]>()
    .notNull()
    .default([]),
  status: text('status').$type<'received' | 'sending' | 'sent' | 'failed' | 'unknown'>().notNull(),
  sentAt: ts('sent_at').notNull(),
  sentBy: uuid('sent_by'),
  aiAssisted: boolean('ai_assisted').notNull().default(false),
  localDay: text('local_day'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const metaWebhookEvents = meta.table('webhook_events', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  eventKey: text('event_key').notNull(),
  object: text('object').notNull(),
  field: text('field').notNull(),
  outcome: text('outcome').$type<'stored' | 'ignored'>().notNull(),
  detail: text('detail').notNull().default(''),
  receivedAt: ts('received_at').notNull().defaultNow(),
});

export const metaLeadForms = meta.table('lead_forms', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  enabled: boolean('enabled').notNull().default(true),
  lastLeadAt: ts('last_lead_at'),
  syncedAt: ts('synced_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const metaLeads = meta.table('leads', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  formId: uuid('form_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  externalId: text('external_id').notNull(),
  fields: jsonb('fields').$type<{ name: string; values: string[] }[]>().notNull().default([]),
  adId: text('ad_id'),
  adName: text('ad_name'),
  campaignId: text('campaign_id'),
  campaignName: text('campaign_name'),
  isOrganic: boolean('is_organic').notNull().default(false),
  platform: text('platform'),
  leadAt: ts('lead_at').notNull(),
  receivedVia: text('received_via').$type<'webhook' | 'sync'>().notNull(),
  contactId: uuid('contact_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------- CRM (Sprint 24)

export const crm = pgSchema('crm');

export type CrmStage = 'new' | 'contacted' | 'qualified' | 'won' | 'lost';
export type CrmSource = 'manual' | 'lead_ads' | MetaChannel | 'shopify' | 'poscake';

export const crmContacts = crm.table('contacts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  phoneNorm: text('phone_norm'),
  email: text('email'),
  emailNorm: text('email_norm'),
  stage: text('stage').$type<CrmStage>().notNull().default('new'),
  source: text('source').$type<CrmSource>().notNull(),
  ownerId: uuid('owner_id'),
  tags: text('tags').array().notNull().default([]),
  note: text('note').notNull().default(''),
  valueVnd: bigint('value_vnd', { mode: 'number' }),
  lostReason: text('lost_reason'),
  lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  archivedAt: ts('archived_at'),
});

export const crmActivities = crm.table('activities', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  contactId: uuid('contact_id').notNull(),
  kind: text('kind')
    .$type<
      'created' | 'note' | 'stage' | 'owner' | 'lead' | 'thread' | 'updated' | 'archived' | 'order'
    >()
    .notNull(),
  body: text('body').notNull().default(''),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  actorId: uuid('actor_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------- Meta Ads (Sprint 25)

export type AdLevel = 'campaign' | 'adset' | 'ad';

export const metaAdObjects = meta.table('ad_objects', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  assetId: uuid('asset_id').notNull(),
  level: text('level').$type<AdLevel>().notNull(),
  externalId: text('external_id').notNull(),
  campaignId: uuid('campaign_id'),
  adsetId: uuid('adset_id'),
  name: text('name').notNull(),
  status: text('status').notNull(),
  effectiveStatus: text('effective_status').notNull(),
  objective: text('objective'),
  dailyBudget: bigint('daily_budget', { mode: 'number' }),
  lifetimeBudget: bigint('lifetime_budget', { mode: 'number' }),
  present: boolean('present').notNull().default(true),
  syncedAt: ts('synced_at').notNull().defaultNow(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// numeric columns come back as strings.
export const metaAdInsights = meta.table(
  'ad_insights',
  {
    tenantId: uuid('tenant_id').notNull(),
    assetId: uuid('asset_id').notNull(),
    objectId: uuid('object_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    spend: numeric('spend', { precision: 18, scale: 2 }).notNull().default('0'),
    impressions: bigint('impressions', { mode: 'number' }).notNull().default(0),
    reach: bigint('reach', { mode: 'number' }).notNull().default(0),
    clicks: bigint('clicks', { mode: 'number' }).notNull().default(0),
    linkClicks: bigint('link_clicks', { mode: 'number' }).notNull().default(0),
    purchases: bigint('purchases', { mode: 'number' }).notNull().default(0),
    purchaseValue: numeric('purchase_value', { precision: 18, scale: 2 }).notNull().default('0'),
    leads: bigint('leads', { mode: 'number' }).notNull().default(0),
    messages: bigint('messages', { mode: 'number' }).notNull().default(0),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.objectId, t.day] })],
);

export type AdChangeStatus =
  'pending' | 'applying' | 'applied' | 'failed' | 'rejected' | 'cancelled';

export const metaAdChanges = meta.table('ad_changes', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  objectId: uuid('object_id').notNull(),
  kind: text('kind').$type<'status' | 'daily_budget'>().notNull(),
  fromValue: text('from_value'),
  toValue: text('to_value').notNull(),
  reason: text('reason').notNull().default(''),
  status: text('status').$type<AdChangeStatus>().notNull().default('pending'),
  needsApproval: boolean('needs_approval').notNull().default(false),
  requestedBy: uuid('requested_by'),
  decidedBy: uuid('decided_by'),
  decisionNote: text('decision_note'),
  error: text('error'),
  createdAt: ts('created_at').notNull().defaultNow(),
  decidedAt: ts('decided_at'),
  appliedAt: ts('applied_at'),
});

// Phase 8 (Sprint 26): Google Center and YouTube Center.
export const google = pgSchema('google');

export const googleApps = google.table('apps', {
  tenantId: uuid('tenant_id').primaryKey(),
  clientId: text('client_id').notNull(),
  clientSecretName: text('client_secret_name').notNull(),
  youtubeQuota: integer('youtube_quota').notNull().default(10000),
  youtubeAudited: boolean('youtube_audited').notNull().default(false),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const googleConnections = google.table('connections', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  googleSub: text('google_sub').notNull(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  refreshTokenSealed: text('refresh_token_sealed'),
  scopes: text('scopes').array().notNull().default([]),
  status: text('status').$type<'active' | 'invalid' | 'removed'>().notNull().default('active'),
  checkError: text('check_error'),
  connectedBy: uuid('connected_by').notNull(),
  connectedAt: ts('connected_at').notNull().defaultNow(),
  syncedAt: ts('synced_at'),
  removedAt: ts('removed_at'),
});

export const googleChannels = google.table('channels', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  connectionId: uuid('connection_id').notNull(),
  channelId: text('channel_id').notNull(),
  title: text('title').notNull(),
  customUrl: text('custom_url'),
  thumbnailUrl: text('thumbnail_url'),
  subscribers: bigint('subscribers', { mode: 'number' }),
  videos: bigint('videos', { mode: 'number' }),
  views: bigint('views', { mode: 'number' }),
  longUploads: text('long_uploads'),
  enabled: boolean('enabled').notNull().default(false),
  syncedAt: ts('synced_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
});

export const youtubeUploads = google.table('youtube_uploads', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  itemId: uuid('item_id').notNull(),
  version: integer('version').notNull(),
  channelId: uuid('channel_id').notNull(),
  format: text('format').$type<'video' | 'short'>().notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  tags: text('tags').array().notNull().default([]),
  categoryId: text('category_id').notNull(),
  privacy: text('privacy').$type<'public' | 'unlisted' | 'private'>().notNull(),
  publishAt: ts('publish_at'),
  madeForKids: boolean('made_for_kids').notNull(),
  syntheticMedia: boolean('synthetic_media').notNull().default(false),
  thumbnailItemId: uuid('thumbnail_item_id'),
  thumbnailVersion: integer('thumbnail_version'),
  status: text('status')
    .$type<'scheduled' | 'uploading' | 'processing' | 'published' | 'failed' | 'cancelled'>()
    .notNull()
    .default('scheduled'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull(),
  lockedUntil: ts('locked_until'),
  stage: jsonb('stage').$type<Record<string, string | number | boolean>>().notNull().default({}),
  videoId: text('video_id'),
  youtubePrivacy: text('youtube_privacy'),
  warnings: text('warnings').array().notNull().default([]),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  publishedAt: ts('published_at'),
});

// Phase 8 (Sprint 27): TikTok Center.
export const tiktok = pgSchema('tiktok');

export const tiktokApps = tiktok.table('apps', {
  tenantId: uuid('tenant_id').primaryKey(),
  clientKey: text('client_key').notNull(),
  clientSecretName: text('client_secret_name').notNull(),
  audited: boolean('audited').notNull().default(false),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export interface TiktokCreatorInfo {
  nickname: string | null;
  username: string | null;
  privacyOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxDurationSec: number | null;
  checkedAt: string;
}

export const tiktokAccounts = tiktok.table('accounts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  openId: text('open_id').notNull(),
  displayName: text('display_name').notNull(),
  username: text('username'),
  avatarUrl: text('avatar_url'),
  refreshTokenSealed: text('refresh_token_sealed'),
  refreshExpiresAt: ts('refresh_expires_at'),
  scopes: text('scopes').array().notNull().default([]),
  status: text('status').$type<'active' | 'invalid' | 'removed'>().notNull().default('active'),
  checkError: text('check_error'),
  enabled: boolean('enabled').notNull().default(true),
  followers: bigint('followers', { mode: 'number' }),
  following: bigint('following', { mode: 'number' }),
  likes: bigint('likes', { mode: 'number' }),
  videoCount: bigint('video_count', { mode: 'number' }),
  creator: jsonb('creator').$type<TiktokCreatorInfo>(),
  connectedBy: uuid('connected_by').notNull(),
  connectedAt: ts('connected_at').notNull().defaultNow(),
  syncedAt: ts('synced_at'),
  removedAt: ts('removed_at'),
});

export const tiktokPosts = tiktok.table('posts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  itemId: uuid('item_id').notNull(),
  version: integer('version').notNull(),
  accountId: uuid('account_id').notNull(),
  mode: text('mode').$type<'direct' | 'draft'>().notNull(),
  title: text('title').notNull().default(''),
  privacy: text('privacy').$type<
    'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY'
  >(),
  allowComment: boolean('allow_comment').notNull().default(false),
  allowDuet: boolean('allow_duet').notNull().default(false),
  allowStitch: boolean('allow_stitch').notNull().default(false),
  brandOrganic: boolean('brand_organic').notNull().default(false),
  brandedContent: boolean('branded_content').notNull().default(false),
  aigc: boolean('aigc').notNull().default(false),
  coverMs: integer('cover_ms').notNull().default(0),
  scheduledAt: ts('scheduled_at').notNull(),
  status: text('status')
    .$type<
      'scheduled' | 'uploading' | 'processing' | 'published' | 'in_inbox' | 'failed' | 'cancelled'
    >()
    .notNull()
    .default('scheduled'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull(),
  lockedUntil: ts('locked_until'),
  stage: jsonb('stage').$type<Record<string, string | number | boolean>>().notNull().default({}),
  publishId: text('publish_id'),
  postId: text('post_id'),
  warnings: text('warnings').array().notNull().default([]),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  publishedAt: ts('published_at'),
});

export const tiktokVideos = tiktok.table('videos', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  accountId: uuid('account_id').notNull(),
  videoId: text('video_id').notNull(),
  title: text('title').notNull().default(''),
  coverUrl: text('cover_url'),
  shareUrl: text('share_url'),
  postedAt: ts('posted_at'),
  durationSec: integer('duration_sec'),
  views: bigint('views', { mode: 'number' }),
  likes: bigint('likes', { mode: 'number' }),
  comments: bigint('comments', { mode: 'number' }),
  shares: bigint('shares', { mode: 'number' }),
  syncedAt: ts('synced_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------- Shopify and POSCake (Sprint 28)

export const commerce = pgSchema('commerce');

export type CommercePlatform = 'shopify' | 'poscake';
export type CommerceOrderState =
  | 'new'
  | 'confirmed'
  | 'shipping'
  | 'completed'
  | 'returned'
  | 'cancelled';

export type CommerceFinancialStatus =
  | 'pending'
  | 'paid'
  | 'partially_paid'
  | 'refunded'
  | 'partially_refunded'
  | 'voided'
  | 'other';

export const commerceStores = commerce.table('stores', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  platform: text('platform').$type<CommercePlatform>().notNull(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  clientId: text('client_id'),
  secretName: text('secret_name').notNull(),
  currency: text('currency').notNull().default('VND'),
  scopes: text('scopes').array().notNull().default([]),
  status: text('status').$type<'active' | 'invalid' | 'removed'>().notNull().default('active'),
  checkError: text('check_error'),
  enabled: boolean('enabled').notNull().default(true),
  ordersCursor: ts('orders_cursor'),
  syncedAt: ts('synced_at'),
  syncError: text('sync_error'),
  connectedBy: uuid('connected_by').notNull(),
  connectedAt: ts('connected_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
});

export const commerceLocations = commerce.table('locations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  storeId: uuid('store_id').notNull(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
});

export const commerceProducts = commerce.table('products', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  storeId: uuid('store_id').notNull(),
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  status: text('status').notNull(),
  productType: text('product_type'),
  vendor: text('vendor'),
  present: boolean('present').notNull().default(true),
  syncedAt: ts('synced_at').notNull().defaultNow(),
});

// numeric columns come back as strings.
export const commerceVariants = commerce.table('variants', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  storeId: uuid('store_id').notNull(),
  productId: uuid('product_id').notNull(),
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  sku: text('sku'),
  skuNorm: text('sku_norm'),
  barcode: text('barcode'),
  price: numeric('price', { precision: 16, scale: 2 }).notNull(),
  compareAt: numeric('compare_at', { precision: 16, scale: 2 }),
  inventoryItemId: text('inventory_item_id'),
  available: integer('available'),
  present: boolean('present').notNull().default(true),
  syncedAt: ts('synced_at').notNull().defaultNow(),
});

export const commerceStock = commerce.table(
  'stock',
  {
    tenantId: uuid('tenant_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    locationId: uuid('location_id').notNull(),
    available: integer('available').notNull(),
  },
  (t) => [primaryKey({ columns: [t.variantId, t.locationId] })],
);

export interface CommerceOrderItem {
  sku: string | null;
  title: string;
  quantity: number;
  price: number;
}

export const commerceOrders = commerce.table('orders', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  storeId: uuid('store_id').notNull(),
  externalId: text('external_id').notNull(),
  number: text('number').notNull(),
  state: text('state').$type<CommerceOrderState>().notNull(),
  rawStatus: text('raw_status').notNull(),
  total: numeric('total', { precision: 16, scale: 2 }).notNull().default('0'),
  currency: text('currency').notNull(),
  customerName: text('customer_name'),
  phone: text('phone'),
  email: text('email'),
  contactId: uuid('contact_id'),
  items: jsonb('items').$type<CommerceOrderItem[]>().notNull().default([]),
  // Sprint 31: the order's money as the store reports it; null until read again.
  subtotal: numeric('subtotal', { precision: 16, scale: 2 }),
  discount: numeric('discount', { precision: 16, scale: 2 }),
  shipping: numeric('shipping', { precision: 16, scale: 2 }),
  tax: numeric('tax', { precision: 16, scale: 2 }),
  refunded: numeric('refunded', { precision: 16, scale: 2 }),
  financialStatus: text('financial_status').$type<CommerceFinancialStatus>(),
  cancelledAt: ts('cancelled_at'),
  // Sprint 33: the sales channel as the store names it, where it ships to, the seller recorded.
  source: text('source'),
  country: text('country'),
  region: text('region'),
  seller: text('seller'),
  placedAt: ts('placed_at').notNull(),
  updatedExt: ts('updated_ext').notNull(),
  syncedAt: ts('synced_at').notNull().defaultNow(),
});

export const commerceChanges = commerce.table('changes', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  storeId: uuid('store_id').notNull(),
  variantId: uuid('variant_id').notNull(),
  kind: text('kind').$type<'price' | 'stock'>().notNull(),
  locationId: uuid('location_id'),
  oldValue: numeric('old_value', { precision: 16, scale: 2 }).notNull(),
  newValue: numeric('new_value', { precision: 16, scale: 2 }).notNull(),
  outcome: text('outcome').$type<'done' | 'failed' | 'conflict'>().notNull(),
  error: text('error'),
  requestedBy: uuid('requested_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ------------------------------------------------------------------ web (Sprint 29, Part 16/18)

export const web = pgSchema('web');

export interface WebSitemap {
  path: string;
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  isPending: boolean;
  errors: number;
  warnings: number;
  submitted: number | null;
  indexed: number | null;
}

export const webSites = web.table('sites', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  ga4Property: text('ga4_property'),
  ga4Name: text('ga4_name'),
  ga4ConnectionId: uuid('ga4_connection_id'),
  gscSite: text('gsc_site'),
  gscConnectionId: uuid('gsc_connection_id'),
  gscSitemaps: jsonb('gsc_sitemaps').$type<WebSitemap[]>().notNull().default([]),
  currency: text('currency'),
  enabled: boolean('enabled').notNull().default(true),
  syncedAt: ts('synced_at'),
  syncError: text('sync_error'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
});

export const webGa4Daily = web.table(
  'ga4_daily',
  {
    siteId: uuid('site_id').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    sessions: integer('sessions').notNull(),
    users: integer('users').notNull(),
    newUsers: integer('new_users').notNull(),
    views: integer('views').notNull(),
    keyEvents: numeric('key_events', { precision: 14, scale: 2 }).notNull(),
    engagementRate: numeric('engagement_rate', { precision: 6, scale: 4 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day] })],
);

export const webGscDaily = web.table(
  'gsc_daily',
  {
    siteId: uuid('site_id').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    clicks: integer('clicks').notNull(),
    impressions: integer('impressions').notNull(),
    ctr: numeric('ctr', { precision: 7, scale: 6 }).notNull(),
    position: numeric('position', { precision: 8, scale: 2 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day] })],
);

export type WebTopKind = 'ga4_page' | 'ga4_channel' | 'gsc_query' | 'gsc_page';

export const webTops = web.table(
  'tops',
  {
    siteId: uuid('site_id').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    kind: text('kind').$type<WebTopKind>().notNull(),
    key: text('key').notNull(),
    rank: integer('rank').notNull(),
    a: numeric('a', { precision: 16, scale: 4 }).notNull().default('0'),
    b: numeric('b', { precision: 16, scale: 4 }).notNull().default('0'),
    c: numeric('c', { precision: 16, scale: 4 }).notNull().default('0'),
    d: numeric('d', { precision: 16, scale: 4 }).notNull().default('0'),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.kind, t.key] })],
);

export const webChecks = web.table('checks', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  siteId: uuid('site_id').notNull(),
  status: text('status').$type<'running' | 'done' | 'failed'>().notNull(),
  pages: integer('pages').notNull().default(0),
  links: integer('links').notNull().default(0),
  errors: integer('errors').notNull().default(0),
  warnings: integer('warnings').notNull().default(0),
  avgMs: integer('avg_ms'),
  maxMs: integer('max_ms'),
  error: text('error'),
  requestedBy: uuid('requested_by').notNull(),
  startedAt: ts('started_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
});

export const webCheckIssues = web.table('check_issues', {
  id: uuid('id').primaryKey(),
  checkId: uuid('check_id').notNull(),
  tenantId: uuid('tenant_id').notNull(),
  severity: text('severity').$type<'error' | 'warning'>().notNull(),
  kind: text('kind').notNull(),
  url: text('url').notNull(),
  detail: text('detail').notNull().default(''),
});

// Phase 8 (Sprint 30): Google Ads and TikTok Ads in the Ads Command Center.
export const adsSchema = pgSchema('ads');

export type AdsPlatform = 'google_ads' | 'tiktok_ads';

export const adsSettings = adsSchema.table('settings', {
  tenantId: uuid('tenant_id').primaryKey(),
  googleDevTokenSecret: text('google_dev_token_secret'),
  tiktokAppId: text('tiktok_app_id'),
  tiktokSecretName: text('tiktok_secret_name'),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const adsTiktokAuths = adsSchema.table('tiktok_auths', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  tokenSealed: text('token_sealed'),
  advertiserIds: text('advertiser_ids').array().notNull().default([]),
  status: text('status').$type<'active' | 'invalid' | 'removed'>().notNull().default('active'),
  error: text('error'),
  connectedBy: uuid('connected_by').notNull(),
  connectedAt: ts('connected_at').notNull().defaultNow(),
});

export const adsAccounts = adsSchema.table('accounts', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  platform: text('platform').$type<AdsPlatform>().notNull(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  currency: text('currency'),
  timeZone: text('time_zone'),
  platformStatus: text('platform_status'),
  googleConnectionId: uuid('google_connection_id'),
  loginCustomerId: text('login_customer_id'),
  tiktokAuthId: uuid('tiktok_auth_id'),
  enabled: boolean('enabled').notNull().default(true),
  syncedAt: ts('synced_at'),
  syncError: text('sync_error'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
});

export const adsCampaigns = adsSchema.table('campaigns', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  accountId: uuid('account_id').notNull(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  status: text('status').notNull(),
  channel: text('channel'),
  dailyBudget: numeric('daily_budget', { precision: 18, scale: 2 }),
  present: boolean('present').notNull().default(true),
  syncedAt: ts('synced_at').notNull().defaultNow(),
});

export const adsCampaignDaily = adsSchema.table(
  'campaign_daily',
  {
    campaignId: uuid('campaign_id').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    accountId: uuid('account_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    spend: numeric('spend', { precision: 18, scale: 2 }).notNull().default('0'),
    impressions: bigint('impressions', { mode: 'number' }).notNull().default(0),
    clicks: bigint('clicks', { mode: 'number' }).notNull().default(0),
    conversions: numeric('conversions', { precision: 14, scale: 2 }).notNull().default('0'),
    conversionValue: numeric('conversion_value', { precision: 18, scale: 2 }).notNull().default('0'),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.day] })],
);

// ------------------------------------------------------------------ finance (Sprint 31, Part 21)

export const finance = pgSchema('finance');

export type FinanceFormulaKey = 'gross_revenue' | 'net_revenue' | 'gross_profit' | 'profit';

export const financeStoreSettings = finance.table('store_settings', {
  storeId: uuid('store_id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  counted: boolean('counted').notNull().default(true),
  feePercent: numeric('fee_percent', { precision: 5, scale: 2 }).notNull().default('0'),
  feePerOrder: numeric('fee_per_order', { precision: 16, scale: 2 }).notNull().default('0'),
  shippingCostPerOrder: numeric('shipping_cost_per_order', { precision: 16, scale: 2 }).notNull().default('0'),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const financeFormulas = finance.table('formulas', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').$type<FinanceFormulaKey>().notNull(),
  version: integer('version').notNull(),
  expression: text('expression').notNull(),
  note: text('note'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const financeNotDuplicates = finance.table(
  'not_duplicates',
  {
    tenantId: uuid('tenant_id').notNull(),
    orderId: uuid('order_id').notNull(),
    otherId: uuid('other_id').notNull(),
    decidedBy: uuid('decided_by').notNull(),
    decidedAt: ts('decided_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.otherId] })],
);

export interface FinanceCloseTotal {
  currency: string;
  orders: number;
  gross: number;
  net: number;
}

export const financeCloses = finance.table('closes', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  dayFrom: date('day_from', { mode: 'string' }).notNull(),
  dayTo: date('day_to', { mode: 'string' }).notNull(),
  totals: jsonb('totals').$type<FinanceCloseTotal[]>().notNull(),
  formulaVersions: jsonb('formula_versions').$type<Partial<Record<FinanceFormulaKey, number>>>().notNull(),
  note: text('note'),
  confirmedBy: uuid('confirmed_by').notNull(),
  confirmedAt: ts('confirmed_at').notNull().defaultNow(),
  reopenedBy: uuid('reopened_by'),
  reopenedAt: ts('reopened_at'),
  reopenReason: text('reopen_reason'),
});

export const financeUnitCosts = finance.table('unit_costs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  skuNorm: text('sku_norm').notNull(),
  sku: text('sku').notNull(),
  cost: numeric('cost', { precision: 16, scale: 2 }).notNull(),
  currency: text('currency').notNull(),
  effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
  setBy: uuid('set_by').notNull(),
  setAt: ts('set_at').notNull().defaultNow(),
});

export type FinanceExpenseCategory = 'rent' | 'salary' | 'utilities' | 'software' | 'logistics' | 'marketing' | 'other';

export const financeExpenses = finance.table('expenses', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  category: text('category').$type<FinanceExpenseCategory>().notNull(),
  description: text('description').notNull(),
  amount: numeric('amount', { precision: 16, scale: 2 }).notNull(),
  currency: text('currency').notNull(),
  dayFrom: date('day_from', { mode: 'string' }).notNull(),
  dayTo: date('day_to', { mode: 'string' }).notNull(),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedBy: uuid('deleted_by'),
  deletedAt: ts('deleted_at'),
});

// ------------------------------------------------------------------ AI Development Studio (Phase 10)

export const dev = pgSchema('dev');

export const devRepositories = dev.table('repositories', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  name: text('name').notNull(),
  remoteUrl: text('remote_url'),
  secretName: text('secret_name'),
  defaultBranch: text('default_branch').notNull(),
  status: text('status').$type<'cloning' | 'ready' | 'failed'>().notNull(),
  error: text('error'),
  fetchedAt: ts('fetched_at'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
  /** How to test the repository (DevTestProfile in @maris/contracts); null until set up. */
  testProfile: jsonb('test_profile').$type<Record<string, unknown>>(),
});

export const devWorkspaces = dev.table('workspaces', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  repoId: uuid('repo_id').notNull(),
  title: text('title').notNull(),
  branch: text('branch').notNull(),
  baseBranch: text('base_branch').notNull(),
  baseCommit: text('base_commit').notNull(),
  status: text('status').$type<'open' | 'discarded'>().notNull(),
  pushedCommit: text('pushed_commit'),
  pushedAt: ts('pushed_at'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  closedAt: ts('closed_at'),
});

export interface DevTaskAi {
  providerId: string;
  model: string;
}
export interface DevTaskReview {
  verdict: 'approve' | 'changes';
  notes: string;
}
export type DevTaskStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export const devTasks = dev.table('tasks', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  workspaceId: uuid('workspace_id').notNull(),
  instruction: text('instruction').notNull(),
  mode: text('mode').$type<'single' | 'dual'>().notNull(),
  coder: jsonb('coder').$type<DevTaskAi>().notNull(),
  reviewer: jsonb('reviewer').$type<DevTaskAi>(),
  failover: boolean('failover').notNull().default(false),
  continueFrom: uuid('continue_from'),
  status: text('status').$type<DevTaskStatus>().notNull(),
  stage: text('stage').notNull().default(''),
  summary: text('summary'),
  review: jsonb('review').$type<DevTaskReview>(),
  rounds: integer('rounds').notNull().default(1),
  stepsTaken: integer('steps_taken').notNull().default(0),
  maxSteps: integer('max_steps').notNull(),
  maxCostUsd: numeric('max_cost_usd', { precision: 10, scale: 4 }).notNull(),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  errorCode: text('error_code'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  startedAt: ts('started_at'),
  finishedAt: ts('finished_at'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  canTest: boolean('can_test').notNull().default(false),
});

export type DevStepAction = 'tree' | 'read' | 'search' | 'write' | 'edit' | 'delete' | 'test' | 'finish' | 'review' | 'invalid' | 'error';

export const devTaskSteps = dev.table('task_steps', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  taskId: uuid('task_id').notNull(),
  seq: integer('seq').notNull(),
  role: text('role').$type<'coder' | 'reviewer'>().notNull(),
  providerId: uuid('provider_id'),
  model: text('model'),
  action: text('action').$type<DevStepAction>().notNull(),
  path: text('path'),
  thought: text('thought'),
  raw: text('raw'),
  observation: text('observation'),
  ok: boolean('ok').notNull(),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export type DevTestRunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'cancelled';

export const devTestRuns = dev.table('test_runs', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  workspaceId: uuid('workspace_id').notNull(),
  taskId: uuid('task_id'),
  headCommit: text('head_commit').notNull(),
  treeSha: text('tree_sha').notNull(),
  profile: jsonb('profile').$type<Record<string, unknown>>().notNull(),
  workerJobId: uuid('worker_job_id'),
  status: text('status').$type<DevTestRunStatus>().notNull(),
  steps: jsonb('steps').$type<unknown[]>().notNull().default([]),
  errors: jsonb('errors').$type<unknown[]>().notNull().default([]),
  errorCount: integer('error_count').notNull().default(0),
  note: text('note'),
  durationMs: integer('duration_ms'),
  /** Build DEMO: [{index, page, status, ok, error}], null when the run had no DEMO. */
  demo: jsonb('demo').$type<unknown[]>(),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  finishedAt: ts('finished_at'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** Screenshots of a DEMO build, one per page of the run. */
export const devTestPreviews = dev.table('test_previews', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  runId: uuid('run_id').notNull(),
  idx: integer('idx').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  storageKey: text('storage_key').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export type DevUpgradeStatus = 'review' | 'approved' | 'rejected' | 'released' | 'rolled_back' | 'withdrawn';
export type DevCheckStatus = 'ok' | 'warn' | 'fail' | 'info';
export interface DevUpgradeFile {
  path: string;
  state: string;
  added: number;
  removed: number;
  level: number;
  reason: string;
}
export interface DevUpgradeCheck {
  key: string;
  status: DevCheckStatus;
  label: string;
  detail: string;
}

export const devUpgrades = dev.table('upgrades', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  repoId: uuid('repo_id').notNull(),
  workspaceId: uuid('workspace_id').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  level: integer('level').notNull(),
  computedLevel: integer('computed_level').notNull(),
  status: text('status').$type<DevUpgradeStatus>().notNull(),
  baseBranch: text('base_branch').notNull(),
  baseCommit: text('base_commit').notNull(),
  headCommit: text('head_commit').notNull(),
  treeSha: text('tree_sha').notNull(),
  files: jsonb('files').$type<DevUpgradeFile[]>().notNull().default([]),
  checks: jsonb('checks').$type<DevUpgradeCheck[]>().notNull().default([]),
  testRunId: uuid('test_run_id'),
  costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  createdBy: uuid('created_by').notNull(),
  decidedBy: uuid('decided_by'),
  decidedAt: ts('decided_at'),
  decisionNote: text('decision_note'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const devSigningKeys = dev.table('signing_keys', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  algorithm: text('algorithm').$type<'ed25519'>().notNull(),
  publicKey: text('public_key').notNull(),
  fingerprint: text('fingerprint').notNull(),
  privateSealed: text('private_sealed').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const devReleases = dev.table('releases', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  repoId: uuid('repo_id').notNull(),
  upgradeId: uuid('upgrade_id').notNull(),
  version: text('version').notNull(),
  branch: text('branch').notNull(),
  commit: text('commit').notNull(),
  previousCommit: text('previous_commit').notNull(),
  notes: text('notes').notNull(),
  manifest: jsonb('manifest').$type<Record<string, unknown>>().notNull(),
  signature: text('signature').notNull(),
  keyId: uuid('key_id').notNull(),
  pushed: boolean('pushed').notNull().default(false),
  status: text('status').$type<'released' | 'rolled_back'>().notNull(),
  rollbackCommit: text('rollback_commit'),
  rolledBackBy: uuid('rolled_back_by'),
  rolledBackAt: ts('rolled_back_at'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

// ---------------------------------------------------------------------------------------------
// Sprint 39: License Engine (spec Part 35)

export const license = pgSchema('license');

export interface LicenseUsageData {
  users: number;
  devices: number;
  aiUsdThisMonth: number;
  storageGb: number;
}

export const licenseIssuerKeys = license.table('issuer_keys', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  algorithm: text('algorithm').$type<'ed25519'>().notNull(),
  publicKey: text('public_key').notNull(),
  fingerprint: text('fingerprint').notNull(),
  privateSealed: text('private_sealed').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const licenseIssued = license.table('issued', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  customer: text('customer').notNull(),
  plan: text('plan').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  signature: text('signature').notNull(),
  keyId: uuid('key_id').notNull(),
  note: text('note').notNull().default(''),
  status: text('status').$type<'issued' | 'revoked'>().notNull(),
  revokedAt: ts('revoked_at'),
  revokedBy: uuid('revoked_by'),
  revokeReason: text('revoke_reason'),
  lastCheckAt: ts('last_check_at'),
  lastUsage: jsonb('last_usage').$type<LicenseUsageData | null>(),
  installations: jsonb('installations').$type<{ id: string; firstSeen: string; lastSeen: string }[]>().notNull().default([]),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const licenseActivations = license.table('activations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  licenseId: uuid('license_id').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  signature: text('signature').notNull(),
  keyFingerprint: text('key_fingerprint').notNull(),
  text: text('text').notNull(),
  status: text('status').$type<'active' | 'removed'>().notNull(),
  revokedAt: ts('revoked_at'),
  revokeReason: text('revoke_reason'),
  checkedAt: ts('checked_at'),
  checkOk: boolean('check_ok'),
  checkMessage: text('check_message'),
  activatedBy: uuid('activated_by').notNull(),
  activatedAt: ts('activated_at').notNull().defaultNow(),
  removedAt: ts('removed_at'),
});

// Sprint 40: Release Server and updates (migration 0039).
export const updates = pgSchema('updates');

export interface UpdateSbomEntry {
  name: string;
  version: string;
  license: string | null;
}

export const updatePackages = updates.table('packages', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  component: text('component').notNull(),
  name: text('name').notNull(),
  version: text('version').notNull(),
  channel: text('channel').notNull(),
  status: text('status').$type<'draft' | 'published' | 'withdrawn'>().notNull(),
  changelog: text('changelog').notNull().default(''),
  compatibility: jsonb('compatibility').$type<{ minServerVersion: string | null; fromVersion: string | null; notes: string }>().notNull(),
  migrationPlan: text('migration_plan').notNull().default(''),
  rollbackPlan: text('rollback_plan').notNull().default(''),
  testReport: text('test_report').notNull().default(''),
  sbom: jsonb('sbom').$type<UpdateSbomEntry[]>().notNull().default([]),
  fileName: text('file_name'),
  fileSize: bigint('file_size', { mode: 'number' }),
  fileSha256: text('file_sha256'),
  storageKey: text('storage_key'),
  releaseId: uuid('release_id'),
  manifest: jsonb('manifest').$type<Record<string, unknown> | null>(),
  signature: text('signature'),
  keyFingerprint: text('key_fingerprint'),
  rolloutPercent: integer('rollout_percent').notNull().default(0),
  canary: jsonb('canary').$type<string[]>().notNull().default([]),
  paused: boolean('paused').notNull().default(false),
  withdrawnAt: ts('withdrawn_at'),
  withdrawnBy: uuid('withdrawn_by'),
  withdrawReason: text('withdraw_reason'),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  publishedAt: ts('published_at'),
  publishedBy: uuid('published_by'),
});

export const updateInstallations = updates.table(
  'installations',
  {
    tenantId: uuid('tenant_id').notNull(),
    installationId: uuid('installation_id').notNull(),
    licenseId: uuid('license_id').notNull(),
    channel: text('channel').notNull(),
    versions: jsonb('versions').$type<Record<string, string>>().notNull().default({}),
    offered: jsonb('offered').$type<string[]>().notNull().default([]),
    firstSeen: ts('first_seen').notNull().defaultNow(),
    lastSeen: ts('last_seen').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.installationId] })],
);

export const updateClient = updates.table('client', {
  tenantId: uuid('tenant_id').primaryKey(),
  channel: text('channel').notNull().default('stable'),
  autoDownload: boolean('auto_download').notNull().default(false),
  feed: jsonb('feed').$type<Record<string, unknown> | null>(),
  feedSignature: text('feed_signature'),
  checkedAt: ts('checked_at'),
  checkOk: boolean('check_ok'),
  checkMessage: text('check_message'),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const updateDownloads = updates.table('downloads', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  packageId: uuid('package_id').notNull(),
  manifest: jsonb('manifest').$type<Record<string, unknown>>().notNull(),
  signature: text('signature').notNull(),
  storageKey: text('storage_key'),
  status: text('status').$type<'verified' | 'failed' | 'ready' | 'installed'>().notNull(),
  error: text('error'),
  rollback: boolean('rollback').notNull().default(false),
  previousVersion: text('previous_version'),
  downloadedBy: uuid('downloaded_by'),
  downloadedAt: ts('downloaded_at').notNull().defaultNow(),
  readyAt: ts('ready_at'),
  readyBy: uuid('ready_by'),
  installedAt: ts('installed_at'),
});

// Sprint 49: DEMO and the owner's acceptance of each center (migration 0041).
export const demoSchema = pgSchema('demo');
export type AcceptanceStatus = 'pass' | 'fail' | 'skip';
export const demoAcceptance = demoSchema.table(
  'acceptance',
  {
    tenantId: uuid('tenant_id').notNull(),
    center: text('center').notNull(),
    status: text('status').$type<AcceptanceStatus>().notNull(),
    note: text('note').notNull().default(''),
    decidedBy: uuid('decided_by').notNull(),
    decidedAt: ts('decided_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.center] })],
);

// ---------- B2B Engine (migration 0051) ----------
export const b2b = pgSchema('b2b');
export const b2bPortal = pgSchema('b2b_portal');

export type B2bEntityType = 'dealer' | 'distributor' | 'exclusive' | 'affiliate' | 'oem_client';
export type B2bCompanyStatus = 'submitted' | 'verifying' | 'approved' | 'rejected' | 'suspended';
export type B2bPartnerRole = 'owner' | 'buyer' | 'finance' | 'marketing' | 'viewer';
export type B2bVerificationKind = 'business_license' | 'tax_id' | 'address' | 'bank' | 'reference';
export type B2bDocumentKind = B2bVerificationKind | 'other';
export type B2bInviteRole = Exclude<B2bPartnerRole, 'owner'>;

export const b2bPortalSettings = b2b.table('portal_settings', {
  tenantId: uuid('tenant_id').primaryKey(),
  portalKey: text('portal_key').notNull(),
  registrationOpen: boolean('registration_open').notNull().default(false),
  updatedBy: uuid('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const b2bCompanies = b2b.table('companies', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  legalName: text('legal_name').notNull(),
  tradeName: text('trade_name'),
  country: text('country').notNull(),
  taxId: text('tax_id'),
  entityType: text('entity_type').$type<B2bEntityType>().notNull(),
  website: text('website'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  status: text('status').$type<B2bCompanyStatus>().notNull().default('submitted'),
  statusNote: text('status_note'),
  registeredBy: uuid('registered_by'),
  reviewedBy: uuid('reviewed_by'),
  decidedBy: uuid('decided_by'),
  decidedAt: ts('decided_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  version: integer('version').notNull().default(1),
  tierId: uuid('tier_id'),
});

export const b2bCompanyLocations = b2b.table('company_locations', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  companyId: uuid('company_id').notNull(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  region: text('region'),
  address: text('address'),
  isDefault: boolean('is_default').notNull().default(false),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  archivedAt: ts('archived_at'),
});

export const b2bCompanyUsers = b2b.table(
  'company_users',
  {
    tenantId: uuid('tenant_id').notNull(),
    companyId: uuid('company_id').notNull(),
    userId: uuid('user_id').notNull(),
    role: text('role').$type<B2bPartnerRole>().notNull(),
    locationIds: uuid('location_ids').array().notNull().default([]),
    status: text('status').$type<'active' | 'removed'>().notNull().default('active'),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.userId] })],
);

export const b2bVerifications = b2b.table('verifications', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  companyId: uuid('company_id').notNull(),
  kind: text('kind').$type<B2bVerificationKind>().notNull(),
  result: text('result').$type<'passed' | 'failed'>().notNull(),
  note: text('note').notNull().default(''),
  checkedBy: uuid('checked_by').notNull(),
  checkedAt: ts('checked_at').notNull().defaultNow(),
  documentId: uuid('document_id'),
});

export const b2bDocuments = b2b.table('documents', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  companyId: uuid('company_id').notNull(),
  kind: text('kind').$type<B2bDocumentKind>().notNull(),
  name: text('name').notNull(),
  mime: text('mime').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  sha256: text('sha256').notNull(),
  storageKey: text('storage_key').notNull(),
  uploadedBy: uuid('uploaded_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const b2bCompanyInvites = b2b.table('company_invites', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  companyId: uuid('company_id').notNull(),
  email: text('email').notNull(),
  role: text('role').$type<B2bInviteRole>().notNull(),
  tokenHash: bytea('token_hash').notNull(),
  invitedBy: uuid('invited_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  acceptedAt: ts('accepted_at'),
  acceptedBy: uuid('accepted_by'),
  revokedAt: ts('revoked_at'),
});

export const b2bTiers = b2b.table('tiers', {
  id: uuid('id').primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  key: text('key').notNull(),
  name: text('name').notNull(),
  rank: integer('rank').notNull(),
  description: text('description').notNull().default(''),
  rules: jsonb('rules').$type<Record<string, unknown>>().notNull().default({}),
  createdBy: uuid('created_by').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
  archivedAt: ts('archived_at'),
});

/** Portal views (read under the role maris_partner only). */
export const b2bPortalMyCompanies = b2bPortal
  .view('my_companies', {
    companyId: uuid('company_id').notNull(),
    tenantId: uuid('tenant_id').notNull(),
    tenantName: text('tenant_name').notNull(),
    legalName: text('legal_name').notNull(),
    tradeName: text('trade_name'),
    country: text('country').notNull(),
    entityType: text('entity_type').$type<B2bEntityType>().notNull(),
    status: text('status').$type<B2bCompanyStatus>().notNull(),
    role: text('role').$type<B2bPartnerRole>().notNull(),
    locationIds: uuid('location_ids').array().notNull(),
  })
  .existing();

export const b2bPortalCompany = b2bPortal
  .view('company', {
    id: uuid('id').notNull(),
    legalName: text('legal_name').notNull(),
    tradeName: text('trade_name'),
    country: text('country').notNull(),
    taxId: text('tax_id'),
    entityType: text('entity_type').$type<B2bEntityType>().notNull(),
    website: text('website'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    status: text('status').$type<B2bCompanyStatus>().notNull(),
    statusNote: text('status_note'),
    createdAt: ts('created_at').notNull(),
    decidedAt: ts('decided_at'),
    tierName: text('tier_name'),
  })
  .existing();

export const b2bPortalLocations = b2bPortal
  .view('locations', {
    id: uuid('id').notNull(),
    name: text('name').notNull(),
    country: text('country').notNull(),
    region: text('region'),
    address: text('address'),
    isDefault: boolean('is_default').notNull(),
  })
  .existing();

export const b2bPortalMembers = b2bPortal
  .view('members', {
    userId: uuid('user_id').notNull(),
    displayName: text('display_name').notNull(),
    email: text('email').notNull(),
    role: text('role').$type<B2bPartnerRole>().notNull(),
    locationIds: uuid('location_ids').array().notNull(),
    createdAt: ts('created_at').notNull(),
  })
  .existing();

export const b2bPortalDocuments = b2bPortal
  .view('documents', {
    id: uuid('id').notNull(),
    kind: text('kind').$type<B2bDocumentKind>().notNull(),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    createdAt: ts('created_at').notNull(),
    uploadedByName: text('uploaded_by_name').notNull(),
  })
  .existing();

export const b2bPortalInvites = b2bPortal
  .view('invites', {
    id: uuid('id').notNull(),
    email: text('email').notNull(),
    role: text('role').$type<B2bInviteRole>().notNull(),
    createdAt: ts('created_at').notNull(),
    expiresAt: ts('expires_at').notNull(),
    acceptedAt: ts('accepted_at'),
    revokedAt: ts('revoked_at'),
  })
  .existing();
