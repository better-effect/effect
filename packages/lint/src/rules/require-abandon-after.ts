import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Options of `require-abandon-after`. */
export interface RequireAbandonAfterOptions {
  /** Edge files (project-relative path without extension, matched at a segment boundary); a custom list replaces the default. */
  readonly edgeFiles: readonly string[];
  /** Milliseconds written by the suggestion. */
  readonly suggestMs: number;
}

/** Default hard-deadline edge files (Q-P3-17, LB-11). */
export const DEFAULT_EDGE_FILES: readonly string[] = [
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
];

/** Default bound the suggestion writes, in milliseconds. */
export const DEFAULT_SUGGEST_MS = 5000;

/** Default options. */
export const DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS: RequireAbandonAfterOptions = {
  edgeFiles: DEFAULT_EDGE_FILES,
  suggestMs: DEFAULT_SUGGEST_MS,
};

/** Reports a `scope` at a hard-deadline edge without `abandonAfter` (stub: the visitor is empty until GREEN, T-927). */
export const requireAbandonAfterRule: YagniRule = defineYagniRule({
  name: 'require-abandon-after',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          edgeFiles: { type: 'array', items: { type: 'string' } },
          suggestMs: { type: 'integer', minimum: 1 },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require a bounded wait on every scope opened at a hard-deadline edge.' },
    messages: {
      missingAbandonAfter:
        'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it. Fix: Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does.',
      addAbandonAfter:
        'Bound the wait of this scope. Fix: Add `abandonAfter` with the suggested milliseconds to the scope options.',
    },
  },
  defaultOptions: [DEFAULT_REQUIRE_ABANDON_AFTER_OPTIONS],
  createOnce: () => ({}),
});
