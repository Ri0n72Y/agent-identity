import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isIPv4 } from 'node:net';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageRoot } from './runtime/paths.ts';

export const base = fileURLToPath(new URL('dist/',packageRoot));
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
  const lanIP = process.env.ADMIN_LAN_IP || undefined;
  if (lanIP && (!isIPv4(lanIP) || !/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(lanIP)))
    throw new Error('ADMIN_LAN_IP must be an explicit RFC1918 IPv4 address.');
  const memoryTimeZone = process.env.MEMORY_TIME_ZONE || 'Asia/Shanghai';
  new Intl.DateTimeFormat('en', { timeZone: memoryTimeZone });
  return { port, adminPort, host, key: secret('LOCAL_API_KEY'),
    adminPublicOrigin: process.env.ADMIN_PUBLIC_ORIGIN || undefined,
    adminLanOrigin: lanIP ? 'http://' + lanIP + ':' + adminPort : undefined,
    memoryTimeZone };
}
