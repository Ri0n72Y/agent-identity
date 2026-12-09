import axios from 'axios';
import { debug } from '../debug.ts';
import { normalizeIdentifiedTurn } from '../tsp/time.ts';

export type DatabaseConfig = { endpoint: string; username: string; password: string };
type Statement = { status: string; result: unknown };

// HTTP RPC supports bound JSON parameters, including full-sized memory records.
// Never log Axios errors, SQL parameters, response bodies or credentials.
export function createDatabase(config: DatabaseConfig) {
  const client = axios.create({
    baseURL: config.endpoint, auth: { username: config.username, password: config.password },
    headers: { 'Surreal-NS': 'amadeus', 'Surreal-DB': 'memory', Accept: 'application/json' },
    timeout: 15000, maxRedirects: 0, proxy: false, maxContentLength: 32 * 1024 * 1024,
  });
  async function query(sql: string, vars: Record<string, unknown> = {}): Promise<unknown[]> {
    try {
      const response = await client.post('/rpc', { id: 1, method: 'query', params: [sql, vars] });
      const body = response.data;
      if (body.error || !Array.isArray(body.result) ||
          body.result.some((s: Statement) => s.status !== 'OK')) throw new Error('Database rejected query.');
      return body.result.map((s: Statement) => s.result);
    } catch {
      debug('database.query_failed', { reason: 'Database operation failed or result unknown.' });
      throw new Error('Database operation failed or result unknown.');
    }
  }
  async function rows(sql: string, vars: Record<string, unknown> = {}): Promise<unknown[]> {
    const result = await query(sql, vars);
    if (result.length !== 1 || !Array.isArray(result[0])) throw new Error('Unexpected database result.');
    return result[0];
  }
  return { query, rows };
}
export type Database = ReturnType<typeof createDatabase>;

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
    DEFINE INDEX IF NOT EXISTS tsp_project ON TABLE tsp FIELDS project, orderKey;
    DEFINE INDEX IF NOT EXISTS tsp_source ON TABLE tsp FIELDS source, orderKey;
    DEFINE INDEX IF NOT EXISTS tsp_time ON TABLE tsp FIELDS timestamp;
    DEFINE INDEX IF NOT EXISTS tsp_created ON TABLE tsp FIELDS createdAt;
  `);
  // Old records have no creation/revision fields. Preserve their IDs and history;
  // only backfill the missing system metadata, before the application serves traffic.
  while (true) {
    const rows = await db.rows('SELECT sessionId, turn, summary, turnId, source, project, timestamp FROM tsp WHERE createdAt = NONE OR createdAt = NULL LIMIT 20;');
    if (!rows.length) break;
    for (const row of rows) {
      const record = normalizeIdentifiedTurn(row);
      await db.query('UPDATE type::record("tsp", $id) SET createdAt = $createdAt, updatedAt = NULL RETURN NONE;', {id:record.turnId,createdAt:record.createdAt});
    }
  }
}
