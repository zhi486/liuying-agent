-- 保留现有截止时间与派发记录，同时兼容经协商的 MCP 任务窗口。
ALTER TABLE agent_mcp_invocations RENAME TO agent_mcp_invocations_before_deadline;
ALTER TABLE agent_cloud_tasks RENAME TO agent_cloud_tasks_before_deadline;

CREATE TABLE IF NOT EXISTS agent_cloud_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES agent_budget_accounts(owner_id),
  device_id TEXT NOT NULL,
  client_request_id TEXT NOT NULL,
  payload_digest TEXT CHECK (payload_digest IS NULL OR length(payload_digest) = 64),
  payload_expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','completed','failed','blocked','cancelled','timed_out')),
  reason TEXT,
  accepted_at INTEGER NOT NULL,
  deadline_at INTEGER NOT NULL CHECK (deadline_at IN (accepted_at + 30000, accepted_at + 60000)),
  updated_at INTEGER NOT NULL CHECK (updated_at >= accepted_at),
  execution_hash TEXT CHECK (execution_hash IS NULL OR length(execution_hash) = 64),
  result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
  result_expires_at INTEGER,
  result_state TEXT NOT NULL DEFAULT 'none' CHECK (result_state IN ('none','available','acknowledged','expired','withdrawn')),
  FOREIGN KEY (device_id, owner_id) REFERENCES agent_devices(id, owner_id),
  UNIQUE (owner_id, client_request_id),
  CHECK (COALESCE((status IN ('queued','running','completed') AND reason IS NULL)
    OR (status = 'cancelled' AND reason IN ('cancelled','device_revoked','consent_revoked'))
    OR (status = 'timed_out' AND reason = 'deadline')
    OR (status = 'failed' AND reason IN ('invalid_task','invalid_model_output','budget_unavailable','model_unavailable','usage_invalid','usage_limit'))
    OR (status = 'blocked' AND reason IN ('consent_required','scope_denied','duplicate_tool','tool_limit','step_limit','budget_denied','invalid_tool')), 0)),
  CHECK (status <> 'running' OR execution_hash IS NOT NULL),
  CHECK (COALESCE((result_state = 'available' AND result_json IS NOT NULL AND result_expires_at IS NOT NULL
      AND status NOT IN ('queued','running') AND json_extract(result_json, '$.status') = status)
    OR (result_state <> 'available' AND result_json IS NULL), 0))
);


-- 只保存派发意图与结果摘要；参数正文、结果正文和第三方密钥均不入库。
CREATE TABLE IF NOT EXISTS agent_mcp_invocations (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  owner_id TEXT NOT NULL REFERENCES agent_budget_accounts(owner_id),
  device_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES agent_cloud_tasks(id),
  execution_hash TEXT NOT NULL CHECK (length(execution_hash) = 64),
  call_id TEXT NOT NULL CHECK (length(call_id) BETWEEN 1 AND 80),
  service_id TEXT NOT NULL CHECK (length(service_id) = 36),
  endpoint TEXT NOT NULL CHECK (length(endpoint) <= 2048),
  service_revision TEXT NOT NULL CHECK (length(service_revision) = 36),
  catalog_fingerprint TEXT NOT NULL CHECK (length(catalog_fingerprint) = 64),
  model_name TEXT NOT NULL CHECK (length(model_name) <= 48),
  tool_name TEXT NOT NULL CHECK (length(tool_name) BETWEEN 1 AND 128),
  mode TEXT NOT NULL CHECK (mode IN ('read','confirm')),
  arguments_digest TEXT NOT NULL CHECK (length(arguments_digest) = 64),
  intent_digest TEXT NOT NULL CHECK (length(intent_digest) = 64),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','denied','may_have_dispatched','completed')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at AND expires_at <= created_at + 30000),
  confirmed_at INTEGER,
  dispatched_at INTEGER,
  result_digest TEXT CHECK (result_digest IS NULL OR length(result_digest) = 64),
  result_is_error INTEGER CHECK (result_is_error IS NULL OR result_is_error IN (0,1)),
  FOREIGN KEY (device_id, owner_id) REFERENCES agent_devices(id, owner_id),
  UNIQUE (task_id, call_id),
  UNIQUE (task_id, service_id, tool_name, arguments_digest),
  CHECK (status != 'pending' OR (mode = 'confirm' AND confirmed_at IS NULL)),
  CHECK (mode != 'confirm' OR status NOT IN ('approved','may_have_dispatched','completed') OR confirmed_at IS NOT NULL),
  CHECK (confirmed_at IS NULL OR (confirmed_at >= created_at AND confirmed_at < expires_at)),
  CHECK ((status IN ('may_have_dispatched','completed')) = (dispatched_at IS NOT NULL)),
  CHECK (dispatched_at IS NULL OR (dispatched_at >= created_at AND dispatched_at < expires_at)),
  CHECK ((status = 'completed') = (result_digest IS NOT NULL)),
  CHECK ((status = 'completed') = (result_is_error IS NOT NULL))
);

INSERT INTO agent_cloud_tasks SELECT * FROM agent_cloud_tasks_before_deadline;
INSERT INTO agent_mcp_invocations SELECT * FROM agent_mcp_invocations_before_deadline;

DROP TABLE agent_mcp_invocations_before_deadline;
DROP TABLE agent_cloud_tasks_before_deadline;

CREATE UNIQUE INDEX IF NOT EXISTS agent_cloud_one_active
ON agent_cloud_tasks(owner_id) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS agent_cloud_device ON agent_cloud_tasks(device_id, status);

CREATE INDEX IF NOT EXISTS agent_mcp_invocation_device ON agent_mcp_invocations(owner_id, device_id, id);

