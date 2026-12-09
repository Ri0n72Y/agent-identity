import type { ReactNode } from 'react';
import type { StoredTurn } from '../../tsp/protocol.ts';
import { eventTime } from '../../tsp/time.ts';
import type { TaskTimeRange } from '../../task-summary/time.ts';
import type { TaskSummary } from '../../task-summary/protocol.ts';
import type { MemoryRef } from '../../short-memory/protocol.ts';
import { Badge, IconButton, Card, CardContent, CardDescription, CardHeader, CardTitle } from './components.tsx';
import { displayTime, displaySpan } from './time.ts';

export type OpenRecord = (ref: MemoryRef) => void;

/** Human-readable metadata without guessing missing origin. */
export function turnOrigin(record: StoredTurn) {
  return [record.project ?? '未知项目', record.source ?? '未知来源', '第 '+record.turn+' 轮'].join(' · ');
}

export function turnTime(record:StoredTurn,timeZone?:string) {
  return displayTime(eventTime(record),timeZone);
}

/** Render one TSP; identifiers are internal navigation keys, never headings. */
export function TurnCard({ record, onOpen, preview = true, action, timeZone }: { record: StoredTurn; onOpen?: OpenRecord; preview?: boolean; action?: ReactNode; timeZone?:string }) {
  return <Card>
    <CardHeader className="record-header"><div className="record-heading"><CardTitle>{turnTime(record,timeZone)}</CardTitle><CardDescription>{turnOrigin(record)}</CardDescription></div>
      {action ?? (onOpen && <IconButton variant="ghost" icon="open" label="查看 / 编辑 TSP" onClick={() => onOpen({ type:'tsp',id:record.turnId })}/>)}
    </CardHeader>
    <CardContent><p className={preview ? 'summary preview' : 'summary'}>{record.summary}</p></CardContent>
  </Card>;
}

/** Render a task list item without fetching TSP bodies or inventing a title. */
export function TaskCard({ record, onOpen }: { record: TaskSummary & { timeRange?: TaskTimeRange }; onOpen: OpenRecord }) {
  return <Card>
    <CardHeader className="record-header"><div className="record-heading"><CardTitle>{displaySpan(record.timeRange)}</CardTitle>
      <CardDescription><Badge>{record.summarized.length} 已摘要</Badge> <Badge>{record.new.length} 待摘要</Badge></CardDescription></div>
      <IconButton variant="ghost" icon="open" label="查看 / 编辑 Task" onClick={() => onOpen({type:'task',id:record.taskId})}/>
    </CardHeader>
    <CardContent><p className="summary">{record.summary ?? '尚未生成摘要'}</p></CardContent>
  </Card>;
}
