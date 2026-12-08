import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { debug } from '../debug.ts';
import type { DebugLog } from '../debug.ts';

export const getPromptSchema = z.object({ name: z.enum(['task_summary', 'short_memory']) }).strict();
type GetPrompt = z.infer<typeof getPromptSchema>;

// Fixed, version-controlled prompt; never resolve a caller-supplied filesystem path.
export async function getPrompt({ name }: GetPrompt, log: DebugLog = debug) {
  const prompt = await readFile(new URL(name === 'task_summary' ? '../../prompts/task_summary.md' : '../../prompts/short_memory.md', import.meta.url), 'utf8');
  if (!prompt.trim()) throw new Error('Memory prompt is empty.');
  log('prompt.read.complete', { name, bytes: Buffer.byteLength(prompt, 'utf8') });
  return { name, prompt };
}
