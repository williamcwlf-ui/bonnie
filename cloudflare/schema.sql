CREATE TABLE IF NOT EXISTS workspace_links (
  guild_id TEXT PRIMARY KEY NOT NULL,
  workspace_id INTEGER NOT NULL,
  api_url TEXT NOT NULL,
  api_key TEXT,
  linked_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS session_announcement_settings (
  guild_id TEXT PRIMARY KEY NOT NULL,
  channel_id TEXT NOT NULL,
  role_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  reminder_minutes INTEGER NOT NULL DEFAULT 15,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS session_announcements (
  guild_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  status TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  reminded_at INTEGER,
  announced_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, session_id)
);

CREATE INDEX IF NOT EXISTS session_announcements_guild_id_idx
  ON session_announcements (guild_id);
