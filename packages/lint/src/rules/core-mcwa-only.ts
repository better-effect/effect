import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Extra global names allowed in addition to the MCWA allow-list; empty by default. */
export const DEFAULT_ALLOW: readonly string[] = [];

/** Options of `core-mcwa-only`. */
export interface CoreMcwaOnlyOptions {
  /** Extra global names allowed in addition to the allow-list. */
  readonly allow: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-981). */
export const DEFAULT_CORE_MCWA_ONLY_OPTIONS: CoreMcwaOnlyOptions = { allow: DEFAULT_ALLOW };

/** Reports a global outside the WinterTC Minimum Common Web API and imports of Node modules. */
export const coreMcwaOnlyRule: YagniRule = defineYagniRule({
  name: 'core-mcwa-only',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report non-MCWA globals and Node imports in core.' },
    messages: {
      nonMcwaGlobal:
        '`{{name}}` is a global that is not in the WinterTC Minimum Common Web API, so core would fail on runtimes that lack it. Fix: use the listed web API, or move the code out of core.',
      nonMcwaImport:
        '`{{source}}` is a Node module, which core must not import. Fix: use a web API, or move the code out of core.',
    },
  },
  defaultOptions: [DEFAULT_CORE_MCWA_ONLY_OPTIONS],
  createOnce: () => ({}),
});
