import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Names that may be read although they are ambient: none by default. */
export const DEFAULT_ALLOW: readonly string[] = [];

/** Global names that count as ambient. */
export const DEFAULT_GLOBALS: readonly string[] = ['process', 'console'];

/** Options of `no-ambient-deps`. */
export interface NoAmbientDepsOptions {
  /** Names that may be read; a given list replaces the default. */
  readonly allow: readonly string[];
  /** Global names that count as ambient; a given list replaces the default. */
  readonly globals: readonly string[];
}

/** Default options (stub: the visitor is empty until GREEN, T-943). */
export const DEFAULT_NO_AMBIENT_DEPS_OPTIONS: NoAmbientDepsOptions = {
  allow: DEFAULT_ALLOW,
  globals: DEFAULT_GLOBALS,
};

const NAME_LIST = { type: 'array', items: { type: 'string', minLength: 1 } } as const;

/** Reports an op body that reads a global or a module-level singleton instead of its deps. */
export const noAmbientDepsRule: YagniRule = defineYagniRule({
  name: 'no-ambient-deps',
  meta: {
    type: 'suggestion',
    schema: [
      {
        type: 'object',
        properties: { allow: NAME_LIST, globals: NAME_LIST },
        additionalProperties: false,
      },
    ],
    docs: {
      description:
        'Report an op that reads a global or module-level singleton instead of its deps.',
    },
    messages: {
      ambientDep:
        'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: add it to the deps of the op and read it from `deps`.',
    },
  },
  defaultOptions: [DEFAULT_NO_AMBIENT_DEPS_OPTIONS],
  createOnce: () => ({}),
});
