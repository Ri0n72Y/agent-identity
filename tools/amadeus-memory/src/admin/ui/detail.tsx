import { useCallback, useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { GetTaskSummary, TaskRead } from '../../task-summary/protocol.ts';
import type { StoredTurn } from '../../tsp/protocol.ts';
import { post, useRead } from './api.ts';
import { Alert, Badge, Button, Checkbox, Dialog, Field, FieldGroup, FieldLabel, FieldLegend, FieldSet, Select, Separator, Skeleton, Textarea } from './components.tsx';
import { TurnCard, turnOrigin } from './records.tsx';

const projections = {
  recent: {},
  history: { fields: ['summarized','new'], includeTSP: true },
  audit: { includeTSP: true },
} satisfies Record<string, Omit<GetTaskSummary,'taskId'>>;
type Mode = keyof typeof projections;
const modeLabels: Record<Mode,string> = { recent:'摘要与新增经历', history:'完整劳动记录', audit:'摘要与全部来源（审计）' };
type DialogProps = { id: string; onClose: () => void; onSaved: () => void };

function CopyJson({ value }: { value: unknown }) {
  const [message,setMessage] = useState('复制 JSON');
  return <Button variant="outline" size="sm" onClick={async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(value,null,2)); setMessage('已复制'); }
    catch { setMessage('复制失败，请手动选择'); }
  }}>{message}</Button>;
}

/** @summary Standalone TSP dialog; its body is reused inside a Task without another modal. */
export function TspDialog({ id,onClose,onSaved }: DialogProps) {
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  return <Dialog title="TSP" busy={busy || editing} onClose={onClose}>
    <TspPanel id={id} editing={editing} busy={busy} onEditing={setEditing} onBusy={setBusy} onSaved={onSaved} />
  </Dialog>;
}

type TspPanelProps = {
  id: string; editing: boolean; busy: boolean;
  onEditing: (editing:boolean)=>void; onBusy: (busy:boolean)=>void;
  onSaved: (record:StoredTurn)=>void;
};
/** @summary Load one source on demand and reuse the same edit form in both contexts. */
function TspPanel({ id,editing,busy,onEditing,onBusy,onSaved }: TspPanelProps) {
  const [reload,setReload] = useState(0);
  const load = useCallback((signal: AbortSignal) => post('/tsp/get',{turnId:id},signal),[id,reload]);
  const state = useRead(load);
  const record = state.data?.records[0];
  function cancel() { onEditing(false); setReload(n => n+1); }
  if(state.loading) return <Skeleton />;
  if(state.error || !record) return <Alert>{state.error ?? '记录不存在。'}</Alert>;
  return <div className="stack">
    <p className="record-id">{id}</p>
    <p className="muted">{turnOrigin(record)}</p><p className="muted">Session: {record.sessionId}</p>
    {editing ? <TspEditor record={record} busy={busy} onBusy={onBusy} onCancel={cancel} onSaved={onSaved} /> :
      <><pre>{record.summary}</pre><Button onClick={() => onEditing(true)} disabled={busy}>编辑 TSP 正文</Button></>}
    <CopyJson value={record} />
  </div>;
}

type TspEditorProps = { record: StoredTurn; busy: boolean; onBusy: (busy:boolean)=>void; onCancel:()=>void; onSaved:(record:StoredTurn)=>void };
/** @summary Submit a correction with the existing Session/turn identity. */
function TspEditor({ record,busy,onBusy,onCancel,onSaved }: TspEditorProps) {
  const [summary,setSummary] = useState(record.summary);
  const [error,setError] = useState('');
  const [uncertain,setUncertain] = useState(false);
  const inputId = useId();
  async function save(event: FormEvent) {
    event.preventDefault();
    if(busy || uncertain) return;
    if(!summary.trim()) { setError('请输入正文。'); return; }
    onBusy(true); setError('');
    try {
      const result = await post('/tsp/write',{sessionId:record.sessionId,turn:record.turn,summary});
      if(result.turnId !== record.turnId) throw new Error('返回的 Turn ID 不匹配');
      onSaved({...record,summary});
    } catch(e) {
      setUncertain(true);
      setError('保存未确认：' + (e instanceof Error ? e.message : '未知错误') + '。重新读取后再决定是否重试。');
    } finally { onBusy(false); }
  }
  return <form onSubmit={save} className="stack">
    <Field><FieldLabel htmlFor={inputId}>Summary（身份与 Metadata 保持不变）</FieldLabel>
      <Textarea id={inputId} rows={8} value={summary} disabled={busy || uncertain} onChange={e => setSummary(e.target.value)} /></Field>
    {error && <Alert>{error}</Alert>}
    <div className="actions"><Button type="submit" disabled={busy || uncertain}>{busy ? '保存中…' : '保存正文'}</Button>
      <Button variant="outline" disabled={busy} onClick={onCancel}>{uncertain ? '重新读取' : '取消编辑'}</Button></div>
  </form>;
}

/** @summary Apply successful source edits to the current Task view without replacing its draft. */
function applyCorrections(task: TaskRead, corrections: Record<string,StoredTurn>): TaskRead {
  const corrected = (records: StoredTurn[]) => records.map(record => corrections[record.turnId] ?? record);
  return {...task,
    ...(task.newRecords ? {newRecords:corrected(task.newRecords)} : {}),
    ...(task.summarizedRecords ? {summarizedRecords:corrected(task.summarizedRecords)} : {}),
  };
}

/** @summary Keep the Task summary and inline source editors in one modal with independent explicit writes. */
export function TaskDialog({ id,onClose,onSaved,onSourceSaved }: DialogProps & { onSourceSaved:()=>void }) {
  const [mode,setMode] = useState<Mode>('recent');
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [reload,setReload] = useState(0);
  const [sourceId,setSourceId] = useState<string|null>(null);
  const [sourceEditing,setSourceEditing] = useState(false);
  const [sourceBusy,setSourceBusy] = useState(false);
  const [corrections,setCorrections] = useState<Record<string,StoredTurn>>({});
  const load = useCallback((signal: AbortSignal) => post('/task/get',{taskId:id,...projections[mode]},signal),[id,mode,reload]);
  const state = useRead(load);
  const task = state.data ? applyCorrections(state.data,corrections) : undefined;
  const canEdit = mode === 'recent' && task?.summary !== undefined && task.summarized !== undefined && task.new !== undefined && task.newRecords !== undefined;
  const sourceLocked = sourceEditing || sourceBusy;
  function cancel() { setEditing(false); setReload(n => n+1); setCorrections({}); }
  function selectSource(turnId:string) { if(!sourceLocked && !busy) setSourceId(turnId === sourceId ? null : turnId); }
  function sourceSaved(record:StoredTurn) {
    setCorrections(previous => ({...previous,[record.turnId]:record}));
    setSourceEditing(false); setSourceId(null); onSourceSaved();
  }
  function changeMode(next:Mode) {
    setSourceId(null); setCorrections({}); setMode(next);
  }
  return <Dialog title="Task" className="task-dialog" busy={busy || editing || sourceLocked} onClose={onClose}>
    <p className="record-id">{id}</p>
    <div className="stack">
      <Field className="short-filter"><FieldLabel htmlFor="task-mode">读取范围</FieldLabel>
        <Select id="task-mode" value={mode} disabled={busy || editing || sourceLocked} onChange={e => changeMode(e.target.value as Mode)}>
          {(Object.keys(modeLabels) as Mode[]).map(m => <option key={m} value={m}>{modeLabels[m]}</option>)}
        </Select></Field>
      {state.loading ? <Skeleton /> : state.error || !task ? <Alert>{state.error ?? '记录不存在。'}</Alert> : <>
        <TaskContentView task={task} sourceId={sourceId} locked={busy || sourceLocked} onSelect={selectSource}
          sourcePanel={sourceId ? <TspPanel key={sourceId} id={sourceId} editing={sourceEditing} busy={sourceBusy}
            onEditing={setSourceEditing} onBusy={setSourceBusy} onSaved={sourceSaved} /> : null} />
        {canEdit && (editing ? <TaskEditor task={task as EditableTask} busy={busy} sourceLocked={sourceLocked} onBusy={setBusy} onSaved={onSaved} onCancel={cancel} /> :
          <Button onClick={() => setEditing(true)} disabled={sourceLocked}>编辑 Summary</Button>)}
        <CopyJson value={task} />
      </>}
    </div>
  </Dialog>;
}

/** @summary Display source records with at most one inline TSP panel; never open a second dialog. */
function TaskContentView({ task,sourceId,locked,onSelect,sourcePanel }: { task:TaskRead; sourceId:string|null; locked:boolean; onSelect:(id:string)=>void; sourcePanel:import('react').ReactNode }) {
  return <>
    {task.summary !== undefined && <section className="stack"><h3>Summary</h3><pre>{task.summary ?? '尚未生成摘要'}</pre></section>}
    {(['summarized','new'] as const).map(field => {
      const ids = task[field];
      if(!ids) return null;
      const records = task[field === 'new' ? 'newRecords' : 'summarizedRecords'];
      return <section className="stack" key={field}>
        <h3>{field === 'new' ? '待摘要 TSP' : '已摘要 TSP'} <Badge>{ids.length}</Badge></h3>
        {ids.map((id,index) => <div className="source-row" key={id}>
          {records?.[index] && <TurnCard record={records[index]} preview={false} />}
          <Button variant="outline" size="sm" disabled={locked} aria-expanded={sourceId === id}
            onClick={() => onSelect(id)}>{sourceId === id ? '收起' : '查看 / 编辑'} · {id}</Button>
          {sourceId === id && <div className="inline-tsp">{sourcePanel}</div>}
        </div>)}
      </section>;
    })}
  </>;
}

type EditableTask = TaskRead & { summary: string|null; summarized: string[]; new: string[]; newRecords: StoredTurn[] };
type EditorProps = { task: EditableTask; busy: boolean; sourceLocked: boolean; onBusy: (busy: boolean) => void; onSaved: () => void; onCancel: () => void };
/** @summary Own draft text and coverage; one explicit complete replacement, no automatic retries. */
function TaskEditor({ task, busy, sourceLocked, onBusy, onSaved, onCancel }: EditorProps) {
  const [summary,setSummary] = useState(task.summary ?? '');
  const [covered,setCovered] = useState<string[]>([]);
  const [error,setError] = useState('');
  const [uncertain,setUncertain] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if(busy || sourceLocked || uncertain) return;
    const summarized = [...task.summarized,...covered];
    if(!summary.trim() || !summarized.length) { setError('请输入摘要并选择实际覆盖的经历。'); return; }
    onBusy(true); setError('');
    try {
      await post('/task/set',{taskId:task.taskId, summary:summary.trim(), summarized, new:task.new.filter(id => !covered.includes(id))});
      onSaved();
    } catch(e) {
      setUncertain(true);
      setError('保存未确认：' + (e instanceof Error ? e.message : '未知错误') + '。重新读取 Task 后再决定是否重试。');
    } finally { onBusy(false); }
  }
  return <TaskEditorView summary={summary} records={task.newRecords} covered={covered} busy={busy} sourceLocked={sourceLocked} uncertain={uncertain} error={error}
    onSummary={setSummary} onToggle={(id,checked) => setCovered(ids => checked ? [...ids,id] : ids.filter(x => x !== id))}
    onSave={save} onCancel={onCancel} />;
}

type TaskEditorViewProps = { summary: string; records: StoredTurn[]; covered: string[]; busy: boolean; sourceLocked: boolean; uncertain: boolean; error: string;
  onSummary: (value: string) => void; onToggle: (id: string,checked: boolean) => void; onSave: (event: FormEvent) => void; onCancel: () => void };
/** @summary Single summary form with explicit coverage selection. */
function TaskEditorView({ summary, records, covered, busy, sourceLocked, uncertain, error, onSummary, onToggle, onSave, onCancel }: TaskEditorViewProps) {
  return <><Separator /><form onSubmit={onSave} className="stack">
    <FieldGroup>
      <Field data-disabled={busy || uncertain}><FieldLabel htmlFor="task-summary">更新 Summary</FieldLabel>
        <Textarea id="task-summary" rows={7} value={summary} disabled={busy || uncertain} onChange={e => onSummary(e.target.value)} /></Field>
      {records.length > 0 && <FieldSet disabled={busy || uncertain}><FieldLegend>本次摘要覆盖的新增经历</FieldLegend>
        <p className="muted">未选中的经历仍保留在 new。</p>
        <FieldGroup>{records.map(record => <Field key={record.turnId} className="checkbox-field">
          <Checkbox id={'cover-' + record.turnId} checked={covered.includes(record.turnId)} onChange={e => onToggle(record.turnId,e.target.checked)} />
          <FieldLabel htmlFor={'cover-' + record.turnId} className="summary">{record.summary}</FieldLabel>
        </Field>)}</FieldGroup>
      </FieldSet>}
    </FieldGroup>
    {error && <Alert>{error}</Alert>}
    <div className="actions"><Button type="submit" disabled={busy || sourceLocked || uncertain}>{busy ? '保存中…' : '保存摘要'}</Button>
      <Button variant="outline" disabled={busy || sourceLocked} onClick={onCancel}>{uncertain ? '重新读取' : '取消编辑'}</Button></div>
    {sourceLocked && <p className="muted">先保存或取消当前 TSP 编辑，再提交 Task 摘要。Task 草稿仍保留。</p>}
  </form></>;
}
