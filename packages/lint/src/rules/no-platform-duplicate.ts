import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** One known library function that the platform already provides. */
export interface PlatformPair {
  /** Module the function is imported from. */
  readonly module: string;
  /** Imported name, or `default` for a default import. */
  readonly name: string;
  /** What to use instead. */
  readonly platform: string;
  /** True when a call can be rewritten 1:1. */
  readonly fixable: boolean;
}

/** Extra pairs added to the default table; empty by default. */
export const DEFAULT_EXTRA_PAIRS: readonly PlatformPair[] = [];

/** Options of `no-platform-duplicate`. */
export interface NoPlatformDuplicateOptions {
  /** Extra known pairs; an entry for the same module and name replaces the default one. */
  readonly pairs: readonly PlatformPair[];
}

/** Default options (stub: the visitor is empty until GREEN, T-979). */
export const DEFAULT_NO_PLATFORM_DUPLICATE_OPTIONS: NoPlatformDuplicateOptions = {
  pairs: DEFAULT_EXTRA_PAIRS,
};

/** Reports an import of a library function that the platform (or core) already provides. */
export const noPlatformDuplicateRule: YagniRule = defineYagniRule({
  name: 'no-platform-duplicate',
  meta: {
    type: 'suggestion',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          pairs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                module: { type: 'string' },
                name: { type: 'string' },
                platform: { type: 'string' },
                fixable: { type: 'boolean' },
              },
              required: ['module', 'name', 'platform', 'fixable'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a library function the platform already provides.' },
    messages: {
      platformDuplicate:
        '`{{name}}` from `{{module}}` duplicates a function the platform already has. Fix: use `{{platform}}`.',
    },
  },
  defaultOptions: [DEFAULT_NO_PLATFORM_DUPLICATE_OPTIONS],
  createOnce: () => ({}),
});
