import { panic } from '@better-effect/kernel';
import { defineRule } from '@oxlint/plugins';
import type { Context, Rule, RuleMeta, VisitorWithHooks } from '@oxlint/plugins';
import { guideUrl } from '../mapping.ts';
import { isRecord } from './ast.ts';

export type YagniRuleMeta<M extends string> = RuleMeta & {
  readonly messages: Readonly<Record<M, string>>;
};

export interface YagniRuleSpec<O extends readonly unknown[], M extends string> {
  readonly name: string;
  readonly meta: YagniRuleMeta<M>;
  readonly defaultOptions: O;
  createOnce: (context: Context) => VisitorWithHooks;
}

export type YagniRule = Rule;

export function defineYagniRule<O extends readonly unknown[], M extends string>(
  spec: YagniRuleSpec<O, M>,
): YagniRule {
  if (spec.name === '') return panic(new RangeError('defineYagniRule: a rule needs a name'));
  const docs = { ...spec.meta.docs, url: spec.meta.docs?.url ?? guideUrl(`rule-${spec.name}`) };
  return defineRule({
    meta: { ...spec.meta, docs },
    createOnce: (context) => spec.createOnce(context),
  });
}

function coversDefaults<O extends readonly unknown[]>(
  merged: readonly unknown[],
  defaults: O,
): merged is O {
  return merged.length >= defaults.length;
}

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
  return coversDefaults(merged, defaults) ? merged : defaults;
}
