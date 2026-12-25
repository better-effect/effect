export interface PlatformPair {
  readonly module: string;

  readonly name: string;

  readonly platform: string;

  readonly fixable: boolean;
}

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

export const OP_ONLY_PAIRS: ReadonlySet<string> = new Set([
  'timers/promises setTimeout',
  'node:timers/promises setTimeout',
]);

export const FIX_ARITY: ReadonlyMap<string, number> = new Map([
  ['lodash cloneDeep', 1],
  ['lodash-es cloneDeep', 1],
  ['uuid v4', 0],
]);

export function pairKey(module: string, name: string): string {
  return `${module} ${name}`;
}
