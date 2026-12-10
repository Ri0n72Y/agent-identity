import type { Database } from './surreal.ts';
import { normalizeIdentifiedTurn } from '../tsp/time.ts';

export async function initializeDatabase(db: Database) {
  // One dedicated database; initialize before accepting application traffic.
  await db.query('DEFINE NAMESPACE IF NOT EXISTS amadeus; USE NS amadeus; DEFINE DATABASE IF NOT EXISTS memory; USE DB memory;');
  await db.query(`
    DEFINE TABLE IF NOT EXISTS tsp SCHEMALESS;
    DEFINE TABLE IF NOT EXISTS task_summary SCHEMALESS;
    -- Retired short_memory table is deliberately left untouched on existing installations.
    DEFINE TABLE IF NOT EXISTS diary SCHEMALESS;
    DEFINE INDEX IF NOT EXISTS task_identity ON TABLE task_summary FIELDS taskId UNIQUE;
    DEFINE INDEX IF NOT EXISTS tsp_session_turn ON TABLE tsp FIELDS sessionId, turn UNIQUE;
    DEFINE INDEX IF NOT EXISTS tsp_order ON TABLE tsp FIELDS orderKey UNIQUE;
    REMOVE INDEX IF EXISTS tsp_project ON TABLE tsp;
    DEFINE INDEX IF NOT EXISTS tsp_source ON TABLE tsp FIELDS source, orderKey;
    DEFINE INDEX IF NOT EXISTS tsp_time ON TABLE tsp FIELDS timestamp;
    DEFINE INDEX IF NOT EXISTS tsp_created ON TABLE tsp FIELDS createdAt;
  `);
  // Retire the obsolete grouping label without revising the experience itself.
  // Deployment requires a pre-upgrade export; IDs, text and times stay intact.
  await db.query('UPDATE tsp UNSET project WHERE project != NONE RETURN NONE;');
  // Old records have no creation/revision fields. Preserve their IDs and history;
  // only backfill the missing system metadata, before the application serves traffic.
  while (true) {
    const rows = await db.rows('SELECT sessionId, turn, summary, turnId, source, timestamp FROM tsp WHERE createdAt = NONE OR createdAt = NULL LIMIT 20;');
    if (!rows.length) break;
    for (const row of rows) {
      const record = normalizeIdentifiedTurn(row);
      await db.query('UPDATE type::record("tsp", $id) SET createdAt = $createdAt, updatedAt = NULL RETURN NONE;', {id:record.turnId,createdAt:record.createdAt});
    }
  }
}
