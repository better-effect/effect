import type { PresetName } from './catalogue/row-types.ts';
import type { Severity } from './types.ts';

/**
 * The highest cyclomatic complexity of a function that the `recommended` preset accepts.
 * @see https://better-effect.dev/api/lint/DEFAULT_RECOMMENDED_COMPLEXITY
 */
export const DEFAULT_RECOMMENDED_COMPLEXITY = 15;

/**
 * The deepest nesting of blocks that the `recommended` preset accepts.
 * @see https://better-effect.dev/api/lint/DEFAULT_RECOMMENDED_MAX_DEPTH
 */
export const DEFAULT_RECOMMENDED_MAX_DEPTH = 4;

/**
 * The most code lines of a function that the `recommended` preset accepts.
 * @see https://better-effect.dev/api/lint/DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION
 */
export const DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION = 600;

/**
 * The highest cyclomatic complexity of a function that the `strict` and `adopt` presets accept.
 * @see https://better-effect.dev/api/lint/DEFAULT_STRICT_COMPLEXITY
 */
export const DEFAULT_STRICT_COMPLEXITY = 10;

/**
 * The deepest nesting of blocks that the `strict` and `adopt` presets accept.
 * @see https://better-effect.dev/api/lint/DEFAULT_STRICT_MAX_DEPTH
 */
export const DEFAULT_STRICT_MAX_DEPTH = 3;

/**
 * The most code lines of a function that the `strict` and `adopt` presets accept.
 * @see https://better-effect.dev/api/lint/DEFAULT_STRICT_MAX_LINES_PER_FUNCTION
 */
export const DEFAULT_STRICT_MAX_LINES_PER_FUNCTION = 400;

export interface LimitTier {
  readonly level: Severity;
  readonly options: readonly unknown[];
}

export interface LimitRule extends LimitTier {
  readonly id: string;
  readonly strict: LimitTier;
  readonly note: string;
}

const STRICT_TIERS: readonly PresetName[] = Object.freeze<PresetName[]>([
  'strict',
  'strict-type-checked',
  'adopt',
]);

export const LIMIT_RULES: readonly LimitRule[] = Object.freeze([
  Object.freeze({
    id: 'complexity',
    level: 'warn',
    options: Object.freeze([DEFAULT_RECOMMENDED_COMPLEXITY]),
    strict: Object.freeze({ level: 'error', options: Object.freeze([DEFAULT_STRICT_COMPLEXITY]) }),
    note: 'Too many branches in one function: move a group of branches into a named helper, return early, or use a lookup table.',
  }),
  Object.freeze({
    id: 'max-depth',
    level: 'warn',
    options: Object.freeze([DEFAULT_RECOMMENDED_MAX_DEPTH]),
    strict: Object.freeze({ level: 'error', options: Object.freeze([DEFAULT_STRICT_MAX_DEPTH]) }),
    note: 'Blocks are nested too deeply: return early, or move the inner block into a named function.',
  }),
  Object.freeze({
    id: 'max-lines-per-function',
    level: 'warn',
    options: Object.freeze([
      Object.freeze({
        max: DEFAULT_RECOMMENDED_MAX_LINES_PER_FUNCTION,
        skipBlankLines: true,
        skipComments: true,
      }),
    ]),
    strict: Object.freeze({
      level: 'error',
      options: Object.freeze([
        Object.freeze({
          max: DEFAULT_STRICT_MAX_LINES_PER_FUNCTION,
          skipBlankLines: true,
          skipComments: true,
        }),
      ]),
    }),
    note: 'The function is too long to read at a glance: extract named steps into functions of their own.',
  }),
]);

export function tierOf(
  name: PresetName,
  rule: LimitTier & { readonly strict?: LimitTier },
): LimitTier {
  return rule.strict !== undefined && STRICT_TIERS.includes(name) ? rule.strict : rule;
}
