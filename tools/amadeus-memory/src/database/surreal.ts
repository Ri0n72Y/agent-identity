import axios from 'axios';
import { debug } from '../debug.ts';
import type { DebugLog } from '../debug.ts';

export type DatabaseConfig = { endpoint: string; username: string; password: string };
type Statement = { status: string; result: unknown };

// HTTP RPC supports bound JSON parameters, including full-sized memory records.
// Never log Axios errors, SQL parameters, response bodies or credentials.
export function createDatabase(config: DatabaseConfig, log:DebugLog=debug) {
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
      log('database.query_failed', { reason: 'Database operation failed or result unknown.' });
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

