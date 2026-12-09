import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export const base = resolve(import.meta.dirname, '..', 'dist');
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

function contains(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

export function readConfig() {
  loadSecrets();
  const root = process.env.FS_ROOT ?? defaultRoot;
  if (!isAbsolute(root)) throw new Error('FS_ROOT must be an absolute directory.');
  // Refuse accidental exposure of connector.env, including aliased directory paths.
  const actualRoot = realpathSync(root);
  const actualRuntime = existsSync(runtime) ? realpathSync(runtime) : runtime;
  if (contains(actualRoot, actualRuntime) || contains(actualRuntime, actualRoot) ||
      contains(actualRoot, realpathSync(homedir()))) {
    throw new Error('FS_ROOT must be a dedicated workspace separate from the home and credentials directories.');
  }
  const port = Number(process.env.PORT ?? '8000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
  const adminPort = Number(process.env.ADMIN_PORT ?? String(port + 1));
  if (!Number.isInteger(adminPort) || adminPort < 1 || adminPort > 65535 || adminPort === port) {
    throw new Error('ADMIN_PORT must be a valid port different from PORT.');
  }
  return { root, port, adminPort, host: '127.0.0.1', key: secret('LOCAL_API_KEY') };
}

export function readDatabaseConfig() {
  const url = new URL(process.env.SURREAL_URL ?? 'http://127.0.0.1:8000');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid SURREAL_URL origin.');
  return { endpoint: url.origin, username: secret('SURREAL_USER'), password: secret('SURREAL_PASS') };
}

export function readRuntimeConfig() {
  loadSecrets();
  const port = Number(process.env.PORT ?? '3182');
  const adminPort = Number(process.env.ADMIN_PORT ?? '3183');
  const host = process.env.BIND_HOST ?? '127.0.0.1';
  if (![port, adminPort].every(p => Number.isInteger(p) && p >= 1 && p <= 65535) || port === adminPort)
    throw new Error('Invalid listener ports.');
  if (host !== '127.0.0.1' && host !== '0.0.0.0') throw new Error('Invalid BIND_HOST.');
  return { port, adminPort, host, key: secret('LOCAL_API_KEY') };
}

/** @summary Read the independent dashboard token and optional canonical public origin. */
export function readAdminConfig() {
  const token = secret('ADMIN_TOKEN');
  if (!/^[0-9a-f]{64}$/.test(token) || token === secret('LOCAL_API_KEY'))
    throw new Error('ADMIN_TOKEN must be an independent 64-character lowercase hexadecimal secret.');
  const publicOrigin = process.env.ADMIN_PUBLIC_ORIGIN || undefined;
  return { token, publicOrigin };
}
