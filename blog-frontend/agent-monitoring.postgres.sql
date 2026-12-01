
-- Agent monitoring PostgreSQL schema
-- Timestamp fields preserve Unix milliseconds.

BEGIN;

CREATE TABLE agent_investigations (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  api_path TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  record_json TEXT NOT NULL
);

CREATE TABLE agent_issues (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL,
  latest_investigation_id TEXT NOT NULL,
  last_detected_at BIGINT NOT NULL,
  record_json TEXT NOT NULL
);

CREATE TABLE agent_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_started_at BIGINT NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 0),
  expires_at BIGINT NOT NULL
);

CREATE TABLE api_request_logs (
  id TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  duration BIGINT NOT NULL,
  timestamp BIGINT NOT NULL,
  user_agent TEXT,
  request_fingerprint TEXT,
  is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_of TEXT,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  operations_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE api_request_reservations (
  request_id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  timestamp BIGINT NOT NULL
);

CREATE TABLE agent_history_migrations (
  migration_id TEXT PRIMARY KEY,
  completed_at BIGINT NOT NULL
);

-- Agent investigation indexes
CREATE INDEX idx_agent_investigations_path_created
  ON agent_investigations(api_path, created_at);

CREATE INDEX idx_agent_investigations_task
  ON agent_investigations(task_id);

-- Agent issue indexes
CREATE INDEX idx_agent_issues_fingerprint
  ON agent_issues(fingerprint);

CREATE INDEX idx_agent_issues_latest_investigation
  ON agent_issues(latest_investigation_id);

CREATE INDEX idx_agent_issues_status_detected
  ON agent_issues(status, last_detected_at);

-- Rate limit index
CREATE INDEX idx_agent_rate_limits_expires
  ON agent_rate_limits(expires_at);

-- API log indexes
CREATE INDEX idx_api_logs_path_method
  ON api_request_logs(path, method);

CREATE INDEX idx_api_logs_timestamp
  ON api_request_logs(timestamp);

-- Duplicate reservation index
CREATE INDEX idx_reservations_fingerprint_timestamp
  ON api_request_reservations(fingerprint, timestamp);

COMMIT;
