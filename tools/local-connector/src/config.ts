import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export const base = resolve(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'share'), 'Amadeus', 'LocalConnector');
export const defaultRoot = join(base, 'probe');
export const runtime = join(base, 'runtime');
export const envFile = join(runtime, 'connector.env');

export function loadSecrets(): void {
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

export function secret(name: string): string {
  const value = process.env[name];
  if (!value || value !== value.trim()) throw new Error('Missing or invalid setting: ' + name);
  if (name === 'LOCAL_API_KEY' && value.length < 32) {
    throw new Error('LOCAL_API_KEY must be at least 32 characters.');
  }
  return value;
}

export function readConfig() {
  loadSecrets();
  const root = process.env.FS_ROOT ?? defaultRoot;
  if (!isAbsolute(root)) throw new Error('FS_ROOT must be an absolute directory.');
  const port = Number(process.env.PORT ?? '8000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
  return { root, port, host: '127.0.0.1', key: secret('LOCAL_API_KEY') };
}
