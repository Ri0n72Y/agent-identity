import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { TaskRead } from '../../task-summary/protocol.ts';
import type { StoredTurn } from '../../tsp/protocol.ts';
import { Alert, Badge, Button, Checkbox, Dialog, Field, FieldGroup, FieldLabel, FieldLegend, FieldSet, Select, Separator, Skeleton, Textarea } from './components.tsx';
import { TurnCard, turnOrigin } from './records.tsx';
import { useMemoryStore, taskView, activeTurnId } from './store.ts';
import type { TaskMode, TaskDraft, TspDraft } from './store.ts';
import { useDraftStorageFailed } from './draft-storage.ts';

const modeLabels: Record<TaskMode,string> = { recent:'摘要与新增经历', history:'完整劳动记录', audit:'摘要与全部来源（审计）' };

function CopyJson({value}:{value:unknown}) {
  const [message,setMessage]=useState('复制 JSON');
  return <Button variant="outline" size="sm" onClick={async()=>{
    try { await navigator.clipboard.writeText(JSON.stringify(value,null,2)); setMessage('已复制'); }
    catch { setMessage('复制失败，请手动选择'); }
  }}>{message}</Button>;
}

/** @summary Report the degraded draft storage without implying database failure. */
export function DraftStorageNotice() {
  const failed=useDraftStorageFailed();
  return failed ? <Alert>浏览器草稿存储不可用。本页仍可编辑和保存正式记录；未提交的修改仅保留在内存中，刷新或关闭页面可能丢失草稿或恢复旧版本。请先保存再刷新。</Alert> : null;
}

/** @summary Open the common TSP panel in the sole workspace dialog. */
export function TspDialog() {
  const pending=useMemoryStore(s=>s.pending);
  const close=useMemoryStore(s=>s.closeDetail);
  return <Dialog title="TSP" busy={pending} onClose={close}><DraftStorageNotice /><TspPanel /></Dialog>;
}

/** @summary Connect the standalone or inline TSP editor to the same Zustand record and draft. */
function TspPanel() {
  const s=useMemoryStore();
  const id=activeTurnId(s);
  if(!id) return null;
  const record=s.turns[id],draft=s.tspDrafts[id];
  const error=s.detail?.type==='tsp' ? s.readError : s.sourceError;
  if(error) return <div className="stack"><Alert>{error}</Alert><Button disabled={s.pending} onClick={()=>void s.readSource()}>重新读取</Button></div>;
  if(!record) return <Skeleton />;
  return <TspPanelView record={record} draft={draft} pending={s.pending} error={s.tspError}
    onEdit={s.editTsp} onChange={s.setTspSummary} onCancel={s.cancelTsp}
    onSave={()=>void s.saveTsp()} onRead={()=>void s.readSource()} />;
}

type TspPanelViewProps = {
  record:StoredTurn; draft?:TspDraft; pending:boolean; error:string;
  onEdit:()=>void; onChange:(summary:string)=>void; onCancel:()=>void; onSave:()=>void; onRead:()=>void;
};
/** @summary Show the current database text beside an independent recoverable draft. */
function TspPanelView({record,draft,pending,error,onEdit,onChange,onCancel,onSave,onRead}:TspPanelViewProps) {
  const inputId=useId();
  return <div className="stack">
    <p className="record-id">{record.turnId}</p>
    <p className="muted">{turnOrigin(record)}</p><p className="muted">Session: {record.sessionId}</p>
    <pre>{record.summary}</pre>
    {draft ? <form className="stack" onSubmit={e=>{e.preventDefault();onSave();}}>
      <Field><FieldLabel htmlFor={inputId}>Summary 草稿（身份与 Metadata 保持不变）</FieldLabel>
        <Textarea id={inputId} rows={8} value={draft.summary} disabled={pending || draft.needsRead} onChange={e=>onChange(e.target.value)} /></Field>
      {error && <Alert>{error}</Alert>}
      <div className="actions">
        {draft.needsRead && !pending ? <Button onClick={onRead}>重新读取</Button> :
          <Button type="submit" disabled={pending}>{pending?'处理中…':'保存正文'}</Button>}
        <Button variant="outline" disabled={pending || draft.needsRead} onClick={onCancel}>取消编辑</Button>
      </div>
      <p className="muted">未提交草稿保留在当前浏览器标签页。</p>
    </form> : <Button disabled={pending} onClick={onEdit}>编辑 TSP 正文</Button>}
    <CopyJson value={record} />
  </div>;
}

/** @summary Project the shared Task record and its TSP sources without component-owned copies. */
export function TaskDialog() {
  const s=useMemoryStore();
  const id=s.detail?.id;
  if(!id) return null;
  const draft=s.taskDrafts[id];
  const sourceDraft=s.sourceId ? s.tspDrafts[s.sourceId] : undefined;
  const task=s.task ? taskView(s.task,s.turns,s.mode) : null;
  const canEdit=s.mode==='recent' && task?.summary!==undefined && task.summarized!==undefined && task.new!==undefined;
  return <Dialog title="Task" className="task-dialog" busy={s.pending} onClose={s.closeDetail}>
    <DraftStorageNotice />
    <p className="record-id">{id}</p>
    <div className="stack">
      <Field className="short-filter"><FieldLabel htmlFor="task-mode">读取范围</FieldLabel>
        <Select id="task-mode" value={s.mode} disabled={s.pending || !!draft || !!sourceDraft} onChange={e=>s.changeMode(e.target.value as TaskMode)}>
          {(Object.keys(modeLabels) as TaskMode[]).map(m=><option key={m} value={m}>{modeLabels[m]}</option>)}
        </Select></Field>
      {s.readError ? <><Alert>{s.readError}</Alert><Button disabled={s.pending} onClick={()=>void s.readDetail()}>重新读取</Button></> :
        !task ? <Skeleton /> : <>
          <TaskContentView task={task} sourceId={s.sourceId} locked={s.pending || !!sourceDraft} onSelect={s.selectSource}
            sourcePanel={s.sourceId ? <TspPanel key={s.sourceId} /> : null} />
          {canEdit && (draft ? <TaskEditorView draft={draft} records={task.newRecords ?? []}
            pending={s.pending} sourceLocked={!!sourceDraft} error={s.taskError}
            onSummary={s.setTaskSummary} onToggle={s.toggleCoverage} onCancel={s.cancelTask}
            onSave={e=>{e.preventDefault();void s.saveTask();}} onRead={()=>void s.readDetail()} /> :
            <Button disabled={s.pending} onClick={s.editTask}>编辑 Summary</Button>)}
          <CopyJson value={task} />
        </>}
      {(draft || sourceDraft) && <p className="muted">未提交草稿保留在当前浏览器标签页，关闭弹窗后可重新打开继续编辑。</p>}
    </div>
  </Dialog>;
}

/** @summary Present the Task projection and one inline source panel. */
function TaskContentView({task,sourceId,locked,onSelect,sourcePanel}:{task:TaskRead;sourceId:string|null;locked:boolean;onSelect:(id:string)=>void;sourcePanel:ReactNode}) {
  return <>
    {task.summary!==undefined && <section className="stack"><h3>Summary</h3><pre>{task.summary ?? '尚未生成摘要'}</pre></section>}
    {(['summarized','new'] as const).map(field=>{
      const ids=task[field];
      if(!ids) return null;
      const records=task[field==='new'?'newRecords':'summarizedRecords'];
      return <section className="stack" key={field}>
        <h3>{field==='new'?'待摘要 TSP':'已摘要 TSP'} <Badge>{ids.length}</Badge></h3>
        {ids.map(id=>{
          const record=records?.find(record=>record.turnId===id);
          return <div className="source-row" key={id}>
            {record && <TurnCard record={record} preview={false} />}
            <Button variant="outline" size="sm" disabled={locked} aria-expanded={sourceId===id} onClick={()=>onSelect(id)}>{sourceId===id?'收起':'查看 / 编辑'} · {id}</Button>
            {sourceId===id && <div className="inline-tsp">{sourcePanel}</div>}
          </div>;
        })}
      </section>;
    })}
  </>;
}

type TaskEditorViewProps = {
  draft:TaskDraft; records:StoredTurn[]; pending:boolean; sourceLocked:boolean; error:string;
  onSummary:(value:string)=>void; onToggle:(id:string,checked:boolean)=>void;
  onSave:(event:FormEvent)=>void; onCancel:()=>void; onRead:()=>void;
};
/** @summary Render the Task draft, coverage and explicit save/recovery controls. */
function TaskEditorView({draft,records,pending,sourceLocked,error,onSummary,onToggle,onSave,onCancel,onRead}:TaskEditorViewProps) {
  return <><Separator /><form onSubmit={onSave} className="stack">
    <FieldGroup>
      <Field><FieldLabel htmlFor="task-summary">更新 Summary</FieldLabel>
        <Textarea id="task-summary" rows={7} value={draft.summary} disabled={pending || draft.needsRead} onChange={e=>onSummary(e.target.value)} /></Field>
      {records.length>0 && <FieldSet disabled={pending || draft.needsRead}><FieldLegend>本次摘要覆盖的新增经历</FieldLegend>
        <p className="muted">未选中的经历仍保留在 new。</p>
        <FieldGroup>{records.map(record=><Field key={record.turnId} className="checkbox-field">
          <Checkbox id={'cover-'+record.turnId} checked={draft.covered.includes(record.turnId)} onChange={e=>onToggle(record.turnId,e.target.checked)} />
          <FieldLabel htmlFor={'cover-'+record.turnId} className="summary">{record.summary}</FieldLabel>
        </Field>)}</FieldGroup>
      </FieldSet>}
    </FieldGroup>
    {error && <Alert>{error}</Alert>}
    <div className="actions">
      {draft.needsRead && !pending ? <Button disabled={sourceLocked} onClick={onRead}>重新读取</Button> :
        <Button type="submit" disabled={pending || sourceLocked}>{pending?'处理中…':'保存摘要'}</Button>}
      <Button variant="outline" disabled={pending || draft.needsRead} onClick={onCancel}>取消编辑</Button>
    </div>
    {sourceLocked && <p className="muted">先保存或取消当前 TSP 编辑，再提交 Task 摘要。Task 草稿仍保留。</p>}
  </form></>;
}
