/** Public build metadata only; no host configuration, credentials or memory. */
export const pages = {
  '/': { title:'Short Memory', description:'近期记忆 · 按日读取日记和原始经历。', entry:'plugins/short.ts' },
  '/task': { title:'Task List', description:'任务级劳动摘要 · 查看、编辑与追溯。', entry:'plugins/task.ts' },
  '/tsp': { title:'TSP List', description:'原子经历 · 筛选、分页、查看与编辑。', entry:'plugins/tsp.ts' },
  '/debug': { title:'DEBUG Terminal', description:'Local diagnostics · Read-only · Last 500 events on server.', entry:'plugins/debug.ts' },
} as const;
export type Page = keyof typeof pages;
export type ClientBuild = { shell: string; shellCss: string[]; pages: Record<Page,string> };
export const buildFile = 'client-plugins.json';
export const assetPath = /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?|ttf|png|svg|webp|ico|jpe?g|gif|avif|wasm)$/;

export function isClientBuild(value: unknown): value is ClientBuild {
  if (!value || typeof value !== 'object') return false;
  const build = value as Partial<ClientBuild>;
  const js = (path: unknown) => typeof path === 'string' && assetPath.test(path) && path.endsWith('.js');
  return js(build.shell) && Array.isArray(build.shellCss) &&
    build.shellCss.every(path=>typeof path==='string' && assetPath.test(path) && path.endsWith('.css')) &&
    !!build.pages && typeof build.pages === 'object' &&
    Object.keys(pages).every(path => js(build.pages?.[path as Page]));
}
