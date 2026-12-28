import type { YagniRule } from './create-rule.ts';

function inheritsFrom<T extends object>(value: unknown, parent: T): value is T {
  return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === parent;
}

export function hostSafe(rule: YagniRule): YagniRule {
  const { create } = rule;
  if (create === undefined) return rule;
  return {
    ...rule,
    create: (context) => {
      const child: unknown = Object.create(context);
      return create(inheritsFrom(child, context) ? child : context);
    },
  };
}
