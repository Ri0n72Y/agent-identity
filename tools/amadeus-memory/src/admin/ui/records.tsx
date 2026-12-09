import type { StoredTurn } from '../../tsp/protocol.ts';
import type { TaskTimeRange } from '../../task-summary/time.ts';
import type { TaskSummary } from '../../task-summary/protocol.ts';
import type { MemoryRef } from '../../short-memory/protocol.ts';
import { Badge, Button, Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './components.tsx';

export type OpenRecord = (ref: MemoryRef) => void;

/** @summary Human-readable metadata without guessing missing origin. */
export function turnOrigin(record: StoredTurn) {
  return [record.project ?? '未知项目', record.source ?? '未知来源', record.timestamp ?? '未知事件时间', 'Turn ' + record.turn].join(' · ');
}

/** @summary Render one TSP; optional navigation to its full detail. */
export function TurnCard({ record, onOpen, preview = true }: { record: StoredTurn; onOpen?: OpenRecord; preview?: boolean }) {
  return <Card>
    <CardHeader><CardTitle className="record-id">{record.turnId}</CardTitle><CardDescription>{turnOrigin(record)}</CardDescription></CardHeader>
    <CardContent><p className={preview ? 'summary preview' : 'summary'}>{record.summary}</p></CardContent>
    {onOpen && <CardFooter><Button variant="outline" size="sm" onClick={() => onOpen({ type: 'tsp', id: record.turnId })}>{preview ? '查看 / 编辑' : '查看'}</Button></CardFooter>}
  </Card>;
}

/** @summary Render a task list item without fetching TSP bodies. */
export function TaskCard({ record, onOpen }: { record: TaskSummary & { timeRange?: TaskTimeRange }; onOpen: OpenRecord }) {
  return <Card>
    <CardHeader><CardTitle className="record-id">{record.taskId}</CardTitle>
      <CardDescription><Badge>{record.summarized.length} 已摘要</Badge> <Badge>{record.new.length} 待摘要</Badge></CardDescription>
    </CardHeader>
    <CardContent>{record.timeRange && <p className="muted">{record.timeRange.start ?? '未知时间'}{record.timeRange.end && record.timeRange.end !== record.timeRange.start ? ' – ' + record.timeRange.end : ''}{record.timeRange.unknownCount ? ' · ' + record.timeRange.unknownCount + ' 条时间未知' : ''}</p>}<p className="summary">{record.summary ?? '尚未生成摘要'}</p></CardContent>
    <CardFooter><Button variant="outline" size="sm" onClick={() => onOpen({ type: 'task', id: record.taskId })}>查看 / 编辑</Button></CardFooter>
  </Card>;
}
