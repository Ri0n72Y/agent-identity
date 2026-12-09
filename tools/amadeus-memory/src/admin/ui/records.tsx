import type { ReactNode } from 'react';
import type { StoredTurn } from '../../tsp/protocol.ts';
import { eventTime } from '../../tsp/time.ts';
import type { TaskTimeRange } from '../../task-summary/time.ts';
import type { TaskSummary } from '../../task-summary/protocol.ts';
import type { MemoryRef } from '../../short-memory/protocol.ts';
import { Badge, IconButton, Card, CardContent, CardDescription, CardHeader, CardTitle } from './components.tsx';

export type OpenRecord = (ref: MemoryRef) => void;

/** @summary Human-readable metadata without guessing missing origin. */
export function turnOrigin(record: StoredTurn) {
  return [record.project ?? '未知项目', record.source ?? '未知来源', eventTime(record), 'Turn ' + record.turn].join(' · ');
}

/** @summary Render one TSP; optional navigation to its full detail. */
export function TurnCard({ record, onOpen, preview = true, action }: { record: StoredTurn; onOpen?: OpenRecord; preview?: boolean; action?: ReactNode }) {
  return <Card>
    <CardHeader className="record-header"><div className="record-heading"><CardTitle className="record-id">{record.turnId}</CardTitle><CardDescription>{turnOrigin(record)}</CardDescription></div>
      {action ?? (onOpen && <IconButton variant="ghost" icon="open" label={'查看 / 编辑 TSP '+record.turnId} onClick={() => onOpen({ type:'tsp',id:record.turnId })}/>)}
    </CardHeader>
    <CardContent><p className={preview ? 'summary preview' : 'summary'}>{record.summary}</p></CardContent>
  </Card>;
}

/** @summary Render a task list item without fetching TSP bodies. */
export function TaskCard({ record, onOpen }: { record: TaskSummary & { timeRange?: TaskTimeRange }; onOpen: OpenRecord }) {
  return <Card>
    <CardHeader className="record-header"><div className="record-heading"><CardTitle className="record-id">{record.taskId}</CardTitle>
      <CardDescription><Badge>{record.summarized.length} 已摘要</Badge> <Badge>{record.new.length} 待摘要</Badge></CardDescription></div>
      <IconButton variant="ghost" icon="open" label={'查看 / 编辑 Task '+record.taskId} onClick={() => onOpen({type:'task',id:record.taskId})}/>
    </CardHeader>
    <CardContent>{record.timeRange && <p className="muted">{record.timeRange.start ?? '未知时间'}{record.timeRange.end && record.timeRange.end !== record.timeRange.start ? ' – ' + record.timeRange.end : ''}</p>}<p className="summary">{record.summary ?? '尚未生成摘要'}</p></CardContent>
  </Card>;
}
