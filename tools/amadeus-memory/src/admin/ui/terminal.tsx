import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import type { getDebugLogs } from '../../debug.ts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from './components.tsx';
import '@xterm/xterm/css/xterm.css';

type LogPage = ReturnType<typeof getDebugLogs>;
type LogEntry = LogPage['entries'][number];
type Connection = 'connecting' | 'online' | 'offline';

// All data is plain text. Do not let paths or other fields inject terminal control sequences.
const clean = (value: unknown) => String(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '�');
const color = (code: string, value: unknown) => '\x1b[' + code + 'm' + clean(value) + '\x1b[0m';
const localTime = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hourCycle: 'h23',
});
/** @summary Format server logs as sanitized terminal text. */
function format(entry: LogEntry) {
  const { requestId, method, path, status, durationMs, ...rest } = entry.fields;
  const failed = (typeof status === 'number' && status >= 400) ||
    entry.event === 'http.error' || entry.event.endsWith('.invalid') || entry.event.endsWith('_failed');
  const tone = failed ? '31' : entry.event.endsWith('.complete') || entry.event === 'http.response' ? '32' : '36';
  const parts = [
    color('90', localTime.format(new Date(entry.timestamp))),
    color('90', 'DEBUG'),
    color(tone, entry.event.padEnd(23)),
  ];
  if (requestId) parts.push(color('90', '[' + String(requestId).slice(0, 8) + ']'));
  if (method) parts.push(clean(method));
  if (path) parts.push(clean(path));
  if (status !== undefined) parts.push(color(typeof status === 'number' && status >= 400 ? '31' : '32', status));
  if (durationMs !== undefined) parts.push(clean(durationMs) + 'ms');
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) parts.push(clean(key) + '=' + clean(value));
  }
  return parts.join(' ');
}


/** @summary Own xterm, resize observation and incremental log polling for this route's lifetime. */
export function DebugTerminal() {
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const [connection,setConnection] = useState<Connection>('connecting');
  useEffect(() => {
    const controller = new AbortController();
    const term = new Terminal({
      disableStdin:true, cursorBlink:false, cursorStyle:'bar', fontFamily:'Cascadia Code, Consolas, monospace',
      fontSize:13, lineHeight:1.22, scrollback:6000,
      theme:{ background:'#0b1017', foreground:'#dce4ee', cursor:'#0b1017', selectionBackground:'#3e526f',
        brightBlack:'#8190a4', cyan:'#83b4ff', green:'#7bdcae', yellow:'#f3c779', red:'#f39797' },
    });
    terminal.current = term;
    const fit = new FitAddon();
    term.loadAddon(fit);
    const element = container.current!;
    term.open(element);
    const observer = new ResizeObserver(() => { if(!controller.signal.aborted) fit.fit(); });
    observer.observe(element);
    fit.fit();
    let instance: string | undefined, after = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      try {
        const query = new URLSearchParams({ after:String(after) });
        if(instance) query.set('instance',instance);
        const response = await fetch('/logs?' + query,{
          cache:'no-store', signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)]),
        });
        if(!response.ok) throw new Error('HTTP ' + response.status);
        const data: LogPage = await response.json();
        if(controller.signal.aborted) return;
        if(data.reset && instance) term.writeln(color('33','--- Service restarted; new log stream ---'));
        if(data.gap) term.writeln(color('33','--- Older events expired from the server buffer ---'));
        if(data.reset) after = 0;
        instance = data.instance;
        if(data.entries.length) {
          await new Promise<void>(resolve => term.write(data.entries.map(format).join('\r\n')+'\r\n',resolve));
          if(controller.signal.aborted) return;
          after = data.entries.at(-1)!.sequence;
        }
        setConnection('online');
      } catch {
        if(!controller.signal.aborted) setConnection('offline');
      } finally {
        if(!controller.signal.aborted) timer = setTimeout(poll,1000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      observer.disconnect();
      terminal.current = null;
      term.dispose();
    };
  },[]);
  return <DebugTerminalView container={container} connection={connection} onClear={() => terminal.current?.reset()} />;
}

/** @summary Render the read-only terminal shell and connection status. */
function DebugTerminalView({ container, connection, onClear }: { container: RefObject<HTMLDivElement|null>; connection: Connection; onClear: () => void }) {
  const label = connection === 'online' ? 'Connected' : connection === 'offline' ? 'Disconnected · retrying' : 'Connecting';
  return <Card className="debug-card">
    <CardHeader className="debug-header"><div><CardTitle>DEBUG TERMINAL</CardTitle><p className="muted">Local only · No shell access</p></div>
      <div className="actions"><span role="status" data-connection={connection}><Badge>{label}</Badge></span><Button variant="outline" size="sm" onClick={onClear}>Clear view</Button></div>
    </CardHeader>
    <CardContent className="debug-content"><div ref={container} className="debug-terminal" aria-label="Read-only debug terminal" /></CardContent>
    <p className="muted">Logs are retained in memory until restart. Clearing affects only the current browser view.</p>
  </Card>;
}
