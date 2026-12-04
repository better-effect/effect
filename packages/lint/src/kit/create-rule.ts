import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { Context, Rule, RuleMeta, VisitorWithHooks } from '@oxlint/plugins';
import { guideUrl } from '../mapping.ts';
import { isRecord } from './ast.ts';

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

/** A frozen copy of a rule's `meta` and `createOnce`, with `create` derived from that `createOnce` by `eslintCompatPlugin`. */
export function finishRule(name: string, rule: YagniRule): YagniRule {
  if (!('createOnce' in rule)) return rule;
  const finished = defineRule({
    ...(rule.meta === undefined ? {} : { meta: rule.meta }),
    createOnce: (context) => rule.createOnce(context),
  });
  eslintCompatPlugin({ meta: { name }, rules: { [name]: finished } });
  return Object.freeze(finished);
}

/** Turns a rule definition into the rule object (`createOnce`, with `create` derived by `eslintCompatPlugin`). */
export function defineYagniRule<O extends readonly unknown[], M extends string>(
  spec: YagniRuleSpec<O, M>,
): YagniRule {
  if (spec.name === '') throw new Error('defineYagniRule: a rule needs a name');
  const url = spec.meta.docs?.url ?? guideUrl(`rule-${spec.name}`);
  const docs = Object.freeze({ ...spec.meta.docs, url });
  return finishRule(spec.name, {
    meta: Object.freeze({ ...spec.meta, docs }),
    createOnce: (context) => spec.createOnce(context),
  });
}

/** Reads the options of the current file, falling back to `defaults`. Call only from `before`. */
export function readOptions<O extends readonly unknown[]>(context: Context, defaults: O): O {
  const given: readonly unknown[] = context.options;
  const merged = defaults.map((fallback, index) => {
    if (index >= given.length) return fallback;
    const value = given[index];
    return isRecord(fallback) && isRecord(value) && !Array.isArray(value)
      ? { ...fallback, ...value }
      : value;
  });
  for (let index = defaults.length; index < given.length; index += 1) merged.push(given[index]);
  return merged as unknown as O;
}
