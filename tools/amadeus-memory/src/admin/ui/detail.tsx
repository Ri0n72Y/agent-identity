import { useCallback, useState } from 'react';
import type { FormEvent } from 'react';
import type { GetTaskSummary, TaskRead } from '../../task-summary/protocol.ts';
import type { StoredTurn } from '../../tsp/protocol.ts';
import { post, useRead } from './api.ts';
import { Alert, Badge, Button, Checkbox, Dialog, Field, FieldGroup, FieldLabel, FieldLegend, FieldSet, Select, Separator, Skeleton, Textarea } from './components.tsx';
import { TurnCard, turnOrigin } from './records.tsx';
import type { OpenRecord } from './records.tsx';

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

/** @summary Shared TSP read/edit dialog; only the summary is mutable in this form. */
export function TspDialog({ id,readOnly,onClose,onSaved }: DialogProps & { readOnly: boolean }) {
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [reload,setReload] = useState(0);
  const load = useCallback((signal: AbortSignal) => post('/tsp/get',{turnId:id},signal),[id,reload]);
  const state = useRead(load);
  const record = state.data?.records[0];
  function cancel() { setEditing(false); setReload(n => n+1); }
  return <Dialog title="TSP" busy={busy || editing} onClose={onClose}>
    <p className="record-id">{id}</p>
    {state.loading ? <Skeleton /> : state.error || !record ? <Alert>{state.error ?? '记录不存在。'}</Alert> :
      <div className="stack">
        <p className="muted">{turnOrigin(record)}</p><p className="muted">Session: {record.sessionId}</p>
        {editing ? <TspEditor record={record} busy={busy} onBusy={setBusy} onCancel={cancel} onSaved={onSaved} /> :
          <><pre>{record.summary}</pre>{!readOnly && <Button onClick={() => setEditing(true)}>编辑 TSP 正文</Button>}</>}
        {readOnly && <p className="muted">Task 摘要正在编辑，本次仅查看来源。结束摘要编辑后可修改原始 TSP。</p>}
        <CopyJson value={record} />
      </div>}
  </Dialog>;
}

/** @summary Submit a correction with the existing Session/turn identity; never create a new identity deliberately. */
function TspEditor({ record,busy,onBusy,onCancel,onSaved }: { record: StoredTurn; busy: boolean; onBusy: (busy:boolean)=>void; onCancel:()=>void; onSaved:()=>void }) {
  const [summary,setSummary] = useState(record.summary);
  const [error,setError] = useState('');
  const [uncertain,setUncertain] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if(busy || uncertain) return;
    if(!summary.trim()) { setError('请输入正文。'); return; }
    onBusy(true); setError('');
    try {
      const result = await post('/tsp/write',{sessionId:record.sessionId,turn:record.turn,summary});
      if(result.turnId !== record.turnId) throw new Error('返回的 Turn ID 不匹配');
      onSaved();
    } catch(e) {
      setUncertain(true);
      setError('保存未确认：' + (e instanceof Error ? e.message : '未知错误') + '。重新读取后再决定是否重试。');
    } finally { onBusy(false); }
  }
  return <form onSubmit={save} className="stack">
    <Field><FieldLabel htmlFor="tsp-summary">Summary（身份与 Metadata 保持不变）</FieldLabel>
      <Textarea id="tsp-summary" rows={10} value={summary} disabled={busy || uncertain} onChange={e => setSummary(e.target.value)} /></Field>
    {error && <Alert>{error}</Alert>}
    <div className="actions"><Button type="submit" disabled={busy || uncertain}>{busy ? '保存中…' : '保存正文'}</Button>
      <Button variant="outline" disabled={busy} onClick={onCancel}>{uncertain ? '重新读取' : '取消编辑'}</Button></div>
  </form>;
}

/** @summary Task dialog stays mounted when a source TSP dialog opens. */
export function TaskDialog({ id,refresh,onOpenTsp,onClose,onSaved }: DialogProps & { refresh: number; onOpenTsp: (id:string,readOnly:boolean)=>void }) {
  const [mode,setMode] = useState<Mode>('recent');
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [reload,setReload] = useState(0);
  const load = useCallback((signal: AbortSignal) => post('/task/get',{taskId:id,...projections[mode]},signal),[id,mode,reload,refresh]);
  const state = useRead(load);
  const task = state.data;
  const canEdit = mode === 'recent' && task?.summary !== undefined && task.summarized !== undefined && task.new !== undefined && task.newRecords !== undefined;
  function cancel() { setEditing(false); setReload(n => n+1); }
  const open: OpenRecord = ref => { if(ref.type === 'tsp') onOpenTsp(ref.id,editing); };
  return <Dialog title="Task" busy={busy || editing} onClose={onClose}>
    <p className="record-id">{id}</p>
    <div className="stack">
      <Field className="short-filter"><FieldLabel htmlFor="task-mode">读取范围</FieldLabel>
        <Select id="task-mode" value={mode} disabled={busy || editing} onChange={e => setMode(e.target.value as Mode)}>
          {(Object.keys(modeLabels) as Mode[]).map(m => <option key={m} value={m}>{modeLabels[m]}</option>)}
        </Select></Field>
      {state.loading ? <Skeleton /> : state.error || !task ? <Alert>{state.error ?? '记录不存在。'}</Alert> : <>
        <TaskContentView task={task} onOpen={busy ? undefined : open} />
        {canEdit && (editing ? <TaskEditor task={task as EditableTask} busy={busy} onBusy={setBusy} onSaved={onSaved} onCancel={cancel} /> :
          <Button onClick={() => setEditing(true)}>编辑 Summary</Button>)}
        <CopyJson value={task} />
      </>}
    </div>
  </Dialog>;
}

/** @summary Present projected fields and open original records on demand. */
function TaskContentView({ task,onOpen }: { task: TaskRead; onOpen?: OpenRecord }) {
  return <>
    {task.summary !== undefined && <section className="stack"><h3>Summary</h3><pre>{task.summary ?? '尚未生成摘要'}</pre></section>}
    {(['summarized','new'] as const).map(field => {
      const ids = task[field];
      if(!ids) return null;
      const records = task[field === 'new' ? 'newRecords' : 'summarizedRecords'];
      return <section className="stack" key={field}>
        <h3>{field === 'new' ? '待摘要 TSP' : '已摘要 TSP'} <Badge>{ids.length}</Badge></h3>
        {records ? records.map(record => <TurnCard key={record.turnId} record={record} preview={false} onOpen={onOpen} />) :
          <div className="reference-list">{ids.map(id => <Button key={id} variant="outline" size="sm" disabled={!onOpen} onClick={() => onOpen?.({type:'tsp',id})}>{id}</Button>)}</div>}
      </section>;
    })}
  </>;
}

type EditableTask = TaskRead & { summary: string|null; summarized: string[]; new: string[]; newRecords: StoredTurn[] };
type EditorProps = { task: EditableTask; busy: boolean; onBusy: (busy: boolean) => void; onSaved: () => void; onCancel: () => void };
/** @summary Own draft text and coverage; one explicit complete replacement, no automatic retries. */
function TaskEditor({ task, busy, onBusy, onSaved, onCancel }: EditorProps) {
  const [summary,setSummary] = useState(task.summary ?? '');
  const [covered,setCovered] = useState<string[]>([]);
  const [error,setError] = useState('');
  const [uncertain,setUncertain] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    if(busy || uncertain) return;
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
  return <TaskEditorView summary={summary} records={task.newRecords} covered={covered} busy={busy} uncertain={uncertain} error={error}
    onSummary={setSummary} onToggle={(id,checked) => setCovered(ids => checked ? [...ids,id] : ids.filter(x => x !== id))}
    onSave={save} onCancel={onCancel} />;
}

type TaskEditorViewProps = { summary: string; records: StoredTurn[]; covered: string[]; busy: boolean; uncertain: boolean; error: string;
  onSummary: (value: string) => void; onToggle: (id: string,checked: boolean) => void; onSave: (event: FormEvent) => void; onCancel: () => void };
/** @summary Single summary form with explicit coverage selection. */
function TaskEditorView({ summary, records, covered, busy, uncertain, error, onSummary, onToggle, onSave, onCancel }: TaskEditorViewProps) {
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
    <div className="actions"><Button type="submit" disabled={busy || uncertain}>{busy ? '保存中…' : '保存摘要'}</Button>
      <Button variant="outline" disabled={busy} onClick={onCancel}>{uncertain ? '重新读取' : '取消编辑'}</Button></div>
  </form></>;
}
