import { randomUUID } from 'node:crypto';
import { Context,Logger,LoggerLevel } from '@deepseek-ai/cordis';
import { visibleLogArgs } from './runtime/log-view.ts';
import type { Message } from '@deepseek-ai/cordis';

type DebugFields=Record<string,string|number|boolean|null|undefined>;
export type DebugLog=(event:string,fields?:DebugFields)=>void;
export type LogEntry=Pick<Message,'sn'|'ts'|'name'|'type'|'level'|'args'>;
const instance=randomUUID();

/** @summary Adapt the existing domain log callback to Cordis, without owning any log state. */
export function debugLog(ctx:Context):DebugLog {
  const logger=ctx.logger();
  return (event,fields)=>fields?logger.debug(event,fields):logger.debug(event);
}

// The wire boundary preserves Cordis' message and arguments, not a formatted line.
// Never serialize arbitrary framework objects, getters, request bodies or raw errors.
function redact(value:string) {
  for(const key of ['LOCAL_API_KEY','SURREAL_PASS']) {
    const secret=process.env[key];
    if(secret) value=value.replaceAll(secret,'[redacted]');
  }
  return value.replace(/\b[0-9a-f]{64}\b/gi,'[redacted]')
    .replace(/([?&]token=)[^\s&]+/gi,'$1[redacted]')
    .replace(/\bBearer\s+[^\s,;]+/gi,'Bearer [redacted]').slice(0,10240);
}
function scalar(value:unknown):string|number|boolean|null|undefined {
  if(typeof value==='string') return redact(value);
  if(typeof value==='number'||typeof value==='boolean'||value===null||value===undefined) return value;
  return '[object]';
}
function argument(value:unknown):unknown {
  if(value instanceof Error) return redact(value.stack || value.name+': '+value.message);
  if(Array.isArray(value)) return value.slice(0,50).map(scalar);
  if(value&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)) {
    return Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(value)).slice(0,50)
      .filter(([key,descriptor])=>'value' in descriptor && !/token|password|secret|credential|authorization|cookie|header|body|summary|api.?key/i.test(key))
      .map(([key,descriptor])=>[redact(key),scalar(descriptor.value)]));
  }
  return scalar(value);
}
export function transportMessage(message:Message):LogEntry {
  const {sn,ts,name,type,level,args}=message;
  const safeArgs=args.map(argument);
  // Match Logger.format's native leading-Error handling: the stack is a text
  // argument, never a format string, after crossing the JSON boundary.
  if(args[0] instanceof Error) safeArgs.unshift('%s');
  return {sn,ts,name:redact(name),type,level,args:safeArgs};
}

/** @summary Configure the native buffer and a console exporter, never a second buffer. */
export function configureLogger(ctx:Context) {
  // The default exporter is Cordis' built-in bounded buffer. Enable DEBUG there.
  for(const exporter of ctx.logger.exporters.values()) {
    const previous=exporter.levels;
    ctx.effect(()=>{
      exporter.levels={...previous,default:LoggerLevel.DEBUG};
      return ()=>{exporter.levels=previous;};
    });
  }
  ctx.logger.exporter({
    levels:{default:LoggerLevel.DEBUG},
    export:message=>{
      // A console is another presentation sink, not the structured wire API.
      // Use the framework formatter and explicit UTC, without opaque IDs.
      try {
        const entry=transportMessage(message);
        const time=new Date(entry.ts).toISOString().replace('T',' ').replace('Z',' UTC');
        const body=Logger.format({colors:false,export:()=>{}},{...entry,args:visibleLogArgs(entry.args)});
        console.log(time+' '+entry.type.toUpperCase()+' '+entry.name+' '+body);
      } catch {console.error('Log formatting failed.');}
    },
  });
}

/** @summary Project the native logger buffer for the authenticated cursor-based HTTP endpoint. */
export function createDiagnostics(ctx:Context) {
  const logger=ctx[Context.root].logger;
  return {
    debug:debugLog(ctx),
    getDebugLogs(previousInstance:string|undefined,after:number) {
      const entries=logger.buffer;
      const last=entries.at(-1)?.sn??0;
      const reset=previousInstance!==instance||after>last;
      const cursor=reset?0:after;
      return {instance,reset,gap:!reset&&entries.length>0&&cursor<entries[0].sn-1,
        entries:entries.filter(message=>message.sn>cursor).map(transportMessage)};
    },
  };
}
export type Diagnostics=ReturnType<typeof createDiagnostics>;

// Direct factories and legacy tools can use a standalone Cordis Context, too.
// The live service always passes its own Context explicitly.
let standalone:Diagnostics|undefined;
function fallback() {
  if(!standalone) {
    const ctx=new Context();
    configureLogger(ctx);
    standalone=createDiagnostics(ctx);
  }
  return standalone;
}
export const debug:DebugLog=(event,fields)=>fallback().debug(event,fields);
export function getDebugLogs(previousInstance:string|undefined,after:number) {
  return fallback().getDebugLogs(previousInstance,after);
}
