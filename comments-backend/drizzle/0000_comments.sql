CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY NOT NULL,
  stall TEXT NOT NULL,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 300),
  created_at INTEGER NOT NULL,
  peer TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'hidden'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS comments_public ON comments(stall, status, created_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS comments_rate_peer ON comments(peer, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS comments_recent ON comments(created_at);
