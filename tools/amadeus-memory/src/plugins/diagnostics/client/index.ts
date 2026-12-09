import { DebugTerminal } from './page.tsx';
import { definePage } from '../../../admin/ui/page-plugin.ts';
import css from '@xterm/xterm/css/xterm.css?inline';
export default definePage('/debug',DebugTerminal,css);
