import type { Context, Rule, RuleMeta, VisitorWithHooks } from '@oxlint/plugins';
import { notImplemented } from './not-implemented.ts';

/** Rule metadata whose `messages` keys are exactly the message ids `M`. */
export type YagniRuleMeta<M extends string> = RuleMeta & {
  readonly messages: Readonly<Record<M, string>>;
};

/**
 * Definition of one rule, written once against the ESLint API.
 *
 * `createOnce` must not read `context.filename` or `context.options` outside the `before` hook:
 * in oxlint the context object is shared between files, so per-file state is reset in `before`.
 */
export interface YagniRuleSpec<O extends readonly unknown[], M extends string> {
  /** Rule name without plugin prefix. */
  readonly name: string;
  /** Rule metadata. */
  readonly meta: YagniRuleMeta<M>;
  /** Options used when the user passes none. */
  readonly defaultOptions: O;
  /** Builds the visitor; per-file state is reset in its `before` hook. */
  createOnce(context: Context): VisitorWithHooks;
}

/** A rule object that loads in ESLint, oxlint jsPlugins and rslint. */
export type YagniRule = Rule;

/** Turns a rule definition into the rule object (`createOnce`, with `create` derived by `eslintCompatPlugin`). */
export function defineYagniRule<O extends readonly unknown[], M extends string>(
  spec: YagniRuleSpec<O, M>,
): YagniRule {
  return notImplemented(spec);
}

/** Reads the options of the current file, falling back to `defaults`. Call only from `before`. */
export function readOptions<O extends readonly unknown[]>(context: Context, defaults: O): O {
  return notImplemented(context, defaults);
}
