import type { DebugLog } from '../debug.ts';
import type { GetTsp, StoredTurn, WriteTsp } from './protocol.ts';

export type TspPage = {
  records: StoredTurn[];
  nextBeforeTurn: number | null;
  nextBeforeTurnId?: string | null;
};

export interface TspService {
  write(record: WriteTsp, log?: DebugLog): Promise<string>;
  get(query: GetTsp, log?: DebugLog): Promise<TspPage>;
}
