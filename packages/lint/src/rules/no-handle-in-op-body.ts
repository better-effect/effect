import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Exported names of the handle factories whose creation inside an op body is reported. */
export const DEFAULT_HANDLE_NAMES: readonly string[] = ['memo', 'batch', 'lazy', 'keyed', 'wire'];

/** Options of `no-handle-in-op-body`. */
export interface NoHandleInOpBodyOptions {
  /** Exported names (not local aliases) of the handle factories; a custom list replaces the default. */
  readonly names?: readonly string[];
}

/** Reports a `memo`, `batch`, `lazy`, `keyed` or `wire` handle created inside an op body (stub: empty visitor until GREEN, T-957). */
export const noHandleInOpBodyRule: YagniRule = defineYagniRule({
  name: 'no-handle-in-op-body',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { names: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Report a cache, batch, lazy, keyed or wire handle created inside an op.',
    },
    messages: {
      handleInOpBody:
        '`memo`, `batch`, `lazy`, `keyed` or `wire` is created inside an op, so every run builds a new cache. Fix: Create it once in a `wire` factory or at module level',
    },
  },
  defaultOptions: [{ names: DEFAULT_HANDLE_NAMES }],
  createOnce: () => ({}),
});
