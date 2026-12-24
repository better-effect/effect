export const PURE_NODE_MODULES: readonly string[] = Object.freeze(['node:path']);

const NODE_PREFIX = 'node:';

export function isPureNodeCall(_rootName: string, source: string): boolean {
  if (!source.startsWith(NODE_PREFIX)) return false;
  const [module = ''] = source.split('/');
  return PURE_NODE_MODULES.includes(module);
}
