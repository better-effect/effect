import { describe, expect, it } from '@rstest/core';
import type { Context } from '@oxlint/plugins';
import { hostSafe } from '../src/kit/host-safe.ts';
import type { YagniRule } from '../src/kit/create-rule.ts';
import { bareContext, contextOf, optionsContextOf } from './support/fakes.ts';

const MARKER = 'written-by-the-rule';

function recorder(): { readonly rule: YagniRule; readonly seen: Context[] } {
  const seen: Context[] = [];
  const rule: YagniRule = {
    meta: { type: 'problem' },
    create: (context) => {
      seen.push(context);
      Object.defineProperty(context, MARKER, { value: true });
      return {};
    },
  };
  return { rule, seen };
}

describe('hostSafe', () => {
  it('[HS-01] a rule with no create is returned as the same object', () => {
    const rule: YagniRule = { meta: { type: 'problem' }, createOnce: () => ({}) };
    expect(hostSafe(rule)).toBe(rule);
  });

  it('[HS-02] create receives a child whose prototype is the original context, so a read goes through to the original', () => {
    const { rule, seen } = recorder();
    const options = ['strict'];
    const context = optionsContextOf(options);
    hostSafe(rule).create?.(context);
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toBe(context);
    expect(Object.getPrototypeOf(seen[0])).toBe(context);
    expect(seen[0]?.options).toBe(options);
  });

  it('[HS-03] a new property written on the child does not appear on the original context, also when the original is frozen', () => {
    for (const context of [bareContext(), Object.freeze(contextOf({}))]) {
      const { rule, seen } = recorder();
      hostSafe(rule).create?.(context);
      expect(Object.hasOwn(seen[0] ?? {}, MARKER)).toBe(true);
      expect(Object.hasOwn(context, MARKER)).toBe(false);
      expect(MARKER in context).toBe(false);
    }
  });

  it('[HS-04] the wrapped rule keeps meta and every other field of the rule', () => {
    const meta = { type: 'suggestion' } as const;
    const rule = { meta, create: () => ({}), extra: 'kept' };
    const wrapped = hostSafe(rule);
    expect(wrapped.meta).toBe(meta);
    expect(Reflect.get(wrapped, 'extra')).toBe('kept');
    expect(Object.keys(wrapped).toSorted()).toStrictEqual(['create', 'extra', 'meta']);
  });
});
