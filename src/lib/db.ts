import { DatabaseSync } from "node:sqlite";
import path from "path";
import fs from "fs";

const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new DatabaseSync(path.join(dataDir, "whosfree.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS vibes (
    id TEXT PRIMARY KEY,
    message TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'hang',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    display_name TEXT,
    session_id TEXT,
    waves INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_vibes_created ON vibes(created_at);

  CREATE TABLE IF NOT EXISTS vibe_waves (
    vibe_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    lat REAL,
    lng REAL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (vibe_id, session_id)
  );

  CREATE TABLE IF NOT EXISTS reports (
    vibe_id TEXT NOT NULL,
    reporter_session TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (vibe_id, reporter_session)
  );

  CREATE TABLE IF NOT EXISTS vibe_messages (
    id TEXT PRIMARY KEY,
    vibe_id TEXT NOT NULL,
    session_id TEXT,
    display_name TEXT,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_vibe_messages_vibe ON vibe_messages(vibe_id, created_at);

  CREATE TABLE IF NOT EXISTS blocks (
    blocker_session TEXT NOT NULL,
    blocked_session TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (blocker_session, blocked_session)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    display_name TEXT,
    created_at INTEGER NOT NULL
  );
`);

// migrate: add hidden flag to vibes if missing
const vibeCols = db.prepare("PRAGMA table_info(vibes)").all() as { name: string }[];
if (!vibeCols.some((c) => c.name === "hidden")) {
  db.exec("ALTER TABLE vibes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0");
}

// migrate: add location columns to vibe_waves if missing
const waveCols = db.prepare("PRAGMA table_info(vibe_waves)").all() as { name: string }[];
if (!waveCols.some((c) => c.name === "lat")) {
  db.exec("ALTER TABLE vibe_waves ADD COLUMN lat REAL");
}
if (!waveCols.some((c) => c.name === "lng")) {
  db.exec("ALTER TABLE vibe_waves ADD COLUMN lng REAL");
}

export interface VibeRow {
  id: string;
  message: string;
  category: string;
  lat: number;
  lng: number;
  display_name: string | null;
  session_id: string | null;
  waves: number;
  created_at: number;
  hidden: number;
}

export function purgeExpiredVibes(cutoff: number): void {
  db.prepare(
    `DELETE FROM vibe_waves WHERE vibe_id IN (SELECT id FROM vibes WHERE created_at <= ?)`
  ).run(cutoff);
  db.prepare(
    `DELETE FROM vibe_messages WHERE vibe_id IN (SELECT id FROM vibes WHERE created_at <= ?)`
  ).run(cutoff);
  db.prepare("DELETE FROM vibes WHERE created_at <= ?").run(cutoff);
}

export function getActiveVibes(cutoff: number): VibeRow[] {
  return db
    .prepare("SELECT * FROM vibes WHERE created_at > ? AND hidden = 0 ORDER BY created_at DESC")
    .all(cutoff) as unknown as VibeRow[];
}

export function insertVibe(v: {
  id: string;
  message: string;
  category: string;
  lat: number;
  lng: number;
  displayName: string | null;
  sessionId: string | null;
}): void {
  db.prepare(
    `INSERT INTO vibes (id, message, category, lat, lng, display_name, session_id, waves, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    v.id,
    v.message,
    v.category,
    v.lat,
    v.lng,
    v.displayName,
    v.sessionId,
    Date.now()
  );
}

export function addWave(
  vibeId: string,
  sessionId: string,
  lat?: number,
  lng?: number
): boolean {
  const res = db
    .prepare(
      "INSERT OR IGNORE INTO vibe_waves (vibe_id, session_id, lat, lng, created_at) VALUES (?, ?, ?, ?, ?)"
    )
    .run(vibeId, sessionId, lat ?? null, lng ?? null, Date.now());
  if (res.changes === 0 && lat !== undefined && lng !== undefined) {
    // already waved before — refresh stored location
    db.prepare(
      "UPDATE vibe_waves SET lat = ?, lng = ? WHERE vibe_id = ? AND session_id = ?"
    ).run(lat, lng, vibeId, sessionId);
  }
  return res.changes > 0;
}

export interface WaveLocation {
  lat: number;
  lng: number;
  created_at: number;
}

export function getVibeWaveLocations(vibeId: string): WaveLocation[] {
  return db
    .prepare(
      "SELECT lat, lng, created_at FROM vibe_waves WHERE vibe_id = ? AND lat IS NOT NULL AND lng IS NOT NULL ORDER BY created_at ASC LIMIT 50"
    )
    .all(vibeId) as unknown as WaveLocation[];
}

export function countWaves(vibeId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM vibe_waves WHERE vibe_id = ?")
    .get(vibeId) as { n: number };
  return row.n;
}

export function getWaveCounts(cutoff: number): Map<string, number> {
  const rows = db
    .prepare(
      `SELECT vw.vibe_id AS id, COUNT(*) AS n FROM vibe_waves vw
       JOIN vibes v ON v.id = vw.vibe_id
       WHERE v.created_at > ? GROUP BY vw.vibe_id`
    )
    .all(cutoff) as unknown as { id: string; n: number }[];
  return new Map(rows.map((r) => [r.id, r.n]));
}

export function getWavedVibeIds(sessionId: string, cutoff: number): Set<string> {
  const rows = db
    .prepare(
      `SELECT vw.vibe_id AS id FROM vibe_waves vw
       JOIN vibes v ON v.id = vw.vibe_id
       WHERE vw.session_id = ? AND v.created_at > ?`
    )
    .all(sessionId, cutoff) as unknown as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

export function getVibe(id: string): VibeRow | undefined {
  return db.prepare("SELECT * FROM vibes WHERE id = ?").get(id) as
    | VibeRow
    | undefined;
}

export function getSession(id: string): { id: string; display_name: string | null } | undefined {
  return db.prepare("SELECT id, display_name FROM sessions WHERE id = ?").get(id) as
    | { id: string; display_name: string | null }
    | undefined;
}

export function upsertSession(id: string, displayName: string | null): void {
  db.prepare(
    `INSERT INTO sessions (id, display_name, created_at) VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET display_name = COALESCE(excluded.display_name, sessions.display_name)`
  ).run(id, displayName, Date.now());
}

export function deleteVibe(id: string): void {
  db.prepare("DELETE FROM vibe_waves WHERE vibe_id = ?").run(id);
  db.prepare("DELETE FROM reports WHERE vibe_id = ?").run(id);
  db.prepare("DELETE FROM vibe_messages WHERE vibe_id = ?").run(id);
  db.prepare("DELETE FROM vibes WHERE id = ?").run(id);
}

export function insertReport(vibeId: string, reporterSession: string, reason: string): boolean {
  const res = db
    .prepare(
      "INSERT OR IGNORE INTO reports (vibe_id, reporter_session, reason, created_at) VALUES (?, ?, ?, ?)"
    )
    .run(vibeId, reporterSession, reason, Date.now());
  return res.changes > 0;
}

export function countReports(vibeId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM reports WHERE vibe_id = ?")
    .get(vibeId) as { n: number };
  return row.n;
}

export function countRecentReports(sessionId: string, cutoff: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_session = ? AND created_at > ?")
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}

export function hideVibe(id: string): void {
  db.prepare("UPDATE vibes SET hidden = 1 WHERE id = ?").run(id);
}

export interface VibeMessageRow {
  id: string;
  vibe_id: string;
  session_id: string | null;
  display_name: string | null;
  body: string;
  created_at: number;
}

export function getVibeMessages(vibeId: string, after?: number): VibeMessageRow[] {
  if (after !== undefined) {
    return db
      .prepare(
        "SELECT * FROM vibe_messages WHERE vibe_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT 100"
      )
      .all(vibeId, after) as unknown as VibeMessageRow[];
  }
  return db
    .prepare(
      "SELECT * FROM vibe_messages WHERE vibe_id = ? ORDER BY created_at DESC LIMIT 50"
    )
    .all(vibeId) as unknown as VibeMessageRow[];
}

export function insertVibeMessage(m: {
  id: string;
  vibeId: string;
  sessionId: string | null;
  displayName: string | null;
  body: string;
}): void {
  db.prepare(
    "INSERT INTO vibe_messages (id, vibe_id, session_id, display_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(m.id, m.vibeId, m.sessionId, m.displayName, m.body, Date.now());
}

export function countRecentMessages(sessionId: string, cutoff: number): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM vibe_messages WHERE session_id = ? AND created_at > ?"
    )
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}

export function deleteVibeMessages(vibeId: string): void {
  db.prepare("DELETE FROM vibe_messages WHERE vibe_id = ?").run(vibeId);
}

export function addBlock(blockerSession: string, blockedSession: string): void {
  db.prepare(
    "INSERT OR IGNORE INTO blocks (blocker_session, blocked_session, created_at) VALUES (?, ?, ?)"
  ).run(blockerSession, blockedSession, Date.now());
}

export function getBlockedSessionIds(blockerSession: string): Set<string> {
  const rows = db
    .prepare("SELECT blocked_session AS id FROM blocks WHERE blocker_session = ?")
    .all(blockerSession) as unknown as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

export function countRecentVibes(sessionId: string, cutoff: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM vibes WHERE session_id = ? AND created_at > ?")
    .get(sessionId, cutoff) as { n: number };
  return row.n;
}
