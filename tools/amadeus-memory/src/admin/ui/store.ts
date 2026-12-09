import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import type { MemoryRef } from '../../short-memory/protocol.ts';
import type { StoredTurn } from '../../tsp/protocol.ts';
import type { GetTaskSummary, TaskRead } from '../../task-summary/protocol.ts';
import { post, rejectedWrite } from './api.ts';
import { draftStorage } from './draft-storage.ts';

export const taskProjections = {
  recent: {},
  refs: { includeTSP: false },
  history: { fields: ['summarized','new'], includeTSP: true },
  audit: { includeTSP: true },
} satisfies Record<string, Omit<GetTaskSummary,'taskId'>>;
export type TaskMode = keyof typeof taskProjections;
export const isTaskEditMode = (mode:TaskMode) => mode==='recent' || mode==='refs';
type TaskFields = Omit<TaskRead,'newRecords'|'summarizedRecords'>;
export type TspDraft = { summary: string; needsRead: boolean; timestamp?: string };
export type TaskDraft = TspDraft & { covered: string[] };
type MemoryState = {
  detail: MemoryRef | null;
  mode: TaskMode;
  task: TaskFields | null;
  turns: Record<string,StoredTurn>;
  sourceId: string | null;
  taskDrafts: Record<string,TaskDraft>;
  tspDrafts: Record<string,TspDraft>;
  pending: boolean;
  readError: string;
  sourceError: string;
  taskError: string;
  tspError: string;
  refresh: number;
  openDetail: (ref:MemoryRef)=>void;
  closeDetail: ()=>void;
  refreshMemory: ()=>void;
  readDetail: ()=>Promise<void>;
  changeMode: (mode:TaskMode)=>void;
  selectSource: (id:string)=>void;
  readSource: ()=>Promise<void>;
  editTask: ()=>void;
  setTaskSummary: (summary:string)=>void;
  toggleCoverage: (id:string,checked:boolean)=>void;
  cancelTask: ()=>void;
  saveTask: ()=>Promise<void>;
  editTsp: ()=>void;
  setTspSummary: (summary:string)=>void;
  setTspTimestamp: (timestamp:string)=>void;
  cancelTsp: ()=>void;
  saveTsp: ()=>Promise<void>;
};

const message = (error:unknown) => error instanceof Error ? error.message : '操作失败';
/** @summary Resolve the one currently displayed TSP, either standalone or inline. */
export function activeTurnId(state: Pick<MemoryState,'detail'|'sourceId'>) {
  return state.detail?.type === 'tsp' ? state.detail.id : state.sourceId;
}

/** @summary Derive the API-shaped view from one normalized set of source records. */
export function taskView(task: TaskFields, turns: Record<string,StoredTurn>, mode: TaskMode): TaskRead {
  if(mode==='refs') return task;
  const records = (ids: string[] | undefined) => (ids ?? []).flatMap(id => turns[id] ? [turns[id]] : []);
  return {...task,
    ...(task.new !== undefined ? {newRecords:records(task.new)} : {}),
    ...(mode !== 'recent' && task.summarized !== undefined ? {summarizedRecords:records(task.summarized)} : {}),
  };
}

/**
 * @summary Coordinate explicit database reads/writes and a single active modal.
 * Persist only unsubmitted drafts in this tab. Database records and in-flight
 * requests are never hydrated from browser storage.
 */
export const useMemoryStore = create<MemoryState>()(
  persist(immer((set,get) => ({
    detail:null, mode:'recent', task:null, turns:{}, sourceId:null,
    taskDrafts:{}, tspDrafts:{}, pending:false,
    readError:'', sourceError:'', taskError:'', tspError:'', refresh:0,
    openDetail(ref) {
      if(get().detail || get().pending) return;
      set(s => {
        s.detail=ref; s.mode='recent'; s.task=null; s.turns={}; s.sourceId=null;
        s.readError=''; s.sourceError=''; s.taskError=''; s.tspError='';
      });
      void get().readDetail();
    },
    closeDetail() {
      if(get().pending) return;
      set(s => { s.detail=null; s.task=null; s.turns={}; s.sourceId=null; });
    },
    refreshMemory() { set(s => { s.refresh++; }); },
    async readDetail() {
      const {detail,mode,pending,sourceId,tspDrafts}=get();
      if(!detail || pending || (detail.type==='task' && sourceId && tspDrafts[sourceId])) return;
      set(s => { s.pending=true; s.readError=''; });
      try {
        if(detail.type==='task') {
          const {newRecords=[],summarizedRecords=[],...task}=await post('/task/get',{taskId:detail.id,...taskProjections[mode]});
          const turns=Object.fromEntries([...summarizedRecords,...newRecords].map(record=>[record.turnId,record]));
          set(s => {
            s.task=task; s.turns=turns; s.sourceId=null; s.sourceError=''; s.tspError='';
            const draft=s.taskDrafts[detail.id];
            if(draft) {
              draft.covered=draft.covered.filter(id=>task.new?.includes(id));
              if(draft.needsRead) {
                draft.needsRead=false; s.taskError='已重新读取，请对照当前记录与保留的草稿后再提交。'; s.refresh++;
              }
            }
          });
        } else {
          const record=(await post('/tsp/get',{turnId:detail.id})).records[0];
          if(!record) throw new Error('记录不存在。');
          set(s => {
            s.turns[record.turnId]=record;
            const draft=s.tspDrafts[record.turnId];
            if(draft?.needsRead) {
              draft.needsRead=false; s.tspError='已重新读取，请对照当前正文与保留的草稿后再提交。'; s.refresh++;
            }
          });
        }
      } catch(error) { set(s => { s.readError=message(error); }); }
      finally { set(s => { s.pending=false; }); }
    },
    changeMode(mode) {
      const s=get();
      if(s.pending || s.detail?.type!=='task' || (s.taskDrafts[s.detail.id] && !isTaskEditMode(mode)) || (s.sourceId && s.tspDrafts[s.sourceId]) || s.mode===mode) return;
      set(d => { d.mode=mode; d.task=null; d.turns={}; d.sourceId=null; d.sourceError=''; });
      void get().readDetail();
    },
    selectSource(id) {
      const s=get();
      if(s.pending || !s.task || (!s.task.new?.includes(id) && !s.task.summarized?.includes(id)) || (s.sourceId && s.tspDrafts[s.sourceId])) return;
      const selected=s.sourceId===id ? null : id;
      set(d => { d.sourceId=selected; d.sourceError=''; d.tspError=''; });
      if(selected && (!s.turns[selected] || s.tspDrafts[selected]?.needsRead)) void get().readSource();
    },
    async readSource() {
      const {sourceId,pending,detail}=get();
      if(detail?.type==='tsp') { await get().readDetail(); return; }
      if(!sourceId || pending) return;
      set(s => { s.pending=true; s.sourceError=''; });
      try {
        const record=(await post('/tsp/get',{turnId:sourceId})).records[0];
        if(!record) throw new Error('记录不存在。');
        set(s => {
          s.turns[record.turnId]=record;
          const draft=s.tspDrafts[record.turnId];
          if(draft?.needsRead) {
            draft.needsRead=false; s.tspError='已重新读取，请对照当前正文与保留的草稿后再提交。'; s.refresh++;
          }
        });
      } catch(error) { set(s => { s.sourceError=message(error); }); }
      finally { set(s => { s.pending=false; }); }
    },
    editTask() {
      const s=get(),task=s.task;
      if(s.pending || !isTaskEditMode(s.mode) || !task || task.summary===undefined || !task.summarized || !task.new) return;
      set(d => { d.taskDrafts[task.taskId] ??= {summary:task.summary ?? '',covered:[],needsRead:false}; d.taskError=''; });
    },
    setTaskSummary(summary) {
      const s=get(),id=s.task?.taskId;
      if(!id || s.pending || !s.taskDrafts[id] || s.taskDrafts[id].needsRead) return;
      set(s => { s.taskDrafts[id].summary=summary; s.taskError=''; });
    },
    toggleCoverage(id,checked) {
      const s=get(),task=s.task;
      if(s.pending || !task?.new?.includes(id) || !s.taskDrafts[task.taskId] || s.taskDrafts[task.taskId].needsRead) return;
      if(checked && !s.turns[id] && !s.taskDrafts[task.taskId].covered.includes(id)) return;
      set(d => {
        const covered=d.taskDrafts[task.taskId].covered;
        if(checked && !covered.includes(id)) covered.push(id);
        else if(!checked) d.taskDrafts[task.taskId].covered=covered.filter(value=>value!==id);
      });
    },
    cancelTask() {
      const {task,pending,taskDrafts}=get();
      if(!task || pending || taskDrafts[task.taskId]?.needsRead) return;
      set(s => { delete s.taskDrafts[task.taskId]; s.taskError=''; });
    },
    async saveTask() {
      const s=get(),task=s.task;
      if(s.pending || s.readError || !task?.summarized || !task.new || (s.sourceId && s.tspDrafts[s.sourceId])) return;
      const draft=s.taskDrafts[task.taskId];
      if(!draft || draft.needsRead) return;
      const covered=draft.covered.filter(id=>task.new!.includes(id));
      const summarized=[...task.summarized,...covered],summary=draft.summary.trim();
      if(!summary || !summarized.length) { set(d => { d.taskError='请输入摘要并选择实际覆盖的经历。'; }); return; }
      set(d => { d.pending=true; d.taskError=''; d.taskDrafts[task.taskId].needsRead=true; });
      try {
        await post('/task/set',{taskId:task.taskId,summary,summarized,new:task.new.filter(id=>!covered.includes(id))});
        set(d => { delete d.taskDrafts[task.taskId]; d.detail=null; d.task=null; d.turns={}; d.sourceId=null; d.refresh++; });
      } catch(error) {
        set(d => {
          const rejected=rejectedWrite(error);
          d.taskDrafts[task.taskId].needsRead=!rejected;
          d.taskError=(rejected ? '保存被拒绝：' : '保存未确认：')+message(error);
        });
      } finally { set(d => { d.pending=false; }); }
    },
    editTsp() {
      const s=get(),id=activeTurnId(s);
      if(s.pending || !id || !s.turns[id]) return;
      set(d => { d.tspDrafts[id] ??= {summary:s.turns[id].summary,needsRead:false}; d.tspError=''; });
    },
    setTspSummary(summary) {
      const s=get(),id=activeTurnId(s);
      if(s.pending || !id || !s.tspDrafts[id] || s.tspDrafts[id].needsRead) return;
      set(d => { d.tspDrafts[id].summary=summary; d.tspError=''; });
    },
    setTspTimestamp(timestamp) {
      const s=get(),id=activeTurnId(s);
      if(s.pending || !id || !s.tspDrafts[id] || s.tspDrafts[id].needsRead) return;
      set(d => { d.tspDrafts[id].timestamp=timestamp; d.tspError=''; });
    },
    cancelTsp() {
      const s=get(),id=activeTurnId(s);
      if(s.pending || !id || s.tspDrafts[id]?.needsRead) return;
      set(d => { delete d.tspDrafts[id]; d.tspError=''; });
    },
    async saveTsp() {
      const s=get(),id=activeTurnId(s);
      if(s.pending || s.readError || s.sourceError || !id || !s.turns[id]) return;
      const record=s.turns[id],draft=s.tspDrafts[id];
      if(!draft || draft.needsRead) return;
      const summary=draft.summary;
      const timestamp=draft.timestamp === undefined ? undefined : draft.timestamp.trim() || null;
      if(timestamp && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp) || !Number.isFinite(Date.parse(timestamp)))) { set(d=>{d.tspError='请输入带时区的 ISO 8601 事件时间。';}); return; }
      if(!summary.trim()) { set(d => { d.tspError='请输入正文。'; }); return; }
      set(d => { d.pending=true; d.tspError=''; d.tspDrafts[id].needsRead=true; });
      let writeConfirmed = false;
      try {
        const result=await post('/tsp/write',{sessionId:record.sessionId,turn:record.turn,summary,...(timestamp!==undefined && timestamp!==record.timestamp?{timestamp}:{})});
        if(result.turnId!==id) throw new Error('返回的 Turn ID 不匹配');
        writeConfirmed = true;
        const saved=(await post('/tsp/get',{turnId:id})).records[0];
        if(!saved || saved.turnId!==id) throw new Error('无法确认保存后的记录');
        set(d => {
          d.turns[id]=saved; delete d.tspDrafts[id]; d.refresh++;
          if(d.detail?.type==='tsp') { d.detail=null; d.turns={}; }
        });
      } catch(error) {
        set(d => {
          const rejected=!writeConfirmed && rejectedWrite(error);
          d.tspDrafts[id].needsRead=!rejected;
          d.tspError=(writeConfirmed ? '已保存，重新读取失败：' : rejected ? '保存被拒绝：' : '保存未确认：')+message(error);
        });
      } finally { set(d => { d.pending=false; }); }
    },
  })), {
    name:'amadeus-memory-drafts',
    storage:createJSONStorage(()=>draftStorage),
    partialize: s => ({taskDrafts:s.taskDrafts,tspDrafts:s.tspDrafts}),
  })
);
