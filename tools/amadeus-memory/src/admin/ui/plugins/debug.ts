import { DebugTerminal } from '../terminal.tsx';
import { definePage } from '../page-plugin.ts';
import css from '@xterm/xterm/css/xterm.css?inline';
export default definePage('/debug',DebugTerminal,css);
