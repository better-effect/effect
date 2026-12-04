import type { PlatformPair } from '../no-platform-duplicate.ts';

/** Default table of library functions the platform (or core) already provides. */
export const DEFAULT_PAIRS: readonly PlatformPair[] = Object.freeze([
  Object.freeze({
    module: 'lodash',
    name: 'cloneDeep',
    platform: 'structuredClone',
    fixable: true,
  }),
  Object.freeze({
    module: 'lodash-es',
    name: 'cloneDeep',
    platform: 'structuredClone',
    fixable: true,
  }),
  Object.freeze({ module: 'uuid', name: 'v4', platform: 'crypto.randomUUID', fixable: true }),
  Object.freeze({
    module: 'p-defer',
    name: 'default',
    platform: 'Promise.withResolvers()',
    fixable: false,
  }),
  Object.freeze({
    module: 'abort-controller',
    name: 'default',
    platform: 'AbortController',
    fixable: false,
  }),
  Object.freeze({
    module: 'abort-controller',
    name: 'AbortController',
    platform: 'AbortController',
    fixable: false,
  }),
  Object.freeze({ module: 'node-fetch', name: 'default', platform: 'fetch', fixable: false }),
  Object.freeze({ module: 'cross-fetch', name: 'default', platform: 'fetch', fixable: false }),
  Object.freeze({
    module: 'timers/promises',
    name: 'setTimeout',
    platform: 'sleep',
    fixable: false,
  }),
  Object.freeze({
    module: 'node:timers/promises',
    name: 'setTimeout',
    platform: 'sleep',
    fixable: false,
  }),
]);

/** Default pairs judged only for calls inside an op body (key `module name`). */
export const OP_ONLY_PAIRS: ReadonlySet<string> = new Set([
  'timers/promises setTimeout',
  'node:timers/promises setTimeout',
]);

/** Exact argument count a default fixable pair is rewritten for (key `module name`); extra pairs take any count. */
export const FIX_ARITY: ReadonlyMap<string, number> = new Map([
  ['lodash cloneDeep', 1],
  ['lodash-es cloneDeep', 1],
  ['uuid v4', 0],
]);

/** Table key of a pair. */
export function pairKey(module: string, name: string): string {
  return `${module} ${name}`;
}
