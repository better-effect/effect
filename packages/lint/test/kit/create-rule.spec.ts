/*
Feature: Rule definition kit
  As a rule author
  I want to define a rule once against the ESLint API
  So that it loads in ESLint, oxlint jsPlugins and rslint with the same behaviour

  Scenario: a defined rule loads through eslintCompatPlugin
    Given a rule defined with defineYagniRule
    When the plugin is wrapped with eslintCompatPlugin
    Then the rule has createOnce and a derived create
    And it reports through the ESLint Linter

  Scenario: options default and override
    Given a rule with default options and a before hook that reads them
    When a file is linted without options and then with options
    Then the defaults apply first and the override applies second

  Scenario: per-file state is reset between files
    Given a rule that reports only the first identifier of each file
    When two files are linted in sequence
    Then each file gets exactly one report

  Scenario: invalid definitions are refused
    Given a spec without a name
    Then defineYagniRule throws

Unit tests are generated from this BDD description.
*/
import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { defineYagniRule, readOptions } from '../../src/kit/create-rule.ts';
import { guideUrl } from '../../src/mapping.ts';
import { runRuleCases } from '../harness.ts';
import { lintWith } from '../support/parse.ts';

interface PrefixOptions {
  readonly prefix: string;
}

function prefixRule() {
  return defineYagniRule<[PrefixOptions], 'found'>({
    name: 'prefix',
    meta: { type: 'problem', messages: { found: 'found {{name}}' }, schema: [{ type: 'object' }] },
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
    expect(lintWith(rule, 'const fooA = 1;').map((m) => m.messageId)).toEqual(['found']);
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
});

describe('readOptions', () => {
  it('returns the defaults when the context carries no options', () => {
    const context = { options: [] } as unknown as Parameters<typeof readOptions>[0];
    expect(readOptions(context, [{ prefix: 'x' }])).toEqual([{ prefix: 'x' }]);
  });

  it('prefers the options of the context', () => {
    const context = { options: [{ prefix: 'y' }] } as unknown as Parameters<typeof readOptions>[0];
    expect(readOptions(context, [{ prefix: 'x' }])).toEqual([{ prefix: 'y' }]);
  });
});

const FROZEN_SOURCE = 'const fooA = 1; const barB = 2;';
const GIVEN_URL = 'https://example.com/rules/prefix';
const PROBE: unique symbol = Symbol('probe');

function writeProbe(target: object): () => object {
  return () => Object.assign(target, { [PROBE]: true });
}

function oneRulePlugin(rule: ReturnType<typeof prefixRule>): unknown {
  return eslintCompatPlugin({ meta: { name: 'kit' }, rules: { subject: rule } });
}

describe('defineYagniRule returns a finished frozen rule', () => {
  it('[MR-02] freezes the rule, its meta and its docs, and attaches create', () => {
    const rule = prefixRule();
    expect(rule.meta).toBeDefined();
    expect(rule.meta?.docs).toBeDefined();
    expect(Object.isFrozen(rule)).toBe(true);
    expect(Object.isFrozen(rule.meta)).toBe(true);
    expect(Object.isFrozen(rule.meta?.docs)).toBe(true);
    expect(typeof Reflect.get(rule, 'create')).toBe('function');
  });

  it('[MR-02] a write to the rule, its meta or its docs throws a TypeError (invalid)', () => {
    const rule = prefixRule();
    expect(writeProbe(rule)).toThrow(TypeError);
    expect(writeProbe(rule.meta ?? {})).toThrow(TypeError);
    expect(writeProbe(rule.meta?.docs ?? {})).toThrow(TypeError);
    expect(() => Object.assign(rule, { create: () => ({}) })).toThrow(TypeError);
  });

  it('[MR-03] a second pass through eslintCompatPlugin leaves create as it was and does not throw', () => {
    const rule = prefixRule();
    const created = Reflect.get(rule, 'create');
    expect(typeof created).toBe('function');
    expect(() => oneRulePlugin(rule)).not.toThrow();
    expect(Reflect.get(rule, 'create')).toBe(created);
  });

  it('[MR-03] [regression] the rule reports the same diagnostics after the second pass', () => {
    const rule = prefixRule();
    const before = lintWith(rule, FROZEN_SOURCE).map((message) => message.messageId);
    oneRulePlugin(rule);
    expect(lintWith(rule, FROZEN_SOURCE).map((message) => message.messageId)).toEqual(before);
    expect(before).toEqual(['found']);
  });

  it('[MR-04] [regression] a spec with an empty name still throws and names the problem (invalid)', () => {
    expect(() =>
      defineYagniRule({
        name: '',
        meta: { messages: {} },
        defaultOptions: [],
        createOnce: () => ({}),
      }),
    ).toThrow(/needs a name/);
  });

  it('[MR-04] [regression] the default docs url is the guide url of the rule, and a given url is kept', () => {
    expect(prefixRule().meta?.docs?.url).toBe(guideUrl('rule-prefix'));
    const given = defineYagniRule<[], 'found'>({
      name: 'prefix',
      meta: { type: 'problem', messages: { found: 'found' }, schema: [], docs: { url: GIVEN_URL } },
      defaultOptions: [],
      createOnce: () => ({}),
    });
    expect(given.meta?.docs?.url).toBe(GIVEN_URL);
  });
});

runRuleCases(
  'frozen prefix rule',
  prefixRule(),
  {
    valid: [
      { name: '[MR-03] [regression] no name starts with the prefix', code: 'const barB = 2;' },
    ],
    invalid: [
      {
        name: '[MR-03] [regression] a name that starts with the prefix is reported',
        code: 'const fooA = 1;',
        errors: [{ messageId: 'found', data: { name: 'fooA' } }],
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
