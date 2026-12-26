import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import {
  RULE_NAME_MISSING,
  RuleNameError,
  defineYagniRule,
  readOptions,
} from '../../src/kit/create-rule.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';
import { guideURL } from '../../src/mapping.ts';
import { optionsContextOf } from '../support/fakes.ts';
import { lintWith } from '../support/parse.ts';

interface PrefixOptions {
  readonly prefix: string;
}

const PROBE: unique symbol = Symbol('probe');
const OWN_URL = 'https://example.test/own-url';
const RULE_NAME = 'prefix';
const FOUND_CODE = 'const fooA = 1;';

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

function frozenTargets(rule: YagniRule): readonly object[] {
  const targets = [rule, rule.meta, rule.meta?.docs].filter(isObject);
  expect(targets).toHaveLength(3);
  return targets;
}

const secondPass = (rule: YagniRule): void => {
  eslintCompatPlugin({ meta: { name: 'second-pass' }, rules: { [RULE_NAME]: rule } });
};

function prefixRule(url?: string) {
  return defineYagniRule<[PrefixOptions], 'found'>({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      messages: { found: 'found {{name}}' },
      schema: [{ type: 'object' }],
      ...(url === undefined ? {} : { docs: { url } }),
    },
    defaultOptions: [{ prefix: 'foo' }],
    createOnce(context) {
      let prefix = 'foo';
      return {
        before() {
          prefix = readOptions<[PrefixOptions]>(context, [{ prefix: 'foo' }])[0].prefix;
        },
        Identifier(node) {
          if (node.name.startsWith(prefix)) {
            context.report({ node, messageId: 'found', data: { name: node.name } });
          }
        },
      };
    },
  });
}

describe('defineYagniRule', () => {
  it('produces a rule with createOnce that reports through ESLint', () => {
    const rule = prefixRule();
    expect(typeof rule).toBe('object');
    expect(lintWith(rule, 'const fooA = 1;').map((m) => m.messageId)).toStrictEqual(['found']);
  });

  it('uses default options and then the overriding options', () => {
    const rule = prefixRule();
    expect(lintWith(rule, 'const fooA = 1; const barB = 2;')).toHaveLength(1);
    expect(lintWith(rule, 'const fooA = 1; const barB = 2;', [{ prefix: 'bar' }])).toHaveLength(1);
    expect(lintWith(rule, 'const fooA = 1;', [{ prefix: 'bar' }])).toHaveLength(0);
  });

  it('resets per-file state in before', () => {
    const rule = defineYagniRule<[], 'first'>({
      name: 'first-only',
      meta: { type: 'problem', messages: { first: 'first' }, schema: [] },
      defaultOptions: [],
      createOnce(context) {
        let seen = false;
        return {
          before() {
            seen = false;
          },
          Identifier(node) {
            if (seen) return;
            seen = true;
            context.report({ node, messageId: 'first' });
          },
        };
      },
    });
    expect(lintWith(rule, 'const a = b;')).toHaveLength(1);
    expect(lintWith(rule, 'const c = d;')).toHaveLength(1);
  });

  it('throws for a spec without a name', () => {
    expect(() =>
      defineYagniRule({
        name: '',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      }),
    ).toThrow(/name/);
  });

  it('[CR-01] defineYagniRule throws a RuleNameError for a spec without a name (invalid)', () => {
    const nameless = () =>
      defineYagniRule({
        name: '',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      });
    expect(nameless).toThrow(RuleNameError);
    expect(nameless).toThrow(RULE_NAME_MISSING);
    expect(nameless).toThrow(expect.objectContaining({ name: 'RuleNameError' }));
  });

  it('[RN-01] defineYagniRule returns a rule for a rule name (valid)', () => {
    expect(prefixRule()).toBeDefined();
  });

  it('[RN-03] defineYagniRule accepts a name of spaces (exceptional)', () => {
    const spaces = () =>
      defineYagniRule({
        name: '  ',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      });
    expect(spaces).not.toThrow();
  });
});

describe('defineYagniRule returns a finished frozen rule', () => {
  it('[MR-02] freezes the rule, its meta and its docs, and attaches create', () => {
    const rule = prefixRule();
    expect(frozenTargets(rule).every((target) => Object.isFrozen(target))).toBe(true);
    expect(typeof rule.create).toBe('function');
  });

  it('[MR-02] a write to the rule, its meta or its docs throws a TypeError (invalid)', () => {
    for (const target of frozenTargets(prefixRule())) {
      expect(() => Object.assign(target, { [PROBE]: true })).toThrow(TypeError);
    }
  });

  it('[MR-03] a second pass through eslintCompatPlugin leaves create as it was and does not throw', () => {
    const rule = prefixRule();
    const before = rule.create;
    expect(typeof before).toBe('function');
    expect(() => {
      secondPass(rule);
    }).not.toThrow();
    expect(rule.create).toBe(before);
  });

  it('[MR-03][regression] the rule reports the same diagnostics after the second pass', () => {
    const rule = prefixRule();
    const before = lintWith(rule, FOUND_CODE).map((m) => m.messageId);
    secondPass(rule);
    expect(lintWith(rule, FOUND_CODE).map((m) => m.messageId)).toStrictEqual(before);
    expect(before).toStrictEqual(['found']);
  });

  it('[MR-04][regression] the default docs url is the guide url of the rule, and a given url is kept', () => {
    expect(prefixRule().meta?.docs?.url).toBe(guideURL(`rule-${RULE_NAME}`));
    expect(prefixRule(OWN_URL).meta?.docs?.url).toBe(OWN_URL);
  });
});

describe('readOptions', () => {
  it('returns the defaults when the context carries no options', () => {
    const context = optionsContextOf([]);
    expect(readOptions(context, [{ prefix: 'x' }])).toStrictEqual([{ prefix: 'x' }]);
  });

  it('prefers the options of the context', () => {
    const context = optionsContextOf([{ prefix: 'y' }]);
    expect(readOptions(context, [{ prefix: 'x' }])).toStrictEqual([{ prefix: 'y' }]);
  });
});
