import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { TaskRead } from '../../task-summary/protocol.ts';
import type { StoredTurn } from '../../tsp/protocol.ts';
import { Alert, Badge, Button, IconButton, Checkbox, Dialog, Field, FieldGroup, FieldLabel, FieldLegend, FieldSet, Input, Select, Separator, Skeleton, Textarea } from './components.tsx';
import { TurnCard, turnOrigin, turnTime } from './records.tsx';
import { displayTime } from './time.ts';
import { useMemoryStore, taskView, activeTurnId, isTaskEditMode } from './store.ts';
import type { TaskMode, TaskDraft, TspDraft } from './store.ts';
import { useDraftStorageFailed } from './draft-storage.ts';

const modeLabels: Record<TaskMode,string> = { recent:'摘要与新增经历', refs:'摘要与来源引用（按需读取）', history:'完整劳动记录', audit:'摘要与全部来源（审计）' };

function CopyJson({value}:{value:unknown}) {
  const [status,setStatus]=useState<'idle'|'copied'|'fallback'>('idle');
  return <div className="copy-control">
    <IconButton icon={status==='copied'?'check':'copy'} label={status==='copied'?'已复制 JSON':'复制 JSON'} onClick={async()=>{
      try { await navigator.clipboard.writeText(JSON.stringify(value,null,2)); setStatus('copied'); }
      catch { setStatus('fallback'); }
    }}/>
    {status==='fallback' && <div className="copy-fallback stack"><p className="muted" role="status">浏览器未允许剪贴板访问，请手动复制。</p><Textarea aria-label="可复制的 JSON" readOnly rows={5} value={JSON.stringify(value,null,2)} onFocus={e=>e.target.select()}/></div>}
  </div>;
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
  if(error) return <div className="stack"><Alert>{error}</Alert><div className="actions"><IconButton icon="refresh" label="重新读取" disabled={s.pending} onClick={()=>void s.readSource()}/></div></div>;
  if(!record) return <Skeleton />;
  return <TspPanelView record={record} draft={draft} pending={s.pending} error={s.tspError}
    onEdit={s.editTsp} onChange={s.setTspSummary} onTimestamp={s.setTspTimestamp} onCancel={s.cancelTsp}
    onSave={()=>void s.saveTsp()} onRead={()=>void s.readSource()} />;
}

type TspPanelViewProps = {
  record:StoredTurn; draft?:TspDraft; pending:boolean; error:string;
  onEdit:()=>void; onChange:(summary:string)=>void; onTimestamp:(timestamp:string)=>void; onCancel:()=>void; onSave:()=>void; onRead:()=>void;
};
/** @summary Show the current database text beside an independent recoverable draft. */
function TspPanelView({record,draft,pending,error,onEdit,onChange,onTimestamp,onCancel,onSave,onRead}:TspPanelViewProps) {
  const inputId=useId();
  return <div className="stack">
    <div className="detail-toolbar"><div className="record-heading"><strong>{turnTime(record)}</strong><p className="muted">{turnOrigin(record)}</p></div>
      <div className="actions">{!draft && <IconButton icon="edit" label="编辑 TSP" disabled={pending} onClick={onEdit}/>}<CopyJson value={record}/></div>
    </div>
    <p className="muted">创建：{displayTime(record.createdAt)} · 更新：{record.updatedAt?displayTime(record.updatedAt):'历史记录，未知'}</p>
    <pre>{record.summary}</pre>
    {draft ? <form className="stack" onSubmit={e=>{e.preventDefault();onSave();}}>
      <Field><FieldLabel htmlFor={inputId}>Summary 草稿（身份保持不变）</FieldLabel>
        <Textarea id={inputId} rows={8} value={draft.summary} disabled={pending || draft.needsRead} onChange={e=>onChange(e.target.value)} /></Field>
      <Field><FieldLabel htmlFor={inputId+'-time'}>历史时间覆盖（可选，ISO 8601，带时区）</FieldLabel><Input id={inputId+'-time'} value={draft.timestamp??record.timestamp??''} placeholder="2026-12-09T21:30:00+08:00" disabled={pending||draft.needsRead} onChange={e=>onTimestamp(e.target.value)} /><p className="muted">仅在导入或修正历史经历时填写；清空覆盖值则恢复使用创建时间。</p></Field>
      {error && <Alert>{error}</Alert>}
      <div className="actions">
        {draft.needsRead && !pending ? <IconButton icon="refresh" label="重新读取" onClick={onRead}/> :
          <IconButton icon="save" label={pending?'处理中…':'保存 TSP'} variant="default" type="submit" disabled={pending}/>}
        <IconButton icon="cancel" label="取消编辑" disabled={pending || draft.needsRead} onClick={onCancel}/>
        {pending && <span className="muted" role="status">处理中…</span>}
      </div>
      <p className="muted">未提交草稿保留在当前浏览器标签页。</p>
    </form> : null}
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
  const canEdit=isTaskEditMode(s.mode) && task?.summary!==undefined && task.summarized!==undefined && task.new!==undefined;
  return <Dialog title="Task" className="task-dialog" busy={s.pending} onClose={s.closeDetail}>
    <DraftStorageNotice />
    <div className="stack">
      <Field className="short-filter"><FieldLabel htmlFor="task-mode">读取范围</FieldLabel>
        <Select id="task-mode" value={s.mode} disabled={s.pending || !!sourceDraft} onChange={e=>s.changeMode(e.target.value as TaskMode)}>
          {(Object.keys(modeLabels) as TaskMode[]).map(m=><option key={m} value={m} disabled={!!draft && !isTaskEditMode(m)}>{modeLabels[m]}</option>)}
        </Select></Field>
      {s.readError ? <><Alert>{s.readError}</Alert><div className="actions">
        <IconButton icon="refresh" label="重新读取" disabled={s.pending} onClick={()=>void s.readDetail()}/>
        {s.mode!=='refs' && <Button variant="outline" disabled={s.pending} onClick={()=>s.changeMode('refs')}>仅加载摘要与引用</Button>}
      </div></> :
        !task ? <Skeleton /> : <>
          {s.mode==='refs' && <p className="muted">仅加载摘要和完整引用列表，点击单条 TSP 读取正文；未读取的新增经历不会自动计入摘要覆盖。</p>}
          <div className="actions detail-actions">{canEdit && !draft && <IconButton icon="edit" label="编辑 Summary" disabled={s.pending} onClick={s.editTask}/>}<CopyJson value={task}/></div>
          <TaskContentView task={task} turns={s.turns} sourceId={s.sourceId} locked={s.pending || !!sourceDraft} onSelect={s.selectSource}
            sourcePanel={s.sourceId ? <TspPanel key={s.sourceId} /> : null} />
          {canEdit && draft && <TaskEditorView draft={draft} sources={(task.new ?? []).map(id=>({id,summary:s.turns[id]?.summary}))}
            pending={s.pending} sourceLocked={!!sourceDraft} error={s.taskError}
            onSummary={s.setTaskSummary} onToggle={s.toggleCoverage} onCancel={s.cancelTask}
            onSave={e=>{e.preventDefault();void s.saveTask();}} onRead={()=>void s.readDetail()} />}
        </>}
      {(draft || sourceDraft) && <p className="muted">未提交草稿保留在当前浏览器标签页，关闭弹窗后可重新打开继续编辑。</p>}
    </div>
  </Dialog>;
}

/** @summary Present the Task projection and one inline source panel. */
function TaskContentView({task,turns,sourceId,locked,onSelect,sourcePanel}:{task:TaskRead;turns:Record<string,StoredTurn>;sourceId:string|null;locked:boolean;onSelect:(id:string)=>void;sourcePanel:ReactNode}) {
  return <>
    {task.summary!==undefined && <section className="stack"><h3>Summary</h3><pre>{task.summary ?? '尚未生成摘要'}</pre></section>}
    {(['summarized','new'] as const).map(field=>{
      const ids=task[field];
      if(!ids) return null;
      return <section className="stack" key={field}>
        <h3>{field==='new'?'待摘要 TSP':'已摘要 TSP'} <Badge>{ids.length}</Badge></h3>
        {ids.map((id,index)=>{
          const record=turns[id];
          const expanded=sourceId===id;
          const action=<IconButton icon={expanded?'collapse':'open'} variant="ghost" label={(expanded?'收起':'查看 / 编辑')+' TSP '+(index+1)} disabled={locked} aria-expanded={expanded} onClick={()=>onSelect(id)}/>;
          return <div className="source-row" key={id}>
            {record && !expanded ? <TurnCard record={record} preview={false} action={action}/> :
              <div className="reference-row"><span>{record?turnTime(record):`经历 ${index+1} · 正文未加载`}</span>{action}</div>}
            {expanded && <div className="inline-tsp">{sourcePanel}</div>}
          </div>;
        })}
      </section>;
    })}
  </>;
}

type TaskEditorViewProps = {
  draft:TaskDraft; sources:{id:string;summary?:string}[]; pending:boolean; sourceLocked:boolean; error:string;
  onSummary:(value:string)=>void; onToggle:(id:string,checked:boolean)=>void;
  onSave:(event:FormEvent)=>void; onCancel:()=>void; onRead:()=>void;
};
/** @summary Render the Task draft, coverage and explicit save/recovery controls. */
function TaskEditorView({draft,sources,pending,sourceLocked,error,onSummary,onToggle,onSave,onCancel,onRead}:TaskEditorViewProps) {
  return <><Separator /><form onSubmit={onSave} className="stack">
    <FieldGroup>
      <Field><FieldLabel htmlFor="task-summary">更新 Summary</FieldLabel>
        <Textarea id="task-summary" rows={7} value={draft.summary} disabled={pending || draft.needsRead} onChange={e=>onSummary(e.target.value)} /></Field>
      {sources.length>0 && <FieldSet disabled={pending || draft.needsRead}><FieldLegend>本次摘要覆盖的新增经历</FieldLegend>
        <p className="muted">未选中的经历仍保留在 new。未读取正文的经历需先在来源列表中打开；已选中的草稿引用可取消选择。</p>
        <FieldGroup>{sources.map((source,index)=><Field key={source.id} className="checkbox-field">
          <Checkbox id={'cover-'+source.id} checked={draft.covered.includes(source.id)} disabled={source.summary===undefined && !draft.covered.includes(source.id)} onChange={e=>onToggle(source.id,e.target.checked)} />
          <FieldLabel htmlFor={'cover-'+source.id} className="summary">{source.summary ?? '经历 '+(index+1)+'（正文未加载）'}</FieldLabel>
        </Field>)}</FieldGroup>
      </FieldSet>}
    </FieldGroup>
    {error && <Alert>{error}</Alert>}
    <div className="actions">
      {draft.needsRead && !pending ? <IconButton icon="refresh" label="重新读取" disabled={sourceLocked} onClick={onRead}/> :
        <IconButton icon="save" label={pending?'处理中…':'保存摘要'} variant="default" type="submit" disabled={pending || sourceLocked}/>}
      <IconButton icon="cancel" label="取消编辑" disabled={pending || draft.needsRead} onClick={onCancel}/>
      {pending && <span className="muted" role="status">处理中…</span>}
    </div>
    {sourceLocked && <p className="muted">先保存或取消当前 TSP 编辑，再提交 Task 摘要。Task 草稿仍保留。</p>}
  </form></>;
}
