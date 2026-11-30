import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Path globs of the boundary modules allowed to call `reveal`; empty means no restriction. */
export const DEFAULT_ALLOW_REVEAL_IN: readonly string[] = [];

/** Extra logger method names that count as sinks; empty by default. */
export const DEFAULT_SINKS: readonly string[] = [];

/** Logger method names that are always sinks. */
export const DEFAULT_LOGGER_METHODS: readonly string[] = ['log', 'info', 'warn', 'error', 'debug'];

/** Options of `no-leaked-secret`. */
export interface NoLeakedSecretOptions {
  /** Path globs of the modules that may call `reveal` (empty: no restriction). */
  readonly allowRevealIn: readonly string[];
  /** Extra logger method names, added to the default list. */
  readonly sinks: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-971). */
export const DEFAULT_NO_LEAKED_SECRET_OPTIONS: NoLeakedSecretOptions = {
  allowRevealIn: DEFAULT_ALLOW_REVEAL_IN,
  sinks: DEFAULT_SINKS,
};

const STRING_LIST = { type: 'array', items: { type: 'string' } } as const;

/** Reports a revealed secret that reaches a log, template string, `JSON.stringify`, span attribute or failure. */
export const noLeakedSecretRule: YagniRule = defineYagniRule({
  name: 'no-leaked-secret',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { allowRevealIn: STRING_LIST, sinks: STRING_LIST },
        additionalProperties: false,
      },
    ],
    docs: {
      description:
        'Report a revealed secret that reaches a log, string, span attribute or failure.',
    },
    messages: {
      leakedSecret:
        '`reveal(x)` is used in a log, template string, `JSON.stringify`, span attribute or failure, which would print the secret. Fix: call `reveal` only at the last step, at the boundary that needs the raw value.',
      revealOutsideBoundary:
        '`reveal(...)` is called in a file that is not listed in `allowRevealIn`. Fix: move the call into one of the boundary modules.',
    },
  },
  defaultOptions: [DEFAULT_NO_LEAKED_SECRET_OPTIONS],
  createOnce: () => ({}),
});
